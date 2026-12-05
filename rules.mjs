export const board = Object.freeze([
  'start', 'empty', 'income', 'chance', 'empty', 'fine', 'fate',
  'empty', 'teleport', 'income', 'empty', 'fate', 'empty', 'income',
  'chance', 'empty', 'fine', 'chance', 'income', 'fate', 'empty',
  'fine', 'income', 'chance', 'teleport', 'empty', 'income', 'fate',
].map((type, id) => Object.freeze({ id, type })));

export const corners = Object.freeze([0, 7, 14, 21]);
export const tileAmounts = Object.freeze({ start: 200, income: 100, fine: -50 });

export const decks = {
  chance: [
    ['Sponsor Deal Signed', 150], ['Track Record Broken', 100],
    ['Crew Bonus', 200], ['Free Pit Stop', 50],
    ['Fan Crowdfunding', 80], ['Tyre Supplier Reward', 120],
    ['Broadcast Revenue Share', 100], ['Unexpected Windfall', 250],
  ],
  fate: [
    ['Engine Repair', -100], ['Time Penalty', -50],
    ['Collision Compensation', -150], ['Pit Stop Error', -80],
    ['Excessive Tyre Wear', -60], ['Rider Fine', -120],
    ['Sponsor Breach', -200], ['Fuel Limit Violation', -70],
  ],
};

const markerOffsets = {
  1: [[0, 0]],
  2: [[-.27, 0], [.27, 0]],
  3: [[0, -.32], [-.277, .16], [.277, .16]],
  4: [[-.27, -.27], [.27, -.27], [-.27, .27], [.27, .27]],
};

export function rankPlayers(players) {
  return players.toSorted((a, b) => b.coins - a.coins || a.id - b.id);
}

export function getMarkerOffsets(players) {
  const occupants = Map.groupBy(players.filter(player => !player.eliminated), player => player.tileId);
  const offsets = new Map();
  for (const group of occupants.values()) {
    group.forEach((player, index) => offsets.set(player.id, markerOffsets[group.length][index]));
  }
  return offsets;
}

export const tileInfo = {
  start: { name: 'Start', story: 'Cross the start line to collect a lap bonus.',
    effect: 'Passing or landing here awards ' + tileAmounts.start + ' coins once (300 in Fog).' },
  empty: { name: 'Free', story: 'Clear track ahead.',
    effect: 'Landing here leaves your balance unchanged.' },
  income: { name: 'Garage', story: 'You collect a race payout and visit the garage.',
    effect: 'Landing here lets you take ' + tileAmounts.income + ' coins (150 in a Heatwave) or pay 150 to upgrade your bike, up to level 3. Faster bikes place higher in the Grand Prix.' },
  fine: { name: 'Fine', story: 'Race officials issue a penalty.',
    effect: 'Landing here costs ' + Math.abs(tileAmounts.fine) + ' coins (75 in Rain without wet tyres) and lowers your race form.' },
  chance: { name: 'Chance', story: 'You get an opportunity, such as a sponsor deal.',
    effect: 'Landing here draws a random Chance card. Confirm it to collect the amount shown. It also raises your race form.' },
  fate: { name: 'Fate', story: 'You face a setback, such as an engine repair.',
    effect: 'Landing here draws a random Fate card. Confirm it to pay the amount shown. It also lowers your race form.' },
  teleport: { name: 'Warp', story: 'Your piece takes an unexpected shortcut.',
    effect: 'Landing here sends your piece to a random non-Warp tile and applies that tile’s effect. Closed in Fog.' },
};

// Weather changes after every full round. The next round's weather is always forecast,
// so players can plan around it (for example by fitting wet tyres before the rain).
export const weatherTypes = Object.freeze({
  sunny: Object.freeze({ name: 'Sunny', icon: '☀', weight: 40, raceSpeed: 1,
    summary: 'Good riding conditions.' }),
  rain: Object.freeze({ name: 'Rain', icon: '🌧', weight: 30, raceSpeed: .82,
    summary: 'Moves −1 (min 1). Fines and Fate cards cost 50% more. Wet tyres (50 coins) cancel this.' }),
  heat: Object.freeze({ name: 'Heatwave', icon: '🔥', weight: 15, raceSpeed: 1.06,
    summary: 'Fans pack the stands: Income pays 150. Tyres overheat: Fate cards cost 50 more.' }),
  fog: Object.freeze({ name: 'Fog', icon: '🌫', weight: 15, raceSpeed: .9,
    summary: 'Warp tiles are closed. Crossing Start pays 300 for braving the gloom.' }),
});
export const wetTyreCost = 50;

const roundTo5 = value => Math.round(value / 5) * 5;
// Applies the weather to a coin change from a tile or card. `wets` cancels rain effects.
export function weatherAmount(weather, source, amount, wets = false) {
  if (weather === 'rain' && !wets && amount < 0 && (source === 'fine' || source === 'fate')) {
    return roundTo5(amount * 1.5);
  }
  if (weather === 'heat' && source === 'income') return 150;
  if (weather === 'heat' && source === 'fate') return amount - 50;
  if (weather === 'fog' && source === 'start') return 300;
  return amount;
}
export function weatherSteps(weather, roll, wets = false) {
  return weather === 'rain' && !wets ? Math.max(1, roll - 1) : roll;
}

// Garage: landing on an Income tile lets the player bank the payout or invest in the bike.
export const garage = Object.freeze({ cost: 150, maxLevel: 3 });
// Grand Prix: every third round the central race is scored by bike level, recent form and tyres.
export const grandPrix = Object.freeze({
  every: 3,
  prizes: Object.freeze({ 2: [200, 0], 3: [200, 100, 0], 4: [200, 100, 0, -50] }),
  formLimit: 3,
  wetTyreBonus: 2,
});
export function raceScore(player, weather = 'sunny') {
  return player.upgrades * 2 + player.form + (weather === 'rain' && player.wets ? grandPrix.wetTyreBonus : 0);
}
