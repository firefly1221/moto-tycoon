// Centerline interpreted from the official Laguna Seca facility map.
// Coordinates follow Start/Finish, Andretti, Turns 3–7, Corkscrew, and Turns 9–11.
// Height cues locate the climbs and descents. Grades are scaled for the board.
const mapPoints = [
  [438, 592, .08], [483, 615, .075], [527, 631, .08], [590, 633, .08],
  [631, 634, .085], [662, 627, .086], [687, 608, .09],
  [689, 581, .09], [666, 562, .086], [633, 565, .079],
  [602, 578, .071], [572, 584, .073], [546, 585, .082],
  [523, 580, .10], [510, 561, .13], [510, 539, .15],
  [521, 507, .18], [538, 468, .21], [557, 443, .235],
  [584, 433, .24], [633, 430, .255], [684, 430, .27],
  [720, 437, .275], [757, 452, .30], [790, 459, .33],
  [814, 445, .39], [827, 420, .44], [827, 394, .49],
  [819, 350, .55], [814, 304, .62], [809, 257, .67],
  [798, 220, .72], [777, 197, .74], [746, 187, .77],
  [691, 185, .80], [634, 185, .83], [574, 183, .87],
  [544, 177, .91], [521, 179, .89], [507, 192, .76],
  [495, 208, .58], [475, 213, .44], [446, 209, .36],
  [413, 208, .32], [391, 216, .28], [375, 233, .24],
  [371, 255, .21], [380, 292, .17], [391, 329, .14],
  [398, 356, .12], [388, 377, .10], [361, 395, .085],
  [325, 417, .073], [290, 433, .067], [274, 453, .066],
  [290, 482, .066], [334, 518, .07], [371, 543, .078], [407, 573, .08],
];
export function mapToCircuit(x, y) {
  return [(x - 553) * .0101, (y - 402) * .0114];
}
const route = mapPoints.map(([x, z, height]) => {
  const [worldX, worldZ] = mapToCircuit(x, z);
  return [worldX, .055 + (height - .055) * .34, worldZ];
});
export const roadHalfWidth = .225;
export const shoulderWidth = .0205;
export const carScale = .45;
const raceBikeHalfWidth = .065;
export const maxTrackGrade = .18;

export const venueZones = [
  { name: "Rider's Workshop", kind: 'paddock', map: [429, 442], size: [1.04, .60], color: '#aca38f' },
  { name: 'Pit & Hospitality', kind: 'pavilion', map: [446, 510], size: [.75, .39], color: '#d2924a' },
  { name: 'Grandstand', kind: 'grandstand', map: [305, 575], size: [.72, .40], color: '#ae9570' },
  { name: 'Lakebed', kind: 'lake', map: [625, 502], size: [1.12, .65], color: '#82b8b5' },
  { name: 'Parking', kind: 'parking', map: [624, 312], size: [1.36, 1.19], color: '#a39c8e' },
  { name: 'Fox Hill', kind: 'hill', map: [735, 256], size: [.69, .57], color: '#b4ac96' },
  { name: 'Corkscrew Camp', kind: 'camp', map: [312, 232], size: [.64, .60], color: '#a89894' },
];

