import { buildSuperbike, setBikeLevel } from './superbike.mjs';
import * as THREE from './three/three.module.js';
import { HDRLoader } from './three/HDRLoader.js';
import { createPostEffects } from './post-effects.mjs';
import { getMarkerOffsets, rankPlayers, weatherTypes } from './rules.mjs';
import * as CANNON from './physics/cannon-es.js';
import { boardDiceScale, diceSize, faceNormals, faceValues, makeInfieldThrow, throwBesideTile } from './dice.mjs';
import { createCircuit, createRaceDriver, createRaceControl, raceGridDistance, updateRace, roadHalfWidth, shoulderWidth, carScale, roadEdge, mapToCircuit, venueZones, groundPaths, createVenueSurface } from './track.mjs';

export const colors = ['#ff4a5c', '#3fa2ff', '#ffc93c', '#3dd68c'];
// Label, tile body colour and a lighter face colour, in the saturated candy palette of the art spec.
const tileStyle = {
  start: ['START', '#ffb22e', '#ffc54a'], empty: ['FREE', '#8f9bb8', '#b8c2dc'],
  income: ['GARAGE', '#2fb35f', '#5fd68a'], fine: ['−50', '#ff4f4f', '#ff8078'],
  chance: ['CHANCE', '#2f8ef0', '#62aeff'], fate: ['FATE', '#8a4ff0', '#ab85ff'],
  teleport: ['WARP', '#18b6b0', '#3fd3cb'],
};
const tileIcons = {
  start: 'M4 3v19 M4 4h15l-4 4 4 4H4 M9 4v8 M4 8h11',
  empty: 'M7 3 4 21 M17 3l3 18 M12 4v3m0 3v3m0 3v3',
  income: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M8 12h8m-4-4v8',
  fine: 'M12 3 22 20H2L12 3 M12 9v5m0 3v.25',
  chance: 'M5 8h14v13H5z M4 8h16V5H4z M12 5v16 M12 5c-2-5-7-4-5-1 1 1 3 1 5 1zm0 0c2-5 7-4 5-1-1 1-3 1-5 1z',
  fate: 'M15 2 5 14h6l-2 8 10-12h-6l2-8z',
  teleport: 'M4 11a8 8 0 0 1 15-4 M19 3v5h-5 M20 13A8 8 0 0 1 5 17 M5 21v-5h5 M10 12h4',
};

const boardTileCenterEdge = 4.13;

function position(id) {
  const along = (id % 7) * 1.18;
  const edge = boardTileCenterEdge;
  return [[-edge, edge - along], [-edge + along, -edge],
    [edge, -edge + along], [edge - along, edge]][Math.floor(id / 7)];
}

function createTyreSmoke(scene) {
  const capacity = 36;
  const offsets = new Float32Array(capacity * 3);
  const sizes = new Float32Array(capacity);
  const opacities = new Float32Array(capacity);
  const particles = Array.from({ length: capacity }, () => ({ age: Infinity, strength: 0 }));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(offsets, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('puffSize', new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('opacity', new THREE.BufferAttribute(opacities, 1).setUsage(THREE.DynamicDrawUsage));
  const viewHeight = { value: 1 };
  const material = new THREE.ShaderMaterial({
    uniforms: { viewHeight },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float viewHeight;
      attribute float puffSize;
      attribute float opacity;
      varying float vOpacity;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp(puffSize * viewHeight * projectionMatrix[1][1] / max(1.0, -2.0 * view.z), 2.0, 34.0);
        vOpacity = opacity;
      }
    `,
    fragmentShader: `
      varying float vOpacity;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float soft = 1.0 - smoothstep(0.05, 1.0, dot(p, p));
        gl_FragColor = vec4(vec3(0.72, 0.73, 0.76), soft * vOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const cloud = new THREE.Points(geometry, material);
  cloud.name = 'Batched tyre smoke';
  cloud.frustumCulled = false;
  cloud.visible = false;
  scene.add(cloud);
  let cursor = 0;
  return {
    resize(height) { viewHeight.value = height; },
    clear() {
      for (const particle of particles) particle.age = Infinity;
      cloud.visible = false;
    },
    emit(pose, strength, side) {
      const index = cursor++ % capacity;
      const sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw);
      const offset = index * 3;
      offsets[offset] = pose.x - sin * .094 + cos * .063 * side;
      offsets[offset + 1] = pose.y + .045;
      offsets[offset + 2] = pose.z - cos * .094 - sin * .063 * side;
      particles[index].age = 0;
      particles[index].strength = strength;
    },
    update(dt) {
      let visible = false;
      for (const [index, particle] of particles.entries()) {
        particle.age += dt;
        const t = Math.min(1, particle.age / .65);
        opacities[index] = particle.strength * (1 - t) ** 2;
        if (t === 1) continue;
        visible = true;
        offsets[index * 3 + 1] += dt * .078;
        sizes[index] = .085 + t * .16;
      }
      if (visible || cloud.visible) {
        for (const attribute of Object.values(geometry.attributes)) attribute.needsUpdate = true;
      }
      cloud.visible = visible;
    },
  };
}

const boxMaterials = new Map();

function box(parent, width, height, depth, color, x, y, z) {
  if (!boxMaterials.has(color)) boxMaterials.set(color, new THREE.MeshStandardMaterial({ color, roughness: .8 }));
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), boxMaterials.get(color));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function batchMeshes(parent, roots) {
  parent.updateWorldMatrix(true, true);
  const inverse = parent.matrixWorld.clone().invert();
  const groups = new Map();
  for (const root of roots) root.traverse(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh || Array.isArray(mesh.material) ||
      !mesh.geometry?.attributes.normal) return;
    const key = [mesh.material.id, mesh.castShadow, mesh.receiveShadow, mesh.layers.mask].join(':');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(mesh);
  });
  const matrix = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  const vector = new THREE.Vector3();
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const points = [], normals = [], uv = [], indices = [];
    const colors = meshes[0].material.vertexColors ? [] : null;
    let offset = 0;
    for (const mesh of meshes) {
      const { attributes, index } = mesh.geometry;
      matrix.multiplyMatrices(inverse, mesh.matrixWorld);
      normalMatrix.getNormalMatrix(matrix);
      for (let i = 0; i < attributes.position.count; i++) {
        vector.fromBufferAttribute(attributes.position, i).applyMatrix4(matrix);
        points.push(vector.x, vector.y, vector.z);
        vector.fromBufferAttribute(attributes.normal, i).applyNormalMatrix(normalMatrix);
        normals.push(vector.x, vector.y, vector.z);
        uv.push(attributes.uv?.getX(i) ?? 0, attributes.uv?.getY(i) ?? 0);
        if (colors) {
          const color = attributes.color;
          colors.push(color?.getX(i) ?? 1, color?.getY(i) ?? 1, color?.getZ(i) ?? 1);
        }
      }
      for (let i = 0; i < (index?.count ?? attributes.position.count); i++) {
        indices.push(offset + (index ? index.getX(i) : i));
      }
      offset += attributes.position.count;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (colors) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    const source = meshes[0];
    const batch = new THREE.Mesh(geometry, source.material);
    batch.castShadow = source.castShadow;
    batch.receiveShadow = source.receiveShadow;
    batch.layers.mask = source.layers.mask;
    parent.add(batch);
    for (const mesh of meshes.reverse()) mesh.removeFromParent();
  }
}

// Bake a set of instanced boxes into one static vertex-coloured mesh.
function mergeInstancedByColor(parent, instancedMeshes) {
  if (instancedMeshes.length < 2) return;
  const positions = [], normals = [], uvs = [], colors = [], indices = [];
  const matrix = new THREE.Matrix4();
  const instance = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  const vector = new THREE.Vector3();
  let offset = 0;
  let castShadow = false;
  let receiveShadow = false;
  let metalness = 0;
  let roughness = .8;
  for (const mesh of instancedMeshes) {
    const { attributes, index } = mesh.geometry;
    const color = mesh.material.color;
    metalness = mesh.material.metalness;
    roughness = mesh.material.roughness;
    castShadow = castShadow || mesh.castShadow;
    receiveShadow = receiveShadow || mesh.receiveShadow;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, instance);
      matrix.multiplyMatrices(mesh.matrixWorld, instance);
      normalMatrix.getNormalMatrix(matrix);
      for (let v = 0; v < attributes.position.count; v++) {
        vector.fromBufferAttribute(attributes.position, v).applyMatrix4(matrix);
        positions.push(vector.x, vector.y, vector.z);
        vector.fromBufferAttribute(attributes.normal, v).applyNormalMatrix(normalMatrix);
        normals.push(vector.x, vector.y, vector.z);
        uvs.push(attributes.uv?.getX(v) ?? 0, attributes.uv?.getY(v) ?? 0);
        colors.push(color.r, color.g, color.b);
      }
      const count = index?.count ?? attributes.position.count;
      for (let k = 0; k < count; k++) indices.push(offset + (index ? index.getX(k) : k));
      offset += attributes.position.count;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, metalness, roughness,
  });
  const batch = new THREE.Mesh(geometry, material);
  batch.name = 'Spectator stands';
  batch.castShadow = castShadow;
  batch.receiveShadow = receiveShadow;
  parent.add(batch);
  for (const mesh of instancedMeshes) mesh.removeFromParent();
}

// Merge static meshes that share the same shading signature into one vertex-coloured mesh.
// Colours are baked per vertex, so the look stays the same while the draw-call count drops.
// Materials the scene animates at runtime keep their own instance and are merged by identity
// instead, so lamp lenses, wet asphalt and lake water still follow the weather and daylight.
function mergeBySignature(parent, roots) {
  parent.updateWorldMatrix(true, true);
  const inverse = parent.matrixWorld.clone().invert();
  const groups = new Map();
  for (const root of roots) {
    root.traverse(mesh => {
      if (!mesh.isMesh || mesh.isInstancedMesh || Array.isArray(mesh.material)) return;
      const material = mesh.material;
      if (!material || material.type !== 'MeshStandardMaterial') return;
      if (material.map || material.vertexColors || material.transparent || material.alphaTest > 0) return;
      if (material.envMap) return;
      if (Object.prototype.hasOwnProperty.call(material, 'onBeforeCompile')) return;
      if (!mesh.geometry?.attributes?.position || !mesh.geometry?.attributes?.normal) return;
      const live = material.userData?.live === true || material.emissive.getHex() !== 0;
      const key = live
        ? 'live:' + material.id + ':' + mesh.castShadow + ':' + mesh.receiveShadow
        // Bucket the surface response so parts that only differ slightly still share one batch.
        : [Math.round(material.metalness * 4) / 4, Math.round(material.roughness * 4) / 4,
          material.emissive.getHexString(), material.emissiveIntensity, material.side,
          material.flatShading, mesh.castShadow, mesh.receiveShadow].join(':');
      if (!groups.has(key)) groups.set(key, { meshes: [], live });
      groups.get(key).meshes.push(mesh);
    });
  }
  const matrix = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  const vector = new THREE.Vector3();
  for (const group of groups.values()) {
    const meshes = group.meshes;
    if (meshes.length < 2) continue;
    const positions = [], normals = [], uvs = [], colors = [], indices = [];
    let offset = 0;
    const source = meshes[0];
    for (const mesh of meshes) {
      const color = mesh.material.color;
      const { attributes, index } = mesh.geometry;
      matrix.multiplyMatrices(inverse, mesh.matrixWorld);
      normalMatrix.getNormalMatrix(matrix);
      for (let i = 0; i < attributes.position.count; i++) {
        vector.fromBufferAttribute(attributes.position, i).applyMatrix4(matrix);
        positions.push(vector.x, vector.y, vector.z);
        vector.fromBufferAttribute(attributes.normal, i).applyNormalMatrix(normalMatrix);
        normals.push(vector.x, vector.y, vector.z);
        uvs.push(attributes.uv?.getX(i) ?? 0, attributes.uv?.getY(i) ?? 0);
        colors.push(color.r, color.g, color.b);
      }
      const count = index?.count ?? attributes.position.count;
      for (let i = 0; i < count; i++) indices.push(offset + (index ? index.getX(i) : i));
      offset += attributes.position.count;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    if (!group.live) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    const material = group.live ? source.material : new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true,
      metalness: source.material.metalness, roughness: source.material.roughness,
      emissive: source.material.emissive, emissiveIntensity: source.material.emissiveIntensity,
      side: source.material.side, flatShading: source.material.flatShading,
    });
    const batch = new THREE.Mesh(geometry, material);
    batch.name = 'Merged batch';
    batch.castShadow = source.castShadow;
    batch.receiveShadow = source.receiveShadow;
    parent.add(batch);
    for (const mesh of meshes) mesh.removeFromParent();
  }
}

