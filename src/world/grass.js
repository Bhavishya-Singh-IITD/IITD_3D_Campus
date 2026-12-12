// 3D grass all over the campus (owner, 12 Dec: "khali jagah pe ghaas-fuus laga do poore
// campus mein"): small tufts of blades that sway in the wind, on all open ground and on the
// lawns, never on roads, footpaths, buildings, steps, courts, sports grounds, water, the lawn
// kerbs or the painted ground names.
// - Wild ground: tufts of mixed height in clumps, some dry and straw-coloured (more of them
//   where the ground is drier), fewer on bare dusty patches.
// - Lawns: short, even, green tufts.
// How it stays fast: the tufts are only drawn near the camera, in two layers (dense small
// tufts up to ~22 m, sparse bigger ones up to ~60 m), each one draw call. Each layer is a fixed
// grid of tufts that moves with the camera in whole cells; every tuft's place, size, turn and
// colour come from a hash of its world cell, so tufts don't move when the grid does. Where
// grass may grow is read from a mask texture of the campus (0.6 m per pixel) drawn once at
// load: 0 = no grass, mid grey = wild ground, white = lawn. Tufts fade out towards the edge of
// each layer. Off when the camera is high up (above 45 m).
// The tufts are tinted with the same noise as the ground under them (groundCover.js), so they
// blend into it. Nothing here blocks the player or the camera.
//
// Data axes: x = east (m), z = south (m).

import * as THREE from 'three';
import { GC_GLSL, groundTextures } from './groundCover.js';
import { roadWidth } from './campus.js';

const RES = 0.6; // m per mask pixel
const MARGIN = 40; // m of mask round the campus boundary
const MAX_CAMERA_Y = 45; // no tufts drawn when the camera is higher than this
const LAYERS = [
  { key: 'near', cell: 0.36, radius: 22, blades: 8, far: false },
  { key: 'far', cell: 1.2, radius: 60, blades: 8, far: true },
];
const SEED = 4242;

function makeRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Where grass grows: the mask ----------
function buildMask(data, { covered = [], blockers = [], floors = [], spots = [] }) {
  const ring = data.boundary?.polygon || [[-500, -500], [500, -500], [500, 500], [-500, 500]];
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of ring) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  minX -= MARGIN; minZ -= MARGIN; maxX += MARGIN; maxZ += MARGIN;
  const W = Math.ceil((maxX - minX) / RES), H = Math.ceil((maxZ - minZ) / RES);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); // drawn and read on the CPU: much faster for one big read
  g.setTransform(1 / RES, 0, 0, 1 / RES, -minX / RES, -minZ / RES); // world metres -> pixels
  const path = (pts, close = true) => {
    g.beginPath();
    pts.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
    if (close) g.closePath();
  };
  const fill = (pts) => {
    if (!pts || pts.length < 3) return;
    path(pts);
    g.fill();
  };

  // Everything starts as wild ground
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(minX, minZ, maxX - minX, maxZ - minZ);
  // Lawns
  g.fillStyle = '#fff';
  for (const gr of data.grounds || []) if ((gr.type === 'grass' || gr.type === 'park') && !gr.sport3d) fill(gr.polygon);
  // No grass: other ground surfaces (courts, paving, planters, sports grounds, water) ...
  g.fillStyle = '#000';
  g.strokeStyle = '#000';
  for (const gr of data.grounds || []) if (!['grass', 'park', 'wood'].includes(gr.type)) fill(gr.polygon);
  // ... buildings (a little round them, so no blade pokes through a wall) ...
  g.lineWidth = 0.8;
  g.lineJoin = 'round';
  for (const b of data.buildings) {
    if (!b.polygon || b.polygon.length < 3) continue;
    path(b.polygon);
    g.fill();
    g.stroke();
  }
  // ... cycle stands, rooms, steps and porches, stands, fences, gate parts, kerbs ...
  for (const s of data.cycleStands || []) fill(s.polygon);
  for (const r of data.rooms || []) fill(r.polygon);
  for (const p of blockers) fill(p);
  for (const f of floors) if (!f.upper) fill(f.polygon);
  for (const q of covered) fill(q);
  // ... painted names on the ground ...
  for (const s of spots) {
    const rx = s.uz, rz = -s.ux; // across the text
    const hw = s.w / 2 + 0.4, hh = s.h / 2 + 0.4;
    fill([
      [s.cx - rx * hw - s.ux * hh, s.cz - rz * hw - s.uz * hh],
      [s.cx + rx * hw - s.ux * hh, s.cz + rz * hw - s.uz * hh],
      [s.cx + rx * hw + s.ux * hh, s.cz + rz * hw + s.uz * hh],
      [s.cx - rx * hw + s.ux * hh, s.cz - rz * hw + s.uz * hh],
    ]);
  }
  // ... roads and footpaths, with 0.35 m of room on each side ...
  g.lineCap = 'round';
  for (const r of data.roads) {
    if (r.hidden || r.points.length < 2) continue;
    if (r.widths) {
      for (let i = 0; i < r.points.length - 1; i++) {
        path([r.points[i], r.points[i + 1]], false);
        g.lineWidth = (r.widths[i] + r.widths[i + 1]) / 2 + 0.7;
        g.stroke();
      }
      continue;
    }
    path(r.points, false);
    g.lineWidth = roadWidth(r) + 0.7;
    g.stroke();
  }
  // ... and the boundary wall
  path(ring);
  g.lineWidth = 1.4;
  g.stroke();

  const img = g.getImageData(0, 0, W, H).data;
  const mask = new Uint8Array(W * H);
  for (let i = 0, j = 0; j < mask.length; i += 4, j++) mask[j] = img[i];
  const tex = new THREE.DataTexture(mask, W, H, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1; // rows are W bytes long, not a multiple of 4
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return { tex, rect: new THREE.Vector4(minX, minZ, W * RES, H * RES), size: [W, H] };
}