// The white road and walkway lines from the facility map are separate from the racing surface.
export const groundPaths = [
  { kind: 'access', map: [[432, 1430], [465, 1115], [475, 963], [488, 904], [500, 847], [503, 797],
    [513, 747], [518, 694], [503, 650], [479, 628], [448, 622], [417, 628],
    [385, 643], [347, 641], [310, 626], [282, 598], [258, 560], [246, 515], [241, 466], [245, 420],
    [228, 405], [207, 391], [199, 373], [200, 338],
    [215, 305], [247, 279], [286, 276], [322, 286], [345, 276],
    [350, 250], [359, 211], [382, 192], [411, 187], [458, 190]] },
  { kind: 'service', map: [[501, 846], [563, 818], [621, 789], [683, 780],
    [731, 794], [775, 822], [830, 843], [892, 898], [939, 920],
    [995, 923], [1041, 950], [1077, 985], [1136, 1005]] },
  { kind: 'service', map: [[473, 716], [522, 734], [569, 746], [608, 730], [643, 692],
    [675, 660], [708, 659], [743, 685], [774, 701], [810, 691], [845, 663],
    [894, 653], [941, 679], [977, 715], [997, 768], [1009, 821],
    [1050, 864], [1113, 900], [1177, 941], [1206, 985]] },
  { kind: 'foot', map: [[200, 339], [181, 313], [166, 280], [145, 244],
    [111, 246], [76, 260], [39, 275], [-22, 274]] },
  { kind: 'service', map: [[345, 276], [341, 239], [335, 202], [338, 167], [348, 146]] },
  { kind: 'foot', map: [[245, 420], [272, 407], [292, 388], [317, 367], [349, 365], [369, 347], [373, 310]] },
  { kind: 'service', map: [[441, 428], [463, 391], [489, 373], [529, 362], [580, 365],
    [626, 376], [665, 385], [700, 379], [723, 361], [744, 327],
    [769, 300], [801, 283], [828, 278], [856, 289], [872, 313], [864, 353], [858, 392], [864, 430], [888, 466],
    [927, 490], [977, 500], [1020, 529], [1054, 581], [1070, 642],
    [1074, 706], [1101, 758], [1149, 810], [1193, 836], [1259, 848], [1321, 817]] },
  { kind: 'foot', map: [[245, 476], [275, 469], [304, 484], [345, 522], [383, 554],
    [426, 582], [466, 598], [501, 600], [525, 611]] },
  { kind: 'foot', map: [[381, 553], [371, 520], [381, 489], [403, 471], [441, 476],
    [464, 484], [487, 473], [513, 461], [545, 458]] },
  { kind: 'foot', map: [[526, 507], [556, 501], [571, 480], [601, 467], [636, 465], [674, 469], [701, 484], [708, 517], [690, 547], [670, 566], [652, 576]] },
  { kind: 'service', map: [[819, 455], [848, 484], [874, 508], [913, 517], [950, 528], [980, 553]] },
  { kind: 'foot', closed: true, map: [[830, 540], [861, 537], [897, 549], [920, 568], [925, 588], [908, 608], [871, 602], [839, 579]] },
  { kind: 'foot', map: [[462, 395], [462, 370], [477, 335], [496, 317], [541, 312], [568, 312]] },
  { kind: 'access', map: [[1259, 848], [1303, 826], [1333, 818], [1379, 816]] },
  { kind: 'highway', map: [[1599, -470], [1555, -200], [1513, 50], [1486, 232], [1446, 432], [1406, 644],
    [1365, 856], [1329, 1075], [1318, 1159], [1285, 1370], [1233, 1700]] },
];

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = (value, span) => ((value % span) + span) % span;
const angleDifference = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function createCircuit(THREE) {
  const curve = new THREE.CatmullRomCurve3(route.map(point => new THREE.Vector3(...point)),
    true, 'centripetal');
  curve.arcLengthDivisions = 1024;
  const length = curve.getLength();
  const count = 512;
  const spacing = length / count;
  const samples = Array.from({ length: count }, (_, i) => curve.getPointAt(i / count));
  const centers = samples.map((_, i) => {
    const center = new THREE.Vector3();
    let total = 0;
    for (let j = -12; j <= 12; j++) {
      const weight = Math.exp(-(j ** 2) / 42);
      center.addScaledVector(samples[wrap(i + j, count)], weight);
      total += weight;
    }
    return center.divideScalar(total);
  });
  function nearestIndex(x, z) {
    return centers.reduce((nearest, candidate, i) =>
      Math.hypot(candidate.x - x, candidate.z - z) <
      Math.hypot(centers[nearest].x - x, centers[nearest].z - z) ? i : nearest, 0);
  }
  const entry = nearestIndex(...mapToCircuit(514, 186));
  const exit = nearestIndex(...mapToCircuit(500, 205));
  const gradeLimits = centers.map((a, i) => {
    const b = centers[(i + 1) % count];
    const phase = Math.min(1, Math.abs(i - entry) / Math.max(1, exit - entry));
    // The Corkscrew transitions from 12% at Turn 8 to 18% at 8A.
    const grade = lerp(.12, maxTrackGrade, phase * phase * (3 - 2 * phase));
    return grade * Math.hypot(a.x - b.x, a.z - b.z);
  });
  // Propagate the caps in both directions around the closed loop.
  for (const direction of [1, -1]) {
    for (let i = 0; i < count * 2; i++) {
      const index = wrap(i * direction, count);
      const next = wrap(index + direction, count);
      const a = centers[index];
      const b = centers[next];
      const limit = gradeLimits[direction > 0 ? index : next];
      b.y = Math.min(b.y, a.y + limit);
    }
  }
  const frames = centers.map((point, i) => {
    const tangent = centers[wrap(i + 1, count)].clone()
      .sub(centers[wrap(i - 1, count)]).normalize();
    return { x: point.x, y: point.y, z: point.z,
      heading: Math.atan2(tangent.x, tangent.z), grade: tangent.y };
  });
  const at = index => frames[wrap(index, count)];
  frames.forEach((frame, i) => {
    frame.curvature = angleDifference(at(i - 3).heading, at(i + 3).heading) / (6 * spacing);
  });
  const envelope = roadHalfWidth + shoulderWidth;
  const bendLimit = frames.map((frame, i) => {
    const previous = at(i - 1);
    const next = at(i + 1);
    const distance = Math.hypot(frame.x - previous.x, frame.z - previous.z)
      + Math.hypot(next.x - frame.x, next.z - frame.z);
    const curvature = Math.abs(angleDifference(previous.heading, next.heading)) / distance;
    let width = Math.min(1, .79 / (envelope * Math.max(curvature, .01)));
    for (let j = 0; j < count; j++) {
      const indexDistance = Math.abs(i - j);
      if (Math.min(indexDistance, count - indexDistance) * spacing < .77) continue;
      const other = frames[j];
      const separation = Math.hypot(frame.x - other.x, frame.z - other.z);
      width = Math.min(width, separation * .44 / envelope);
    }
    return width;
  });
  frames.forEach((frame, i) => {
    let width = bendLimit[i];
    // Ease into narrow points so the verge does not kink at the width transition.
    for (let offset = -12; offset <= 12; offset++) {
      width = Math.min(width, bendLimit[wrap(i + offset, count)] + Math.abs(offset) * .02);
    }
    frame.widthScale = width;
  });
  const crest = frames.reduce((highest, frame, i) => frame.y > frames[highest].y ? i : highest, 0);
  // Release the suspension just before the highest point where the grade rounds off.
  const takeoff = (crest - 2) * spacing;

  function sample(distance) {
    const index = wrap(distance, length) / spacing;
    const base = Math.floor(index);
    const a = at(base);
    const b = at(base + 1);
    const t = index - base;
    return {
      x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t),
      heading: a.heading + angleDifference(a.heading, b.heading) * t,
      grade: lerp(a.grade, b.grade, t), curvature: lerp(a.curvature, b.curvature, t),
      widthScale: lerp(a.widthScale, b.widthScale, t),
    };
  }
  function naturalLandHeight(x, z) {
    const base = .015;
    if (Math.max(Math.abs(x), Math.abs(z)) > 4.15) return base;
    const influence = 1.03;
    let nearest;
    let closest = influence ** 2;
    let heights = 0;
    let total = 0;
    for (const frame of frames) {
      const distance = (x - frame.x) ** 2 + (z - frame.z) ** 2;
      if (distance >= influence ** 2) continue;
      const weight = (1 - distance / influence ** 2) ** 5;
      heights += frame.y * weight;
      total += weight;
      if (distance < closest) {
        nearest = frame;
        closest = distance;
      }
    }
    if (!nearest) return base;
    const distance = Math.sqrt(closest);
    const blend = (from, to) => {
      const t = clamp((distance - from) / (to - from), 0, 1);
      return t * t * (3 - 2 * t);
    };
    const surface = lerp(nearest.y, heights / total, blend(envelope, .55));
    const relief = Math.max(0, surface - base - .025);
    return base + relief * (1 - blend(envelope, influence));
  }
  const pads = venueZones.map(zone => {
    const [x, z] = mapToCircuit(...zone.map);
    return { x, z, size: zone.size, height: naturalLandHeight(x, z) };
  });
  function landHeight(x, z) {
    const natural = naturalLandHeight(x, z);
    for (const pad of pads) {
      const outside = Math.hypot(Math.max(0, Math.abs(x - pad.x) - pad.size[0] / 2),
        Math.max(0, Math.abs(z - pad.z) - pad.size[1] / 2));
      if (outside >= .032) continue;
      const t = outside / .032;
      return lerp(pad.height, natural, t * t * (3 - 2 * t));
    }
    return natural;
  }
  return { length, spacing, frames, takeoff, sample, landHeight };
}

