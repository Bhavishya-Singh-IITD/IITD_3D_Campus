// What the bare ground and the lawns look like (owner, 12 Dec: grass everywhere, lawns that
// look real, not flat green):
// - wild ground (everything that isn't a lawn, road, building or court): rough grass in many
//   greens with dry yellowish blades, soil specks and small pebbles; over large areas it turns
//   greener or drier, with a few bare dusty patches;
// - lawns (BT Lawn, Red Square, Rose Garden, ...): dense, even, well-kept green, with faint
//   mowing stripes on the big ones.
// Textures are drawn on canvases (no image files) and laid in world metres. Each is sampled
// twice at different sizes and angles, mixed by slow noise, so no repeating pattern shows.
// The same noise (GC_GLSL) also tints the 3D grass tufts (grass.js), so they match the ground
// under them. The soil texture is used for bare patches and the soil strip inside the lawn
// kerbs (lawnEdges.js).
//
// Data axes: x = east (m), z = south (m).

import * as THREE from 'three';

// ---------- Shared GLSL: noise and the ground's colour over large areas ----------
export const GC_GLSL = /* glsl */ `
float gcHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float gcNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gcHash(i), gcHash(i + vec2(1.0, 0.0)), u.x), mix(gcHash(i + vec2(0.0, 1.0)), gcHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float gcFbm(vec2 p) {
  return 0.5 * gcNoise(p) + 0.3 * gcNoise(p * 2.03 + 17.1) + 0.2 * gcNoise(p * 4.07 + 3.7);
}
// Colour change over large areas: greener and drier parts on wild ground, a gentle one on lawns.
vec3 gcTint(vec2 w, float lawn) {
  float dry = smoothstep(0.4, 0.68, gcFbm(w / 70.0 + 5.3));
  float lush = gcFbm(w / 19.0 + 31.0);
  vec3 wild = mix(vec3(0.95, 1.04, 0.9), vec3(1.14, 1.05, 0.76), dry) * (0.84 + 0.3 * lush);
  vec3 lawnT = vec3(0.98, 1.0, 0.97) * (0.9 + 0.18 * lush);
  return mix(wild, lawnT, lawn);
}
// Bare dusty patches on wild ground, small and only in the drier parts: 0 = grass, 1 = bare soil.
float gcBare(vec2 w) {
  return smoothstep(0.64, 0.75, gcFbm(w / 6.0 + 91.7)) * smoothstep(0.42, 0.66, gcFbm(w / 70.0 + 5.3));
}
`;

// ---------- Canvas helpers ----------
function makeRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pickW = (rand, list) => {
  // list: [[value, weight], ...]
  let r = rand() * list.reduce((s, [, w]) => s + w, 0);
  for (const [v, w] of list) if ((r -= w) <= 0) return v;
  return list[0][0];
};

// Calls fn(x, y) for every copy of a mark of radius r near (x, y) that shows on an N x N
// canvas, so marks crossing an edge come back on the other side (the texture tiles).
function wrapped(N, x, y, r, fn) {
  for (const ox of [-N, 0, N]) {
    if (x + ox + r < 0 || x + ox - r > N) continue;
    for (const oy of [-N, 0, N]) {
      if (y + oy + r < 0 || y + oy - r > N) continue;
      fn(x + ox, y + oy);
    }
  }
}

function blotches(g, N, rand, count, rMin, rMax, colors) {
  for (let i = 0; i < count; i++) {
    const x = rand() * N, y = rand() * N, r = rMin + rand() * (rMax - rMin);
    const [col, a0, a1] = colors[Math.floor(rand() * colors.length)];
    const a = a0 + rand() * (a1 - a0);
    wrapped(N, x, y, r, (cx, cy) => {
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, `rgba(${col},${a})`);
      grad.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = grad;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);
    });
  }
}

// Short strokes in random directions: grass blades seen from above.
function blades(g, N, rand, count, lMin, lMax, palette, alpha = [0.55, 0.95]) {
  g.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = rand() * N, y = rand() * N;
    const l = lMin + rand() * (lMax - lMin);
    const a = rand() * Math.PI * 2;
    const dx = Math.cos(a) * l, dy = Math.sin(a) * l;
    g.strokeStyle = pickW(rand, palette);
    g.globalAlpha = alpha[0] + rand() * (alpha[1] - alpha[0]);
    g.lineWidth = rand() < 0.7 ? 1.2 : 2;
    wrapped(N, x, y, l, (cx, cy) => {
      g.beginPath();
      g.moveTo(cx, cy);
      g.quadraticCurveTo(cx + dx * 0.5 + dy * 0.15, cy + dy * 0.5 - dx * 0.15, cx + dx, cy + dy);
      g.stroke();
    });
  }
  g.globalAlpha = 1;
}

