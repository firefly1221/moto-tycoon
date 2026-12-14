import { board, garage, grandPrix, tileAmounts, tileInfo, rankPlayers, weatherAmount, weatherTypes } from './rules.mjs';
import { createShowroom } from './superbike.mjs';
import { createGame, gameState, sprintRounds } from './state.mjs';
import { createAudio, loadAudioSettings } from './audio.mjs';

const elements = Object.fromEntries(
  ['viewport', 'overview', 'players', 'feedback', 'turn', 'roll', 'dice', 'result',
    'result-title', 'result-banner', 'result-description', 'result-value', 'confirm', 'setup', 'setup-form', 'current-player', 'menu-button', 'game-menu',
    'resume', 'restart', 'exit', 'guide-button', 'tile-guide', 'tile-select', 'guide-story', 'guide-effect',
    'tile-tip', 'tile-tip-title', 'tile-tip-body', 'weather', 'weather-icon', 'weather-name', 'weather-next',
    'weather-banner', 'weather-banner-title', 'weather-banner-body', 'wets', 'result-list', 'upgrade', 'credits', 'sound-button', 'result-bike'].map(id => [id, document.getElementById(id)]),
);
const { viewport, overview, players, feedback, turn, roll, dice, result, confirm, setup } = elements;
let scene;
let started = false;
let timer;
let pendingTurn;
const menu = elements['game-menu'];
const guide = elements['tile-guide'];
const tip = elements['tile-tip'];
let rollCompletion;
let rollInputLocked = false;
const rollLockedControls = ['overview', 'menu-button', 'guide-button', 'sound-button', 'wets'].map(
  id => document.getElementById(id),
);
function setRollInputLocked(locked) {
  rollInputLocked = locked;
  for (const control of rollLockedControls) control.inert = locked;
  if (locked) elements['tile-tip'].hidden = true;
}
for (const type of ['click', 'dblclick', 'auxclick', 'pointerdown', 'pointermove', 'touchstart',
  'touchmove', 'wheel', 'keydown', 'keyup', 'contextmenu']) {
  window.addEventListener(type, event => {
    if (!rollInputLocked) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, passive: false });
}
const coinLabels = Array.from({ length: 4 }, () => {
  const element = document.createElement('span');
  element.className = 'coin-feedback';
  element.hidden = true;
  const icon = new Image();
  icon.src = './art/icon-coin.png';
  icon.alt = '';
  const value = document.createElement('span');
  element.append(icon, value);
  feedback.append(element);
  return { element, value, until: 0 };
});

function positionCoinLabels(now, projectMarker) {
  for (const [index, label] of coinLabels.entries()) {
    if (label.element.hidden) continue;
    if (now >= label.until) {
      label.element.hidden = true;
      continue;
    }
    const [left, top] = projectMarker(index);
    label.element.style.left = left + '%';
    label.element.style.top = top + '%';
  }
}
let weatherTimer;
let raceOverview = false;
const ordinal = place => place + (['st', 'nd', 'rd'][place - 1] ?? 'th');
const weatherColors = { sunny: '#f4ca65', rain: '#6fb6ff', heat: '#ff8a4c', fog: '#b9bfcc' };
const eventDescriptions = {
  'Sponsor Deal Signed': 'A new partner backs your rider for the next round.',
  'Track Record Broken': 'You set a new lap record and earn a prize.',
  'Crew Bonus': 'The crew shares a bonus for a strong race result.',
  'Free Pit Stop': 'The crew covers the cost of your stop, leaving extra coins in your budget.',
  'Fan Crowdfunding': 'Fans chip in to support your season.',
  'Tyre Supplier Reward': 'Your tyre supplier rewards the rider for the performance.',
  'Broadcast Revenue Share': 'The rider receives a share of the race broadcast revenue.',
  'Unexpected Windfall': 'An unexpected payout lands in your budget.',
  'Engine Repair': 'The mechanics have to repair your engine before you can ride again.',
  'Time Penalty': 'Race control penalises your rider for a timing infringement.',
  'Collision Compensation': 'You have to cover the damage from an on-track collision.',
  'Pit Stop Error': 'A mistake during the stop leaves the crew with a repair bill.',
  'Excessive Tyre Wear': 'Your tyres wear out early. The crew has to fit a fresh set.',
  'Rider Fine': 'The stewards fine the rider for a rules infringement.',
  'Sponsor Breach': 'You owe compensation after breaking a sponsor agreement.',
  'Fuel Limit Violation': 'Race control fines the rider for exceeding the allowed fuel limit.',
};
const banner = elements['result-banner'];
const description = elements['result-description'];
const preloadedBanners = new Map();
let bannerEvent = null;