export function roadEdge(frame, offset) {
  const lateral = offset * frame.widthScale;
  return [frame.x + Math.cos(frame.heading) * lateral, frame.z - Math.sin(frame.heading) * lateral];
}

export function createDrive(distance = 0) {
  return { distance, velocity: 1.9, height: null, lift: 0, airborne: false, slip: 0, pitch: 0, landing: 0 };
}

export function driveCar(circuit, drive, dt, multiplier = 1, lane = 0, speedLimit = Infinity) {
  const before = circuit.sample(drive.distance);
  const nextCurve = circuit.sample(drive.distance + .48).curvature;
  const corner = Math.max(Math.abs(before.curvature), Math.abs(nextCurve) * .83);
  const targetSpeed = clamp(3.55 / (1 + corner * .62), 1.22, 3.55)
    * multiplier * (1 - before.grade * .16);
  const acceleration = targetSpeed > drive.velocity ? 3.6 : 5.8;
  drive.velocity += clamp(targetSpeed - drive.velocity, -acceleration * dt, acceleration * dt);

  drive.velocity = Math.min(drive.velocity, speedLimit);
  const travel = drive.velocity * dt;
  const crossesCrest = wrap(circuit.takeoff - drive.distance, circuit.length) < travel;
  drive.distance = wrap(drive.distance + travel, circuit.length);
  const road = circuit.sample(drive.distance);
  if (drive.height === null) drive.height = before.y;

  if (!drive.airborne && crossesCrest && drive.velocity > 1.15) {
    drive.airborne = true;
    drive.lift = .16 + drive.velocity * .13;
  }
  drive.landing *= Math.exp(-dt * 13);
  if (drive.airborne) {
    drive.height += drive.lift * dt - 4.9 * dt * dt;
    drive.lift -= 9.8 * dt;
    if (drive.lift <= 0 && drive.height <= road.y) {
      drive.airborne = false;
      drive.landing = clamp(-drive.lift * .024, 0, .035);
    }
  }
  if (!drive.airborne) drive.height = road.y;
  else drive.height = Math.max(drive.height, road.y);

  const driftTarget = drive.airborne ? 0 : clamp(road.curvature * drive.velocity * .073, -.25, .25);
  drive.slip = lerp(drive.slip, driftTarget, 1 - Math.exp(-dt * 9));
  const pitchTarget = drive.airborne ? clamp(-drive.lift * .13, -.24, .24)
    : -Math.asin(clamp(road.grade, -.9, .9)) + drive.landing;
  drive.pitch = lerp(drive.pitch, pitchTarget, 1 - Math.exp(-dt * 12));
  const room = Math.max(0, (roadHalfWidth + shoulderWidth * .76) * road.widthScale - raceBikeHalfWidth);
  const lateral = clamp((lane - drive.slip * .12) * road.widthScale, -room, room);
  const leanProgress = clamp((Math.abs(drive.slip) - .025) / .22, 0, 1);
  const lean = -Math.sign(drive.slip) * Math.PI / 3 * leanProgress * leanProgress * (3 - 2 * leanProgress);
  return {
    x: road.x + Math.cos(road.heading) * lateral,
    y: drive.height + .008,
    z: road.z - Math.sin(road.heading) * lateral,
    yaw: road.heading + drive.slip * .43, pitch: drive.pitch,
    lean,
  };
}