// ---------- One tuft: a few bent, tapering blades round a centre ----------
// Local units: height 1, spread about 1 across. gcT = 0 at the root, 1 at the tip.
function tuftGeometry(rand, blades) {
  const pos = [], tAt = [], idx = [];
  const rows = [0, 0.4, 0.75];
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + rand() * 0.8;
    const r0 = rand() * 0.3;
    const rootX = Math.cos(a) * r0, rootZ = Math.sin(a) * r0;
    const la = a + (rand() - 0.5) * 1.2; // leans outwards, more or less
    const lean = 0.2 + rand() * 0.5;
    const lx = Math.cos(la), lz = Math.sin(la);
    const h = 0.55 + rand() * 0.45;
    const w = 0.035 + rand() * 0.03; // half width at the root
    const fa = la + Math.PI / 2 + (rand() - 0.5) * 0.9; // the blade's face turns a little
    const sx = Math.cos(fa), sz = Math.sin(fa);
    const base = pos.length / 3;
    const at = (t) => [rootX + lx * lean * Math.pow(t, 1.6), h * t * (1 - 0.18 * lean * t), rootZ + lz * lean * Math.pow(t, 1.6)];
    for (const t of rows) {
      const [cx, cy, cz] = at(t);
      const hw = w * Math.pow(1 - t, 0.8);
      pos.push(cx - sx * hw, cy, cz - sz * hw, cx + sx * hw, cy, cz + sz * hw);
      tAt.push(t, t);
    }
    pos.push(...at(1));
    tAt.push(1);
    for (let r = 0; r < rows.length - 1; r++) {
      const i = base + r * 2;
      idx.push(i, i + 1, i + 3, i, i + 3, i + 2);
    }
    const last = base + (rows.length - 1) * 2;
    idx.push(last, last + 1, last + 2);
  }
  const nor = new Float32Array(pos.length);
  for (let i = 1; i < nor.length; i += 3) nor[i] = 1; // lit like the ground under them
  return { pos: new Float32Array(pos), nor, t: new Float32Array(tAt), idx };
}

// ---------- Shader (MeshLambertMaterial with the tuft placing added) ----------
const VERTEX_HEAD = /* glsl */ `
uniform sampler2D gcMask;
uniform vec4 gcMaskRect;
uniform vec2 gcCenter;
uniform vec3 gcCam;
uniform float gcCell;
uniform vec2 gcFade;
uniform float gcTime;
uniform vec3 gcWildAvg;
uniform vec3 gcLawnAvg;
attribute vec2 gcCellOff;
attribute float gcT;
varying vec3 vGcCol;
${GC_GLSL}
vec4 gcHash4(vec2 p) {
  vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}
`;