// Event art follows the rider's career: a rookie at first, a pro once the bike reaches level 2.
// A missing "-pro" image falls back to the rookie art, so pro art can be added card by card.
const proLevel = 2;
function preloadBanner(title, pro = false) {
  const key = title + (pro ? '|pro' : '');
  const cached = preloadedBanners.get(key);
  if (cached) return cached;
  const image = new Image();
  image.alt = '';
  const slug = title.toLowerCase().replaceAll(' ', '-');
  image.src = './art/events/' + slug + (pro ? '-pro' : '') + '.png';
  const entry = { image, decoded: false };
  entry.ready = image.decode().then(() => {
    entry.decoded = true;
  }).catch(() => {
    preloadedBanners.delete(key);
    if (!pro) return;
    const rookie = preloadBanner(title);
    preloadedBanners.set(key, rookie);
    return rookie.ready.then(() => {
      entry.image = rookie.image;
      entry.decoded = rookie.decoded;
    });
  });
  preloadedBanners.set(key, entry);
  return entry;
}

function renderBanner(event) {
  if (bannerEvent === event) return;
  bannerEvent = event;
  banner.hidden = true;
  banner.replaceChildren();
  if (!event) return;
  const rider = gameState.players[gameState.currentPlayerIndex];
  const entry = preloadBanner(event.title, (rider?.upgrades ?? 0) >= proLevel);
  const showDecodedBanner = () => {
    if (bannerEvent !== event || !entry.decoded) return;
    banner.replaceChildren(entry.image);
    banner.hidden = false;
  };
  if (entry.decoded) showDecodedBanner();
  else entry.ready.then(showDecodedBanner);
}

const signed = amount => amount > 0 ? '+' + amount : String(amount);
const game = createGame({ state: gameState, onUpdate: handleUpdate });

// Audio is synthesised at runtime, so there are no audio files to ship. Browsers only allow
// sound after a gesture, so the first click or key press unlocks it. Settings survive reloads.
const storage = (() => { try { return localStorage; } catch { return null; } })();
const audio = createAudio({ settings: loadAudioSettings(storage), storage });
const syncMusic = () => audio.setMusic(started ? 'race' : 'menu');
let hopCount = 0;
for (const type of ['pointerdown', 'keydown']) {
  addEventListener(type, () => { audio.unlock(); syncMusic(); audio.setWeather(gameState.weather); }, { once: true });
}
document.addEventListener('visibilitychange', () => { if (document.hidden) audio.suspend(); else audio.resume(); });
document.addEventListener('click', event => { if (event.target.closest('button')) audio.play('ui'); });

function playEventSound(event) {
  switch (event.type) {
    case 'roll': hopCount = 0; audio.play('dice'); break;
    case 'step':
      // Each hop climbs, so a long move is audible as a run.
      audio.play('step', ++hopCount);
      if (gameState.phase === 'landing') audio.play('land');
      break;
    case 'coins':
      if (event.reason === 'upgrade') audio.play('upgrade');
      else audio.play(event.amount > 0 ? 'coinGain' : 'coinLoss');
      break;
    case 'event': audio.play('card'); break;
    case 'teleport': audio.play('warp'); break;
    case 'weather': audio.play('weather', event.weather); audio.setWeather(event.weather); break;
    case 'wets': audio.play('wets'); break;
    case 'grandPrix': audio.play('grandPrix'); break;
  }
  if (gameState.phase === 'finished') audio.play('win');
  else if (event.type === 'coins' && gameState.players[event.playerId - 1]?.eliminated) audio.play('eliminated');
}

function scheduleTurn(action, delay) {
  pendingTurn = { action, remaining: delay, due: performance.now() + delay };
  timer = setTimeout(() => {
    pendingTurn = undefined;
    action();
  }, delay);
}

function pauseTurn() {
  scene.setWarpPaused(true);
  if (!pendingTurn || pendingTurn.paused) return;
  clearTimeout(timer);
  pendingTurn.paused = true;
  pendingTurn.remaining = Math.max(0, pendingTurn.due - performance.now());
}

function resumeTurn() {
  if (menu.open || guide.open || elements.credits.open) return;
  scene.setWarpPaused(false);
  if (pendingTurn?.paused) {
    scheduleTurn(pendingTurn.action, pendingTurn.remaining);
  }
}