const passingOffset = .113;

// Bias outside before and after a turn, and toward a slightly later apex.
export function racingLineOffset(circuit, distance) {
  const apex = Math.tanh(circuit.sample(distance - .13).curvature * 2.6) * .100;
  const entry = Math.tanh(circuit.sample(distance + .63).curvature * 2) * .047;
  const exit = Math.tanh(circuit.sample(distance - .72).curvature * 2) * .041;
  return clamp(apex - entry - exit, -.077, .077);
}

export function createRaceControl() {
  return { pass: undefined, cooldown: 0 };
}

export function raceGridDistance(circuit, rank) {
  return wrap(circuit.length * .33 - rank * .64, circuit.length);
}

function passingWindow(circuit, distance) {
  return [0, .40, .80, 1.20, 1.60].every(ahead => {
    const point = circuit.sample(distance + ahead);
    return Math.abs(point.curvature) < .66 && point.widthScale > .89;
  });
}
const carHalfWidth = raceBikeHalfWidth;
const carHalfLength = .317 * carScale;
const collisionDistance = 2 * Math.hypot(carHalfWidth, carHalfLength);

export function carFootprintsOverlap(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  if (dx * dx + dz * dz >= collisionDistance ** 2) return false;

  function separates(heading, otherHeading) {
    const sine = Math.sin(heading);
    const cosine = Math.cos(heading);
    const parallel = Math.abs(Math.cos(otherHeading - heading));
    const cross = Math.abs(Math.sin(otherHeading - heading));
    return Math.abs(dx * cosine - dz * sine) >= carHalfWidth * (1 + parallel) + carHalfLength * cross
      || Math.abs(dx * sine + dz * cosine) >= carHalfLength * (1 + parallel) + carHalfWidth * cross;
  }

  return !separates(a.yaw, b.yaw) && !separates(b.yaw, a.yaw);
}

