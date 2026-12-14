import {
  board, decks, garage, grandPrix, raceScore, tileAmounts, weatherAmount, weatherSteps, weatherTypes, wetTyreCost,
} from './rules.mjs';

export const sprintRounds = 2 * grandPrix.every;
export function createGameState(playerCount = 4, mode = 'classic') {
  if (!['classic', 'sprint'].includes(mode)) throw new RangeError('Unknown race mode');
  if (![2, 3, 4].includes(playerCount)) throw new RangeError('Expected 2, 3 or 4 players');
  return {
    mode,
    players: ['red', 'blue', 'yellow', 'green'].slice(0, playerCount).map((color, index) => ({
      id: index + 1, color, coins: 500, tileId: 0, eliminated: false, wets: false, upgrades: 0, form: 0, boost: mode === 'sprint',
    })),
    round: 1,
    // The opening forecast is fixed so every match meets its first rain shower early.
    weather: 'sunny',
    forecast: 'rain',
    currentPlayerIndex: 0,
    phase: 'awaitingRoll',
    lastRoll: null,
    pendingEvent: null,
    pendingGrandPrix: null,
    winnerId: null,
    steps: 0,
  };
}

export const gameState = createGameState();
const destinations = board.filter(tile => tile.type !== 'teleport');
const clampForm = value => Math.max(-grandPrix.formLimit, Math.min(grandPrix.formLimit, value));

export function canUpgrade(player) {
  return player.upgrades < garage.maxLevel && player.coins > garage.cost;
}

// Ranks the remaining bikes: higher score first, then the poorer team, then player order.
export function rankGrandPrix(players, weather = 'sunny') {
  const field = players.filter(player => !player.eliminated)
    .toSorted((a, b) => raceScore(b, weather) - raceScore(a, weather) || a.coins - b.coins || a.id - b.id);
  const prizes = grandPrix.prizes[field.length] ?? grandPrix.prizes[4];
  return field.map((player, index) => ({
    playerId: player.id, place: index + 1, score: raceScore(player, weather), prize: prizes[index] ?? 0,
    upgrades: player.upgrades, form: player.form, wets: weather === 'rain' && player.wets,
  }));
}

const weatherBag = Object.entries(weatherTypes).flatMap(([id, type]) => Array(type.weight).fill(id));