function render() {
  const { phase, currentPlayerIndex, pendingEvent, winnerId, lastRoll } = gameState;
  const active = gameState.players[currentPlayerIndex];
  const sprint = gameState.mode === 'sprint';
  document.getElementById('race-mode').textContent = !started ? '' : sprint
    ? 'Sprint Cup · ' + Math.min(sprintRounds, gameState.pendingGrandPrix?.round ?? gameState.round) + '/' + sprintRounds
    : 'Classic · 2,000 coins';
  elements['result-bike'].hidden = true;
  document.getElementById('rematch').hidden = phase !== 'finished';
  players.hidden = !started;
  elements['menu-button'].hidden = !started;
  elements['guide-button'].disabled = !started;
  const indicator = elements['current-player'];
  indicator.hidden = !started || phase === 'finished';
  indicator.style.setProperty('--player', colors[active.id - 1]);
  indicator.textContent = 'Player ' + active.id + '’s Turn' + (sprint && active.boost ? ' · ⚡' : '');
  const standings = rankPlayers(gameState.players);
  if (winnerId) standings.sort((a,b) => Number(b.id === winnerId) - Number(a.id === winnerId));
  const goal = sprint ? Math.max(1,standings[0].coins) : 2000;
  players.replaceChildren(...standings.map((player, rank) => {
    const item = document.createElement('li');
    item.style.setProperty('--balance', Math.min(100, player.coins / goal * 100) + '%');
    item.className = player.eliminated ? 'player eliminated' : 'player';
    item.style.setProperty('--player', colors[player.id - 1]);
    item.setAttribute('aria-current', String(player.id === active.id && phase !== 'finished'));
    const position = document.createElement('span');
    position.className = 'grid-position';
    position.textContent = String(rank + 1).padStart(2, '0');
    const driver = document.createElement('span');
    driver.className = 'grid-driver';
    driver.textContent = 'P' + player.id + (player.eliminated ? ' · OUT' : '');
    if (!player.eliminated) {
      const level = document.createElement('small');
      level.className = 'level' + (player.form > 0 ? ' up' : player.form < 0 ? ' down' : '');
      level.textContent = 'LV' + player.upgrades + (player.form ? (player.form > 0 ? ' ▲' : ' ▼') + Math.abs(player.form) : '');
      level.title = 'Bike level ' + player.upgrades + ', race form ' + player.form;
      driver.append(level);
    }
    if (player.wets && !player.eliminated) {
      const tyres = document.createElement('small');
      tyres.textContent = 'WETS';
      tyres.title = 'Wet tyres fitted: rain penalties do not apply';
      driver.append(tyres);
    }
    const balance = document.createElement('span');
    balance.className = 'grid-coins';
    balance.textContent = String(player.coins);
    balance.setAttribute('aria-label', player.coins + ' coins');
    item.append(position, driver, balance);
    return item;
  }));
  roll.disabled = !started || scene.isArriving() || phase !== 'awaitingRoll';
  const weather = weatherTypes[gameState.weather];
  elements.weather.hidden = !started;
  elements.weather.style.setProperty('--weather', weatherColors[gameState.weather]);
  elements['weather-icon'].style.backgroundImage = 'url("./art/weather-' + gameState.weather + '.png")';
  elements['weather-icon'].setAttribute('aria-label', weather.name);
  const round = gameState.pendingGrandPrix?.round ?? gameState.round;
  elements['weather-name'].textContent = 'Round ' + round + ' · ' + weather.name;
  const untilRace = grandPrix.every - (round - 1) % grandPrix.every;
  elements['weather-next'].textContent = 'Next ' + weatherTypes[gameState.forecast].icon + ' ' +
    weatherTypes[gameState.forecast].name + ' · ' + (untilRace === 1 ? 'Grand Prix this round' : 'Grand Prix in ' + untilRace);
  if (sprint && round >= sprintRounds) elements['weather-next'].textContent = 'Final Grand Prix';
  elements.weather.title = weather.summary;
  elements.wets.hidden = !started || !game.canFitWets();
  elements.wets.disabled = roll.disabled;
  overview.disabled = !started;
  ride.hidden = !started;
  ride.disabled = roll.disabled;
  turn.textContent = !started ? 'Choose players to start' : phase === 'finished' ? 'Race complete' :
    'Player ' + active.id + (phase === 'awaitingRoll' ? ' to roll' : ' · ' + ({
      rolling: 'rolling', moving: 'moving', landing: 'landing', teleporting: 'warping', awaitingEvent: 'event', resolving: 'settling',
      awaitingBoost: 'choose a line', awaitingGarage: 'garage', awaitingGrandPrix: 'Grand Prix',
    })[phase]);
  if (phase !== 'rolling' || !started) dice.textContent = 'Dice ' + (started ? lastRoll ?? '—' : '—');
  const list = elements['result-list'];
  const upgrade = elements.upgrade;
  list.hidden = true;
  upgrade.hidden = true;
  if (started && (phase === 'awaitingGarage' || phase === 'awaitingGrandPrix')) {
    result.dataset.kind = phase;
    result.dataset.event = 'false';
    banner.hidden = true;
    description.hidden = true;
    confirm.hidden = false;
    const title = elements['result-title'];
    const bikeImage = elements['result-bike'];
    const value = elements['result-value'];
    title.style.textDecoration = '';
    value.className = '';
    if (phase === 'awaitingGarage') {
      title.textContent = 'Player ' + active.id + ' · Garage';
      value.textContent = 'Bank the race payout, or invest in your bike. Bike level ' + active.upgrades + ' of ' +
        garage.maxLevel + '. Each level adds 2 points in every Grand Prix.';
      confirm.textContent = 'Take +' + weatherAmount(gameState.weather, 'income', tileAmounts.income);
      upgrade.textContent = 'Upgrade · −' + garage.cost;
      upgrade.hidden = false;
      // Show the bike this upgrade would hand over: a rookie bike at level 0, full race spec at the top level.
      bikeImage.src = './art/bikes/bike-level-' + Math.min(garage.maxLevel, active.upgrades + 1) + '.png';
      bikeImage.hidden = false;
    } else {
      bikeImage.hidden = true;
      const { round, weather, results } = gameState.pendingGrandPrix;
      title.textContent = 'Grand Prix · Round ' + round + ' · ' + weatherTypes[weather].name;
      value.textContent = 'Score = bike level × 2 + race form' + (weather === 'rain' ? ' + 2 on wet tyres' : '') + '.';
      list.hidden = false;
      list.replaceChildren(...results.map(({ playerId, place, score, prize, upgrades, form, wets }) => {
        const row = document.createElement('li');
        row.style.setProperty('--player', colors[playerId - 1]);
        const rank = document.createElement('b');
        rank.textContent = ordinal(place);
        const name = document.createElement('span');
        name.textContent = 'Player ' + playerId;
        const detail = document.createElement('small');
        detail.textContent = 'LV' + upgrades + ' · form ' + (form > 0 ? '+' : '') + form + (wets ? ' · wets' : '') + ' · ' + score + ' pts';
        name.append(detail);
        const payout = document.createElement('span');
        payout.textContent = prize ? signed(prize) : '±0';
        payout.className = prize > 0 ? 'gain' : prize < 0 ? 'loss' : '';
        row.append(rank, name, payout);
        return row;
      }));
      confirm.textContent = 'Collect Prizes';
    }
    if (!result.open) result.showModal();
  } else if (started && (phase === 'awaitingEvent' || phase === 'finished')) {
    result.dataset.kind = phase;
    const winner = gameState.players.find(player => player.id === winnerId);
    elements['result-title'].textContent = pendingEvent?.title ??
      (winner ? 'Player ' + winner.id + ' wins!' : 'Race complete');
    elements['result-title'].style.textDecoration = winner ? 'underline 3px ' + colors[winner.id - 1] : '';
    elements['result-value'].textContent = pendingEvent ? signed(pendingEvent.amount) + ' coins' +
      (pendingEvent.weather ? ' · ' + weatherTypes[pendingEvent.weather].icon + ' ' + weatherTypes[pendingEvent.weather].name + ' (' + signed(pendingEvent.base) + ')' : '') :
      winner ? winner.coins + ' coins' : 'No winner';
    elements['result-value'].className = pendingEvent ? (pendingEvent.amount > 0 ? 'gain' : 'loss') : '';
    const isEvent = Boolean(pendingEvent);
    confirm.hidden = isEvent;
    if (!isEvent) {
      confirm.textContent = 'Main Menu';
      list.hidden = false;
      list.replaceChildren(...standings.map((rider,i) => {
        const row = document.createElement('li');
        row.style.setProperty('--player',colors[rider.id - 1]);
        const rank = document.createElement('b');
        rank.textContent = rider.eliminated ? '—' : ordinal(i+1);
        const name = document.createElement('span');
        name.textContent = 'Player ' + rider.id + ' · LV' + rider.upgrades;
        const total = document.createElement('span');
        total.textContent = rider.eliminated ? 'OUT' : rider.coins + ' coins';
        row.append(rank,name,total);
        return row;
      }));
      elements['result-value'].textContent = (sprint ? 'Sprint Cup' : 'Classic Tycoon') + ' · ' + (winner?.coins ?? 0) + ' coins';
    }
    description.hidden = !isEvent;
    description.textContent = isEvent ? eventDescriptions[pendingEvent.title] : '';
    renderBanner(pendingEvent);
    result.dataset.event = String(isEvent);
    result.dataset.outcome = pendingEvent?.amount > 0 ? 'gain' : 'loss';
    if (!result.open) {
      result.showModal();
      if (isEvent) result.focus();
    }
  } else {
    renderBanner(null);
    if (result.open) result.close();
  }
}

