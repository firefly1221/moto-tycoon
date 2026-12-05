import * as THREE from './three/three.module.js';
import * as CANNON from './physics/cannon-es.js';
import { makeInfieldThrow } from './dice.mjs';
import { createCircuit, createVenueSurface } from './track.mjs';

let colliders;
let surface;
const seed = new Uint32Array(1);
const random = () => crypto.getRandomValues(seed)[0] / 2 ** 32;

self.onmessage = ({ data }) => {
  if (!data.launch) {
    colliders = data.colliders;
    const { diceSurfaceLevel } = createVenueSurface(THREE, createCircuit(THREE));
    surface = { ...data.surfaceData, level: diceSurfaceLevel };
    return;
  }
  try {
    const result = makeInfieldThrow(CANNON, data.launch, random, colliders, surface);
    self.postMessage({ id: data.id, result });
  } catch {
    self.postMessage({ id: data.id, result: null });
  }
};
