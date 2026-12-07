// Procedural WebAudio layer. Every sound is synthesised at runtime, so the game ships no audio
// files, no third-party samples and no extra download. Without an AudioContext (Node, or a
// browser that blocks audio) the module returns an inert stub, so importing it is always safe.

const hz = midi => 440 * 2 ** ((midi - 69) / 12);

// Twenty-one bars at 168 BPM give each arrangement a 30-second loop.
const STEP_SECONDS = 60 / 168 / 4;
const STEPS_PER_BAR = 16;
const CHORDS = {
  d: [38, 62, 66, 69], g: [43, 62, 67, 71], a: [45, 64, 69, 73],
  bm: [35, 62, 66, 71], em: [40, 64, 67, 71],
};
const PATTERNS = {
  menu: ['d', 'g', 'bm', 'a', 'd', 'g', 'bm', 'a', 'g', 'd', 'em', 'a', 'd', 'g', 'bm', 'a', 'g', 'd', 'em', 'a', 'a'],
  race: ['d', 'g', 'bm', 'a', 'd', 'g', 'bm', 'a', 'em', 'g', 'd', 'a', 'd', 'g', 'bm', 'a', 'g', 'd', 'em', 'a', 'a'],
};
const VOICES = {
  bass: [0, 1, .22, .07, .025],
  pad: [0, 1, .08, .14, .03, .11],
  pluck: [0, 1, .38, .16, .09, .036, .021, .011],
};

const STORAGE_KEY = 'f1-racing-monopoly-audio';
const DEFAULTS = { muted: false, volume: 0.8, music: 0.5 };

export const SOUND_NAMES = [
  'ui', 'dice', 'diceSettle', 'step', 'land', 'coinGain', 'coinLoss', 'card', 'confirm', 'warp',
  'weather', 'wets', 'upgrade', 'grandPrix', 'win', 'eliminated',
];