function showWeather(id, heading) {
  const weather = weatherTypes[id];
  const banner = elements['weather-banner'];
  banner.style.setProperty('--weather', weatherColors[id]);
  const icon = new Image();
  icon.src = './art/weather-' + id + '.png';
  icon.alt = '';
  elements['weather-banner-title'].replaceChildren(icon, heading + weather.name);
  elements['weather-banner-body'].textContent = weather.summary;
  banner.hidden = false;
  clearTimeout(weatherTimer);
  weatherTimer = setTimeout(() => { banner.hidden = true; }, 4200);
}

function handleUpdate(event) {
  if (event.type === 'roll' || event.type === 'reset') setRide(false);
  const duration = scene.update(event);
  if (event.type === 'boostChoice') showLineChoice();
  playEventSound(event);
  trackProgress(event);
  if (event.type === 'weather' && event.weather !== event.previous) showWeather(event.weather, 'Weather change · ');
  if (event.type === 'grandPrix' && overview.getAttribute('aria-pressed') !== 'true') {
    raceOverview = true;
    scene.setOverview(true);
  }
  if ((event.type === 'turn' || event.type === 'reset') && raceOverview) {
    raceOverview = false;
    scene.setOverview(overview.getAttribute('aria-pressed') === 'true');
  }
  if (event.type === 'reset') {
    clearTimeout(weatherTimer);
    elements['weather-banner'].hidden = true;
  }
  if (event.type === 'roll') rollCompletion = duration;
  if (event.type === 'teleport') scheduleTurn(() => game.finishTeleport(), duration);
  if (event.type === 'coins' && event.amount) {
    const label = coinLabels[event.playerId - 1];
    const now = performance.now();
    label.value.textContent = signed(event.amount);
    label.element.className = 'coin-feedback ' + (event.amount > 0 ? 'gain' : 'loss');
    label.element.hidden = false;
    label.until = now + 1150;
    positionCoinLabels(now, scene.projectMarker);
  }
  render();
}