const VERTEX_PLACE = /* glsl */ `
vec2 gcI = floor(gcCenter / gcCell) + gcCellOff;
vec4 gcH = gcHash4(gcI);
vec4 gcH2 = gcHash4(gcI + 71.37);
vec2 gcW = (gcI + gcH.xy) * gcCell;
float gcM = texture2D(gcMask, (gcW - gcMaskRect.xy) / gcMaskRect.zw).r;
float gcOpen = step(0.3, gcM);
float gcLawn = step(0.8, gcM);
float gcBareK = gcBare(gcW) * (1.0 - gcLawn);
float gcClump = gcFbm(gcW / 2.3 + 11.0);
#ifdef GC_FAR
  float gcDens = (1.0 - gcLawn) * (0.12 + 0.6 * smoothstep(0.42, 0.72, gcClump)) * (1.0 - gcBareK);
  float gcHt = mix(0.22, 0.5, gcH.w) * (0.75 + 0.6 * gcClump);
  float gcWd = 0.42;
#else
  float gcDens = mix((0.45 + 0.55 * gcClump) * (1.0 - 0.9 * gcBareK), 0.95, gcLawn);
  float gcHt = mix(mix(0.1, 0.28, gcH.w) * (0.7 + 0.6 * gcClump), mix(0.05, 0.09, gcH.w), gcLawn);
  float gcWd = mix(0.26, 0.17, gcLawn);
#endif
float gcD = distance(gcW, gcCam.xz);
float gcOn = gcOpen * step(gcH.z, gcDens) * (1.0 - smoothstep(gcFade.x, gcFade.y, gcD));
float gcAng = gcH2.x * 6.2832;
float gcC = cos(gcAng), gcS = sin(gcAng);
vec3 gcP = position;
gcP.xz = vec2(gcC * gcP.x - gcS * gcP.z, gcS * gcP.x + gcC * gcP.z);
// Wind: slow gusts rolling across the campus, plus a quicker flutter
float gcWave = sin(gcTime * 1.3 + gcW.x * 0.21 + gcW.y * 0.17) * 0.6 + sin(gcTime * 2.9 + gcW.x * 0.73 - gcW.y * 0.41) * 0.4;
float gcBend = gcT * gcT * (0.22 + 0.18 * gcWave);
vec3 transformed = vec3(gcW.x, gcLawn * 0.03, gcW.y)
  + gcOn * vec3(gcP.x * gcWd + gcBend * gcHt * 0.8, gcP.y * gcHt, gcP.z * gcWd + gcBend * gcHt * 0.45);
// Colour: the ground's own colour at the root (darker), lighter at the tip; some tufts dry
vec3 gcAvg = mix(gcWildAvg, gcLawnAvg, gcLawn) * gcTint(gcW, gcLawn);
float gcDry = (1.0 - gcLawn) * smoothstep(0.62, 0.95, gcH2.y + 0.45 * (gcFbm(gcW / 70.0 + 5.3) - 0.45));
vec3 gcTip = mix(gcAvg * vec3(1.22, 1.28, 1.05), vec3(0.4, 0.34, 0.16), gcDry);
vGcCol = mix(gcAvg * 0.55, gcTip, gcT) * (0.88 + 0.24 * gcH2.z);
`;

function tuftMaterial(layer, uniforms) {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    if (layer.far) shader.defines = { ...(shader.defines || {}), GC_FAR: '' };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', VERTEX_PLACE);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGcCol;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vGcCol;')
      // both faces of a blade lit like the ground (no flipped normal on the back face)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  mat.customProgramCacheKey = () => `grass-tufts-${layer.key}`;
  return mat;
}

// ---------- Main ----------
// covered: ground under the lawn kerbs (lawnEdges.js); blockers, floors: as given to
// collision.js; spots: painted names on the ground (groundText.js nameSpots).
export function createGrass(scene, data, options = {}) {
  const started = performance.now();
  const mask = buildMask(data, options);
  const T = groundTextures();
  const rand = makeRandom(SEED);
  const group = new THREE.Group();
  group.name = 'grass';
  const layers = [];
  let instances = 0;
  for (const L of LAYERS) {
    const tuft = tuftGeometry(rand, L.blades);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(tuft.pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(tuft.nor, 3));
    geo.setAttribute('gcT', new THREE.BufferAttribute(tuft.t, 1));
    geo.setIndex(tuft.idx);
    const N = Math.round((2 * L.radius) / L.cell);
    const off = new Float32Array(N * N * 2);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) off.set([i - N / 2, j - N / 2], (i * N + j) * 2);
    geo.setAttribute('gcCellOff', new THREE.InstancedBufferAttribute(off, 2));
    geo.instanceCount = N * N;
    instances += N * N;
    const uniforms = {
      gcMask: { value: mask.tex },
      gcMaskRect: { value: mask.rect },
      gcCenter: { value: new THREE.Vector2() },
      gcCam: { value: new THREE.Vector3() },
      gcCell: { value: L.cell },
      gcFade: { value: new THREE.Vector2(L.radius * 0.7, L.radius * 0.97) },
      gcTime: { value: 0 },
      gcWildAvg: { value: T.wildAvg },
      gcLawnAvg: { value: T.lawnAvg },
    };
    const mesh = new THREE.Mesh(geo, tuftMaterial(L, uniforms));
    mesh.name = `grass-${L.key}`;
    mesh.frustumCulled = false; // placed in the shader
    group.add(mesh);
    layers.push({ L, uniforms, mesh });
  }
  group.userData.mask = mask; // (for checks: size, rect)
  scene.add(group);
  console.log(`Grass: mask ${mask.size[0]} x ${mask.size[1]} px, ${instances} tufts in ${layers.length} layers | ${Math.round(performance.now() - started)} ms`);

  const forward = new THREE.Vector3();
  return {
    group,
    // Every frame: the grids follow the camera (centred a little ahead of it, where it looks).
    update(camera, time) {
      const p = camera.position;
      group.visible = p.y < MAX_CAMERA_Y;
      if (!group.visible) return;
      camera.getWorldDirection(forward);
      const l = Math.hypot(forward.x, forward.z);
      const fx = l > 1e-3 ? forward.x / l : 0, fz = l > 1e-3 ? forward.z / l : 0;
      for (const { L, uniforms } of layers) {
        uniforms.gcCenter.value.set(p.x + fx * L.radius * 0.45, p.z + fz * L.radius * 0.45);
        uniforms.gcCam.value.copy(p);
        uniforms.gcTime.value = time;
      }
    },
  };
}
