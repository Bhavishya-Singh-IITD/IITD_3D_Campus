// Loads public/data/campus.json and builds the campus as a few merged meshes:
// one mesh per material (buildings by type, ground types, road types).
//
// Data axes: x = east (m), z = south (m). Map data © OpenStreetMap contributors.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyOverrides, BRIDGES } from './overrides.js';
import { insideCampus } from './boundary.js';
import { buildFacades, insideRing, segDistance } from './facades.js';
import { buildHostelShells } from './hostels.js';
import { buildStyledShells } from './styledHostels.js';
import { createGroundMaterial, addStripes } from './groundCover.js';

// ---------- Colours ----------
const BUILDING_COLORS = {
  academic: 0xb8c4d6, // light grey-blue (academic / institutional / default)
  hostel: 0xb5583c, // warm brick
  housing: 0xe3d3b0, // beige
  sports: 0xf5f5f5, // white
  food: 0xe8a33d, // amber (only buildings given kind 'food' in overrides.js)
};

// Flat layers: higher layer = drawn on top. y lift + polygonOffset avoid flicker.
const GROUND_STYLES = {
  grass: { color: 0x6aa84f, layer: 1, lawn: true }, // landuse=grass, leisure=park: lawn texture (groundCover.js)
  wood: { color: 0x3f7a3a, layer: 1 },
  sports: { color: 0x4c9a45, layer: 2 }, // pitch, track, sports_centre, stadium
  water: { color: 0x3a7bd5, layer: 3 },
  road: { color: 0xffffff, layer: 4, texture: 'asphalt' }, // tertiary, residential, service (colour in the texture)
  footway: { color: 0xffffff, layer: 5, texture: 'paving' }, // footway, path
};

const GROUND_TYPE_TO_STYLE = {
  grass: 'grass',
  park: 'grass',
  wood: 'wood',
  pitch: 'sports',
  track: 'sports',
  sports_centre: 'sports',
  stadium: 'sports',
  water: 'water',
};

const ROAD_WIDTHS = { tertiary: 8, residential: 6, service: 4, footway: 2, path: 1.5 };
// Width of a road in m: per point (merged Main Road, an array), set in overrides.js, or by type.
export const roadWidth = (r) => r.widths || r.width || ROAD_WIDTHS[r.type] || 4;

// ---------- Building classification ----------
// TODO (owner to verify): names treated as hostels even when OSM doesn't say "Hostel".
const HOSTEL_NAMES = [
  'Aravali', 'Dronagiri', 'Girnar', 'Himadri', 'Jwalamukhi', 'Kailash', 'Karakoram',
  'Kumaon', 'Nilgiri', 'Sahyadri', 'Saptagiri', 'Satpura', 'Shivalik', 'Udaigiri',
  'Vindhyachal', 'Zanskar',
];
const HOSTEL_NAME_RE = new RegExp(`\\b(${HOSTEL_NAMES.join('|')})\\b`, 'i');

const SPORTS_BUILDING = ['sports_hall', 'sports_centre', 'stadium', 'pavilion', 'gymnasium', 'grandstand'];
const SPORTS_LEISURE = ['sports_centre', 'stadium', 'sports_hall', 'fitness_centre', 'swimming_pool'];
const HOUSING_BUILDING = [
  'residential', 'apartments', 'house', 'detached', 'semidetached_house', 'terrace', 'bungalow',
];

export function classifyBuilding(tags) {
  const b = tags.building;
  const name = tags.name || '';

  if (SPORTS_BUILDING.includes(b) || SPORTS_LEISURE.includes(tags.leisure) || tags.sport ||
      /\b(sports?|gym|gymnasium|stadium|swimming)\b/i.test(name)) return 'sports';

  if (b === 'dormitory' || b === 'hostel' || tags.amenity === 'student_accommodation') return 'hostel';

  if (/apartment|\bflats?\b|residence|guest/i.test(name)) return 'housing';

  if (/hostel|\bhouse\b/i.test(name) || HOSTEL_NAME_RE.test(name)) return 'hostel';

  if (HOUSING_BUILDING.includes(b)) return 'housing';

  return 'academic';
}