function specks(g, N, rand, count, colors, size = [1, 2], alpha = [0.4, 0.8]) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = colors[Math.floor(rand() * colors.length)];
    g.globalAlpha = alpha[0] + rand() * (alpha[1] - alpha[0]);
    const s = size[0] + Math.floor(rand() * (size[1] - size[0] + 1));
    g.fillRect(Math.floor(rand() * N), Math.floor(rand() * N), s, s);
  }
  g.globalAlpha = 1;
}

function pebbles(g, N, rand, count, colors, rMin, rMax) {
  for (let i = 0; i < count; i++) {
    const x = rand() * N, y = rand() * N, r = rMin + rand() * (rMax - rMin);
    const col = colors[Math.floor(rand() * colors.length)];
    wrapped(N, x, y, r + 1, (cx, cy) => {
      g.fillStyle = 'rgba(40,32,20,0.35)'; // a little shadow
      g.beginPath();
      g.ellipse(cx + r * 0.25, cy + r * 0.3, r, r * 0.8, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = col;
      g.beginPath();
      g.ellipse(cx, cy, r, r * 0.8, rand() * 3, 0, Math.PI * 2);
      g.fill();
    });
  }
}

// Average colour of a canvas, as linear RGB (for the 3D tufts, which must match the ground).
function averageLinear(c) {
  const g = c.getContext('2d');
  const { data } = g.getImageData(0, 0, c.width, c.height);
  let r = 0, gg = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += 4 * 7) {
    r += data[i]; gg += data[i + 1]; b += data[i + 2]; n++;
  }
  const col = new THREE.Color(r / n / 255, gg / n / 255, b / n / 255);
  col.convertSRGBToLinear();
  return col;
}

