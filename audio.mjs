// Procedural WebAudio layer. Every sound is synthesised at runtime, so the game ships no audio
// files, no third-party samples and no extra download. Without an AudioContext (Node, or a
// browser that blocks audio) the module returns an inert stub, so importing it is always safe.

const hz = midi => 440 * 2 ** ((midi - 69) / 12);

// Sixteen-step loops. `null` is a rest. Menu is a slow major arpeggio, race adds a driving bass.
const PATTERNS = {
  menu: {
    step: 60 / 92 / 4,
    leadWave: 'triangle',
    lead: [72, null, 76, null, 79, null, 76, null, 74, null, 77, null, 81, null, 77, null],
    bass: [48, null, null, null, 53, null, null, null, 55, null, null, null, 53, null, null, null],
  },
  race: {
    step: 60 / 132 / 4,
    leadWave: 'square',
    lead: [72, 72, 79, 72, 76, 72, 79, 84, 72, 72, 79, 72, 77, 76, 74, 72],
    bass: [36, null, 36, null, 41, null, 41, null, 43, null, 43, null, 41, null, 38, null],
  },
};

const STORAGE_KEY = 'f1-racing-monopoly-audio';
const DEFAULTS = { muted: false, volume: 0.8, music: 0.5 };

export const SOUND_NAMES = [
  'ui', 'dice', 'step', 'land', 'coinGain', 'coinLoss', 'card', 'confirm', 'warp',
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
  function tone(freq, { at, dur = 0.15, wave = 'triangle', gain = 0.2, attack = 0.005, slide, bus = sfxBus } = {}) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, at);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, at + dur);
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.exponentialRampToValueAtTime(gain, at + attack);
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
    ui: at => tone(880, { at, dur: 0.05, wave: 'square', gain: 0.1 }),
    // Three rattles across the one-second roll, then a settle.
    dice: at => {
      for (let i = 0; i < 3; i++) {
        noise({ at: at + i * 0.28, dur: 0.16, gain: 0.16, freq: 2200 - i * 300, q: 2 });
        tone(190 + i * 30, { at: at + i * 0.28, dur: 0.07, wave: 'sine', gain: 0.1 });
      }
    },
    // Rises with each hop so a long move audibly climbs.
    step: (at, index = 0) => tone(hz(72 + Math.min(index, 8)), { at, dur: 0.07, wave: 'triangle', gain: 0.14 }),
    land: at => {
      tone(130, { at, dur: 0.14, wave: 'sine', gain: 0.28, slide: 70 });
      noise({ at, dur: 0.06, gain: 0.1, type: 'lowpass', freq: 900 });
    },
    coinGain: at => {
      arp([88, 95], { at, gap: 0.07, dur: 0.22, gain: 0.16 });
      tone(hz(100), { at: at + 0.14, dur: 0.3, wave: 'sine', gain: 0.08 });
    },
    coinLoss: at => {
      arp([71, 64], { at, gap: 0.09, dur: 0.24, wave: 'sawtooth', gain: 0.12 });
      noise({ at, dur: 0.12, gain: 0.06, type: 'lowpass', freq: 500 });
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
    const pattern = PATTERNS[musicMode];
    const lead = pattern.lead[index];
    const bass = pattern.bass[index];
    if (lead) tone(hz(lead), { at, dur: pattern.step * 1.8, wave: pattern.leadWave, gain: pattern.leadWave === 'square' ? 0.045 : 0.08, bus: musicBus });
    if (bass) tone(hz(bass), { at, dur: pattern.step * 3.2, wave: 'triangle', gain: 0.11, bus: musicBus });
    if (musicMode === 'race' && index % 2 === 1) noise({ at, dur: 0.04, gain: 0.05, type: 'highpass', freq: 6000, bus: musicBus });
  }

  // Look-ahead scheduler: the timer only queues notes that start inside the next 120 ms, so
  // throttled or late ticks never produce a burst of late notes.
  function tick() {
    if (!ctx || !musicMode || ctx.state !== 'running') return;
    if (nextStepAt < ctx.currentTime) nextStepAt = ctx.currentTime + 0.05;
    while (nextStepAt < ctx.currentTime + 0.12) {
      playStep(stepIndex, nextStepAt);
      nextStepAt += PATTERNS[musicMode].step;
      stepIndex = (stepIndex + 1) % 16;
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
        high.frequency.value = 900;
        low.type = 'lowpass';
        low.frequency.value = 7000;
        src.connect(high).connect(low).connect(gain);
        src.start();
        nodes.push(src);
        gain.gain.setTargetAtTime(0.05, ctx.currentTime, 0.6);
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