// ---------- Geometry helpers ----------
// Data point [x, z] -> shape point (x, -z). After rotateX(-90°) the shape lands
// back on world (x, z) with extrusion going up +y.
function cleanRing(ring) {
  const out = [];
  for (const p of ring) {
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  if (out.length > 1) {
    const [a, b] = [out[0], out[out.length - 1]];
    if (a[0] === b[0] && a[1] === b[1]) out.pop();
  }
  return out.length >= 3 ? out : null;
}

export function makeShape(polygon, holes = []) {
  const ring = cleanRing(polygon);
  if (!ring) return null;
  const shape = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const h of holes) {
    const hr = cleanRing(h);
    if (hr) shape.holes.push(new THREE.Path(hr.map(([x, z]) => new THREE.Vector2(x, -z))));
  }
  return shape;
}

// minHeight > 0 = a piece that starts above the ground (e.g. the roof over a passage).
export function buildingGeometry(b) {
  const shape = makeShape(b.polygon, b.holes);
  if (!shape) return null;
  const base = b.minHeight || 0;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: b.height - base, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  if (base) geo.translate(0, base, 0);
  geo.clearGroups();
  return geo;
}

function groundGeometry(g, y) {
  const shape = makeShape(g.polygon, g.holes);
  if (!shape) return null;
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  return geo;
}

// Appends a flat strip (with mitred joints) for a polyline into pos/idx arrays.
// width: one number, or one per point.
function addStrip(points, width, y, pos, idx) {
  const n = points.length;
  const base = pos.length / 3;
  for (let i = 0; i < n; i++) {
    const [x, z] = points[i];
    let dx = 0, dz = 0;
    let inX = 0, inZ = 0;
    if (i > 0) {
      const [px, pz] = points[i - 1];
      const l = Math.hypot(x - px, z - pz) || 1;
      inX = (x - px) / l; inZ = (z - pz) / l;
      dx += inX; dz += inZ;
    }
    if (i < n - 1) {
      const [nx, nz] = points[i + 1];
      const l = Math.hypot(nx - x, nz - z) || 1;
      dx += (nx - x) / l; dz += (nz - z) / l;
    }
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    const ox = -dz, oz = dx; // perpendicular
    const half = (Array.isArray(width) ? width[i] : width) / 2;
    let s = half;
    if (i > 0 && i < n - 1) {
      const dot = ox * -inZ + oz * inX; // cos of the miter angle
      s = half / Math.max(dot, 0.3);
    }
    pos.push(x + ox * s, y, z + oz * s, x - ox * s, y, z - oz * s);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = base + 2 * i;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); // faces point up (+y)
  }
}

const TEXTURE_SIZE = 6; // m of ground covered by one copy of a road texture

function stripGeometry(pos, idx) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const normals = new Float32Array(pos.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  // Texture laid flat in world metres (x, z), so it never stretches along a road.
  const uvs = new Float32Array((pos.length / 3) * 2);
  for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
    uvs[j] = pos[i] / TEXTURE_SIZE;
    uvs[j + 1] = pos[i + 2] / TEXTURE_SIZE;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}

