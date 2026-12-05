const stepSeconds = 1 / 120;
const maxSteps = 480;
export const diceSize = .57;
export const boardDiceScale = .72;
const infieldEdge = 3.56;
const standingClearance = diceSize * boardDiceScale / Math.SQRT2;
export const faceValues = [1, 6, 2, 5, 3, 4];
export const faceNormals = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
];

export function throwBesideTile(id, x, z) {
  const [nx, nz] = [[1, 0], [0, 1], [-1, 0], [0, -1]][Math.floor(id / 7)];
  const limit = infieldEdge - .53;
  const clamp = value => Math.max(-limit, Math.min(limit, value));
  return {
    x: clamp(x + nx * .96 - nz * .16),
    z: clamp(z + nz * .96 + nx * .16),
    directionX: nz * .25 + nx * .10,
    directionZ: -nx * .25 + nz * .10,
  };
}

export function makeThrow(CANNON, directionX, directionZ, random = Math.random, scatter = .55, tileBounds = [], terrain, drop = false) {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.81, 0) });
  world.solver.iterations = 16;
  world.defaultContactMaterial.friction = .52;
  world.defaultContactMaterial.restitution = .38;
  const ground = new CANNON.Body({
    mass: 0,
    shape: terrain ? new CANNON.Heightfield(terrain.heights, { elementSize: terrain.spacing }) : new CANNON.Plane(),
  });
  if (terrain) ground.position.set(terrain.x, terrain.y, terrain.z);
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  const half = diceSize / 2;
  const die = new CANNON.Body({
    mass: 1, shape: new CANNON.Box(new CANNON.Vec3(half, half, half)),
    linearDamping: .22, angularDamping: .22,
  });
  die.position.set(0, drop ? .57 : .83, 0);
  if (drop) {
    die.velocity.set(directionX * .35, .65, directionZ * .35);
    die.angularVelocity.set(5.5, 1.5, -3.5);
    die.quaternion.setFromEuler(.52, random() * Math.PI, -.26);
  } else {
    die.velocity.set(directionX * 1.5 + (random() - .5) * scatter, 2.15,
      directionZ * 1.5 + (random() - .5) * scatter);
    die.angularVelocity.set(6 + random() * 4, -3 + random() * 6, -7 + random() * 3);
    die.quaternion.setFromEuler(random(), random() * Math.PI, random());
  }
  world.addBody(ground);
  for (const { center, halfExtents } of tileBounds) {
    const tile = new CANNON.Body({
      mass: 0,
      position: new CANNON.Vec3(...center),
      shape: new CANNON.Box(new CANNON.Vec3(...halfExtents)),
    });
    world.addBody(tile);
  }
  world.addBody(die);

  const frames = [];
  let settled = 0;
  let atRest = false;
  for (let i = 0; i <= maxSteps; i++) {
    frames.push({ position: die.position.toArray(), rotation: die.quaternion.toArray() });
    if (i > 60 && die.velocity.lengthSquared() < .005 && die.angularVelocity.lengthSquared() < .015) {
      if (++settled >= 12) {
        const upright = faceNormals.some(([x, y, z]) =>
          die.quaternion.vmult(new CANNON.Vec3(x, y, z)).y > .9995);
        if (upright) {
          atRest = true;
          break;
        }
        // A nearly balanced edge must tip before a face can be read.
        die.angularVelocity.set(.28, 0, .34);
        settled = 0;
      }
    } else settled = 0;
    world.step(stepSeconds);
  }
  const upper = faceNormals.map(normal => die.quaternion.vmult(new CANNON.Vec3(...normal)).y);
  return { frames, upperFace: upper.indexOf(Math.max(...upper)), interval: stepSeconds * 1000, atRest };
}

export function makeInfieldThrow(CANNON, launch, random, colliders, surface) {
  const inside = (x, z) => Math.max(Math.abs(x), Math.abs(z)) < infieldEdge - standingClearance - .025;
  const distance = ([x, z]) => Math.hypot(x - launch.x, z - launch.z);
  const scale = boardDiceScale;
  const simulate = (x, z, drop) => {
    const y = surface.level(x, z);
    const bounds = colliders
      .filter(box => Math.hypot(box.center[0] - x, box.center[2] - z) < 3.5)
      .map(({ center, halfExtents }) => ({
        center: center.map((value, i) => (value - [x, y, z][i]) / scale),
        halfExtents: halfExtents.map(value => value / scale),
      }));
    const terrain = {
      heights: surface.heights,
      spacing: surface.spacing / scale,
      x: (surface.x - x) / scale, y: -y / scale, z: (surface.z - z) / scale,
    };
    const motion = makeThrow(CANNON, launch.directionX, launch.directionZ, random, .24, bounds, terrain, drop);
    const [dx, dy, dz] = motion.frames.at(-1).position;
    const endX = x + dx * scale;
    const endZ = z + dz * scale;
    const groundClearance = y + dy * scale - surface.level(endX, endZ);
    const onGround = Math.abs(groundClearance - diceSize * scale / 2) < .023;
    const stayedInside = motion.frames.every(({ position: [px, , pz] }) =>
      Math.max(Math.abs(x + px * scale), Math.abs(z + pz * scale)) < infieldEdge + .02);
    if (motion.atRest && inside(endX, endZ) && onGround && stayedInside) {
      return { motion, origin: [x, y, z] };
    }
  };

  for (let attempt = 0; attempt < 3; attempt++) {
    const result = simulate(launch.x, launch.z, false);
    if (result) return result;
  }
  // If a throw stops on raised scenery or a tile lip, use a clear apron
  // and show a shorter physical drop there instead of moving a settled die.
  const nearLaunch = surface.dropSpots.toSorted((a, b) => distance(a) - distance(b));
  for (const [x, z] of nearLaunch.slice(0, 4)) {
    const result = simulate(x, z, true);
    if (result) return result;
  }
  // A blocked solve must still show a complete toss in the nearest inspected apron.
  const [x, z] = nearLaunch[0] ?? [launch.x, launch.z];
  const frames = [];
  const steps = 108;
  for (let index = 0; index <= steps; index++) {
    const t = index / steps;
    const eased = t * (2 - t);
    const angle = Math.PI * 2 * eased;
    const contactHeight = diceSize / 2 * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
    const bounce = .30 * Math.sin(Math.PI * t) * (1 - t);
    frames.push({
      position: [0, contactHeight + bounce, -.13 * eased],
      rotation: [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)],
    });
  }
  return { motion: { frames, upperFace: faceValues.indexOf(2), interval: stepSeconds * 1000, atRest: true },
    origin: [x, surface.level(x, z) + .003, z] };
}