export function createAudio({ settings = {}, storage } = {}) {
  const state = { ...DEFAULTS, ...settings };
  const persist = () => {
    try { storage?.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* storage unavailable */ }
  };
  const Ctor = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Ctor) return inert(state, persist);

  let ctx;
  let master;
  let musicBus;
  let sfxBus;
  let noiseBuffer;
  let waves;
  let ambience = null;
  let musicMode = null;
  let nextStepAt = 0;
  let stepIndex = 0;
  let scheduler = null;

  function ensure() {
    if (ctx) return true;
    ctx = new Ctor();
    master = ctx.createGain();
    musicBus = ctx.createGain();
    sfxBus = ctx.createGain();
    musicBus.connect(master);
    sfxBus.connect(master);
    master.connect(ctx.destination);
    waves = Object.fromEntries(Object.entries(VOICES).map(([name, harmonics]) => [
      name, ctx.createPeriodicWave?.(new Float32Array(harmonics.length), Float32Array.from(harmonics)),
    ]));
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    applyVolume();
    return true;
  }

  function applyVolume() {
    if (!ctx) return;
    master.gain.value = state.muted ? 0 : state.volume;
    musicBus.gain.value = state.music;
    sfxBus.gain.value = 1;
  }

  // One enveloped oscillator. `slide` glides to a second frequency over the note.
  function tone(freq, { at, dur = 0.15, wave = 'triangle', gain = 0.2, attack = 0.005, hold = 0, slide, bus = sfxBus } = {}) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    if (waves[wave]) osc.setPeriodicWave(waves[wave]);
    else osc.type = VOICES[wave] ? 'triangle' : wave;
    osc.frequency.setValueAtTime(freq, at);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, at + dur);
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.exponentialRampToValueAtTime(gain, at + attack);
    if (hold) amp.gain.setValueAtTime(gain, at + hold);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(amp).connect(bus);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  // Filtered white noise. `sweep` moves the band-pass centre across the burst.
  function noise({ at, dur = 0.2, gain = 0.2, type = 'bandpass', freq = 1800, q = 1, sweep, attack = 0.005, bus = sfxBus } = {}) {
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();
    src.buffer = noiseBuffer;
    src.loop = true;
    filter.type = type;
    filter.frequency.setValueAtTime(freq, at);
    if (sweep) filter.frequency.exponentialRampToValueAtTime(sweep, at + dur);
    filter.Q.value = q;
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.exponentialRampToValueAtTime(gain, at + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(filter).connect(amp).connect(bus);
    src.start(at, Math.random() * 0.5);
    src.stop(at + dur + 0.02);
  }

  const arp = (notes, { at, gap = 0.07, dur = 0.16, wave = 'triangle', gain = 0.18 } = {}) =>
    notes.forEach((note, i) => tone(hz(note), { at: at + i * gap, dur, wave, gain }));

  const SFX = {
    ui: at => noise({ at, dur: .045, gain: .09, freq: 1350, q: 1.8, attack: .002 }),
    // Short, irregular taps. The heavier final hit follows the actual rendered landing.
    dice: at => {
      for (const [offset, freq, gain] of [[0, 1150, .16], [.18, 1730, .13], [.31, 1340, .09]]) {
        noise({ at: at + offset, dur: .055, gain, freq, q: 1.6, attack: .002 });
      }
    },
    diceSettle: at => {
      tone(145, { at, dur: .12, wave: 'sine', gain: .21, attack: .002, slide: 74 });
      noise({ at, dur: .065, gain: .16, freq: 1550, q: 1.25, attack: .002 });
    },
    // Rises with each hop so a long move audibly climbs.
    step: (at, index = 0) => tone(hz(72 + Math.min(index, 8)), { at, dur: 0.07, wave: 'triangle', gain: 0.14 }),
    land: at => {
      tone(130, { at, dur: 0.14, wave: 'sine', gain: 0.28, slide: 70 });
      noise({ at, dur: 0.06, gain: 0.1, type: 'lowpass', freq: 900 });
    },
    coinGain: at => {
      for (const [offset, freq] of [[0, 1040], [.075, 1390]]) {
        tone(freq, { at: at + offset, dur: .22, wave: 'sine', gain: .13, attack: .002 });
        tone(freq * 2.37, { at: at + offset, dur: .09, wave: 'sine', gain: .054, attack: .002 });
      }
    },
    coinLoss: at => {
      tone(580, { at, dur: .23, wave: 'sine', gain: .15, slide: 210 });
      noise({ at: at + .10, dur: .11, gain: .08, freq: 930, sweep: 390 });
    },
    card: at => {
      noise({ at, dur: 0.09, gain: 0.14, freq: 3200, q: 1.5 });
      tone(hz(79), { at: at + 0.04, dur: 0.18, wave: 'triangle', gain: 0.14 });
    },
    confirm: at => arp([76, 81], { at, gap: 0.06, dur: 0.14, gain: 0.14 }),
    warp: at => {
      noise({ at, dur: 0.55, gain: 0.16, freq: 240, sweep: 3200, q: 3 });
      tone(hz(60), { at, dur: 0.55, wave: 'sine', gain: 0.12, slide: hz(84) });
    },
    weather: (at, id) => {
      const chords = { sunny: [72, 76, 79], rain: [69, 72, 76], heat: [74, 78, 81], fog: [65, 68, 72] };
      arp(chords[id] ?? chords.sunny, { at, gap: 0.09, dur: 0.5, wave: 'sine', gain: 0.13 });
    },
    wets: at => {
      tone(160, { at, dur: 0.09, wave: 'sine', gain: 0.24, slide: 90 });
      tone(160, { at: at + 0.16, dur: 0.09, wave: 'sine', gain: 0.24, slide: 90 });
      noise({ at: at + 0.05, dur: 0.25, gain: 0.08, type: 'highpass', freq: 2500 });
    },
    upgrade: at => arp([60, 64, 67, 72, 76], { at, gap: 0.06, dur: 0.2, wave: 'square', gain: 0.11 }),
    grandPrix: at => {
      arp([67, 72, 76, 79], { at, gap: 0.11, dur: 0.3, wave: 'square', gain: 0.12 });
      tone(hz(48), { at, dur: 0.6, wave: 'sawtooth', gain: 0.1 });
    },
    win: at => {
      arp([72, 76, 79, 84], { at, gap: 0.12, dur: 0.28, wave: 'square', gain: 0.13 });
      arp([84, 88, 91], { at: at + 0.52, gap: 0.14, dur: 0.6, wave: 'triangle', gain: 0.15 });
      tone(hz(48), { at: at + 0.52, dur: 1.0, wave: 'sawtooth', gain: 0.1 });
    },
    eliminated: at => arp([64, 60, 57, 52], { at, gap: 0.13, dur: 0.3, wave: 'sawtooth', gain: 0.12 }),
  };

  function playStep(index, at) {
    const bar = Math.floor(index / STEPS_PER_BAR);
    const step = index % STEPS_PER_BAR;
    const [root, ...voicing] = CHORDS[PATTERNS[musicMode][bar]];
    const race = musicMode === 'race';
    const answer = bar % 2 === 1;
    const hook = answer ? { 2: voicing[1], 6: voicing[2], 10: voicing[1], 14: voicing[0] }
      : { 2: voicing[0], 6: voicing[1], 10: voicing[2], 14: voicing[1] };
    const note = hook[step];
    if (note) {
      tone(hz(note), { at, dur: .25, attack: .034, wave: 'pluck',
        gain: bar < 4 ? .038 : .054, bus: musicBus });
    }
    if (step === 0) {
      for (const pitch of voicing.slice(0, 2)) {
        tone(hz(pitch), { at, dur: 1.35, attack: .12, hold: .53, wave: 'pad', gain: .027, bus: musicBus });
      }
    }
    if (step % 4 === 2) {
      const pitch = root + (step === 10 && answer ? 12 : step === 14 ? 7 : 0);
      tone(hz(pitch), { at, dur: .16, attack: .011, hold: .062,
        wave: 'bass', gain: race ? .14 : .11, bus: musicBus });
    }
    if (step % 4 === 0) {
      tone(113, { at, slide: 46, dur: .12, attack: .003, wave: 'sine', gain: race ? .14 : .11, bus: musicBus });
    }
    if (step === 4 || step === 12) {
      noise({ at, dur: .12, gain: .10, freq: 2180, q: .7, attack: .002, bus: musicBus });
      tone(196, { at, slide: 149, dur: .075, wave: 'sine', gain: .045, bus: musicBus });
    }
    if (step % 4 === 2) {
      noise({ at, dur: .048, gain: .024, freq: 4800, q: .8, attack: .002, bus: musicBus });
    }
    if (race && answer && step === 13) {
      for (let i = 0; i < 3; i++) {
        noise({ at: at + i * STEP_SECONDS / 3, dur: .026, gain: .019 - i * .004,
          freq: 4600, q: 1, attack: .002, bus: musicBus });
      }
    }
  }

  // Look-ahead scheduler: the timer only queues notes that start inside the next 120 ms, so
  // throttled or late ticks never produce a burst of late notes.
  function tick() {
    if (!ctx || !musicMode || ctx.state !== 'running') return;
    if (nextStepAt < ctx.currentTime) nextStepAt = ctx.currentTime + 0.05;
    while (nextStepAt < ctx.currentTime + 0.12) {
      playStep(stepIndex, nextStepAt);
      nextStepAt += STEP_SECONDS;
      stepIndex = (stepIndex + 1) % (PATTERNS[musicMode].length * STEPS_PER_BAR);
    }
  }

  function stopAmbience() {
    if (!ambience) return;
    const { nodes, gain } = ambience;
    gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.3);
    setTimeout(() => nodes.forEach(node => { try { node.stop(); } catch { /* already stopped */ } }), 1200);
    ambience = null;
  }

  return {
    settings: state,
    // Browsers only allow audio after a user gesture, so the first click or key press unlocks it.
    unlock() {
      if (!ensure()) return false;
      if (ctx.state === 'suspended') ctx.resume();
      if (musicMode && !scheduler) scheduler = setInterval(tick, 25);
      return true;
    },
    play(name, arg) {
      if (!ctx || state.muted || ctx.state !== 'running') return;
      const render = SFX[name];
      if (render) render(ctx.currentTime + 0.01, arg);
    },
    setMusic(mode) {
      if (mode === musicMode) return;
      musicMode = PATTERNS[mode] ? mode : null;
      stepIndex = 0;
      nextStepAt = 0;
      if (ctx) {
        clearInterval(scheduler);
        scheduler = musicMode ? setInterval(tick, 25) : null;
      }
    },
    // Rain is filtered noise; fog is a low drone. Sunny and heatwave stay silent.
    setWeather(id) {
      if (!ctx) return;
      stopAmbience();
      if (id !== 'rain' && id !== 'fog') return;
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      gain.connect(master);
      const nodes = [];
      if (id === 'rain') {
        const src = ctx.createBufferSource();
        const high = ctx.createBiquadFilter();
        const low = ctx.createBiquadFilter();
        src.buffer = noiseBuffer;
        src.loop = true;
        high.type = 'highpass';
        high.frequency.value = 150;
        high.Q.value = 0;
        low.type = 'lowpass';
        low.frequency.value = 1850;
        low.Q.value = 0;
        src.connect(high).connect(low).connect(gain);
        src.start();
        nodes.push(src);
        gain.gain.setTargetAtTime(0.035, ctx.currentTime, 0.75);
      } else {
        for (const freq of [55, 82.5]) {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = freq;
          osc.connect(gain);
          osc.start();
          nodes.push(osc);
        }
        gain.gain.setTargetAtTime(0.035, ctx.currentTime, 0.8);
      }
      ambience = { nodes, gain };
    },
    setMuted(muted) {
      state.muted = Boolean(muted);
      applyVolume();
      persist();
    },
    setVolume(volume) {
      state.volume = Math.min(1, Math.max(0, Number(volume) || 0));
      applyVolume();
      persist();
    },
    setMusicVolume(volume) {
      state.music = Math.min(1, Math.max(0, Number(volume) || 0));
      applyVolume();
      persist();
    },
    // Pausing a dialog or hiding the tab freezes audio, so no note is scheduled into the gap.
    suspend() {
      if (ctx?.state === 'running') ctx.suspend();
    },
    resume() {
      if (ctx?.state === 'suspended') ctx.resume();
    },
  };
}

function inert(state, persist) {
  const noop = () => {};
  return {
    settings: state,
    unlock: () => false,
    play: noop,
    setMusic: noop,
    setWeather: noop,
    setMuted: muted => { state.muted = Boolean(muted); persist(); },
    setVolume: volume => { state.volume = Math.min(1, Math.max(0, Number(volume) || 0)); persist(); },
    setMusicVolume: volume => { state.music = Math.min(1, Math.max(0, Number(volume) || 0)); persist(); },
    suspend: noop,
    resume: noop,
  };
}

export function loadAudioSettings(storage) {
  try {
    return JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}');
  } catch {
    return {};
  }
}