// ---------- Road textures (drawn on a canvas, no image files) ----------
// asphalt: dark grey with fine grit and faint patches; paving: light grey concrete tiles.
function roadTexture(kind) {
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  let seed = kind === 'asphalt' ? 7 : 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = kind === 'asphalt' ? '#34363a' : '#b9b6ae';
  g.fillRect(0, 0, N, N);
  // Big soft patches (worn / repaired areas), drawn 3x3 so the texture tiles without seams
  for (let i = 0; i < 26; i++) {
    const x = rand() * N, y = rand() * N, r = 30 + rand() * 90;
    const light = rand() < 0.5;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      grad.addColorStop(0, light ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  // Grit: many tiny light and dark specks
  for (let i = 0; i < (kind === 'asphalt' ? 26000 : 12000); i++) {
    const v = rand();
    g.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.12 + rand() * 0.2})` : `rgba(255,255,255,${0.04 + rand() * 0.12})`;
    const s = rand() < 0.9 ? 1 : 2;
    g.fillRect(Math.floor(rand() * N), Math.floor(rand() * N), s, s);
  }
  if (kind === 'paving') {
    // Tile joints every 0.75 m (texture = 6 m)
    g.strokeStyle = 'rgba(70,65,60,0.35)';
    g.lineWidth = 2;
    const step = N / 8;
    for (let k = 0; k <= 8; k++) {
      g.beginPath(); g.moveTo(k * step, 0); g.lineTo(k * step, N); g.stroke();
      g.beginPath(); g.moveTo(0, k * step); g.lineTo(N, k * step); g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function flatMaterial({ color, layer, texture, lawn }) {
  if (lawn) return createGroundMaterial('lawn', { layer });
  return new THREE.MeshLambertMaterial({
    color,
    map: texture ? roadTexture(texture) : null,
    polygonOffset: true,
    polygonOffsetFactor: -layer,
    polygonOffsetUnits: -layer * 2,
  });
}

const layerY = (layer) => layer * 0.03;

function polygonArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] - poly[i][0]) * (poly[j][1] + poly[i][1]);
  return Math.abs(a / 2);
}

// ---------- Sky bridges ----------
const BRIDGE_COLOR = 0xd9d4c7; // light concrete

function closestOnSegment(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2));
  return [a[0] + t * dx, a[1] + t * dz];
}

// Closest pair of points between two (non-overlapping) polygon outlines.
function closestPoints(A, B) {
  let best = { d: Infinity, a: null, b: null };
  const scan = (P, Q, flip) => {
    for (const p of P) {
      for (let i = 0; i < Q.length; i++) {
        const q = closestOnSegment(p, Q[i], Q[(i + 1) % Q.length]);
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d < best.d) best = flip ? { d, a: q, b: p } : { d, a: p, b: q };
      }
    }
  };
  scan(A, B, false);
  scan(B, A, true);
  return best;
}

function bridgeGeometry(data, { from, to, fromPoint, toPoint, floor = 3.5, height = 3, width = 3.5 }) {
  const A = data.buildings.find((b) => b.id === from);
  const B = data.buildings.find((b) => b.id === to);
  if (!A || !B) {
    console.warn(`Bridge skipped: building ${!A ? from : to} not found`);
    return null;
  }
  let { d, a, b } = closestPoints(A.polygon, B.polygon);
  if (fromPoint && toPoint) {
    a = fromPoint;
    b = toPoint;
    d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  if (!a || d < 0.5) return null;
  const overlap = 1; // push 1 m into each building so the ends are hidden
  const geo = new THREE.BoxGeometry(d + overlap * 2, height, width);
  geo.rotateY(-Math.atan2(b[1] - a[1], b[0] - a[0]));
  geo.translate((a[0] + b[0]) / 2, floor + height / 2, (a[1] + b[1]) / 2);
  return geo.toNonIndexed();
}

// Buildings standing wholly inside a building with a facade and not taller than it (OSM's
// Dogra Hall, Mathematics Department and a toilet block inside the "Admin Building"
// outline): not drawn in 3D, where their walls would flicker against its walls. They
// stay on the maps, in the names and in collision.
function hiddenInside(b, hosts) {
  const covered = (h, [x, z]) => insideRing(h.ring, x, z) || h.ring.some((p, i) => segDistance([x, z], p, h.ring[(i + 1) % h.ring.length]) < 0.2);
  return hosts.some((h) => h.height >= b.height && b.polygon.every((p) => covered(h, p)));
}

// ---------- Main ----------
export async function loadCampus(scene, url = `${import.meta.env.BASE_URL}data/campus.json`) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (HTTP ${res.status})`);
  const data = await res.json();
  applyOverrides(data);
  // Type (colour) of every building.
  for (const b of data.buildings) b.kind = b.kind || classifyBuilding(b.tags); // overrides.js may set kind directly
  // Only what's inside the campus boundary is built in 3D and drawn on the maps.
  const shown = insideCampus(data);

  const group = new THREE.Group();
  group.name = 'campus';

  // Buildings, grouped by type
  const buildingGeos = { academic: [], hostel: [], housing: [], sports: [], food: [] };
  const buildingLists = { academic: [], hostel: [], housing: [], sports: [], food: [] };
  let skipped = 0;
  // Main Building and its front block: own walls from the owner's photos (facades.js)
  const facadePieces = shown.buildings.filter((b) => b.facade);
  // One host per building, as tall as its tallest piece (a piece under an upper door is lower)
  const hostMap = new Map();
  for (const b of facadePieces) {
    const h = hostMap.get(b.id);
    if (!h || b.height > h.height) hostMap.set(b.id, { ring: b.outline, height: b.height });
  }
  // Hostels in the Jwalamukhi design (hostels.js): own walls and roofs
  const hostelPieces = shown.buildings.filter((b) => b.hostel && !b.facade);
  // Hostels with a design file of their own (styledHostels.js)
  const styledPieces = shown.buildings.filter((b) => b.styled && !b.facade && !b.hostel);
  const hosts = [...hostMap.values(), ...[...hostelPieces, ...styledPieces].map((b) => ({ ring: b.polygon, height: b.height }))];
  let hidden = 0;
  for (const b of shown.buildings) {
    if (b.facade || b.hostel || b.styled) continue;
    if (hiddenInside(b, hosts)) {
      hidden++;
      continue;
    }
    try {
      const geo = buildingGeometry(b);
      if (geo) {
        buildingGeos[b.kind].push(geo);
        buildingLists[b.kind].push(b);
      } else skipped++;
    } catch {
      skipped++;
    }
  }
  const buildingMeshes = [];
  for (const [kind, geos] of Object.entries(buildingGeos)) {
    if (!geos.length) continue;
    // Remember which triangles belong to which building, so clicks can find it.
    const faceEnds = new Uint32Array(geos.length);
    let total = 0;
    geos.forEach((g, i) => {
      total += g.attributes.position.count / 3;
      faceEnds[i] = total;
    });
    const mesh = new THREE.Mesh(
      mergeGeometries(geos, false),
      new THREE.MeshLambertMaterial({ color: BUILDING_COLORS[kind] })
    );
    mesh.name = `buildings-${kind}`;
    mesh.userData = { faceEnds, buildings: buildingLists[kind] };
    group.add(mesh);
    buildingMeshes.push(mesh);
    geos.forEach((g) => g.dispose());
  }
  if (facadePieces.length) {
    for (const mesh of buildFacades(facadePieces).meshes) {
      group.add(mesh);
      buildingMeshes.push(mesh);
    }
  }
  if (hostelPieces.length) {
    for (const mesh of buildHostelShells(hostelPieces).meshes) {
      group.add(mesh);
      buildingMeshes.push(mesh);
    }
  }
  if (styledPieces.length) {
    for (const mesh of buildStyledShells(styledPieces).meshes) {
      group.add(mesh);
      buildingMeshes.push(mesh);
    }
  }

  // Grounds (grass, sports, wood, water)
  const groundGeos = {};
  for (const g of shown.grounds) {
    const style = GROUND_TYPE_TO_STYLE[g.type];
    if (!style || g.sport3d) continue; // sports grounds: sportsGrounds.js paints them
    try {
      const geo = groundGeometry(g, layerY(GROUND_STYLES[style].layer));
      // Lawns: mowing stripes along their longest edge (big lawns only)
      if (geo && GROUND_STYLES[style].lawn) addStripes(geo, g.polygon, polygonArea(g.polygon));
      if (geo) (groundGeos[style] ||= []).push(geo);
    } catch {
      skipped++;
    }
  }
  for (const [style, geos] of Object.entries(groundGeos)) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), flatMaterial(GROUND_STYLES[style]));
    mesh.name = `ground-${style}`;
    group.add(mesh);
    geos.forEach((g) => g.dispose());
  }

  // Roads: two strip meshes (roads, footpaths)
  const strips = { road: { pos: [], idx: [] }, footway: { pos: [], idx: [] } };
  for (const r of shown.roads) {
    if (r.hidden) continue; // OSM halves of Main Road (see overrides.js MAIN_ROAD)
    const style = r.type === 'footway' || r.type === 'path' ? 'footway' : 'road';
    addStrip(r.points, roadWidth(r), layerY(GROUND_STYLES[style].layer), strips[style].pos, strips[style].idx);
  }
  for (const [style, { pos, idx }] of Object.entries(strips)) {
    if (!pos.length) continue;
    const mesh = new THREE.Mesh(stripGeometry(pos, idx), flatMaterial(GROUND_STYLES[style]));
    mesh.name = `roads-${style}`;
    group.add(mesh);
  }

  // Sky bridges (from overrides.js), merged into one mesh
  const bridgeGeos = [];
  for (const br of BRIDGES) {
    const geo = bridgeGeometry(data, br);
    if (geo) bridgeGeos.push(geo);
  }
  if (bridgeGeos.length) {
    const mesh = new THREE.Mesh(
      mergeGeometries(bridgeGeos, false),
      new THREE.MeshLambertMaterial({ color: BRIDGE_COLOR })
    );
    mesh.name = 'bridges';
    group.add(mesh);
    bridgeGeos.forEach((g) => g.dispose());
  }

  scene.add(group);

  const counts = Object.fromEntries(Object.entries(buildingGeos).map(([k, v]) => [k, v.length]));
  console.log(
    `Campus (inside boundary): ${shown.buildings.length} buildings`, counts,
    `| ${shown.roads.length} road pieces | ${shown.grounds.length} grounds`,
    `| ${group.children.length} meshes (draw calls)`,
    `| ${facadePieces.length} facade pieces, ${hidden} hidden inside them`,
    skipped ? `| skipped ${skipped} bad shapes` : ''
  );

  // data = everything from campus.json; shown = only what's inside the boundary.
  return { group, data, shown, buildingMeshes, highlight: null };
}

// ---------- Building picking (click a building to see which one it is) ----------
export function pickBuilding(campus, raycaster) {
  const hit = raycaster.intersectObjects(campus.buildingMeshes, false)[0];
  if (!hit) return null;
  const { faceEnds, buildings } = hit.object.userData;
  let lo = 0, hi = faceEnds.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (faceEnds[mid] > hit.faceIndex) hi = mid;
    else lo = mid + 1;
  }
  return buildings[lo];
}

const highlightMaterial = new THREE.MeshLambertMaterial({
  color: 0xffcc00,
  emissive: 0x553300,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -4,
});

// Paints the given building yellow (or clears the highlight when b is null).
export function highlightBuilding(campus, b) {
  if (campus.highlight) {
    campus.group.remove(campus.highlight);
    campus.highlight.geometry.dispose();
    campus.highlight = null;
  }
  if (!b) return;
  const geo = buildingGeometry({ ...b, height: b.height + 0.2 });
  if (!geo) return;
  campus.highlight = new THREE.Mesh(geo, highlightMaterial);
  campus.highlight.name = 'building-highlight';
  campus.group.add(campus.highlight);
}