function batchStaticShadows(scene, performanceProbe) {
  const positions = [], indices = [];
  const matrix = new THREE.Matrix4();
  const instance = new THREE.Matrix4();
  const vertex = new THREE.Vector3();
  scene.updateMatrixWorld(true);
  scene.traverse(mesh => {
    if (!mesh.isMesh || !mesh.castShadow || !mesh.visible) return;
    const { attributes, index } = mesh.geometry;
    const count = mesh.isInstancedMesh ? mesh.count : 1;
    for (let i = 0; i < count; i++) {
      matrix.copy(mesh.matrixWorld);
      if (mesh.isInstancedMesh) {
        mesh.getMatrixAt(i, instance);
        matrix.multiply(instance);
      }
      const offset = positions.length / 3;
      for (let j = 0; j < attributes.position.count; j++) {
        vertex.fromBufferAttribute(attributes.position, j).applyMatrix4(matrix);
        positions.push(vertex.x, vertex.y, vertex.z);
      }
      for (let j = 0; j < (index?.count ?? attributes.position.count); j++) {
        indices.push(offset + (index ? index.getX(j) : j));
      }
    }
    mesh.castShadow = false;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  // Keep the mesh available to the shadow pass without issuing a color draw.
  geometry.setDrawRange(0, 0);
  const proxy = new THREE.Mesh(geometry, material);
  proxy.castShadow = true;
  proxy.renderOrder = -1e6;
  proxy.onBeforeRender = renderer => performanceProbe?.recordShadowCalls(renderer.info.render.calls);
  proxy.onBeforeShadow = () => geometry.setDrawRange(0, indices.length);
  proxy.onAfterShadow = () => geometry.setDrawRange(0, 0);
  scene.add(proxy);
}

function label(type, number, tileImages) {
  const [text] = tileStyle[type];
  const color = tileStyle[type][1];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const image = tileImages[type];
  const paint = () => {
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.fillStyle='#201735';ctx.fillRect(0,0,128,128);
    const enamel=ctx.createLinearGradient(0,0,0,126);
    enamel.addColorStop(0,tileStyle[type][2]); enamel.addColorStop(.73,color); enamel.addColorStop(1,'#21173f');
    ctx.beginPath(); ctx.roundRect(3,3,122,122,12); ctx.fillStyle=enamel;ctx.fill();
    ctx.lineWidth=2.5;ctx.strokeStyle='#ffffff99';ctx.stroke();
    ctx.beginPath();ctx.roundRect(6,76,116,46,9);ctx.fillStyle='#fff6df';ctx.fill();
    for(let j=0;j<4;j++) {
      const a=9+j*10;
      ctx.beginPath();ctx.moveTo(a,9);ctx.lineTo(a+6,9);ctx.lineTo(a+2,16);ctx.lineTo(a-4,16);
      ctx.fillStyle='#ffffffaa';ctx.fill();
    }
    ctx.save();
    ctx.beginPath();ctx.roundRect(91,7,30,23,6);ctx.fillStyle='#241b41';ctx.fill();
    ctx.fillStyle='white';ctx.textAlign='center';ctx.font='16px "Lilita One",sans-serif';
    ctx.fillText(String(number).padStart(2,'0'),106,24);
    ctx.restore();
    if (image?.naturalWidth) {
      ctx.drawImage(image, 26, 2, 76, 76);
    } else {
      ctx.save();
      ctx.translate(49, 17);
      ctx.scale(1.25, 1.25);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const icon = new Path2D(tileIcons[type]);
      // Chunky cartoon icon: a thick ink outline under a white stroke.
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#1b1530';
      ctx.stroke(icon);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke(icon);
      ctx.restore();
    }
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    const outlined = (words, size, y, fill) => {
      ctx.font = size + 'px "Lilita One", Oswald, Arial, sans-serif';
      ctx.lineWidth = size / 4.5;
      ctx.strokeStyle = '#1b1530';
      ctx.strokeText(words, 64, y, 115);
      ctx.fillStyle = fill;
      ctx.fillText(words, 64, y, 115);
    };
    outlined(text, 24, 105, '#fffdf1');
  };
  paint();
  return canvas;
}

function createDieModel() {
  const pipsByValue = [
    [[0, 0]], [[-1, -1], [1, 1]], [[-1, -1], [0, 0], [1, 1]],
    [[-1, -1], [-1, 1], [1, -1], [1, 1]],
    [[-1, -1], [-1, 1], [0, 0], [1, -1], [1, 1]],
    [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]],
  ];
  const half = diceSize / 2;
  const bevel = .054;
  const core = half - bevel;
  const panel = half * .75;
  const ringSegments = 24;
  const ivory = new THREE.Color('#f6f0de');
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: ivory, roughness: .39 });
  const pipMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .57, shadowSide: THREE.DoubleSide });

  // Keep the solid box's rounded border and replace each flat center with a perforated panel.
  const body = new THREE.BoxGeometry(diceSize, diceSize, diceSize, 24, 24, 24);
  const { position, normal } = body.attributes;
  const indices = [];
  function insidePanel(vertex) {
    const coordinates = [position.getX(vertex), position.getY(vertex), position.getZ(vertex)];
    return coordinates.filter(level => Math.abs(level) <= panel + .00001).length === 2;
  }
  for (let i = 0; i < body.index.count; i += 3) {
    const a = body.index.getX(i);
    const b = body.index.getX(i + 1);
    const c = body.index.getX(i + 2);
    if (!insidePanel(a) || !insidePanel(b) || !insidePanel(c)) indices.push(a, b, c);
  }
  body.clearGroups();
  body.setIndex(indices);
  const point = new THREE.Vector3();
  const inside = new THREE.Vector3();
  const direction = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    inside.copy(point).clampScalar(-core, core);
    direction.subVectors(point, inside).normalize();
    point.copy(inside).addScaledVector(direction, bevel);
    position.setXYZ(i, point.x, point.y, point.z);
    normal.setXYZ(i, direction.x, direction.y, direction.z);
  }

  const die = new THREE.Mesh(body, bodyMaterial);
  die.name = 'Board Die';
  die.scale.setScalar(boardDiceScale);
  die.receiveShadow = true;
  const shadowGeometry = new THREE.BoxGeometry(core * 2, core * 2, core * 2);
  const shadow = new THREE.Mesh(shadowGeometry,
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  shadowGeometry.setDrawRange(0, 0);
  shadow.castShadow = true;
  shadow.onBeforeShadow = () => shadowGeometry.setDrawRange(0, shadowGeometry.index.count);
  shadow.onAfterShadow = () => shadowGeometry.setDrawRange(0, 0);
  die.add(shadow);
  const forward = new THREE.Vector3(0, 0, 1);
  faceValues.forEach((value, faceIndex) => {
    const faceNormal = new THREE.Vector3(...faceNormals[faceIndex]);
    const face = new THREE.Group();
    face.name = 'Die face ' + value;
    face.quaternion.setFromUnitVectors(forward, faceNormal);
    face.position.copy(faceNormal).multiplyScalar(half);
    die.add(face);

    const surface = new THREE.Shape();
    surface.moveTo(-panel, -panel);
    surface.lineTo(panel, -panel);
    surface.lineTo(panel, panel);
    surface.lineTo(-panel, panel);
    surface.closePath();

    const red = value === 1 || value === 4;
    const pigment = new THREE.Color(red ? '#ba2736' : '#263042');
    const radius = value === 1 ? .114 : .078;
    const depth = value === 1 ? .029 : .024;
    const vertices = [];
    const colors = [];
    const cups = [];
    const profile = [[1, 0, .18], [.91, .18, .64], [.76, .60, .94], [.49, .94, 1], [.24, 1, 1]];
    const rim = Array.from({ length: ringSegments }, (_, i) => {
      const theta = i * Math.PI * 2 / ringSegments;
      return [Math.cos(theta), Math.sin(theta)];
    });

    for (const [column, row] of pipsByValue[value - 1]) {
      const x = column * .134;
      const y = row * .134;
      const hole = new THREE.Path();
      for (let i = rim.length - 1; i >= 0; i--) {
        const [dx, dy] = rim[i];
        if (i === rim.length - 1) hole.moveTo(x + radius * dx, y + radius * dy);
        else hole.lineTo(x + radius * dx, y + radius * dy);
      }
      hole.closePath();
      surface.holes.push(hole);

      const start = vertices.length / 3;
      for (const [width, lower, painted] of profile) {
        const color = ivory.clone().lerp(pigment, painted);
        for (const [dx, dy] of rim) {
          vertices.push(x + radius * width * dx, y + radius * width * dy, -depth * lower);
          colors.push(color.r, color.g, color.b);
        }
      }
      const center = vertices.length / 3;
      vertices.push(x, y, -depth);
      colors.push(pigment.r, pigment.g, pigment.b);
      for (let i = 0; i < rim.length; i++) {
        const next = (i + 1) % rim.length;
        for (let ring = 0; ring < profile.length - 1; ring++) {
          const offset = start + ring * rim.length;
          cups.push(offset + i, offset + next, offset + i + rim.length,
            offset + next, offset + next + rim.length, offset + i + rim.length);
        }
        const inner = start + (profile.length - 1) * rim.length;
        cups.push(inner + i, inner + next, center);
      }
    }

    const panelMesh = new THREE.Mesh(new THREE.ShapeGeometry(surface), bodyMaterial);
    panelMesh.receiveShadow = true;
    face.add(panelMesh);
    const cupGeometry = new THREE.BufferGeometry();
    cupGeometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    cupGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    cupGeometry.setIndex(cups);
    cupGeometry.computeVertexNormals();
    const insets = new THREE.Mesh(cupGeometry, pipMaterial);
    insets.name = 'Recessed pips';
    insets.receiveShadow = true;
    face.add(insets);
  });
  return die;
}