export function createRaceDriver(circuit, distance) {
  const drive = createDrive(distance);
  const lane = racingLineOffset(circuit, distance);
  return {
    drive,
    lane,
    pose: driveCar(circuit, drive, 0, 1, lane),
    progress: distance,
    blockedFor: 0,
  };
}

export function updateRace(circuit, drivers, elapsed, ranking, control, pace = [], weatherPace = 1) {
  const events = [];
  const ranks = new Map(ranking.map((index, rank) => [index, rank]));
  const substeps = Math.max(1, Math.ceil(elapsed * 120));
  const dt = elapsed / substeps;

  for (let step = 0; step < substeps; step++) {
    const order = drivers.map((_, index) => index)
      .sort((a, b) => drivers[b].progress - drivers[a].progress);
    control.cooldown = Math.max(0, control.cooldown - dt);
    const pendingPass = control.pass;
    if (pendingPass && !pendingPass.reported &&
        ranks.get(pendingPass.attacker) >= ranks.get(pendingPass.defender)) {
      control.pass = undefined;
      control.cooldown = .85;
    }
    if (!control.pass && control.cooldown === 0) {
      for (let rank = 1; rank < order.length; rank++) {
        const attacker = order[rank];
        const defender = order[rank - 1];
        const behind = drivers[attacker];
        const ahead = drivers[defender];
        const gap = ahead.progress - behind.progress;
        if (ranks.get(attacker) >= ranks.get(defender) || gap > 1.1 || behind.drive.airborne
          || ahead.drive.airborne || !passingWindow(circuit, behind.drive.distance)) continue;
        const nextTurn = circuit.sample(behind.drive.distance + 2.1).curvature;
        control.pass = { attacker, defender, defenseSide: Math.sign(nextTurn) || 1, elapsed: 0, reported: false };
        break;
      }
    }
    const pass = control.pass;
    if (pass) pass.elapsed += dt;
    for (const [place, index] of order.entries()) {
      const driver = drivers[index];
      const attacking = pass?.attacker === index;
      const defending = pass?.defender === index;
      const current = driver.drive.distance;
      const opponent = attacking ? drivers[pass.defender] : defending ? drivers[pass.attacker] : undefined;
      const targetLane = opponent && !driver.drive.airborne
        ? (attacking ? -pass.defenseSide : pass.defenseSide) * passingOffset
        : racingLineOffset(circuit, current + driver.drive.velocity * .13);
      const nextLane = driver.lane + clamp(targetLane - driver.lane, -.47 * dt, .47 * dt);
      const leaderIndex = order[place - 1];
      const leader = drivers[leaderIndex];
      const gap = leader ? leader.progress - driver.progress : Infinity;
      const canPass = Boolean(leader && opponent === leader && Math.abs(driver.lane - leader.lane) >= .166);
      const catching = leader && ranks.get(index) < ranks.get(leaderIndex);
      const targetGap = catching ? .57 : .79;
      // Garage upgrades affect cruising pace, but must never overpower a standings correction.
      const cruise = clamp(pace[index] ?? 1, .96, 1.04);
      const speed = weatherPace * (attacking ? 1.31 : defending ? .87 : catching ? 1.18 : cruise);
      const speedCap = leader && gap < 3 && !canPass
        ? Math.max(0, leader.drive.velocity + (gap - targetGap) * 4) : Infinity;
      const safe = pose => drivers.every((other, i) => i === index || !carFootprintsOverlap(pose, other.pose));
      let trial = { ...driver.drive };
      let pose = driveCar(circuit, trial, dt, speed, nextLane, speedCap);
      let lane = nextLane;
      if (!safe(pose)) {
        trial = { ...driver.drive };
        lane = driver.lane;
        pose = driveCar(circuit, trial, dt, speed, lane, Math.min(speedCap, leader?.drive.velocity ?? 0));
        if (!safe(pose)) {
          trial = { ...driver.drive, velocity: 0 };
          pose = driver.pose;
        }
        driver.blockedFor += dt;
        if (driver.blockedFor >= .28 && driver.blockedFor - dt < .28) events.push({ index, kind: 'alert' });
        if (driver.blockedFor > .38 && trial.distance === current && !driver.drive.airborne) {
          // Back the trailing car off if a tight corner pinches both lanes.
          const yielding = drivers.some(other => {
            const ahead = other.progress - driver.progress;
            return ahead > 0 && ahead < .55 && other.drive.velocity < .4;
          });
          if (yielding) {
            const relief = { ...driver.drive, distance: wrap(current - .38 * dt, circuit.length),
              velocity: 0, height: null };
            const backedOff = driveCar(circuit, relief, 0, speed, lane);
            if (safe(backedOff)) {
              trial = relief;
              pose = backedOff;
            }
          }
        }
      } else {
        driver.blockedFor = 0;
      }
      if (trial.landing > .022 && driver.drive.airborne && !trial.airborne) events.push({ index, kind: 'alert' });
      driver.progress += wrap(trial.distance - current + circuit.length / 2, circuit.length) - circuit.length / 2;
      driver.drive = trial;
      driver.pose = pose;
      driver.lane = lane;
    }

    if (pass) {
      const advantage = drivers[pass.attacker].progress - drivers[pass.defender].progress;
      if (!pass.reported && advantage > .025) {
        pass.reported = true;
        events.push({ index: pass.attacker, other: pass.defender, kind: 'pass' },
          { index: pass.defender, other: pass.attacker, kind: 'passed' });
      }
      if (advantage >= .46 || (pass.elapsed > 5 && Math.abs(advantage) > .34)) {
        control.pass = undefined;
        const currentOrder = order.toSorted((a, b) => drivers[b].progress - drivers[a].progress);
        const pendingChanges = currentOrder.reduce((count, driver, index) =>
          count + currentOrder.slice(0, index).filter(ahead => ranks.get(ahead) > ranks.get(driver)).length, 0);
        control.cooldown = pass.reported ? (pendingChanges >= 2 ? 3.4 : 6.8) : 2.8;
      }
    }
  }
  return events;
}