const lineChoice = document.getElementById('line-choice');
function showLineChoice() {
  const rider = gameState.players[gameState.currentPlayerIndex];
  document.getElementById('line-title').textContent = 'P' + rider.id + ' rolled ' + gameState.lastRoll + ' · Pick a line';
  for (const [id, extra] of [['coast',0], ['boost',1]]) {
    const steps = gameState.steps + extra;
    const tile = board[(rider.tileId + steps) % board.length];
    const name = tile.type === 'teleport' && gameState.weather === 'fog' ? 'Warp closed' : tileInfo[tile.type].name;
    const label = document.createElement('strong');
    label.textContent = name;
    document.getElementById(id).replaceChildren((extra ? 'Boost +1' : 'Ride') + ' · ' + steps + ' ' + (steps === 1 ? 'tile' : 'tiles'), label);
  }
  lineChoice.showModal();
}
function chooseLine(boost) {
  if (!game.chooseLine(boost)) return;
  lineChoice.close();
  scheduleTurn(advance, 80);
}
lineChoice.addEventListener('cancel', e => { e.preventDefault(); chooseLine(false); });
document.getElementById('coast').onclick = () => chooseLine(false);
document.getElementById('boost').onclick = () => chooseLine(true);

function advance() {
  if (!game.step()) return;
  if (gameState.phase === 'moving') scheduleTurn(advance, 300);
  if (gameState.phase === 'landing') scheduleTurn(() => game.settle({ deferTeleport: true }), 300);
}

roll.addEventListener('click', () => {
  if (rollInputLocked || roll.disabled) return;
  setRollInputLocked(true);
  if (!game.roll()) {
    setRollInputLocked(false);
    return;
  }
  dice.textContent = 'Dice …';
  const completion = rollCompletion;
  completion.then(played => {
    if (completion !== rollCompletion || !played || gameState.phase !== 'rolling') return;
    audio.play('diceSettle');
    dice.textContent = 'Dice ' + gameState.lastRoll;
    setRollInputLocked(false);
    if (!game.offerBoost()) scheduleTurn(advance, 200);
    if (menu.open || guide.open) pauseTurn();
  });
});
elements.wets.addEventListener('click', () => {
  if (game.fitWets()) roll.focus();
});
const ride = document.getElementById('ride');
function setRide(enabled) {
  ride.setAttribute('aria-pressed', String(enabled));
  ride.textContent = enabled ? 'Exit Cam' : 'Bike Cam';
  scene.setRideAlong(enabled);
}
ride.addEventListener('click', () => setRide(ride.getAttribute('aria-pressed') !== 'true'));
overview.addEventListener('click', () => {
  setRide(false);
  const enabled = overview.getAttribute('aria-pressed') !== 'true';
  overview.setAttribute('aria-pressed', String(enabled));
  scene.setOverview(enabled);
});
result.addEventListener('cancel', event => {
  event.preventDefault();
  game.confirm();
});
result.addEventListener('click', () => {
  if (result.dataset.event === 'true') game.confirm();
});
result.addEventListener('keydown', event => {
  if (result.dataset.event === 'true' && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    game.confirm();
  }
});
function resetRace(backToSetup) {
  setRollInputLocked(false);
  rollCompletion = undefined;
  clearTimeout(timer);
  pendingTurn = undefined;
  for (const { element } of coinLabels) element.hidden = true;
  tip.hidden = true;
  started = !backToSetup;
  if (menu.open) menu.close();
  overview.setAttribute('aria-pressed', 'false');
  scene.setOverview(false);
  scene.setBoardVisible(started);
  game.reset();
  syncMusic();
  audio.setWeather('sunny');
  if (backToSetup) mainMenu.showModal();
  else {
    applyOpeningWeather();
    audio.setWeather(gameState.weather);
    roll.focus();
  }
}

confirm.addEventListener('click', event => {
  event.stopPropagation();
  if (gameState.phase === 'finished') resetRace(true);
  else game.confirm();
});
document.getElementById('rematch').onclick = () => resetRace(false);
elements.upgrade.addEventListener('click', event => {
  event.stopPropagation();
  game.chooseGarage('upgrade');
});
const credits = elements.credits;
document.getElementById('credits-button').addEventListener('click', () => {
  menu.close();
  pauseTurn();
  audio.suspend();
  credits.showModal();
});
credits.addEventListener('close', () => { audio.resume(); resumeTurn(); });