function toTexture(c) {
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ---------- The three textures ----------
const WILD_TILE = 7; // m of ground per copy of the wild grass texture
const LAWN_TILE = 4.5; // m per copy of the lawn texture
const SOIL_TILE = 1.6; // m per copy of the soil texture

function drawWild() {
  const N = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const rand = makeRandom(1212);
  g.fillStyle = '#6d8646';
  g.fillRect(0, 0, N, N);
  blotches(g, N, rand, 34, 50, 170, [
    ['76,104,48', 0.25, 0.45], // dark green
    ['150,148,86', 0.2, 0.4], // dry
    ['128,156,78', 0.2, 0.4], // fresh green
    ['132,116,84', 0.12, 0.25], // soil showing through
  ]);
  specks(g, N, rand, 9000, ['#6b5b42', '#857457', '#5a4c37'], [1, 2], [0.35, 0.7]);
  blades(g, N, rand, 52000, 4, 13, [
    ['#4c682f', 12], ['#5a7a37', 18], ['#698a3f', 20], ['#789849', 16], ['#87a352', 10],
    ['#97a65b', 8], ['#a9a568', 6], ['#b8aa76', 4], ['#3e5726', 6],
  ]);
  pebbles(g, N, rand, 120, ['#aaa396', '#958e81', '#b8ad98', '#837c70'], 1.5, 3.5);
  return c;
}

function drawLawn() {
  const N = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const rand = makeRandom(2024);
  g.fillStyle = '#4d8233';
  g.fillRect(0, 0, N, N);
  blotches(g, N, rand, 26, 60, 200, [
    ['62,112,40', 0.18, 0.32],
    ['96,146,62', 0.15, 0.3],
    ['120,150,70', 0.08, 0.16], // slightly tired patches
  ]);
  specks(g, N, rand, 14000, ['#2f501d', '#365a22'], [1, 2], [0.4, 0.75]); // shade between blades
  blades(g, N, rand, 78000, 4, 10, [
    ['#3c6c27', 12], ['#477b2f', 18], ['#538936', 20], ['#5f963e', 18], ['#6ba347', 14],
    ['#78ad51', 9], ['#86b55c', 5], ['#90a85a', 2],
  ], [0.6, 1]);
  return c;
}

function drawSoil() {
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const rand = makeRandom(77);
  g.fillStyle = '#7c6649';
  g.fillRect(0, 0, N, N);
  blotches(g, N, rand, 18, 15, 60, [['104,84,58', 0.3, 0.5], ['146,124,94', 0.25, 0.45], ['90,72,50', 0.2, 0.4]]);
  specks(g, N, rand, 5000, ['#5d4a33', '#9a8566', '#b0a088', '#6e5a40'], [1, 2], [0.4, 0.85]);
  pebbles(g, N, rand, 26, ['#b3aa99', '#9c9384', '#c4b9a4', '#8a8172'], 1.2, 3);
  return c;
}

let cache = null;
// All three textures and their average colours (made once).
export function groundTextures() {
  if (cache) return cache;
  const wild = drawWild(), lawn = drawLawn(), soil = drawSoil();
  cache = {
    wild: toTexture(wild),
    lawn: toTexture(lawn),
    soil: toTexture(soil),
    soilCanvas: soil,
    wildAvg: averageLinear(wild),
    lawnAvg: averageLinear(lawn),
  };
  return cache;
}

// ---------- Ground material ----------
// kind 'wild' (the base ground) or 'lawn' (grass and park grounds, campus.js).
// layer: polygon offset layer, as in campus.js (lawns sit on the base ground).
// Lawn geometries carry a 'gcStripe' attribute: (direction x, direction z, strength) of the
// mowing stripes (strength 0 = none).
export function createGroundMaterial(kind, { layer = 0 } = {}) {
  const T = groundTextures();
  const lawn = kind === 'lawn';
  const mat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    polygonOffset: layer > 0,
    polygonOffsetFactor: -layer,
    polygonOffsetUnits: -layer * 2,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.gcMap = { value: lawn ? T.lawn : T.wild };
    shader.uniforms.gcSoil = { value: T.soil };
    shader.uniforms.gcScale = { value: lawn ? LAWN_TILE : WILD_TILE };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vGcWorld;
${lawn ? 'attribute vec3 gcStripe;\nvarying vec3 vGcStripe;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vGcWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
${lawn ? 'vGcStripe = gcStripe;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D gcMap;
uniform sampler2D gcSoil;
uniform float gcScale;
varying vec3 vGcWorld;
${lawn ? 'varying vec3 vGcStripe;' : ''}
${GC_GLSL}`)
      .replace('#include <map_fragment>', `
vec2 gcW = vGcWorld.xz;
vec3 gcA = texture2D(gcMap, gcW / gcScale).rgb;
vec3 gcB = texture2D(gcMap, mat2(0.8, 0.6, -0.6, 0.8) * gcW / (gcScale * 2.63) + vec2(0.37, 0.61)).rgb;
vec3 gcCol = mix(gcA, gcB, smoothstep(0.3, 0.7, gcNoise(gcW / 11.0 + 4.1)));
gcCol *= gcTint(gcW, ${lawn ? '1.0' : '0.0'});
${lawn
    ? // mowing stripes 3 m wide, lighter and darker by turns, soft edges
      'gcCol *= 1.0 + vGcStripe.z * smoothstep(-0.35, 0.35, sin(dot(gcW, vGcStripe.xy) * 1.0472));'
    : // bare dusty patches
      'gcCol = mix(gcCol, texture2D(gcSoil, gcW / ' + SOIL_TILE.toFixed(2) + ').rgb * vec3(1.08, 1.04, 1.0), gcBare(gcW) * 0.78);'}
diffuseColor.rgb *= gcCol;
`);
  };
  mat.customProgramCacheKey = () => `ground-cover-${kind}`;
  return mat;
}

// The mowing stripe attribute for a lawn geometry: along its longest edge, only on big lawns.
export function addStripes(geo, polygon, area) {
  let best = 0, dx = 1, dz = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const ex = polygon[i][0] - polygon[j][0], ez = polygon[i][1] - polygon[j][1];
    const l = Math.hypot(ex, ez);
    if (l > best) { best = l; dx = ex / l; dz = ez / l; }
  }
  // Stripes run along the edge: the sine changes across it.
  const k = area > 1500 ? 0.06 : 0;
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([-dz, dx, k], i * 3);
  geo.setAttribute('gcStripe', new THREE.BufferAttribute(arr, 3));
  return geo;
}

export const SOIL_TILE_M = SOIL_TILE;