export function createVenueSurface(THREE, circuit) {
  const { frames } = circuit;
  function groundLevel(x, z) {
    const outskirts = THREE.MathUtils.smoothstep(Math.max(Math.abs(x), Math.abs(z)), 4.9, 10);
    return circuit.landHeight(x, z) + outskirts * (.16 * Math.sin(x * .67 + z * .31) + .13 * Math.cos(z * .74));
  }
  function diceSurfaceLevel(x, z) {
    const ground = groundLevel(x, z);
    let closest = Infinity;
    let segment = 0;
    let fraction = 0;
    for (let i = 0; i < frames.length; i++) {
      const a = frames[i];
      const b = frames[(i + 1) % frames.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
      const squaredDistance = (x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2;
      if (squaredDistance >= closest) continue;
      closest = squaredDistance;
      segment = i;
      fraction = t;
    }
    const a = frames[segment];
    const b = frames[(segment + 1) % frames.length];
    const width = THREE.MathUtils.lerp(a.widthScale, b.widthScale, fraction);
    const road = roadHalfWidth * width;
    const edge = (roadHalfWidth + shoulderWidth) * width;
    const rise = 1 - THREE.MathUtils.smoothstep(Math.sqrt(closest), road, edge);
    const roadY = THREE.MathUtils.lerp(a.y, b.y, fraction);
    return Math.max(ground, THREE.MathUtils.lerp(ground, roadY, rise)) + .006;
  }

  return { groundLevel, diceSurfaceLevel };
}