const soundButton = elements['sound-button'];
function renderSoundButton() {
  const { muted } = audio.settings;
  soundButton.setAttribute('aria-pressed', String(muted));
  soundButton.textContent = muted ? 'Sound Off' : 'Sound On';
  soundButton.title = muted ? 'Turn sound on' : 'Turn sound off';
}
soundButton.addEventListener('click', () => {
  audio.setMuted(!audio.settings.muted);
  renderSoundButton();
});
renderSoundButton();

function openMenu() {
  if (!started || menu.open) return;
  pauseTurn();
  audio.suspend();
  tip.hidden = true;
  menu.showModal();
}

elements['menu-button'].addEventListener('click', openMenu);
elements.resume.addEventListener('click', () => menu.close());
elements.restart.addEventListener('click', () => resetRace(false));
elements.exit.addEventListener('click', () => resetRace(true));
menu.addEventListener('close', () => { audio.resume(); resumeTurn(); });

const tileLabel = tile => String(tile.id).padStart(2, '0') + ' · ' + tileInfo[tile.type].name;
const tileSelect = elements['tile-select'];
tileSelect.replaceChildren(...board.map(tile => new Option(tileLabel(tile), tile.id)));
function renderGuide() {
  const tile = board[Number(tileSelect.value)];
  const info = tileInfo[tile.type];
  elements['guide-story'].textContent = info.story;
  elements['guide-effect'].textContent = info.effect;
}
tileSelect.addEventListener('change', renderGuide);
elements['guide-button'].addEventListener('click', () => {
  pauseTurn();
  audio.suspend();
  tip.hidden = true;
  renderGuide();
  guide.showModal();
});
guide.addEventListener('close', () => { audio.resume(); resumeTurn(); });

function showTileTip(event) {
  if (!started || event.target.tagName !== 'CANVAS') {
    tip.hidden = true;
    return;
  }
  const id = scene.tileAt(event.clientX, event.clientY);
  tip.hidden = id === null;
  if (id === null) return;
  const tile = board[id];
  const info = tileInfo[tile.type];
  elements['tile-tip-title'].textContent = tileLabel(tile);
  elements['tile-tip-body'].textContent = info.story + ' ' + info.effect;
  const rect = viewport.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(event.clientX - rect.left + 16, rect.width - tip.offsetWidth - 8)) + 'px';
  tip.style.top = Math.max(8, Math.min(event.clientY - rect.top + 16, rect.height - tip.offsetHeight - 8)) + 'px';
}
viewport.addEventListener('pointermove', event => {
  if (event.pointerType === 'mouse') showTileTip(event);
});
viewport.addEventListener('pointerdown', showTileTip);
viewport.addEventListener('pointerleave', () => { tip.hidden = true; });


elements['setup-form'].addEventListener('submit', event => {
  event.preventDefault();
  startMatch(Number(new FormData(event.currentTarget).get('playerCount')));
});
document.getElementById('setup-back').addEventListener('click', () => setup.close());
setup.addEventListener('close', () => {
  if (!started && !mainMenu.open) mainMenu.showModal();
});