export function createGame({
  state = createGameState(), random = Math.random, onUpdate = () => {},
} = {}) {
  const player = () => state.players[state.currentPlayerIndex];
  const draw = length => Math.floor(random() * length);
  const update = (type, details = {}) => onUpdate({ type, playerId: player().id, ...details });

  const weatherFor = (source, amount) => weatherAmount(state.weather, source, amount, player().wets);

  function finish(winner) {
    state.winnerId = winner?.id ?? null;
    if (state.mode === 'sprint') state.round = Math.min(state.round, sprintRounds);
    state.phase = 'finished';
    state.steps = 0;
  }

  function changeCoins(amount, target = player(), reason) {
    target.coins = Math.max(0, target.coins + amount);
    target.eliminated = target.coins === 0;
    const remaining = state.players.filter(candidate => !candidate.eliminated);
    if (state.mode === 'classic' && target.coins >= 2000) finish(target);
    else if (remaining.length <= 1) finish(remaining[0]);
    update('coins', { amount, tileId: target.tileId, playerId: target.id, reason });
  }

  function changeForm(delta, target = player()) {
    target.form = clampForm(target.form + delta);
  }

  function changeWeather() {
    const previous = state.weather;
    state.weather = state.forecast;
    state.forecast = weatherBag[draw(weatherBag.length)];
    if (state.weather !== previous) for (const racer of state.players) racer.wets = false;
    update('weather', { weather: state.weather, previous, forecast: state.forecast });
  }

  function endTurn() {
    if (state.phase === 'finished') return;
    const before = state.currentPlayerIndex;
    let wrapped = false;
    do {
      state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
      if (state.currentPlayerIndex <= before) wrapped = true;
    } while (player().eliminated);
    if (wrapped) {
      state.round++;
      // The Grand Prix runs at the end of the round, in that round's weather, before the forecast arrives.
      if ((state.round - 1) % grandPrix.every === 0) {
        state.pendingGrandPrix = {
          round: state.round - 1, weather: state.weather, results: rankGrandPrix(state.players, state.weather),
        };
        state.phase = 'awaitingGrandPrix';
        update('grandPrix');
        return;
      }
      changeWeather();
    }
    state.phase = 'awaitingRoll';
    update('turn');
  }

  function settleGrandPrix() {
    const { results } = state.pendingGrandPrix;
    state.pendingGrandPrix = null;
    state.phase = 'resolving';
    for (const { playerId, prize } of results) {
      if (state.phase === 'finished') break;
      if (prize) changeCoins(prize, state.players[playerId - 1], 'grandPrix');
    }
    for (const racer of state.players) {
      racer.form = 0;
      racer.boost = state.mode === 'sprint';
    }
    // Everyone gets their final payout before comparing balances. Results already
    // have GP order, so a tied balance favours the higher finisher.
    if (state.mode === 'sprint' && state.round > sprintRounds && state.phase !== 'finished') {
      state.round = sprintRounds;
      const finalists = results.map(row => state.players[row.playerId - 1]).filter(p => !p.eliminated);
      finish(finalists.toSorted((a, b) => b.coins - a.coins)[0]);
      update('finish');
      return;
    }
    if (state.phase === 'finished') return;
    if (player().eliminated) {
      do {
        state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
      } while (player().eliminated);
    }
    changeWeather();
    state.phase = 'awaitingRoll';
    update('turn');
  }

  function chooseGarage(choice) {
    if (state.phase !== 'awaitingGarage' || !['cash', 'upgrade'].includes(choice)) return false;
    state.phase = 'resolving';
    if (choice === 'upgrade') {
      player().upgrades++;
      changeCoins(-garage.cost, player(), 'upgrade');
    } else {
      changeCoins(weatherFor('income', tileAmounts.income));
    }
    endTurn();
    return true;
  }

  function landOnTile() {
    const { type } = board[player().tileId];
    if (state.phase === 'teleporting' && type === 'start') changeCoins(weatherFor('start', tileAmounts.start));
    if (state.phase === 'finished') return;
    if (type in decks) {
      const [title, base] = decks[type][draw(decks[type].length)];
      const amount = weatherFor(type, base);
      state.pendingEvent = { title, amount, ...(amount !== base && { base, weather: state.weather }) };
      state.phase = 'awaitingEvent';
      update('event');
      return;
    }
    if (type === 'income' && canUpgrade(player())) {
      state.phase = 'awaitingGarage';
      update('garage');
      return;
    }
    if (type === 'fine') changeForm(-1);
    if (type === 'income' || type === 'fine') changeCoins(weatherFor(type, tileAmounts[type]));
    endTurn();
  }

  return {
    state,
    roll() {
      if (state.phase !== 'awaitingRoll') return false;
      state.lastRoll = draw(6) + 1;
      state.steps = weatherSteps(state.weather, state.lastRoll, player().wets);
      state.phase = 'rolling';
      update('roll');
      return true;
    },
    offerBoost() {
      if (state.phase !== 'rolling' || !player().boost) return false;
      state.phase = 'awaitingBoost';
      update('boostChoice');
      return true;
    },
    chooseLine(boost) {
      if (state.phase !== 'awaitingBoost' || typeof boost !== 'boolean') return false;
      if (boost) {
        player().boost = false;
        state.steps++;
      }
      state.phase = 'moving';
      update('line');
      return true;
    },
    step() {
      if (state.phase !== 'moving' && (state.phase !== 'rolling' || player().boost)) return false;
      state.phase = 'moving';
      player().tileId = (player().tileId + 1) % board.length;
      state.steps--;
      update('step', { tileId: player().tileId });
      if (player().tileId === 0) changeCoins(weatherFor('start', tileAmounts.start));
      if (state.phase !== 'finished' && state.steps === 0) state.phase = 'landing';
      return true;
    },
    settle({ deferTeleport = false } = {}) {
      if (state.phase !== 'landing') return false;
      const fromTileId = player().tileId;
      if (board[fromTileId].type === 'teleport' && state.weather !== 'fog') {
        player().tileId = destinations[draw(destinations.length)].id;
        state.phase = 'teleporting';
        update('teleport', { fromTileId, tileId: player().tileId });
        if (deferTeleport) return true;
      }
      landOnTile();
      return true;
    },
    finishTeleport() {
      if (state.phase !== 'teleporting') return false;
      landOnTile();
      return true;
    },
    // In the rain the active player may fit wet tyres before rolling; they last until the weather changes.
    canFitWets() {
      return state.phase === 'awaitingRoll' && state.weather === 'rain' && !player().wets &&
        player().coins > wetTyreCost;
    },
    fitWets() {
      if (!this.canFitWets()) return false;
      player().wets = true;
      changeCoins(-wetTyreCost);
      update('wets');
      return true;
    },
    chooseGarage,
    // Confirms the open dialog: an event card, the Grand Prix result, or the garage cash option.
    confirm() {
      if (state.phase === 'awaitingGarage') return chooseGarage('cash');
      if (state.phase === 'awaitingGrandPrix') {
        settleGrandPrix();
        return true;
      }
      if (state.phase !== 'awaitingEvent') return false;
      const { amount } = state.pendingEvent;
      state.pendingEvent = null;
      state.phase = 'resolving';
      changeForm(amount > 0 ? 1 : -1);
      changeCoins(amount);
      endTurn();
      return true;
    },
    reset(playerCount = state.players.length, mode = state.mode) {
      Object.assign(state, createGameState(playerCount, mode));
      update('reset');
    },
  };
}