export function createScene(viewport, board, state, onArrival, tileImages, onFrame) {
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  const performanceProbe = globalThis.f1LocalPerformance?.attach(renderer, state);
  const nativePixelRatio = Math.min(devicePixelRatio, 1.5);
  let renderScale = 1;
  renderer.setPixelRatio(nativePixelRatio);
  const postEffects = createPostEffects(renderer);
  const lens = { boardEdge: boardTileCenterEdge + .57, daylight: 1, dt: 0, immediate: false };
  let timingFrames = 0;
  let slowFrames = 0;
  let stableWindows = 0;
  function updateRenderScale(interval) {
    if (document.hidden || interval <= 0 || interval > 1000) {
      timingFrames = slowFrames = stableWindows = 0;
      return;
    }
    timingFrames++;
    if (interval > 18.33) slowFrames++;
    if (timingFrames < 36 && slowFrames < 8) return;
    const slowRatio = slowFrames / timingFrames;
    stableWindows = slowRatio <= .025 ? stableWindows + 1 : 0;
    timingFrames = slowFrames = 0;
    let nextScale = renderScale;
    if (slowRatio > .12) nextScale = Math.max(.55, renderScale - (slowRatio >= .45 ? .15 : .08));
    if (stableWindows >= 8) {
      nextScale = Math.min(1, renderScale + .05);
      stableWindows = 0;
    }
    if (nextScale !== renderScale) {
      renderScale = nextScale;
      renderer.setPixelRatio(nativePixelRatio * renderScale);
      postEffects.resize();
      tyreSmoke.resize(renderer.domElement.height);
    }
  }
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  let lastShadowAt = -Infinity;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .80;
  viewport.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#f1cb90');
  scene.environmentIntensity = .35;
  new HDRLoader().load('./art/outdoor-sky.hdr', sky => {
    sky.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = sky;
    for (const marker of markers) {
      for (const material of [marker.userData.shell, marker.userData.visor]) {
        material.envMap = sky;
        material.needsUpdate = true;
      }
    }
  });
  const textures = new THREE.TextureLoader();
  function texture(name, color = false, repeat = 1) {
    const map = textures.load('./art/' + name);
    map.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    map.repeat.setScalar(repeat);
    return map;
  }
  const camera = new THREE.PerspectiveCamera(36, 1, .1, 100);
  camera.layers.enable(1);
  const focus = new THREE.Vector3();
  const target = new THREE.Vector3();
  const focusVelocity = new THREE.Vector3();
  const focusError = new THREE.Vector3();
  const focusStep = new THREE.Vector3();
  const offset = new THREE.Vector3(.34, .77, .64).normalize();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let overview = false;
  let rideAlong = false;
  const chaseOffset = new THREE.Vector3();
  const chaseTarget = new THREE.Vector3();
  let distance = 23;
  let distanceVelocity = 0;
  let requestedZoom = 1;
  let turnPan;
  let overviewDistance = 23;
  let hasStarted = false;
  let boardVisible = false;
  let boardArrival = 0;
  let arriving = false;
  const tileStagger = 33;
  const tileDrop = 700;
  const boardSettledAt = tileDrop + 6 * tileStagger;
  const pieceStagger = 42;
  const pieceDrop = 420;
  let throwPlayback;
  let turnPaused = false;
  let throwMotion;
  const throwOrigin = new THREE.Vector3();
  const followDistance = 11.6;
  let rollDistance = followDistance;
  const faceCorrection = new THREE.Quaternion();
  const nextRotation = new THREE.Quaternion();
  const nextPosition = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const randomSeed = new Uint32Array(1);
  const visualRandom = () => crypto.getRandomValues(randomSeed)[0] / 2 ** 32;

  const easeInOut = t => t ** 3 * (10 + t * (-15 + 6 * t));

  function followTarget(dt, rate) {
    const decay = Math.exp(-rate * dt);
    focusError.subVectors(focus, target);
    focusStep.copy(focusVelocity).addScaledVector(focusError, rate).multiplyScalar(dt);
    focusVelocity.addScaledVector(focusStep, -rate).multiplyScalar(decay);
    focus.copy(focusError).add(focusStep).multiplyScalar(decay).add(target);
  }

  function placeCamera() {
    camera.position.copy(focus).addScaledVector(offset, distance);
    camera.lookAt(focus);
    camera.updateMatrixWorld();
  }
  placeCamera();
  renderer.domElement.addEventListener('wheel', event => {
    if (!event.deltaY || event.ctrlKey) return;
    event.preventDefault();
    if (state.phase === 'rolling') return;
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    const delta = THREE.MathUtils.clamp(event.deltaY * units, -220, 220);
    requestedZoom = THREE.MathUtils.clamp(requestedZoom * Math.exp(-delta * .0013), .64, 1.65);
  }, { passive: false });
  const sun = new THREE.DirectionalLight(0xfff0dc, 1.68);
  sun.position.set(-4.7, 11, 6.5);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 2, far: 28 });
  sun.shadow.camera.updateProjectionMatrix();
  const shadowSize = Math.min(renderer.capabilities.maxTextureSize,
    matchMedia('(pointer: coarse)').matches ? 1024 : 2048);
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.radius = 1.6;
  sun.shadow.normalBias = .0045;
  renderer.domElement.dataset.shadowSize = String(shadowSize);
  sun.shadow.bias = -.00014;
  const skyLight = new THREE.HemisphereLight(0xdde8f7, 0x777b70, .50);
  scene.add(skyLight, sun);
  const dayBounce = new THREE.Color('#a27952');
  const nightBounce = new THREE.Color('#4b5172');
  // The painted grass texture carries the colour; these tint it for day and night.
  const dayTerrain = new THREE.Color('#6db95a');
  const nightTerrain = new THREE.Color('#54879e');
  let rollCount = 0;
  let lightClock = 0;
  const floodlights = [];
  const rearLenses = new THREE.MeshStandardMaterial({
    color: '#680e1c', emissive: '#ff292c', emissiveIntensity: 0,
    roughness: .45, toneMapped: false,
  });
  const tailGlowCanvas = document.createElement('canvas');
  tailGlowCanvas.width = tailGlowCanvas.height = 64;
  const glowContext = tailGlowCanvas.getContext('2d');
  const falloff = glowContext.createRadialGradient(32, 32, 0, 32, 32, 32);
  falloff.addColorStop(0, 'rgba(255,110,80,0.95)');
  falloff.addColorStop(.20, 'rgba(255,42,34,0.72)');
  falloff.addColorStop(.56, 'rgba(230,20,26,0.26)');
  falloff.addColorStop(1, 'rgba(222,10,18,0)');
  glowContext.fillStyle = falloff;
  glowContext.fillRect(0, 0, 64, 64);
  const tailGlowMap = new THREE.CanvasTexture(tailGlowCanvas);
  tailGlowMap.colorSpace = THREE.SRGBColorSpace;
  const tailGlow = new THREE.SpriteMaterial({ map: tailGlowMap, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  // Roll, phase, horizon, direct light, sky fill, sun position, HDR intensity, floodlights.
  const lightKeys = [
    [0, 'morning', '#f1cb90', '#ffdfb4', 1.64, '#bfd9ff', .55, [-4.7, 11, 6.5], .32, 0],
    [3, 'midday', '#f3d79a', '#ffe9c1', 1.80, '#cae2ff', .61, [-1, 14, 2], .34, 0],
    [6, 'afternoon', '#ecc083', '#ffc991', 1.48, '#c9d3ff', .53, [6, 9, 3], .28, 0],
    [8, 'dusk', '#a96b93', '#ff996a', .96, '#9b9cff', .44, [10, 3.8, -2], .17, .24],
    [10, 'night', '#292f49', '#8e9dd1', .29, '#929fd0', .46, [6, 9, -6], .085, 1],
    [15, 'night', '#313951', '#95a6d7', .27, '#9aa9d4', .44, [-5, 8, -6], .092, 1],
    [17, 'dawn', '#9f8bc4', '#ffb98f', .74, '#a9bdff', .51, [-10, 3.7, 1], .21, .46],
  ];
  lightKeys.push([20, ...lightKeys[0].slice(1)]);
  const lighting = lightKeys.map(([roll, phase, horizon, direct, sunPower, fill, fillPower, position, hdr, flood]) => ({
    roll, phase, horizon: new THREE.Color(horizon), direct: new THREE.Color(direct),
    sunPower, fill: new THREE.Color(fill), fillPower, position: new THREE.Vector3(...position), hdr, flood,
  }));
  const temperatures = { dawn: -.80, morning: -.43, midday: .16, afternoon: .38, dusk: .99, night: 0 };
  const contrasts = { dawn: .045, morning: .075, midday: .12, afternoon: .095, dusk: .085, night: .085 };
  let gradeTemperature = 0;
  let gradeContrast = 0;
  let gradeDaylight = 1;

  function updateLighting(dt) {
    const remaining = rollCount - lightClock;
    lightClock = reduceMotion.matches || remaining < .002
      ? rollCount : lightClock + remaining * (1 - Math.exp(-3.4 * dt));
    const time = lightClock % 20;
    const next = lighting.findIndex(key => key.roll > time);
    const a = lighting[next - 1];
    const b = lighting[next];
    const mix = THREE.MathUtils.smoothstep(time, a.roll, b.roll);
    const lerp = (from, to) => THREE.MathUtils.lerp(from, to, mix);
    gradeTemperature = lerp(temperatures[a.phase], temperatures[b.phase]);
    gradeContrast = lerp(contrasts[a.phase], contrasts[b.phase]);
    gradeDaylight = lerp(Number(a.phase !== 'night'), Number(b.phase !== 'night'));
    scene.background.lerpColors(a.horizon, b.horizon, mix);
    scene.environmentIntensity = lerp(a.hdr, b.hdr);
    sun.color.lerpColors(a.direct, b.direct, mix);
    sun.position.lerpVectors(a.position, b.position, mix);
    sun.intensity = lerp(a.sunPower, b.sunPower);
    const sundown = 1 - THREE.MathUtils.smoothstep(time, 8, 9.45);
    const sunrise = THREE.MathUtils.smoothstep(time, 17, 18.85);
    const solarShadow = Math.max(sundown, sunrise);
    sun.castShadow = solarShadow > 0;
    sun.shadow.intensity = solarShadow;
    renderer.domElement.dataset.solarShadow = solarShadow.toFixed(3);
    if (!sun.castShadow) lastShadowAt = -Infinity;
    skyLight.color.lerpColors(a.fill, b.fill, mix);
    skyLight.intensity = lerp(a.fillPower, b.fillPower);
    const flood = lerp(a.flood, b.flood);
    skyLight.groundColor.lerpColors(dayBounce, nightBounce, flood);
    turf.material.color.lerpColors(dayTerrain, nightTerrain, flood);
    helmetNight.value = flood;
    helmetSolar.value.copy(sun.color).multiplyScalar(solarShadow * sun.intensity * .85);
    for (const marker of markers) {
      marker.userData.shell.envMapIntensity = THREE.MathUtils.lerp(.68, .23, flood);
      marker.userData.visor.envMapIntensity = THREE.MathUtils.lerp(.48, .17, flood);
    }
    for (const { spot, lenses, intensity } of floodlights) {
      spot.visible = flood > .015;
      spot.intensity = intensity * flood;
      lenses.emissiveIntensity = 2.5 * flood;
    }
    rearLenses.emissiveIntensity = 3.5 * flood;
    tailGlow.opacity = .94 * flood;
    stripIntensity.value = .92 * flood;
    renderer.domElement.dataset.timeOfDay = a.phase;
  }

  // Weather layers blend on top of the day-night cycle: overcast light, rain streaks,
  // wet asphalt, fog and heat haze all ease in and out over about two seconds.
  const weatherBlend = { rain: 0, fog: 0, heat: 0 };
  const overcast = new THREE.Color('#6f7682');
  const fogTint = new THREE.Color('#c9ccd1');
  const heatTint = new THREE.Color('#ffb36b');
  const sky = new THREE.Color();
  scene.fog = new THREE.FogExp2('#c9ccd1', 0);
  const rainCount = 480;
  const rainPositions = new Float32Array(rainCount * 6);
  const rainDrops = Array.from({ length: rainCount }, () => ({
    x: (Math.random() - .5) * 15, y: Math.random() * 7, z: (Math.random() - .5) * 15, speed: 9 + Math.random() * 4,
  }));
  const rainGeometry = new THREE.BufferGeometry();
  rainGeometry.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3).setUsage(THREE.DynamicDrawUsage));
  const rainMaterial = new THREE.LineBasicMaterial({ color: '#d6e4f5', transparent: true, opacity: 0, depthWrite: false });
  const rain = new THREE.LineSegments(rainGeometry, rainMaterial);
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);

  const weatherKeys = Object.keys(weatherBlend);
  const weatherSky = new THREE.Color();
  let renderedWeather;
  function updateWeather(dt) {
    const target = state.weather ?? 'sunny';
    const ease = reduceMotion.matches ? 1 : 1 - Math.exp(-1.6 * dt);
    for (const key of weatherKeys) {
      weatherBlend[key] += ((target === key ? 1 : 0) - weatherBlend[key]) * ease;
    }
    const { rain: wet, fog, heat } = weatherBlend;
    helmetSunVisibility.value = target === 'rain' ? 0 : 1 - wet;
    const dim = 1 - wet * .55 - fog * .35;
    sun.intensity *= dim;
    sun.shadow.intensity *= 1 - wet * .7 - fog * .6;
    sun.color.lerp(heatTint, heat * .35);
    scene.environmentIntensity *= 1 - wet * .3;
    sky.copy(scene.background);
    scene.background.lerp(weatherSky.copy(overcast).multiplyScalar(.45 + .55 * Math.min(1, sky.r + sky.g)), wet * .6);
    scene.background.lerp(weatherSky.copy(fogTint).multiplyScalar(.35 + .65 * Math.min(1, sky.r + sky.g)), fog * .75);
    scene.background.lerp(heatTint, heat * .18);
    scene.fog.color.copy(scene.background);
    scene.fog.density = fog * .045 + wet * .006;
    asphalt.roughness = .96 - wet * .62;
    asphalt.color.setScalar(1 - wet * .17);
    lakeWater.roughness = .15 + wet * .11;
    renderer.toneMappingExposure = .80 + heat * .08;
    rain.visible = wet > .02;
    rainMaterial.opacity = wet * (.18 + .37 * Math.min(1, sky.r + sky.g));
    if (rain.visible) {
      const slant = .08;
      rainDrops.forEach((drop, i) => {
        drop.y -= drop.speed * dt;
        drop.x += slant * drop.speed * dt;
        if (drop.y < 0) {
          drop.y += 7;
          drop.x = (Math.random() - .5) * 15;
          drop.z = (Math.random() - .5) * 15;
        }
        const offset = i * 6;
        rainPositions[offset] = drop.x;
        rainPositions[offset + 1] = drop.y;
        rainPositions[offset + 2] = drop.z;
        rainPositions[offset + 3] = drop.x - slant * .28;
        rainPositions[offset + 4] = drop.y + .28;
        rainPositions[offset + 5] = drop.z;
      });
      rainGeometry.attributes.position.needsUpdate = true;
    }
    if (renderedWeather !== target) {
      renderedWeather = target;
      renderer.domElement.dataset.weather = target;
    }
  }

  const circuit = createCircuit(THREE);
  const groundGeometry = new THREE.PlaneGeometry(2, 2, 128, 128);
  groundGeometry.rotateX(-Math.PI / 2);
  const { groundLevel: originalLevel, diceSurfaceLevel } = createVenueSurface(THREE, circuit);
  // Outside the stands only. The infield still uses the exact collision surface.
  function groundLevel(x,z) {
    const relief = THREE.MathUtils.smoothstep(Math.max(Math.abs(x),Math.abs(z)),6.45,10);
    return originalLevel(x,z) + relief*(.68 + .39*Math.sin(.84*x+z*.29)+.28*Math.cos(z*1.18));
  }
  const groundVertices = groundGeometry.attributes.position;
  function spreadGround(coordinate) {
    const magnitude = Math.abs(coordinate);
    const extra = Math.max(0, (magnitude - .66) / .34);
    return Math.sign(coordinate) * (Math.min(magnitude, .66) * 6.8 + 27.5 * extra * extra);
  }
  for (let i = 0; i < groundVertices.count; i++) {
    const x = spreadGround(groundVertices.getX(i));
    const z = spreadGround(groundVertices.getZ(i));
    groundVertices.setXYZ(i, x, groundLevel(x, z), z);
  }
  groundGeometry.computeVertexNormals();

  // Paint paths in world-planar UVs so they share the terrain surface and its shadows.
  const pathStyles = {
    highway: { width: .34, color: '#637383' },
    access: { width: .23, color: '#b9b6a1' },
    service: { width: .15, color: '#f2ecdc' },
    foot: { width: .085, color: '#f7f2e4' },
  };
  const pathBounds = { left: -6.6, right: 11.6, north: -10.8, south: 15.8 };
  const pathCanvas = document.createElement('canvas');
  pathCanvas.width = 2048;
  pathCanvas.height = 2048;
  const paths = pathCanvas.getContext('2d');
  const pathSpanX = pathBounds.right - pathBounds.left;
  const pathSpanZ = pathBounds.south - pathBounds.north;
  const pathScaleX = pathCanvas.width / pathSpanX;
  const pathScaleZ = pathCanvas.height / pathSpanZ;
  paths.setTransform(pathScaleX, 0, 0, pathScaleZ, -pathBounds.left * pathScaleX, -pathBounds.north * pathScaleZ);
  paths.lineCap = 'round';
  paths.lineJoin = 'round';
  for (const { kind, map, closed } of groundPaths) {
    const { width, color } = pathStyles[kind];
    const curve = new THREE.CatmullRomCurve3(map.map(point => {
      const [x, z] = mapToCircuit(...point);
      return new THREE.Vector3(x, 0, z);
    }), closed);
    const steps = Math.ceil(curve.getLength() * 36);
    paths.strokeStyle = color;
    paths.lineWidth = width;
    paths.beginPath();
    const first = curve.getPointAt(0);
    paths.moveTo(first.x, first.z);
    for (let i = 1; i <= steps; i++) {
      const point = curve.getPointAt(i / steps);
      paths.lineTo(point.x, point.z);
    }
    if (closed) paths.closePath();
    paths.stroke();
  }
  const pathTexture = new THREE.CanvasTexture(pathCanvas);
  pathTexture.colorSpace = THREE.SRGBColorSpace;
  pathTexture.anisotropy = Math.min(2, renderer.capabilities.getMaxAnisotropy());
  const uv = groundGeometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (groundVertices.getX(i) - pathBounds.left) / pathSpanX,
      1 - (groundVertices.getZ(i) - pathBounds.north) / pathSpanZ);
  }
  const groundMaterial = new THREE.MeshStandardMaterial({ color: dayTerrain, roughness: 1, map: pathTexture });
  groundMaterial.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
      `vec4 pathColor = texture2D(map, vMapUv);
       vec2 p = vMapUv * vec2(18.2, 26.6) - vec2(6.6, 15.8);
       float stripe = smoothstep(-.27,.27, sin(3.7*p.x + 1.3*p.y + 1.8*sin(p.y*1.8)));
       float meadowMask = sin(2.27*p.x + 1.6*sin(p.y*2.1)) * cos(2.5*p.y-.52*p.x);
       float edge = max(abs(p.x),abs(p.y));
       float verge = smoothstep(4.55,4.65,edge) - smoothstep(5.96,6.06,edge);
       float variation = sin(19.*p.x+sin(p.y*31.))*sin(22.*p.y) * .022;
       vec3 lawn = diffuseColor.rgb * (.80 + .08*stripe + variation + .10*smoothstep(.15,.28,meadowMask));
       lawn = mix(lawn,lawn*vec3(.41,.62,1.25),smoothstep(5.95,8.7,edge));
       lawn = mix(lawn,vec3(.18,.36,.14),.23*smoothstep(-.1,.3,meadowMask));
       lawn = mix(lawn,vec3(.05,.06,.116),verge);
       float border = 1.-smoothstep(.022,.036,abs(edge-5.88));
       lawn=mix(lawn,vec3(.53,.62,.74),border*.83);
       float dash = step(.57,fract(2.2*(p.x+p.y))) * (1.-smoothstep(.012,.024,abs(edge-5.77)));
       lawn=mix(lawn,vec3(1.,.63,.12),dash);
       diffuseColor.rgb = mix(lawn,pathColor.rgb,pathColor.a*(1.-verge)*.65);`);
  };
  const turf = new THREE.Mesh(groundGeometry, groundMaterial);
  turf.name = 'Continuous Venue Terrain';
  turf.receiveShadow = true;
  scene.add(turf);

  const tileOutline = new THREE.Shape();
  tileOutline.moveTo(-.546, -.546);
  tileOutline.lineTo(.546, -.546);
  tileOutline.lineTo(.546, .546);
  tileOutline.lineTo(-.546, .546);
  tileOutline.closePath();
  const tileGeometry = new THREE.ExtrudeGeometry(tileOutline, {
    depth: .156, steps: 1, bevelEnabled: true, bevelSegments: 4, bevelSize: .024, bevelThickness: .024,
  });
  tileGeometry.translate(0, 0, -.078);
  tileGeometry.rotateX(-Math.PI / 2);

  tileGeometry.computeBoundingBox();
  const tileHalfExtents = tileGeometry.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(.5);
  const tileFaceGeometry = new THREE.PlaneGeometry(1.07, 1.07);
  const atlasColumns = 7, atlasRows = 4, cellSize = 260;
  const tileAtlas = document.createElement('canvas');
  tileAtlas.width = cellSize * atlasColumns;
  tileAtlas.height = cellSize * atlasRows;
  const atlasContext = tileAtlas.getContext('2d');
  const atlasCells = new Float32Array(board.length * 2);
  for (const { id, type } of board) {
    const col = id % atlasColumns;
    const row = Math.floor(id / atlasColumns);
    atlasContext.drawImage(label(type, id, tileImages), col * cellSize + 2, row * cellSize + 2);
    atlasCells.set([col, atlasRows - 1 - row], id * 2);
  }
  const atlasTexture = new THREE.CanvasTexture(tileAtlas);
  atlasTexture.colorSpace = THREE.SRGBColorSpace;
  atlasTexture.generateMipmaps = true;
  atlasTexture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  atlasTexture.minFilter = THREE.LinearMipmapLinearFilter;
  tileFaceGeometry.setAttribute('atlasCell', new THREE.InstancedBufferAttribute(atlasCells, 2));
  const faceMaterial = new THREE.MeshStandardMaterial({ map: atlasTexture, roughness: .94 });
  const stripIntensity = { value: 0 };
  const helmetShadows = { value: Array.from({ length: 4 }, () => new THREE.Vector4()) };
  const helmetShadowStrength = { value: 0 };
  faceMaterial.onBeforeCompile = shader => {
    shader.uniforms.stripIntensity = stripIntensity;
    shader.uniforms.helmetShadows = helmetShadows;
    shader.uniforms.helmetShadowStrength = helmetShadowStrength;
    shader.vertexShader = 'attribute vec2 atlasCell; varying float tileStrip; varying vec2 tileWorldXZ;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n tileStrip = uv.y; vMapUv = (atlasCell + (vec2(2.5) + vMapUv * 255.0) / 260.0) / vec2(7.0, 4.0);');
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n tileWorldXZ = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xz;');
    shader.fragmentShader = 'uniform float stripIntensity; uniform vec4 helmetShadows[4]; uniform float helmetShadowStrength; varying float tileStrip; varying vec2 tileWorldXZ;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * stripIntensity * step(0.5, tileStrip);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      if (helmetShadowStrength > 0.005) {
        float occlusion = 0.0;
        for (int i = 0; i < 4; i++) {
          vec4 shadow = helmetShadows[i];
          vec2 delta = tileWorldXZ - shadow.xy;
          occlusion = max(occlusion, shadow.w * (1.0 - smoothstep(0.19, 1.0, dot(delta, delta) * shadow.z)));
        }
        outgoingLight -= (outgoingLight - totalEmissiveRadiance) * occlusion * helmetShadowStrength;
      }
      #include <opaque_fragment>
    `);
  };
  const tileBodyMaterial = new THREE.MeshStandardMaterial({ roughness: .84 });
  const tileHighlight = new THREE.InstancedBufferAttribute(new Float32Array(board.length), 1);
  tileGeometry.setAttribute('tileHighlight', tileHighlight);
  tileBodyMaterial.onBeforeCompile = shader => {
    shader.uniforms.activeTileEmissive = { value: new THREE.Color(0x675317) };
    shader.vertexShader = 'attribute float tileHighlight; varying float activeTile;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n activeTile = tileHighlight;');
    shader.fragmentShader = 'uniform vec3 activeTileEmissive; varying float activeTile;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance += activeTileEmissive * activeTile;');
  };
  const tiles = new THREE.InstancedMesh(tileGeometry, tileBodyMaterial, board.length);
  const tileFaces = new THREE.InstancedMesh(tileFaceGeometry, faceMaterial, board.length);
  tiles.castShadow = tiles.receiveShadow = tileFaces.receiveShadow = true;
  tiles.frustumCulled = tileFaces.frustumCulled = false;
  tiles.visible = tileFaces.visible = false;
  scene.add(tiles, tileFaces);
  const tilePositions = board.map(({ id, type }) => {
    tiles.setColorAt(id, new THREE.Color(tileStyle[type][1]));
    const [x, z] = position(id);
    return new THREE.Vector3(x, .1, z);
  });
  const tileTransform = new THREE.Object3D();
  // Route markers stay flat on the tiles, so the dice and picking geometry are unchanged.
  function routeMarker(fill, text) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    for (const [weight,stroke] of [[22,'#191331'],[14,fill]]) {
      ctx.beginPath();
      ctx.roundRect(13,13,230,230,26);
      ctx.strokeStyle=stroke;
      ctx.lineWidth=weight;
      ctx.stroke();
    }
    const map=new THREE.CanvasTexture(canvas);
    map.colorSpace=THREE.SRGBColorSpace;
    const frame=new THREE.Mesh(new THREE.PlaneGeometry(1.16,1.16),
      new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false}));
    frame.rotation.x=-Math.PI/2;
    frame.renderOrder=4;
    scene.add(frame);
    if(text) {
      const flag=document.createElement('canvas');
      flag.width=256;flag.height=96;
      const pen=flag.getContext('2d');
      pen.beginPath();pen.roundRect(4,4,248,72,24);
      pen.moveTo(106,75);pen.lineTo(128,94);pen.lineTo(150,75);
      pen.fillStyle='#16112d';pen.fill();
      pen.fillStyle=fill;pen.textAlign='center';pen.font='48px "Lilita One",sans-serif';
      pen.fillText(text,128,56);
      const tex=new THREE.CanvasTexture(flag);
      tex.colorSpace=THREE.SRGBColorSpace;
      frame.userData.flag=new THREE.Sprite(new THREE.SpriteMaterial({map:tex,depthWrite:false,depthTest:false,toneMapped:false}));
      frame.userData.flag.scale.set(1.02,.383,1);
      frame.userData.flag.renderOrder=6;
      scene.add(frame.userData.flag);
    }
    return frame;
  }
  const routeMarks=[routeMarker('#fff7a3'),routeMarker('#5deaff','RIDE'),routeMarker('#ffce32','+1')];
  function placeRouteMark(index, tile, visible, now) {
    const frame=routeMarks[index], flag=frame.userData.flag;
    frame.visible=visible;
    if(flag) flag.visible=visible;
    if(!visible) return;
    const pos=tilePositions[tile];
    frame.position.set(pos.x,.217,pos.z);
    if(flag) flag.position.set(pos.x,.894,pos.z);
    frame.material.opacity=reduceMotion.matches || flag ? 1 : .86+.14*Math.sin(now*.005);
  }
  let activeTileIndex = -1;
  let tilesNeedUpdate = true;
  const boardGeometryStart = scene.children.length;
  const { frames } = circuit;
  const curb = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .86 });
  const curbPaint = [new THREE.Color('#e23131'), new THREE.Color('#fff8ee')];
  const curbStripeCount = 2 * Math.round(circuit.length / .33);
  function ribbon(from, to, materials, start = 0, count = frames.length, stripePaint) {
    const vertices = [];
    const uv = [];
    const batches = Array.from({ length: Array.isArray(materials) ? materials.length : 1 }, () => []);
    const geometry = new THREE.BufferGeometry();
    for (let i = 0; i <= count; i++) {
      const frame = frames[(start + i) % frames.length];
      for (const [offset, level] of [from, to]) {
        const [x, z] = roadEdge(frame, offset);
        vertices.push(x, level === null ? groundLevel(x, z) + .002 : frame.y + level, z);
        uv.push(x * 1.45, -z * 1.45);
      }
      if (i === count) continue;
      const a = i * 2;
      const batch = Math.floor((start + i) / 3) % batches.length;
      batches[batch].push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(batches.flat());
    let first = 0;
    if (Array.isArray(materials)) batches.forEach((batch, index) => {
      geometry.addGroup(first, batch.length, index);
      first += batch.length;
    });
    geometry.computeVertexNormals();
    const surface = stripePaint ? geometry.toNonIndexed() : geometry;
    if (stripePaint) {
      const colors = new Float32Array(count * 18);
      for (let segment = 0; segment < count; segment++) {
        const color = stripePaint[Math.floor(segment * curbStripeCount / count) % 2];
        for (let vertex = 0; vertex < 6; vertex++) color.toArray(colors, segment * 18 + vertex * 3);
      }
      surface.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geometry.dispose();
    }
    const mesh = new THREE.Mesh(surface, materials);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  const asphalt = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: texture('ground-asphalt.png', true, .35),
    roughness: .96,
  });
  // The weather cycle drives this material, so batching must keep its own instance.
  asphalt.userData.live = true;
  asphalt.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.082, 0.102, 0.142), 0.68);');
  };
  const bank = new THREE.MeshStandardMaterial({ color: '#b6aa92', side: THREE.DoubleSide });
  const boundary = new THREE.MeshStandardMaterial({ color: '#fff0cd', roughness: 1 });
  const halfWidth = roadHalfWidth;
  const kerbInner = halfWidth - .031;
  const edgeLine = kerbInner - .006;
  ribbon([-halfWidth - shoulderWidth, null], [-halfWidth, 0], bank);
  ribbon([halfWidth, 0], [halfWidth + shoulderWidth, null], bank);
  ribbon([-halfWidth, 0], [-kerbInner, 0], curb, 0, frames.length, curbPaint);
  ribbon([-kerbInner, 0], [-edgeLine, 0], boundary);
  ribbon([-edgeLine, 0], [edgeLine, 0], asphalt);
  ribbon([edgeLine, 0], [kerbInner, 0], boundary);
  ribbon([kerbInner, 0], [halfWidth, 0], curb, 0, frames.length, curbPaint);
  // Deliberately short painted runoff strips with the same banking as the circuit.
  const outsidePaint = new THREE.MeshStandardMaterial({color:'#25bdbb'});
  for (const [at,count,sign] of [[6,26,-1],[85,19,1],[165,16,-1],[247,17,1],[366,16,-1],[456,25,1]]) {
    ribbon([sign===1?.225:-.242,.003],[sign===1?.242:-.225,.003],outsidePaint,at,count);
  }
  const checkColors = ['#fff7e4', '#15162c'].map(color => new THREE.MeshStandardMaterial({ color }));
  const checkWidth = edgeLine / 4;
  for (let lane = 0; lane < 8; lane++) {
    const left = -edgeLine + lane * checkWidth;
    for (let row = 0; row < 2; row++) {
      ribbon([left, .005], [left + checkWidth, .005], checkColors[(lane + row) % 2], 12 + row, 1);
    }
  }
  const rubberMark = new THREE.MeshStandardMaterial({
    color: '#17132b', roughness: .98, transparent: true, opacity: .35, depthWrite: false,
  });
  for (const [start, length] of [[37, 14], [70, 14], [162, 12], [230, 14], [293, 11]]) {
    ribbon([-.092, .006], [-.076, .006], rubberMark, start, length);
    ribbon([.064, .006], [.083, .006], rubberMark, start + 1, length);
  }
  function zoneCaption(name, width) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 122;
    const ink = canvas.getContext('2d');
    ink.font = '700 65px Oswald, Arial Narrow, sans-serif';
    ink.textAlign = 'center';
    ink.textBaseline = 'middle';
    ink.fillStyle = '#2b2820';
    ink.strokeStyle = '#eee6d3';
    ink.lineWidth = 4;
    ink.strokeText(name.toUpperCase(), 256, 61, 482);
    ink.fillText(name.toUpperCase(), 256, 61, 482);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width * .24),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  }

  const spectators = [];
  const lakeWater = new THREE.MeshStandardMaterial({
    color: '#1cdde5', roughness: .19, metalness: .22, envMapIntensity: .9,
  });
  lakeWater.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 lakeUv;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n lakeUv = uv;');
    shader.fragmentShader = 'varying vec2 lakeUv;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      // Gentle surface ripples bend reflections from the existing sky, sun and track lights.
      vec2 ripple = vec2(sin(lakeUv.x * 26.0 + lakeUv.y * 19.0), cos(lakeUv.y * 34.0 - lakeUv.x * 8.0));
      normal = normalize(normal + mat3(viewMatrix) * vec3(ripple.x * 0.055, 0.0, ripple.y * 0.032));
    `);
  };

  function buildStand(group, width, depth, wall, seat, relief, placeBox = box) {
    const seats = Math.max(2, Math.floor(width * .37 / .112));
    group.updateMatrix();
    for (let row = 0; row < 4; row++) {
      const height = relief * (.24 + row * .22);
      const z = depth * (.25 - row * .18);
      for (const section of [-1, 1]) {
        const x = section * width * .235;
        placeBox(group, width * .432, height, depth * .23, wall, x, .017 + height / 2, z);
        placeBox(group, width * .417, relief * .08, depth * .13, seat, x, .017 + height, z - depth * .026);
        for (let column = 0; column < seats; column++) {
          const hash = (spectators.length + 1) * 2.399963;
          const localX = x + ((column + .5) / seats - .5) * width * .37 + Math.sin(hash) * .009;
          const point = new THREE.Vector3(localX, .017 + height + relief * .04, z - depth * .026);
          spectators.push({ point: point.applyMatrix4(group.matrix), heading: group.rotation.y, hash });
        }
      }
    }
    placeBox(group, width * .91, relief * .07, depth * .04, '#8f8271', 0, relief * .25, depth * .40);
    for (const x of [-.42, 0, .42]) {
      placeBox(group, .018, relief * .46, .018, '#958979', x * width, relief * .23, depth * .4);
    }
  }

  const venueColliders = [];
  for (const zone of venueZones) {
    const [width, depth] = zone.size;
    const [x, z] = mapToCircuit(...zone.map);
    const group = new THREE.Group();
    group.name = 'Venue: ' + zone.name;
    group.position.set(x, groundLevel(x, z) - .015, z);
    scene.add(group);
    const dark = new THREE.Color(zone.color).multiplyScalar(.59);
    const light = new THREE.Color(zone.color).lerp(new THREE.Color('#e8eddf'), .33);
    const caption = zoneCaption(zone.name, width * .94);
    caption.position.set(0, .035, depth * .33);

    if (zone.kind === 'lake') {
      const shore = new THREE.MeshStandardMaterial({ color: dark, roughness: .86 });
      for (const [scale, height, material] of [[1, .023, shore], [.88, .028, lakeWater]]) {
        const shape = new THREE.Mesh(new THREE.CircleGeometry(.5, 40), material);
        shape.rotation.x = -Math.PI / 2;
        shape.position.y = height;
        shape.scale.set(width * scale, depth * scale, 1);
        shape.receiveShadow = true;
        group.add(shape);
      }
      caption.position.set(0, .035, 0);
    } else {
      box(group, width, .026, depth, dark, 0, .006, 0);
      if (zone.kind === 'paddock') {
        for (const offset of [-.32, 0, .32]) {
          box(group, width * .28, .12, depth * .57, zone.color, offset * width, .079, -depth * .13);
          box(group, width * .25, .016, depth * .49, light, offset * width, .147, -depth * .13);
        }
      } else if (zone.kind === 'pavilion') {
        box(group, width * .7, .077, depth * .53, zone.color, 0, .056, -.012);
        box(group, width * .65, .038, .012, '#837b6d', 0, .079, depth * .24);
        box(group, width * .91, .024, depth * .78, light, 0, .118, 0);
        for (const post of [-.36, 0, .36]) {
          box(group, .018, .10, .018, dark, width * post, .061, depth * .33);
        }
        caption.position.set(0, .132, 0);
      } else if (zone.kind === 'grandstand') {
        buildStand(group, width, depth, zone.color, light, .15);
      } else if (zone.kind === 'hill') {
        box(group, width * .76, .06, depth * .66, zone.color, 0, .048, -depth * .04);
        box(group, width * .53, .06, depth * .43, light, 0, .108, -depth * .08);
        caption.position.set(0, .147, -depth * .07);
      } else if (zone.kind === 'camp') {
        const fabric = new THREE.MeshStandardMaterial({ color: zone.color, roughness: .86 });
        for (const offset of [-.23, .23]) {
          const tent = new THREE.Mesh(new THREE.ConeGeometry(width * .19, .15, 4), fabric);
          tent.rotation.y = Math.PI / 4;
          tent.position.set(offset * width, .093, -depth * .13);
          tent.castShadow = true;
          group.add(tent);
        }
      } else if (zone.kind === 'parking') {
        for (const row of [-1, 1]) {
          for (let bay = -2; bay <= 2; bay++) {
            box(group, .009, .002, depth * .20, light, width * bay * .133, .021, row * depth * .34);
          }
        }
        caption.position.set(0, .023, 0);
      }
    }
    group.updateMatrixWorld(true);
    const bounds = new THREE.Box3();
    for (const mesh of group.children) {
      if (!mesh.geometry?.isBufferGeometry || mesh.geometry.type === 'CircleGeometry') continue;
      bounds.setFromObject(mesh);
      const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(.5);
      if (half.y < .012) continue;
      venueColliders.push({ center: bounds.getCenter(new THREE.Vector3()).toArray(), halfExtents: half.toArray() });
    }
    // Decorative trim is fitted to the existing footprints after building the colliders.
    if (zone.kind === 'paddock') {
      for (const [i,off] of [-.32,0,.32].entries()) {
        const paint=['#f63754','#168fef','#ffbd1c'][i];
        const cx=off*width;
        box(group,width*.295,.029,depth*.59,paint,cx,.151,-depth*.13);
        box(group,width*.093,.01,depth*.56,'#fff4d5',cx,.17,-depth*.13);
        box(group,width*.247,.093,.015,'#29365a',cx,.071,depth*.16);
        for (const p of [-1,1]) box(group,.019,.122,.02,paint,cx+p*width*.125,.075,depth*.16);
        box(group,width*.23,.018,.023,'#82eafa',cx,.10,depth*.17);
      }
    } else if (zone.kind==='pavilion') {
      box(group,width*.95,.018,depth*.79,'#fe524a',0,.129,0);
      for(let col=0;col<5;col++) box(group,width*.088,.021,depth*.78,'#ffefc2',(col-2)*width*.18,.13,0);
    } else if(zone.kind==='lake') {
      for(let i=0;i<24;i++) {
        const a=i*.262, r=.026+.025*Math.cos(i*5)**2;
        const stone=new THREE.Mesh(new THREE.DodecahedronGeometry(r),new THREE.MeshStandardMaterial({color:i%3?'#a9b1c0':'#86c056',roughness:.8}));
        stone.position.set(Math.cos(a)*width*.47,.033,Math.sin(a)*depth*.47);
        group.add(stone);
      }
      for(let i=0;i<5;i++) box(group,.042,.012,.162,'#e6a968',-.467+.047*i,.047,.012);
    } else if(zone.kind==='parking') {
      for(const [i,tint] of ['#f45744','#1685e0','#ffa91f','#4ccda4'].entries()) {
        const x=(i-1.5)*width*.135;
        box(group,.122,.064,.24,tint,x,.052,-.327);
        box(group,.109,.041,.145,'#f4e8dc',x,.105,-.345);
        box(group,.116,.031,.03,'#283055',x,.089,-.259);
        box(group,.014,.004,.17,'#ffdf91',x,.022,.365);
      }
    } else if(zone.kind==='hill') {
      const summit=new THREE.Mesh(new THREE.DodecahedronGeometry(1),new THREE.MeshStandardMaterial({color:'#9ac354',flatShading:true}));
      summit.scale.set(.264,.113,.208); summit.position.set(0,.101,-.024);
      group.add(summit);
    }
    if (zone.kind==='parking') group.add(caption);

  }

  batchMeshes(scene, scene.children.slice(boardGeometryStart));
  const boardColliders = tilePositions.map(point => ({
    center: point.toArray(), halfExtents: tileHalfExtents.toArray(),
  }));
  const diceColliders = [...boardColliders, ...venueColliders];

  const gridSize = 129;
  const gridSpacing = .064;
  const gridEdge = (gridSize - 1) * gridSpacing / 2;
  const heights = Array.from({ length: gridSize }, (_, i) =>
    Array.from({ length: gridSize }, (_, j) =>
      diceSurfaceLevel(i * gridSpacing - gridEdge, gridEdge - j * gridSpacing) / boardDiceScale));
  const dropSpots = [];
  // Keep fallback landings clear of raised facilities and flat across the die's footprint.
  for (let i = -9; i <= 9; i++) {
    for (let j = -9; j <= 9; j++) {
      const x = i * .32;
      const z = j * .32;
      if (diceColliders.some(({ center, halfExtents }) =>
        Math.abs(center[0] - x) < halfExtents[0] + .37 &&
        Math.abs(center[2] - z) < halfExtents[2] + .37)) continue;
      const y = diceSurfaceLevel(x, z);
      const nearby = [-.34, 0, .34];
      if (nearby.every(dx => nearby.every(dz => Math.abs(diceSurfaceLevel(x + dx, z + dz) - y) < .004))) {
        dropSpots.push([x, z]);
      }
    }
  }
  const diceSurface = { heights, spacing: gridSpacing, x: -gridEdge, z: gridEdge,
    level: diceSurfaceLevel, dropSpots };

  const perimeter = [
    ['North', 0], ['East', -Math.PI / 2], ['South', Math.PI], ['West', Math.PI / 2],
  ];
  const lampStructures = [];
  const towerLenses = new THREE.MeshStandardMaterial({
    color: '#e9eadb', emissive: '#ffeac0', emissiveIntensity: 0, roughness: .42,
  });
  const standWidth = 2.38;
  const standDepth = .93;
  const standHeight = .37;
  const standBoxGeometry = new THREE.BoxGeometry();
  const standMaterials = new Map();
  const standInstances = new Map();
  for (const [side, heading] of perimeter) {
    const transform = new THREE.Object3D();
    function collectStandBox(parent, width, height, depth, color, x, y, z) {
      transform.position.set(x, y, z);
      transform.scale.set(width, height, depth);
      transform.updateMatrix();
      if (!standInstances.has(color)) standInstances.set(color, []);
      standInstances.get(color).push(new THREE.Matrix4().multiplyMatrices(parent.matrix, transform.matrix));
    }
    const inwardX = Math.sin(heading);
    const inwardZ = Math.cos(heading);
    for (const [index, along] of [-1.68, 1.68].entries()) {
      const x = along * inwardZ - 5.29 * inwardX;
      const z = -along * inwardX - 5.29 * inwardZ;
      const stand = new THREE.Group();
      stand.name = 'Spectator stand ' + side + ' ' + (index + 1);
      stand.position.set(x, groundLevel(x, z) - .017, z);
      stand.rotation.y = heading;
      stand.updateMatrix();
      const accent = colors[(perimeter.findIndex(pair => pair[0] === side) + index) % 4];
      buildStand(stand, standWidth, standDepth, '#354066', accent, standHeight, collectStandBox);
      collectStandBox(stand, standWidth * .93, .08, .05, '#fffae5', 0, .064, standDepth * .40);
      collectStandBox(stand, standWidth * .93, .034, .06, accent, 0, .115, standDepth * .40);
      for (const offset of [-1,1]) {
        collectStandBox(stand,.022,.85,.022,'#e8ebff',offset*1.06,.43,-.39);
        collectStandBox(stand,.32,.17,.026,accent,offset*1.06+.16,.74,-.39);
        collectStandBox(stand,.056,.17,.031,'#fffbea',offset*1.06+.08,.74,-.39);
      }
      collectStandBox(stand,2.25,.06,.18,accent,0,.54,-.365);
    }
    for (const [index, along] of [-3.25, 0, 3.25].entries()) {
      const x = along * inwardZ - 6.29 * inwardX;
      const z = -along * inwardX - 6.29 * inwardZ;
      const tower = new THREE.Group();
      tower.name = side + ' floodlight array ' + (index + 1);
      tower.position.set(x, groundLevel(x, z), z);
      tower.rotation.y = heading;
      lampStructures.push(tower);
      box(tower, .28, .10, .25, '#aba8a2', 0, .05, 0);
      box(tower, .068, 1.54, .068, '#667686', 0, .80, 0);
      box(tower, .10, .24, .095, '#586675', 0, .22, 0);
      const rack = new THREE.Group();
      rack.position.set(0, 1.57, .04);
      rack.rotation.x = .23;
      tower.add(rack);
      box(rack, .79, .067, .085, '#5e6c79', 0, 0, 0);
      for (const row of [-1, 1]) {
        for (const column of [-1.5, -.5, .5, 1.5]) {
          const lamp = box(rack, .139, .075, .094, '#303942', column * .173, row * .051, .038);
          const lens = new THREE.Mesh(new THREE.BoxGeometry(.111, .054, .008), towerLenses);
          lens.position.z = .049;
          lamp.add(lens);
        }
      }
      const spot = new THREE.SpotLight('#ffe8c6', 0, 9, .83, .72, 2);
      tower.localToWorld(spot.position.set(0, 1.55, .11));
      tower.localToWorld(spot.target.position.set(-along * .15, .045, 2.10));
      scene.add(spot, spot.target);
      floodlights.push({ spot, lenses: towerLenses, intensity: 11 });
    }
  }
  const standBatches = [];
  for (const [color, matrices] of standInstances) {
    if (!standMaterials.has(color)) standMaterials.set(color, new THREE.MeshStandardMaterial({ color, roughness: .8 }));
    const batch = new THREE.InstancedMesh(standBoxGeometry, standMaterials.get(color), matrices.length);
    batch.name = 'Spectator stands';
    matrices.forEach((matrix, index) => batch.setMatrixAt(index, matrix));
    batch.computeBoundingSphere();
    batch.castShadow = true;
    batch.receiveShadow = true;
    standBatches.push(batch);
    scene.add(batch);
  }
  mergeInstancedByColor(scene, standBatches);

  // Orchard, hillside and rock clusters outside the playing area.
  // Use our own generator so decoration cannot affect the game or dice.
  let landscapeSeed = 43271;
  const rand = () => ((landscapeSeed = (Math.imul(1664525, landscapeSeed) + 1013904223) >>> 0) / 4294967296);
  const pick = list => list[Math.floor(rand()*list.length)];
  const orchard = new Map();
  const poly = new THREE.DodecahedronGeometry(1,0);
  const needle = new THREE.ConeGeometry(1,1,7);
  const shaft = new THREE.CylinderGeometry(.68,1,1,6);
  const stone = new THREE.IcosahedronGeometry(1);
  function piece(geo, color, x,y,z, sx,sy,sz, yaw=0) {
    if (!orchard.has(geo)) orchard.set(geo,[]);
    orchard.get(geo).push({color,x,y,z,sx,sy,sz,yaw});
  }
  function tree(x,z,size,kind) {
    const y = groundLevel(x,z);
    piece(shaft,'#73393d',x,y+.25*size,z,.084*size,.63*size,.084*size);
    if (kind===0) {
      for (let i=0;i<3;i++) {
        const r = size*(.345-.058*i);
        piece(needle,['#125459','#12846e','#59b971'][i],x,y+size*(.42+i*.23),z,r,.53*size,r,i);
      }
      return;
    }
    const [under,top] = [['#329d69','#8dcc58'],['#d74d68','#ff8e91'],['#ed7933','#ffca47'],['#118480','#4fc8a0']][kind-1];
    piece(poly,under,x,y+.56*size,z,.44*size,.36*size,.425*size,rand()*6);
    piece(poly,top,x-.07*size,y+.77*size,z+.04*size,.38*size,.37*size,.36*size,rand()*6);
    piece(poly,top,x+.27*size,y+.65*size,z,.22*size,.234*size,.237*size,rand()*6);
  }
  for (let side=0;side<4;side++) {
    const angle = side*Math.PI/2;
    const local = (a,d) => [Math.cos(angle)*a+Math.sin(angle)*d,Math.sin(angle)*a-Math.cos(angle)*d];
    for (let i=0; i<17; i++) {
      const [x,z]=local((i-8)*1.4,10.8+rand()*2.6);
      const h=(1.25+rand()*2.4)*(z>0?.62:1);
      piece(stone,pick(['#466584','#565480','#497b91','#556da3']),x,-.12,z,1.7+rand(),h,1.9+rand(),rand()*3);
      if (h>2.6) piece(stone,'#a5c8d4',x,h*.61,z,1.04,h*.44,1.1);
    }
    for (let k=0;k<12;k++) {
      const a = k*1.57-8.55+.8*rand(), d=7.3+rand()*1.3;
      const kind=pick(side===0?[1,2,2,2,0]:side===1?[1,3,3,0]:side===2?[0,4,1,1]:[0,0,4,4]);
      for (let j=0;j<5;j++) {
        const [x,z]=local(a+rand()*1.8-.9,d+rand()*2.65-1);
        if (z>5 && x> -1.65 && x<.32) continue;
        tree(x,z,(.53+rand()*.96)*(z>4?.84:1),j===4?0:kind);
      }
      for (let j=0;j<6;j++) {
        const [x,z]=local(a+rand()*2-.95,6.17+rand()*.8);
        if (z>5 && x> -1.65 && x<.32) continue;
        const size=.1+rand()*.27;
        piece(j%3?poly:stone,pick(j%3?['#197d62','#87bb42','#48a94a']:['#9da4bb','#c4bac7']),x,groundLevel(x,z)+size*.25,z,size*1.15,size*.83,size,rand()*6);
      }
    }
    // Low planter beds with warm flowers fill the free space outside each corner.
    for(const a of [-4.14,4.14]) {
      for (let j=0;j<11;j++) {
        const [x,z]=local(a+rand()*.84-.42,5.18+rand()*.42);
        const radius=.115+rand()*.14;
        const y=groundLevel(x,z);
        piece(poly,pick(['#2a8e61','#5aa941','#2ca297']),x,y+.04,z,radius,.18,radius);
        piece(stone,pick(['#ffe16d','#ff6970','#ffefdb']),x,y+.215,z,.055,.045,.055);
      }
    }
  }
  // Small clumps in unused grass between the circuit, the service roads and the tiles.
  for (let i=0;i<760;i++) {
    const x=rand()*6.86-3.43,z=rand()*6.86-3.43;
    if (frames.some(f=>(f.x-x)**2+(f.z-z)**2<(.25*f.widthScale+.15)**2)) continue;
    if (venueZones.some(zone=>{
      const [cx,cz]=mapToCircuit(...zone.map);
      return Math.abs(cx-x)<zone.size[0]*.5+.12 && Math.abs(cz-z)<zone.size[1]*.5+.12;
    })) continue;
    const y=groundLevel(x,z), r=.012+.02*rand();
    for (let n=0;n<3;n++) piece(needle,n===1?'#98cf52':'#408d50',x+n*.025,y+r*.55,z+rand()*.036,r,r*2,r);
    if(i%6===0) piece(stone,i%4?'#ffe778':'#fff1c8',x+.02,y+r*1.67,z+.02,.023,.015,.023);
  }
  for (const [geo,records] of orchard) {
    const mat=new THREE.MeshStandardMaterial({flatShading:true,roughness:.91});
    const batch=new THREE.InstancedMesh(geo,mat,records.length);
    const transform=new THREE.Object3D();
    records.forEach(({color,x,y,z,sx,sy,sz,yaw},i)=>{
      transform.position.set(x,y,z);
      transform.rotation.y=yaw;
      transform.scale.set(sx,sy,sz);
      transform.updateMatrix();
      batch.setMatrixAt(i,transform.matrix);
      batch.setColorAt(i,new THREE.Color(color));
    });
    batch.castShadow=geo===poly||geo===shaft;
    batch.receiveShadow=true;
    batch.name='Valley vegetation and rock';
    scene.add(batch);
  }
  // A pair of checkered pylons and a starting light gantry beside the start square.
  const gate=new THREE.Group();
  gate.position.set(-5.58,groundLevel(-5.58,4.10),4.10);
  scene.add(gate);
  const navy='#232548',cream='#fff7de', red='#ff3e4a',gold='#ffbe2a';
  for(const side of [-1,1]) {
    box(gate,.27,.19,.29,navy,.69*side,.095,0);
    box(gate,.15,.82,.17,cream,.69*side,.54,0);
    for(let j=0;j<3;j++) box(gate,.16,.11,.18,red,.69*side,.25+.22*j,0);
    box(gate,.28,.22,.24,gold,.69*side,.944,0);
  }
  box(gate,1.53,.29,.2,navy,0,.99,0);
  box(gate,1.66,.065,.25,red,0,1.16,0);
  for(let j=0;j<14;j++) for(let k=0;k<2;k++) {
    box(gate,.096,.092,.215,(j+k)%2?cream:navy,(j-6.5)*.096,1.017-.093*k,0);
  }
  for (let n=-2;n<=2;n++) box(gate,.105,.1,.14,n<0?red:'#69ff98',.14*n,.81,0);
  // Corner tyre stacks are outside the dice area.
  for (const [x,z] of [[-5.2,-4.28],[5.17,-4.28],[5.17,4.28],[-4.3,5.79]]) {
    for (let i=0;i<5;i++) for (let j=0;j<3;j++) {
      const hoop=new THREE.Mesh(new THREE.TorusGeometry(.102,.043,6,14),
        boxMaterials.get(i%2?red:navy));
      hoop.rotation.x=Math.PI/2;
      hoop.position.set(x+(i-2)*.287,.054+j*.086,z);
      hoop.castShadow=hoop.receiveShadow=true;
      scene.add(hoop);
    }
  }
  const outfits = ['#ff4865', '#4599ff', '#9564fc', '#26ce94', '#f461bd', '#eef6ff', '#ff8549', '#22cddd'];
  const skinTones = ['#dca786', '#997050', '#ad775b', '#efbea2'];
  const crowdMaterial = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  crowdMaterial.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
      'outgoingLight = mix(outgoingLight, diffuseColor.rgb * 0.80, 0.42);\n#include <opaque_fragment>');
  };
  const headMaterial = crowdMaterial.clone();
  headMaterial.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 crowdHead;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n crowdHead = position;');
    shader.fragmentShader = 'varying vec3 crowdHead;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float hairline = 0.38 + 0.21 * crowdHead.z + 0.11 * crowdHead.x;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.066, 0.031, 0.025),
        smoothstep(hairline - 0.035, hairline + 0.035, crowdHead.y));
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
      'outgoingLight = mix(outgoingLight, diffuseColor.rgb * 0.80, 0.42);\n#include <opaque_fragment>');
  };
  const torsos = new THREE.InstancedMesh(new THREE.CylinderGeometry(.38, .5, 1, 6, 1, true), crowdMaterial, spectators.length);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 3), headMaterial, spectators.length);
  torsos.name = 'Spectator outfits';
  heads.name = 'Spectator heads';
  const spectatorTransform = new THREE.Object3D();
  const spectatorColor = new THREE.Color();
  for (const [index, { point, heading, hash }] of spectators.entries()) {
    const size = .90 + .18 * Math.sin(hash);
    spectatorTransform.position.copy(point);
    spectatorTransform.position.y += .030 * size;
    spectatorTransform.rotation.y = heading;
    spectatorTransform.scale.set(.070 * size, .060 * size, .046 * size);
    spectatorTransform.updateMatrix();
    torsos.setMatrixAt(index, spectatorTransform.matrix);
    torsos.setColorAt(index, spectatorColor.set(outfits[(index * 13 + Math.floor(index / 7)) % outfits.length]));
    spectatorTransform.position.y += .055 * size;
    spectatorTransform.scale.set(.035 * size, .037 * size, .034 * size);
    spectatorTransform.updateMatrix();
    heads.setMatrixAt(index, spectatorTransform.matrix);
    heads.setColorAt(index, spectatorColor.set(skinTones[(index + Math.floor(index / 5)) % skinTones.length]));
  }
  torsos.computeBoundingSphere();
  heads.computeBoundingSphere();
  scene.add(torsos, heads);
  renderer.domElement.dataset.stands = String(perimeter.length * 2);
  renderer.domElement.dataset.spectators = String(spectators.length);
  renderer.domElement.dataset.perimeterLamps = String(perimeter.length * 3);
  // Low, offset mounting and downward aim keep light on the asphalt.
  const litSectors = [];
  const trackLenses = new THREE.MeshStandardMaterial({
    color: '#e8eee5', emissive: '#fff4db', emissiveIntensity: 0, roughness: .42,
  });
  for (const fraction of [.04, .18, .36, .52, .69, .85]) {
    let placement;
    for (const shift of [0, -.40, .40, -.80, .80, -1.2, 1.2]) {
      const distance = circuit.length * fraction + shift;
      const frame = circuit.sample(distance);
      for (const side of [1, -1]) {
        const [x, z] = roadEdge(frame, side * .51);
        if (Math.max(Math.abs(x), Math.abs(z)) > 3.37 ||
          frames.some(near => Math.hypot(x - near.x, z - near.z) < .28 * near.widthScale) ||
          diceColliders.some(({ center, halfExtents }) =>
            Math.abs(x - center[0]) < halfExtents[0] + .13 &&
            Math.abs(z - center[2]) < halfExtents[2] + .13)) continue;
        placement = { x, z, distance };
        break;
      }
      if (placement) break;
    }
    if (!placement) continue;
    const { x, z, distance } = placement;
    const ground = groundLevel(x, z);
    const aim = circuit.sample(distance + .39);
    const mast = new THREE.Group();
    mast.name = 'Trackside LED array';
    mast.position.set(x, ground, z);
    mast.rotation.y = Math.atan2(aim.x - x, aim.z - z);
    lampStructures.push(mast);
    box(mast, .15, .045, .13, '#797f94', 0, .023, 0);
    box(mast, .035, 1.08, .035, '#596577', 0, .565, 0);
    box(mast, .22, .037, .036, '#596577', 0, 1.085, .018);
    const lenses = trackLenses;
    for (const offset of [-.062, .062]) {
      const housing = box(mast, .102, .057, .071, '#303945', offset, 1.066, .061);
      housing.rotation.x = .72;
      const lens = new THREE.Mesh(new THREE.PlaneGeometry(.085, .036), lenses);
      lens.position.z = .037;
      housing.add(lens);
    }
    const spot = new THREE.SpotLight('#fff3df', 0, 3.9, .91, .77, 2);
    spot.position.set(x, ground + 1.06, z);
    spot.target.position.set(aim.x, aim.y, aim.z);
    scene.add(spot, spot.target);
    floodlights.push({ spot, lenses, intensity: 7.1 });
    diceColliders.push({ center: [x, ground + .55, z], halfExtents: [.027, .54, .027] });
    litSectors.push([x, z]);
  }
  diceSurface.dropSpots = diceSurface.dropSpots.filter(([x, z]) =>
    litSectors.every(([mx, mz]) => Math.max(Math.abs(mx - x), Math.abs(mz - z)) > .35));
  // Group identical lamp parts by material and shadow flags.
  const lampBatches = new Map();
  const lampScale = new THREE.Matrix4();
  for (const structure of lampStructures) {
    structure.updateMatrixWorld(true);
    structure.traverse(mesh => {
      if (!mesh.isMesh) return;
      const { width, height, depth } = mesh.geometry.parameters;
      const key = [mesh.material.color.getHex(), mesh.material.emissive.getHex(),
        mesh.castShadow, mesh.receiveShadow, mesh.geometry.type].join(':');
      const entry = lampBatches.get(key) ?? { mesh, matrices: [] };
      entry.matrices.push(new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld,
        lampScale.makeScale(width, height, depth ?? 1)));
      lampBatches.set(key, entry);
      mesh.geometry.dispose();
    });
  }
  const lampPlane = new THREE.PlaneGeometry();
  for (const { mesh, matrices } of lampBatches.values()) {
    const geometry = mesh.geometry.type === 'PlaneGeometry' ? lampPlane : standBoxGeometry;
    const batch = new THREE.InstancedMesh(geometry, mesh.material, matrices.length);
    matrices.forEach((matrix, index) => batch.setMatrixAt(index, matrix));
    batch.computeBoundingSphere();
    batch.castShadow = mesh.castShadow;
    batch.receiveShadow = mesh.receiveShadow;
    scene.add(batch);
  }
  renderer.domElement.dataset.trackLamps = String(litSectors.length);
  let diceWorker;
  let pendingThrow;
  let throwSequence = 0;
  if (typeof Worker === 'function') {
    try {
      diceWorker = new Worker(new URL('./dice-worker.mjs', import.meta.url), { type: 'module' });
      diceWorker.onmessage = ({ data }) => {
        if (pendingThrow?.id !== data.id) return;
        const { solve, resolve, timeout } = pendingThrow;
        clearTimeout(timeout);
        pendingThrow = undefined;
        if (data.result) renderer.domElement.dataset.diceSolver = "worker";
        resolve(data.result ?? solve());
      };
      diceWorker.onerror = () => {
        diceWorker.terminate();
        diceWorker = undefined;
        const request = pendingThrow;
        pendingThrow = undefined;
        if (request) {
          clearTimeout(request.timeout);
          request.resolve(request.solve());
        }
      };
      const { level, ...surfaceData } = diceSurface;
      diceWorker.postMessage({ colliders: diceColliders, surfaceData });
    } catch {
      diceWorker?.terminate();
      diceWorker = undefined;
    }
  }
  function solveThrow(launch) {
    const solve = () => {
      renderer.domElement.dataset.diceSolver = "main thread";
      return makeInfieldThrow(CANNON, launch, visualRandom, diceColliders, diceSurface);
    };
    if (!diceWorker) return Promise.resolve(solve());
    return new Promise(resolve => {
      const id = ++throwSequence;
      const timeout = setTimeout(() => {
        if (pendingThrow?.id !== id) return;
        pendingThrow = undefined;
        diceWorker?.terminate();
        diceWorker = undefined;
        resolve(solve());
      }, 2500);
      pendingThrow = { id, solve, resolve, timeout };
      diceWorker.postMessage({ id, launch });
    });
  }
  mergeBySignature(scene, scene.children.slice(boardGeometryStart));
  batchStaticShadows(scene, performanceProbe);
  const die = createDieModel();
  batchMeshes(die, [...die.children]);
  die.visible = false;
  scene.add(die);
  const helmetShell = new THREE.SphereGeometry(1, 14, 10);
  const helmetVisor = new THREE.SphereGeometry(1, 12, 5, .31, Math.PI - .62, .92, .66);
  const helmetRim = new THREE.CylinderGeometry(.169, .147, .045, 14);
  const helmetColors = colors;
  const helmetSunDirection = { value: new THREE.Vector3() };
  const helmetSolar = { value: new THREE.Color() };
  const helmetSunVisibility = { value: 1 };
  const helmetNight = { value: 0 };
  const helmetLightPosition = new THREE.Vector3();
  const shadowLightRay = new THREE.Vector3();
  // Precompute spotlight axes once. The lamps remain fixed as their intensity fades with time of day.
  const shadowLights = floodlights.map(({ spot, intensity }) => ({
    position: spot.position,
    axis: spot.target.position.clone().sub(spot.position).normalize(),
    cutoff: Math.cos(spot.angle),
    inner: Math.cos(spot.angle * (1 - spot.penumbra)),
    intensity,
    distance: spot.distance,
  }));

  function updateHelmetShadows() {
    helmetShadowStrength.value = (boardVisible ? helmetNight.value : 0) * (1 - .28 * weatherBlend.rain);
    if (helmetShadowStrength.value <= .005) return;
    markers.forEach((marker, index) => {
      const shadow = helmetShadows.value[index];
      shadow.w = 0;
      if (!marker.visible) return;
      const { x, y, z } = marker.position;
      let source;
      let best = 0;
      for (const light of shadowLights) {
        shadowLightRay.set(x - light.position.x, .208 - light.position.y, z - light.position.z);
        const distance = shadowLightRay.length();
        if (distance >= light.distance || distance <= .001 || light.position.y <= .208) continue;
        const cone = shadowLightRay.dot(light.axis) / distance;
        const score = light.intensity * THREE.MathUtils.smoothstep(cone, light.cutoff, light.inner)
          / Math.max(.35, distance * distance);
        if (score > best) {
          best = score;
          source = light.position;
        }
      }
      if (!source) return;
      const lift = Math.max(0, y - .28);
      const ratio = Math.min(.45, (.10 * marker.scale.y + lift * .65) / (source.y - .208));
      const radius = .25 * marker.scale.x + lift * .15;
      shadow.set(x + (x - source.x) * ratio, z + (z - source.z) * ratio, 1 / (radius * radius),
        Math.min(.52, best * .42) / (1 + lift * 2.7));
    });
  }

  // Only the helmet materials filter sunlight and blur the prefiltered sky.
  const helmetDirectLights = THREE.ShaderChunk.lights_fragment_begin.replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= helmetSunVisibility;',
  );
  const helmetIndirectLights = THREE.ShaderChunk.lights_fragment_maps.replace(
    'getIBLRadiance( geometryViewDir, geometryNormal, material.roughness )',
    'getIBLRadiance( geometryViewDir, geometryNormal, mix(0.72, material.roughness, helmetSunVisibility) )',
  );

  function addHelmetHighlights(material, lamps, strength) {
    material.onBeforeCompile = shader => {
      shader.uniforms.helmetSunDirection = helmetSunDirection;
      shader.uniforms.helmetSolar = helmetSolar;
      shader.uniforms.helmetSunVisibility = helmetSunVisibility;
      shader.uniforms.helmetNight = helmetNight;
      shader.uniforms.helmetLamps = lamps;
      shader.uniforms.helmetSpecularStrength = { value: strength };
      shader.fragmentShader = [
        'uniform vec3 helmetSunDirection;',
        'uniform vec3 helmetSolar;',
        'uniform float helmetSunVisibility;',
        'uniform float helmetNight;',
        'uniform vec4 helmetLamps[4];',
        'uniform float helmetSpecularStrength;',
        shader.fragmentShader,
      ].join('\n');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <lights_fragment_begin>', helmetDirectLights)
        .replace('#include <lights_fragment_maps>', helmetIndirectLights);
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', [
        'vec3 helmetRay = reflect(-geometryViewDir, normal);',
        'float sunAlignment = dot(helmetRay, helmetSunDirection);',
        'float sunSpot = 0.23 * smoothstep(0.973, 0.997, sunAlignment)',
        '  + 0.77 * smoothstep(0.994, 0.9997, sunAlignment);',
        'vec3 helmetGlints = helmetSunVisibility * helmetSolar * sunSpot * smoothstep(0.0, 0.27, dot(normal, helmetSunDirection));',
        'if (helmetNight > 0.015) {',
        '  for (int i = 0; i < 4; i++) {',
        '    vec3 offset = helmetLamps[i].xyz + vViewPosition;',
        '    float rangeSquared = max(dot(offset, offset), 0.01);',
        '    vec3 lampDirection = offset * inversesqrt(rangeSquared);',
        '    float alignment = dot(helmetRay, lampDirection);',
        '    float lobe = 0.30 * smoothstep(0.978, 0.997, alignment)',
        '      + 0.70 * smoothstep(0.992, 0.9996, alignment);',
        '    float facing = smoothstep(0.0, 0.25, dot(normal, lampDirection));',
        '    float falloff = 1.0 / (1.0 + rangeSquared * 0.085);',
        '    helmetGlints += vec3(1.0, 0.87, 0.70) * lobe * facing * falloff * helmetLamps[i].w * helmetNight;',
        '  }',
        '}',
        'outgoingLight += helmetGlints * helmetSpecularStrength;',
        '#include <opaque_fragment>',
      ].join('\n'));
    };
  }

  function updateHelmetHighlights() {
    helmetSunDirection.value.copy(sun.position).sub(sun.target.position)
      .transformDirection(camera.matrixWorldInverse);
    if (helmetNight.value <= .015) return;
    for (const marker of markers) {
      if (!marker.visible) continue;
      const probe = marker.userData.probe;
      if (probe.center.distanceToSquared(marker.position) > .20 ** 2) {
        probe.center.copy(marker.position);
        probe.sources = floodlights.toSorted((a, b) =>
          a.spot.position.distanceToSquared(probe.center) - b.spot.position.distanceToSquared(probe.center))
          .slice(0, 4);
      }
      probe.sources.forEach(({ spot, intensity }, i) => {
        helmetLightPosition.copy(spot.position).applyMatrix4(camera.matrixWorldInverse);
        probe.lamps.value[i].set(helmetLightPosition.x, helmetLightPosition.y, helmetLightPosition.z,
          intensity * .26);
      });
    }
  }
  const helmetTrim = new THREE.MeshStandardMaterial({ color: '#1b1530', roughness: .66 });
  const markerScreenPoint = new THREE.Vector3();
  function projectMarker(index) {
    const marker = markers[index];
    markerScreenPoint.copy(marker.position);
    markerScreenPoint.y += .31 * marker.scale.y;
    markerScreenPoint.project(camera);
    return [(markerScreenPoint.x + 1) * 50, (1 - markerScreenPoint.y) * 50];
  }
  const helmetHeadings = [-.7, -.18, .36, .85];
  const pickHelmetHeading = index =>
    helmetHeadings[index] + THREE.MathUtils.randFloat(-Math.PI / 4, Math.PI / 4);
  const markers = helmetColors.map((color, index) => {
    const marker = new THREE.Group();
    marker.name = 'Helmet ' + String(index + 1).padStart(2, '0');
    marker.userData.heading = helmetHeadings[index];
    marker.rotation.y = marker.userData.heading;
    marker.visible = false;
    const lamps = { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, 0)) };
    marker.userData.probe = { lamps, center: new THREE.Vector3(Infinity, Infinity, Infinity), sources: [] };
    marker.userData.shell = new THREE.MeshStandardMaterial({ color, roughness: .085, metalness: .91 });
    marker.userData.visor = new THREE.MeshStandardMaterial({
      color: '#252d3b', roughness: .032, metalness: 1,
    });
    addHelmetHighlights(marker.userData.shell, lamps, .74);
    addHelmetHighlights(marker.userData.visor, lamps, 1.15);
    const shell = new THREE.Mesh(helmetShell, marker.userData.shell);
    shell.position.y = .109;
    shell.scale.set(.178, .177, .186);
    shell.castShadow = shell.receiveShadow = true;
    marker.add(shell);
    const visor = new THREE.Mesh(helmetVisor, marker.userData.visor);
    visor.position.y = .105;
    visor.scale.set(.189, .18, .198);
    marker.add(visor);
    const rim = new THREE.Mesh(helmetRim, helmetTrim);
    rim.position.y = -.044;
    rim.scale.z = 1.08;
    marker.add(rim);
    box(marker, .065, .013, .019, '#2a2b36', 0, .068, .18);

    // Twin ivory racing stripes, visor pivots and a moulded chin spoiler.
    const stripes = new THREE.MeshStandardMaterial({ color: '#fff6db', roughness: .32, metalness: .28 });
    for (const side of [-1, 1]) {
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(.158, .009, 5, 44), stripes);
      stripe.rotation.y = Math.PI / 2;
      stripe.position.set(.085 * side, .109, 0);
      stripe.scale.set(1.055, 1, 1);
      marker.add(stripe);
      const pivot = new THREE.Mesh(new THREE.CylinderGeometry(.021,.021,.012,12), stripes);
      pivot.position.set(.178*side,.16,.044);
      pivot.rotation.z = Math.PI/2;
      marker.add(pivot);
    }
    const lip = new THREE.Mesh(new THREE.SphereGeometry(1,16,8),marker.userData.shell);
    lip.position.set(0,.036,.123);
    lip.scale.set(.127,.044,.079);
    marker.add(lip);
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 92;
    const ctx = canvas.getContext('2d');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '80px "Lilita One", Arial, sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#1b1530';
    ctx.fillStyle = '#ffffff';
    const number = String(index + 1).padStart(2, '0');
    ctx.strokeText(number, 64, 49, 113);
    ctx.fillText(number, 64, 49, 113);
    const numberTexture = new THREE.CanvasTexture(canvas);
    numberTexture.colorSpace = THREE.SRGBColorSpace;
    const numberMaterial = new THREE.MeshBasicMaterial({
      map: numberTexture, transparent: true, alphaTest: .35, toneMapped: false,
    });
    marker.userData.raceNumber = numberMaterial;
    const numberGeometry = new THREE.PlaneGeometry(.113, .081);
    for (const side of [-1, 1]) {
      const numeral = new THREE.Mesh(numberGeometry, numberMaterial);
      numeral.position.set(side * .173, .12, -.052);
      numeral.rotation.y = side * 1.86;
      marker.add(numeral);
      box(marker, .014, .027, .029, '#3f4656', side * .173, .163, .041);
    }
    const crownGeometry = new THREE.PlaneGeometry(.166, .119, 5, 4);
    crownGeometry.rotateX(-Math.PI / 2);
    const crownVertices = crownGeometry.attributes.position;
    for (let i = 0; i < crownVertices.count; i++) {
      const x = crownVertices.getX(i);
      const z = crownVertices.getZ(i) - .021;
      const dome = Math.sqrt(1 - (x / .178) ** 2 - (z / .186) ** 2);
      crownVertices.setXYZ(i, x, .112 + dome * .177, z);
    }
    marker.add(new THREE.Mesh(crownGeometry, numberMaterial));
    marker.traverse(mesh => {
      if (mesh.isMesh && mesh !== shell) mesh.castShadow = false;
    });
    batchMeshes(marker, [...marker.children]);
    mergeBySignature(marker, [...marker.children]);
    scene.add(marker);
    return marker;
  });

  const raceFaces = Object.fromEntries(['pass', 'passed', 'alert', 'sweat'].map(kind => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = '#29364d';
    ctx.lineWidth = 5;
    ctx.fillStyle = '#fff9e6';
    ctx.beginPath();
    ctx.roundRect(8, 8, 112, 95, 29);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(48, 101);
    ctx.lineTo(61, 119);
    ctx.lineTo(74, 101);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(49, 101);
    ctx.lineTo(72, 101);
    ctx.strokeStyle = '#fff9e6';
    ctx.stroke();

    ctx.fillStyle = kind === 'alert' ? '#ff9874' : '#ffd267';
    ctx.beginPath();
    ctx.arc(61, 55, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#29364d';
    ctx.fillStyle = '#29364d';
    if (kind === 'pass') {
      ctx.beginPath();
      ctx.moveTo(38, 51); ctx.quadraticCurveTo(44, 42, 52, 51);
      ctx.moveTo(68, 51); ctx.quadraticCurveTo(75, 42, 83, 51);
      ctx.moveTo(45, 63); ctx.quadraticCurveTo(61, 87, 78, 63);
      ctx.stroke();
    } else {
      for (const x of [46, 73]) {
        ctx.beginPath();
        ctx.ellipse(x, 50, 3.5, kind === 'sweat' ? 4.5 : 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      if (kind === 'sweat') {
        ctx.moveTo(50, 69); ctx.quadraticCurveTo(62, 62, 72, 69);
        ctx.stroke();
        ctx.fillStyle = '#37aee2';
        ctx.beginPath();
        ctx.moveTo(96, 32); ctx.quadraticCurveTo(79, 52, 91, 56);
        ctx.quadraticCurveTo(106, 58, 96, 32); ctx.fill();
      } else {
        ctx.ellipse(61, 69, kind === 'alert' ? 10 : 7, 9, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return [kind, texture];
  }));

  const cameraRight = new THREE.Vector3(offset.z, 0, -offset.x).normalize();

  function raceReaction(effect, kind, now, horizontalOffset = 0) {
    if (now < effect.reactionAt + 2100 &&
      !(kind === 'pass' || kind === 'passed')) return;
    if (now < effect.reactionAt + 700 && effect.reactionKind === kind) return;
    effect.reactionAt = now;
    effect.reactionKind = kind;
    effect.reactionOffset = horizontalOffset;
    effect.bubble.material.map = raceFaces[kind];
  }

  let raceControl = createRaceControl();
  const bikes = colors.map((color, index) => {
    const bike = new THREE.Group();
    bike.name = 'Race Bike ' + (index + 1);
    bike.scale.set(carScale * 1.52, carScale * 1.38, carScale * 1.28);
    const parts = buildSuperbike(color);
    for (const group of Object.values(parts)) {
      mergeBySignature(group, [...group.children]);
      bike.add(group);
    }
    bike.userData.parts = parts;
    // Drape the player's helmet number over the leather hump on the rider's back.
    const bib = new THREE.PlaneGeometry(.073,.052,10,8);
    const vertices = bib.getAttribute('position');
    for (let j=0; j<vertices.count; j++) {
      const x = vertices.getX(j), z = vertices.getY(j) - .035;
      const y = .0445 * Math.sqrt(Math.max(0,1 - (x/.054)**2 - (z/.097)**2));
      vertices.setXYZ(j,-x,y,z);
    }
    // A rider seen from behind faces +Z, with screen right along -X.
    const back = new THREE.Mesh(bib, markers[index].userData.raceNumber.clone());
    back.material.side = THREE.DoubleSide;
    back.position.set(0,.197,-.04);
    back.rotation.x = -.45;
    bike.add(back);
    const tailLens = new THREE.Mesh(new THREE.BoxGeometry(.033, .009, .006), rearLenses);
    tailLens.position.set(0, .163, -.212);
    bike.add(tailLens);
    const rearHalo = new THREE.Sprite(tailGlow);
    rearHalo.position.set(0, .163, -.23);
    rearHalo.scale.set(.19, .19, .19);
    bike.add(rearHalo);
    scene.add(bike);
    const bubble = new THREE.Sprite(new THREE.SpriteMaterial({
      map: raceFaces.sweat, transparent: true, depthWrite: false, toneMapped: false,
    }));
    bubble.name = 'Race reaction ' + (index + 1);
    bubble.layers.set(1);
    bubble.visible = false;
    scene.add(bubble);
    return { bike, bubble, rearHalo, racer: createRaceDriver(circuit, raceGridDistance(circuit, index)),
      reactionAt: -Infinity, reactionOffset: 0, reactionKind: 'sweat', nextSweat: Infinity, speed: 1, until: 0,
      previousVelocity: 1.9, smokeSide: 1, nextPuff: 0 };
  });
  const tyreSmoke = createTyreSmoke(scene);

  const hops = new Map();
  const warpDuration = 1050;
  let warp;
  const portalGeometry = new THREE.RingGeometry(.36, .43, 32);
  const portals = [0, 1].map(() => {
    const material = new THREE.MeshBasicMaterial({
      color: '#66fbe2', transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const portal = new THREE.Mesh(portalGeometry, material);
    portal.rotation.x = -Math.PI / 2;
    portal.visible = false;
    scene.add(portal);
    return portal;
  });

  function warpProgress(now) {
    return warp ? THREE.MathUtils.clamp(((warp.pausedAt ?? now) - warp.start) / warpDuration, 0, 1) : 0;
  }

  function setWarpPaused(paused) {
    turnPaused = paused;
    if (!warp) return;
    const now = performance.now();
    if (paused) warp.pausedAt ??= now;
    else if (warp.pausedAt !== undefined) {
      warp.start += now - warp.pausedAt;
      warp.pausedAt = undefined;
    }
  }
  let oldTime = performance.now();
  function resize() {
    const { clientWidth: width, clientHeight: height } = viewport;
    camera.aspect = Math.max(.1, width / Math.max(1, height));
    overviewDistance = Math.max(21.8, 23.8 / camera.aspect);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    postEffects.resize();
    tyreSmoke.resize(renderer.domElement.height);
  }
  new ResizeObserver(resize).observe(viewport);
  resize();

  function setBoardVisible(enabled) {
    boardVisible = enabled;
    arriving = enabled && !reduceMotion.matches;
    tiles.visible = tileFaces.visible = enabled;
    tilesNeedUpdate = true;
    if (!enabled) {
      die.visible = false;
      for (const marker of markers) marker.visible = false;
    }
  }

  function boardLift(id, now) {
    if (reduceMotion.matches) return 0;
    const elapsed = now - boardArrival - (id % 7) * tileStagger;
    const progress = THREE.MathUtils.clamp(elapsed / tileDrop, 0, 1);
    return (1 - THREE.MathUtils.smoothstep(progress, 0, 1)) * 2.25;
  }

  renderer.setAnimationLoop(now => {
    if (!boardVisible) { oldTime = now; return; }
    performanceProbe?.begin(now);
    if (boardVisible && !arriving) updateRenderScale(now - oldTime);
    const dt = Math.max(0, Math.min(.05, (now - oldTime) / 1000));
    oldTime = now;
    updateLighting(dt);
    updateWeather(dt);
    const activeBikes = bikes.slice(0, state.players.length);
    const weatherPace = weatherTypes[state.weather ?? 'sunny'].raceSpeed;
    // Bike level and race form set each bike's pace, so the next Grand Prix leader looks fast on track.
    const speeds = activeBikes.map((entry, i) => (now < entry.until ? entry.speed : 1) *
      (1 + (state.players[i].upgrades ?? 0) * .07 + (state.players[i].form ?? 0) * .03));
    const racers = activeBikes.map(entry => entry.racer);
    const ranking = rankPlayers(state.players).map(player => player.id - 1);
    const events = updateRace(circuit, racers, dt, ranking, raceControl, speeds, weatherPace);
    if (boardVisible) {
      for (const { index, other, kind } of events) {
        let shift = 0;
        if (other !== undefined) {
          const a = racers[index].pose;
          const b = racers[other].pose;
          const screenDelta = (a.x - b.x) * cameraRight.x + (a.z - b.z) * cameraRight.z;
          shift = (screenDelta === 0 ? Math.sign(index - other) : Math.sign(screenDelta)) * .19;
        }
        raceReaction(activeBikes[index], kind, now, shift);
      }
    }
    const standing = racers.map(racer => racer.progress).sort((a, b) => b - a);
    const lastPlace = standing.at(-1);
    for (let i = 0; i < bikes.length; i++) {
      const effect = bikes[i];
      const { bike, bubble, rearHalo, racer } = effect;
      bike.visible = i < activeBikes.length && !state.players[i].eliminated;
      const level = state.players[i]?.upgrades ?? 0;
      if (effect.tier !== level) {
        effect.tier = level;
        setBikeLevel(bike.userData.parts, level);
      }
      bubble.visible = false;
      if (!bike.visible) continue;
      rearHalo.visible = tailGlow.opacity > .015;
      const { pose, drive } = racer;
      const tyreContactLift = -.006 + .010 * (1 - Math.cos(pose.lean));
      bike.position.set(pose.x, pose.y + tyreContactLift, pose.z);
      bike.rotation.set(pose.pitch, pose.yaw, pose.lean, 'YXZ');
      const drift = Math.abs(drive.slip);
      const braking = effect.previousVelocity - drive.velocity > Math.max(.022, dt * 2.1);
      effect.previousVelocity = drive.velocity;
      if (boardVisible && !reduceMotion.matches && !drive.airborne && drive.velocity > .55 &&
          (braking || drift > .125) && now >= effect.nextPuff) {
        tyreSmoke.emit(pose, braking ? .29 : .23, effect.smokeSide);
        effect.smokeSide *= -1;
        effect.nextPuff = now + (braking ? 88 : 130);
      }
      if (boardVisible && racer.progress === lastPlace && standing[0] - lastPlace > 1.5 && now >= effect.nextSweat) {
        effect.nextSweat = now + 6500;
        raceReaction(effect, 'sweat', now);
      }
      const age = now - effect.reactionAt;
      if (boardVisible && age >= 0 && age < 790) {
        const start = Math.min(1, age / 225);
        const bounce = reduceMotion.matches ? 1 : 1 + 2.1 * (start - 1) ** 3 + 1.1 * (start - 1) ** 2;
        bubble.visible = true;
        bubble.scale.setScalar(.34 * bounce);
        bubble.material.opacity = 1 - THREE.MathUtils.smoothstep(age, 570, 790);
        bubble.position.set(pose.x, pose.y + .26 + (reduceMotion.matches ? 0 : .08 * start), pose.z)
          .addScaledVector(cameraRight, effect.reactionOffset);
      }
    }
    tyreSmoke.update(dt);
    const offsets = getMarkerOffsets(state.players);
    const warpT = warpProgress(now);
    const animatingWarp = state.phase === 'teleporting' && Boolean(warp) && !reduceMotion.matches;
    for (const [index, portal] of portals.entries()) {
      const local = index ? (warpT - .53) / .47 : warpT / .42;
      portal.visible = animatingWarp && local > 0 && local < 1;
      if (!portal.visible) continue;
      const [x, z] = index ? position(state.players[warp.index].tileId) : position(warp.fromTileId);
      portal.position.set(x, .211, z);
      portal.scale.setScalar(.68 + local * .67);
      portal.material.opacity = Math.sin(Math.PI * local) * .85;
    }
    let pressedTile;
    let pressDepth = 0;
    markers.forEach((marker, i) => {
      const player = state.players[i];
      marker.visible = boardVisible && Boolean(player && !player.eliminated);
      if (!marker.visible) return;
      const pieceElapsed = now - boardArrival - boardSettledAt - i * pieceStagger;
      const falling = arriving && !reduceMotion.matches;
      if (falling && pieceElapsed < 0) {
        marker.visible = false;
        return;
      }
      const active = i === state.currentPlayerIndex && state.phase !== 'finished';
      const [x, z] = position(player.tileId);
      const hop = hops.get(i);
      const [dx, dz] = offsets.get(player.id);
      const targetScale = active ? 1.22 : .9;
      const visual = marker.userData;
      if (!visual.resize || reduceMotion.matches) {
        visual.resize = { from: targetScale, to: targetScale, start: now };
      } else if (visual.resize.to !== targetScale) {
        visual.resize = { from: visual.scale, to: targetScale, start: now };
      }
      const resize = visual.resize;
      const sizeProgress = THREE.MathUtils.smoothstep(now - resize.start, 0, 310);
      const scale = visual.scale = THREE.MathUtils.lerp(resize.from, resize.to, sizeProgress);
      let stretch = 0;
      if (animatingWarp && warp.index === i) {
        const travel = easeInOut(warpT);
        const lift = Math.sin(Math.PI * warpT);
        marker.position.set(
          THREE.MathUtils.lerp(warp.from.x, x + dx, travel),
          .28 + lift * warp.height,
          THREE.MathUtils.lerp(warp.from.z, z + dz, travel),
        );
        marker.rotation.y = THREE.MathUtils.lerp(warp.headingFrom, warp.headingTo, travel);
        stretch = .24 * lift;
      } else if (hop) {
        const progress = THREE.MathUtils.clamp((now - hop.start) / 285, 0, 1);
        const flight = Math.min(1, progress / .7);
        const landing = Math.max(0, (progress - .7) / .3);
        const arc = 4 * flight * (1 - flight);
        const impact = THREE.MathUtils.smoothstep(landing, 0, .16)
          * (1 - THREE.MathUtils.smoothstep(landing, .16, .86));
        stretch = progress < .7 ? arc * .16 : -impact * .28;
        if (progress >= .7) {
          pressedTile = player.tileId;
          pressDepth = impact * .073;
        }
        const travel = THREE.MathUtils.smoothstep(flight, 0, 1);
        marker.rotation.y = THREE.MathUtils.lerp(hop.headingFrom, hop.headingTo, travel);
        marker.position.set(
          THREE.MathUtils.lerp(hop.x, x + dx, travel),
          .28 + arc * .36 - pressDepth + stretch * scale * .055,
          THREE.MathUtils.lerp(hop.z, z + dz, travel),
        );
        if (progress === 1) hops.delete(i);
      } else {
        marker.rotation.y = visual.heading;
        const ease = marker.userData.tileId === player.tileId && !reduceMotion.matches
          ? 1 - Math.exp(-dt * 17) : 1;
        marker.position.x = THREE.MathUtils.lerp(marker.position.x, x + dx, ease);
        marker.position.z = THREE.MathUtils.lerp(marker.position.z, z + dz, ease);
        const progress = falling ? THREE.MathUtils.clamp(pieceElapsed / pieceDrop, 0, 1) : 1;
        marker.position.y = .28 + (1 - progress * progress) * 1.58;
      }
      marker.userData.tileId = player.tileId;
      const width = scale * (1 - stretch * .45);
      marker.scale.set(width, scale * (1 + stretch), width);
    });
    const current = state.players[state.currentPlayerIndex].tileId;
    if (activeTileIndex !== current) {
      if (activeTileIndex >= 0) tileHighlight.setX(activeTileIndex, 0);
      tileHighlight.setX(current, 1);
      tileHighlight.needsUpdate = true;
      activeTileIndex = current;
    }
    if (boardVisible && (arriving || pressedTile !== undefined || tilesNeedUpdate)) {
      tilesNeedUpdate = arriving || pressedTile !== undefined;
      tilePositions.forEach((point, i) => {
        tileTransform.position.set(point.x, .1 + boardLift(i, now) - (i === pressedTile ? pressDepth : 0), point.z);
        tileTransform.rotation.set(0, 0, 0);
        tileTransform.updateMatrix();
        tiles.setMatrixAt(i, tileTransform.matrix);
        tileTransform.position.y += .108;
        tileTransform.rotation.set(-Math.PI / 2, 0, -(Math.ceil(i / 7) % 4) * Math.PI / 2);
        tileTransform.updateMatrix();
        tileFaces.setMatrixAt(i, tileTransform.matrix);
      });
      tiles.instanceMatrix.needsUpdate = tileFaces.instanceMatrix.needsUpdate = true;
      tiles.boundingSphere = null;
    }
    const phase = state.phase;
    const choice = phase === 'awaitingBoost';
    const baseDestination = (current + state.steps) % board.length;
    const boostDestination = (baseDestination + 1) % board.length;
    placeRouteMark(0,current,!arriving && !rideAlong && phase==='awaitingRoll',now);
    placeRouteMark(1,baseDestination,choice,now);
    placeRouteMark(2,boostDestination,choice,now);
    const rolling = phase === 'rolling' && Boolean(throwMotion);
    const event = phase === 'awaitingEvent';
    const tracking = phase === 'moving' || phase === 'landing' || animatingWarp;
    const riding = rideAlong && phase === 'awaitingRoll' && !arriving;
    const mode = choice ? 'choice' : riding ? 'ride' : rolling ? 'roll' : event ? 'event'
      : tracking ? 'follow' : overview || !hasStarted || phase === 'finished' ? 'overview' : 'follow';
    const marker = markers[state.currentPlayerIndex];
    const [tileX, tileZ] = position(current);
    die.visible = rolling && Boolean(throwMotion);
    if (die.visible) {
      const { frames } = throwMotion;
      const sample = Math.min(throwPlayback.elapsed / throwPlayback.duration, 1) * (frames.length - 1);
      const index = Math.floor(sample);
      const from = frames[index];
      const to = frames[Math.min(index + 1, frames.length - 1)];
      const progress = sample - index;
      die.position.fromArray(from.position).lerp(nextPosition.fromArray(to.position), progress)
        .multiplyScalar(boardDiceScale).add(throwOrigin);
      die.quaternion.fromArray(from.rotation).slerp(nextRotation.fromArray(to.rotation), progress).multiply(faceCorrection);
    }
    let shotDistance = followDistance;
    if (mode === 'choice') {
      target.copy(tilePositions[baseDestination]).lerp(tilePositions[boostDestination],.5);
      target.y = -.64;
      shotDistance = Math.max(7.7, 5.1 / camera.aspect);
    } else if (mode === 'overview') {
      target.set(0, 0, 0);
      shotDistance = overviewDistance;
    } else if (mode === 'roll') {
      // Begin framing the piece while the die is settling, before it takes its first step.
      const remaining = throwPlayback.duration + 200 - throwPlayback.elapsed;
      const handoff = easeInOut(1 - THREE.MathUtils.clamp(remaining / 610, 0, 1));
      const dieWeight = .70 * (1 - handoff);
      target.set(THREE.MathUtils.lerp(marker.position.x, die.position.x, dieWeight),
        THREE.MathUtils.lerp(.43, .31, handoff),
        THREE.MathUtils.lerp(marker.position.z, die.position.z, dieWeight));
      shotDistance = THREE.MathUtils.lerp(rollDistance, followDistance, handoff);
    } else if (animatingWarp) {
      target.set(marker.position.x, .30 + (marker.position.y - .28) * .47, marker.position.z);
      shotDistance = followDistance + warp.height * 1.64 * Math.sin(Math.PI * warpT);
    } else if (mode === 'event') {
      target.set(tileX + .85, .24, tileZ);
      shotDistance = 8;
    } else {
      target.set(marker.position.x, .31, marker.position.z);
    }

    const ease = reduceMotion.matches ? 1 : 1 - Math.exp(-dt * 8);
    if (reduceMotion.matches || choice) {
      focus.copy(target);
      focusVelocity.set(0, 0, 0);
      turnPan = undefined;
    } else if (turnPan && !tracking && mode === 'follow') {
      const progress = THREE.MathUtils.clamp((now - turnPan.start) / turnPan.duration, 0, 1);
      focus.lerpVectors(turnPan.from, target, easeInOut(progress));
      focusVelocity.set(0, 0, 0);
      if (progress === 1) turnPan = undefined;
    } else {
      turnPan = undefined;
      followTarget(dt, tracking ? 19 : rolling ? 8 : 10);
    }
    const zoom = THREE.MathUtils.lerp(camera.zoom, rolling || choice ? Math.min(requestedZoom, 1) : requestedZoom, ease);
    if (Math.abs(zoom - camera.zoom) > .00001) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
    if (reduceMotion.matches) {
      distance = shotDistance;
      distanceVelocity = 0;
    } else {
      const rate = 10;
      const error = distance - shotDistance;
      const step = (distanceVelocity + rate * error) * dt;
      const decay = Math.exp(-rate * dt);
      distanceVelocity = (distanceVelocity - rate * step) * decay;
      distance = shotDistance + (error + step) * decay;
    }
    placeCamera();
    if (riding) {
      const { bike, racer } = bikes[state.currentPlayerIndex];
      const yaw = racer.pose.yaw;
      // Chase at a fixed lateral offset. The banking of the rider never rolls the horizon.
      chaseOffset.set(Math.sin(yaw-.47),0,Math.cos(yaw-.47));
      camera.position.copy(bike.position).addScaledVector(chaseOffset, -Math.max(.98,.73/camera.aspect));
      camera.position.y += .47;
      chaseTarget.copy(bike.position);
      chaseTarget.y += .126;
      camera.lookAt(chaseTarget);
      camera.updateMatrixWorld();
    }
    onFrame?.(performance.now(), projectMarker);
    updateHelmetHighlights();
    updateHelmetShadows();
    renderer.domElement.dataset.shot = mode;
    performanceProbe?.beginRendering();
    if (sun.castShadow && now - lastShadowAt >= 32) {
      renderer.shadowMap.needsUpdate = true;
      lastShadowAt = now;
    }
    const overcast = weatherBlend.rain * gradeDaylight;
    lens.daylight = gradeDaylight;
    lens.dt = dt;
    lens.immediate = reduceMotion.matches;
    postEffects.render(scene, camera, mode === 'overview', renderScale,
      gradeTemperature, overcast, gradeContrast, lens);
    if (rolling && throwPlayback.resolve && !turnPaused && !document.hidden) {
      if (throwPlayback.elapsed >= throwPlayback.duration) {
        const { resolve } = throwPlayback;
        throwPlayback.resolve = undefined;
        resolve(true);
      } else {
        // Only advance after a frame was rendered, so stalls cannot skip straight to the result.
        throwPlayback.elapsed = Math.min(throwPlayback.duration, throwPlayback.elapsed + dt * 1000);
      }
    }
    const arrivalTime = boardSettledAt + pieceDrop + (state.players.length - 1) * pieceStagger;
    if (arriving && (reduceMotion.matches || now - boardArrival >= arrivalTime)) {
      arriving = false;
      onArrival();
    }
    performanceProbe?.end();
  });

  if (globalThis.f1LocalPerformance) {
    globalThis.f1PerfScene = { renderer, scene, camera };
  }

  return {
    update({ type, playerId, amount, fromTileId, reason }) {
      const index = playerId - 1;
      const effect = bikes[index];
      const now = performance.now();
      if (type === 'roll') {
        hasStarted = true;
        const tile = state.players[index].tileId;
        const launch = throwBesideTile(tile, ...position(tile));
        rollCount++;
        const throwStarted = performanceProbe && performance.now();
        throwMotion = undefined;
        const sequence = throwSequence + 1;
        return solveThrow(launch).then(({ motion, origin }) => {
          if (throwSequence > sequence || !motion) return false;
          performanceProbe?.recordThrow(throwStarted);
          throwMotion = motion;
          throwOrigin.fromArray(origin);
          rollDistance = THREE.MathUtils.clamp(distance, followDistance, 14.8);
          // Relabel the simulated cube by a proper cube rotation so the final
          // upper face shows the rules engine's result without changing the flight.
          faceCorrection.setFromUnitVectors(
            new THREE.Vector3(...faceNormals[faceValues.indexOf(state.lastRoll)]),
            new THREE.Vector3(...faceNormals[throwMotion.upperFace]),
          );
          const duration = (motion.frames.length - 1) * motion.interval;
          return new Promise(resolve => {
            throwPlayback = { duration, elapsed: 0, resolve };
          });
        });
      }
      if (type === 'step') {
        const marker = markers[index];
        const headingTo = marker.userData.heading = pickHelmetHeading(index);
        if (!reduceMotion.matches) {
          const { x, z } = marker.position;
          hops.set(index, { x, z, start: now, headingFrom: marker.rotation.y, headingTo });
        }
      }
      if (type === 'teleport') {
        hops.delete(index);
        const marker = markers[index];
        const headingTo = marker.userData.heading = pickHelmetHeading(index);
        if (reduceMotion.matches) return 0;
        const from = marker.position.clone();
        const [x, z] = position(state.players[index].tileId);
        warp = { index, fromTileId, from, start: now, headingFrom: marker.rotation.y, headingTo,
          height: THREE.MathUtils.clamp(Math.hypot(x - from.x, z - from.z) * .23, 1, 2.35) };
        return warpDuration;
      }
      if (type === 'wets') {
        effect.speed = 1.3;
        effect.until = now + 2000;
      }
      if (type === 'coins' && reason === 'upgrade') {
        effect.speed = 1.55;
        effect.until = now + 2000;
      } else if (type === 'coins' && reason !== 'grandPrix') {
        effect.speed = amount > 0 ? 1.55 : .55;
        effect.until = now + 2000;
        if (amount < 0) raceReaction(effect, 'sweat', now);
      }
      if (type === 'turn' && !overview && !reduceMotion.matches) {
        const [x, z] = position(state.players[index].tileId);
        const span = Math.hypot(x - focus.x, z - focus.z);
        turnPan = { from: focus.clone(), start: now, duration: THREE.MathUtils.clamp(720 + span * 95, 720, 1500) };
      }
      if (type === 'reset') {
        throwSequence += 2;
        if (pendingThrow) {
          clearTimeout(pendingThrow.timeout);
          pendingThrow.resolve({});
        }
        pendingThrow = undefined;
        throwPlayback?.resolve?.(false);
        throwPlayback = undefined;
        turnPaused = false;
        rollCount = lightClock = 0;
        turnPan = undefined;
        requestedZoom = 1;
        boardArrival = oldTime;
        focusVelocity.set(0, 0, 0);
        distanceVelocity = 0;
        hops.clear();
        warp = undefined;
        markers.forEach((marker, markerIndex) => {
          marker.userData.heading = helmetHeadings[markerIndex];
          marker.rotation.y = marker.userData.heading;
          delete marker.userData.tileId;
          delete marker.userData.resize;
        });
        throwMotion = undefined;
        hasStarted = false;
        raceControl = createRaceControl();
        tyreSmoke.clear();
        bikes.forEach((entry, i) => Object.assign(entry, {
          racer: createRaceDriver(circuit, raceGridDistance(circuit, i)),
          until: 0, reactionAt: -Infinity, nextSweat: now + 3400 + i * 550, previousVelocity: 1.9, nextPuff: 0,
        }));
      }
    },
    setRideAlong(enabled) { rideAlong = enabled; },
    setOverview(enabled) { overview = enabled; },
    setWarpPaused,
    setBoardVisible,
    isArriving() { return arriving; },
    tileAt(clientX, clientY) {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set((clientX - rect.left) / rect.width * 2 - 1,
        1 - (clientY - rect.top) / rect.height * 2);
      raycaster.setFromCamera(pointer, camera);
      if (!boardVisible) return null;
      const [hit] = raycaster.intersectObject(tiles, false);
      return hit?.instanceId ?? null;
    },
    projectMarker,
  };
}