// ---- Main menu and its panels. Progress lives in this browser only (localStorage). ----
const mainMenu = document.getElementById('main-menu');
const panel = document.getElementById('menu-panel');
const panelAction = document.getElementById('menu-panel-action');
mainMenu.addEventListener('cancel', event => event.preventDefault());
mainMenu.addEventListener('keydown', event => {
  if (event.key === 'Escape') event.preventDefault();
});
const storeKey = 'f1-racing-monopoly-progress';
const blankProgress = () => ({
  matches: 0, wins: [0, 0, 0, 0], grandPrix: 0, wets: 0, maxLevel: 0, warps: 0, rainyGrandPrix: 0, best: [],
  openingWeather: 'forecast', sprintWins: 0, bestSprint: 0,
});
let progress = blankProgress();
try {
  const current = localStorage.getItem(storeKey);
  if (current) {
    progress = { ...progress, ...JSON.parse(current) };
  } else {
    const previous = JSON.parse(localStorage.getItem('f1-racing-monopoly-menu-progress') ?? 'null');
    if (previous && Array.isArray(previous.best)) {
      progress.matches = Math.max(0, Number(previous.finished) || 0);
      progress.warps = Math.max(0, Number(previous.warps) || 0);
      progress.best = previous.best.slice(0, 5).map(entry => ({ ...entry, players: '—', rounds: '—', date: '—' }));
    }
  }
} catch { /* private mode */ }
function saveProgress() {
  try { localStorage.setItem(storeKey, JSON.stringify(progress)); } catch { /* storage unavailable */ }
}
let recordedMatch = false;
function trackProgress(event) {
  if (event.type === 'reset') recordedMatch = false;
  if (event.type === 'grandPrix') {
    progress.grandPrix++;
    if (gameState.pendingGrandPrix?.weather === 'rain') progress.rainyGrandPrix++;
  }
  if (event.type === 'wets') progress.wets++;
  if (event.type === 'teleport') progress.warps++;
  if (event.type === 'coins' && event.reason === 'upgrade') {
    progress.maxLevel = Math.max(progress.maxLevel, gameState.players[event.playerId - 1].upgrades);
  }
  if (gameState.phase === 'finished' && started && !recordedMatch) {
    recordedMatch = true;
    progress.matches++;
    const winner = gameState.players.find(player => player.id === gameState.winnerId);
    if (winner) {
      progress.wins[winner.id - 1]++;
      if (gameState.mode === 'sprint') {
        progress.sprintWins++;
        progress.bestSprint = Math.max(progress.bestSprint, winner.coins);
      } else progress.best = [...progress.best, { coins: winner.coins, player: winner.id, rounds: gameState.round,
        players: gameState.players.length, date: new Date().toISOString().slice(0, 10) }]
        .toSorted((a, b) => b.coins - a.coins || a.rounds - b.rounds).slice(0, 5);
    }
  }
  if (event.type !== 'step' && event.type !== 'roll') saveProgress();
}
const tasks = () => [
  ['Finish your first race', progress.matches, 1],
  ['Finish a Sprint Cup', progress.sprintWins, 1],
  ['Hold 3 Grand Prix', progress.grandPrix, 3],
  ['Race a Grand Prix in the rain', progress.rainyGrandPrix, 1],
  ['Fit wet tyres 3 times', progress.wets, 3],
  ['Upgrade a bike to level 3', progress.maxLevel, 3],
  ['Take 5 warp shortcuts', progress.warps, 5],
];
const escape = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const panels = {
  garage: () => ['3D Garage', `<div id="bike-slot"></div>
    <p>Drag or use ← → to rotate · Preview any level</p>
    <div class="specs">${['Stock','Sport','Pro','Works'].map((spec,i) =>
      '<button data-level="'+i+'">'+spec+'</button>').join('')}</div>
    <p id="bike-stats"></p>
    <div class="specs">${colors.map((color,i) =>
      '<button style="border-color:'+color+'" data-team="'+i+'">P'+(i+1)+'</button>').join('')}</div>
    <p>Land on a Garage tile to take 100 coins (150 in heat) or spend 150 to level up.</p>`],
  upgrade: () => ['Upgrades &amp; Grand Prix', `<p>Every ${grandPrix.every} rounds the riders race a Grand Prix.</p>
    <table><tr><th>Score</th><td>bike level × 2 + race form</td></tr>
    <tr><th>Race form</th><td>Chance +1, Fate −1, Fine −1 (−3 to +3, resets after each Grand Prix)</td></tr>
    <tr><th>Wet tyres</th><td>+2 in a rainy Grand Prix</td></tr>
    <tr><th>Prizes</th><td>+200 / +100 / 0 / −50</td></tr></table>
    <p>Ties go to the rider with fewer coins.</p>`],
  career: () => ['Career', `<table><tr><th>Races finished</th><td>${progress.matches}</td></tr>
    ${progress.wins.map((wins, i) => `<tr><th>Player ${i + 1} wins</th><td>${wins}</td></tr>`).join('')}
    <tr><th>Sprint Cups finished</th><td>${progress.sprintWins}</td></tr>
    <tr><th>Best Sprint Cup balance</th><td>${progress.bestSprint || '—'}</td></tr>
    <tr><th>Grand Prix held</th><td>${progress.grandPrix}</td></tr>
    <tr><th>Highest bike level</th><td>${progress.maxLevel}</td></tr></table><p>Saved in this browser.</p>`],
  ranked: () => ['Ranked', progress.best.length ? `<p>Classic Tycoon · Top winning balances on this device.</p><table>
    <tr><th>#</th><th>Winner</th><th>Coins</th><th>Rounds</th><th>Date</th></tr>
    ${progress.best.map((run, i) => `<tr><td>${i + 1}</td><td>P${run.player} of ${run.players}</td><td>${run.coins}</td><td>${run.rounds}</td><td>${escape(run.date)}</td></tr>`).join('')}
    </table>` : '<p>Complete a Classic Tycoon race to set the first record.</p>'],
  tasks: () => ['Tasks', `<table>${tasks().map(([name, value, goal]) =>
    `<tr><td class="${value >= goal ? 'done' : ''}">${value >= goal ? '✔' : '○'} ${name}</td><td>${Math.min(value, goal)} / ${goal}</td></tr>`).join('')}</table>`],
  settings: () => ['Settings', `<label>Opening weather
    <select id="opening-weather">${['forecast', ...Object.keys(weatherTypes)].map(id =>
      `<option value="${id}"${progress.openingWeather === id ? ' selected' : ''}>${id === 'forecast' ? 'Sunny, rain forecast (default)' : weatherTypes[id].name}</option>`).join('')}
    </select></label><p>Weather still changes after every round.</p>
    <label>Sound volume <input id="sound-volume" type="range" min="0" max="100" value="${Math.round(audio.settings.volume * 100)}"></label>
    <label>Music volume <input id="music-volume" type="range" min="0" max="100" value="${Math.round(audio.settings.music * 100)}"></label>`],
};
const showroom = document.createElement('canvas');
showroom.id = 'showroom';
showroom.tabIndex = 0;
showroom.setAttribute('aria-label', '3D motorcycle. Drag or use arrow keys to rotate.');
let showBike, team = 0, level = 3;
function openGarage() {
  const slot = document.getElementById('bike-slot');
  slot.append(showroom);
  const stats = document.getElementById('bike-stats');
  function preview() {
    for (const button of panel.querySelectorAll('[data-team],[data-level]')) {
      button.setAttribute('aria-pressed', String(button.dataset.team !== undefined
        ? Number(button.dataset.team) === team : Number(button.dataset.level) === level));
    }
    stats.textContent = 'Player ' + (team + 1) + ' · LV' + level + ' · +' + level * 2 + ' Grand Prix points';
    try {
      showBike ??= createShowroom(showroom,colors);
      showBike(team,level);
    } catch (error) {
      console.error(error);
      const fallback = new Image();
      fallback.alt = 'Bike preview';
      fallback.style.width = '80%';
      fallback.src = './art/bikes/bike-level-' + Math.max(1,level) + '.png';
      slot.replaceChildren(fallback);
    }
  }
  for (const button of panel.querySelectorAll('[data-team],[data-level]')) button.onclick = () => {
    if (button.dataset.team !== undefined) team = Number(button.dataset.team);
    else level = Number(button.dataset.level);
    preview();
  };
  preview();
}
function openPanel(kind) {
  panel.dataset.kind = kind;
  const [title, body] = panels[kind]();
  document.getElementById('menu-panel-icon').src = './art/menu-' + kind + '.png';
  document.getElementById('menu-panel-title').innerHTML = title;
  document.getElementById('menu-panel-body').innerHTML = body;
  panelAction.hidden = kind !== 'garage' && kind !== 'upgrade';
  panelAction.textContent = 'Play Now';
  mainMenu.close();
  panel.showModal();
  if (kind === 'garage') openGarage();
  document.getElementById('opening-weather')?.addEventListener('change', event => {
    progress.openingWeather = event.target.value;
    saveProgress();
  });
  document.getElementById('sound-volume')?.addEventListener('input', event => audio.setVolume(event.target.value / 100));
  document.getElementById('music-volume')?.addEventListener('input', event => audio.setMusicVolume(event.target.value / 100));
}
panel.addEventListener('close', () => {
  if (!started && !setup.open) mainMenu.showModal();
});
let selectedMode = 'classic';
function openSetup(mode) {
  selectedMode = mode;
  const sprint = mode === 'sprint';
  document.getElementById('setup-title').textContent = sprint ? 'Sprint Cup' : 'Classic Tycoon';
  setup.querySelector('img').src = sprint ? './art/sprint-night.jpg' : './art/key-art.jpg';
  document.getElementById('mode-info').textContent = sprint
    ? 'Most coins after 6 rounds wins. Ties go to the better final Grand Prix finish. Boost one extra tile after rolling, once per rider in rounds 1–3 and again in rounds 4–6.'
    : 'Reach 2,000 coins or be the last rider standing. Upgrade your bike at the Garage for a Grand Prix every three rounds.';
  mainMenu.close();
  setup.showModal();
}
panelAction.addEventListener('click', () => {
  panel.close();
  openSetup('classic');
});
mainMenu.addEventListener('click', event => {
  const kind = event.target.closest('button')?.dataset.menu;
  if (!kind) return;
  if (kind === 'start' || kind === 'sprint') openSetup(kind === 'start' ? 'classic' : kind);
  else openPanel(kind);
});

function startMatch(count) {
  if (!scene || started) return;
  started = true;
  overview.setAttribute('aria-pressed', 'false');
  scene.setOverview(false);
  scene.setBoardVisible(true);
  if (setup.open) setup.close();
  game.reset(count, selectedMode);
  applyOpeningWeather();
  syncMusic();
  audio.setWeather(gameState.weather);
  roll.focus();
}
function applyOpeningWeather() {
  const opening = new URLSearchParams(location.search).get('weather') ?? progress.openingWeather;
  if (Object.hasOwn(weatherTypes, opening)) {
    gameState.weather = opening;
    render();
  }
}

let colors;
try {
  const graphics = await import('./scene.mjs');
  const tileImages = Object.fromEntries([...new Set(board.map(tile => tile.type))].map(type => {
    const image = new Image();
    image.src = './art/tile-' + type + '.png';
    return [type, image];
  }));
  await Promise.allSettled([document.fonts.load('700 24px Oswald'), document.fonts.load('400 24px "Lilita One"'),
    ...Object.values(tileImages).map(image => image.decode())]);
  colors = graphics.colors;
  scene = graphics.createScene(viewport, board, gameState, render, tileImages, positionCoinLabels);
  render();
  mainMenu.showModal();
} catch (error) {
  // On file:// the import map cannot resolve three.js and textures cannot be fetched, so the
  // inline notice already explains what to do; do not replace it with a misleading WebGL message.
  turn.textContent = location.protocol === 'file:'
    ? 'Start the local server'
    : 'The board could not load. Check WebGL and reload.';
  console.error(error);
}
