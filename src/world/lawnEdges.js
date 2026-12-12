// A low edge round every lawn (owner, 12 Dec: "chhote-chhote se neeche se patthar ho ki
// boundary ho", no fences): a row of small rough kerb stones, with a strip of dug soil just
// inside them where the grass begins (its inner edge is ragged, as if the grass grows over it).
// - Along roads and footpaths that pass a lawn or run through it, the stones line the road's
//   edge on the lawn side; they leave a gap wherever a path joins.
// - Along the other edges of a lawn (open ground, buildings), the stones follow the lawn's own
//   outline, just inside it. None go on roads, in buildings, on steps or raised floors.
// - Lawns that already have an edge of their own (inside Dronagiri, Saptagiri, Zanskar and
//   Bharti, LHC's courtyard, the hospital's island) are left alone.
// The stones are one merged mesh; the soil strip another. Nothing here blocks the player (the
// stones are under 20 cm). Returns the kerb lines for the maps (`runs`, also set on
// data.kerbs) and the ground they cover (`covered`, so grass.js grows no tufts there).
// Stone sizes and colours are a game choice, not measured (TODO owner: compare with the campus).
//
// Data axes: x = east (m), z = south (m).

import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { pointInPolygon } from '../game/places.js';
import { roadWidth } from './campus.js';
import { groundTextures, SOIL_TILE_M } from './groundCover.js';

// Lawns left alone: they have an edge of their own in their design files.
const OWN_EDGE = ['custom/giri-', 'custom/zanskar-', 'custom/bharti-', 'custom/court-lawn-', 'way/1097565524'];
const MIN_AREA = 40; // m²: smaller grass patches get no kerb

const STONE = {
  len: [0.34, 0.5], // m along the edge
  gap: [0.035, 0.085], // m between stones
  width: [0.16, 0.22], // m across
  height: [0.08, 0.15], // m above the ground
  sink: 0.06, // m below it
};
const ROAD_GAP = 0.06; // m between a road's edge and the stones
const STRIP = 0.34; // m of soil inside the stones
const STRIP_Y = 0.05; // just above the lawns (0.03), under roads and footpaths (0.12, 0.15)
const STONE_COLORS = ['#9d9483', '#ada28c', '#8f897e', '#b5a991', '#857f75', '#a6987e', '#9a8e7a', '#7f786c'];
const SEED = 1212026;

function makeRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const between = (rand, [a, b]) => a + rand() * (b - a);
const linear = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

// ---------- Geometry helpers ----------
function segDistance(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}
function edgeDistance(poly, x, z) {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segDistance(x, z, poly[j][0], poly[j][1], poly[i][0], poly[i][1]));
  return d;
}
function signedArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return a / 2;
}
const bboxOf = (poly) => {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of poly) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  return [minX, minZ, maxX, maxZ];
};

// Things with a bounding box in a grid, to look only at what is near a point.
function makeGrid(cell) {
  const map = new Map();
  let stamp = 0;
  const key = (cx, cz) => cx * 100003 + cz;
  return {
    add(item, minX, minZ, maxX, maxZ) {
      for (let cx = Math.floor(minX / cell); cx <= Math.floor(maxX / cell); cx++)
        for (let cz = Math.floor(minZ / cell); cz <= Math.floor(maxZ / cell); cz++) {
          const k = key(cx, cz);
          if (!map.has(k)) map.set(k, []);
          map.get(k).push(item);
        }
    },
    some(x, z, r, fn) {
      stamp++;
      for (let cx = Math.floor((x - r) / cell); cx <= Math.floor((x + r) / cell); cx++)
        for (let cz = Math.floor((z - r) / cell); cz <= Math.floor((z + r) / cell); cz++) {
          const list = map.get(key(cx, cz));
          if (!list) continue;
          for (const it of list) {
            if (it._s === stamp) continue;
            it._s = stamp;
            if (fn(it)) return true;
          }
        }
      return false;
    },
  };
}

// ---------- Stone shapes ----------
// A rough, rounded block, 1 m each way, centred on the origin (scaled per stone).
function stoneShape(rand) {
  let g = new THREE.BoxGeometry(1, 1, 1, 3, 1, 1);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const lean = (rand() - 0.5) * 0.25; // top a little out of square
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * 2, y = p.getY(i) * 2, z = p.getZ(i) * 2;
    // Round the corners: part of the way towards a rounded box
    const len = Math.pow(Math.abs(x) ** 3 + Math.abs(y) ** 3 + Math.abs(z) ** 3, 1 / 3);
    const k = 0.55;
    x = x * (1 - k) + (x / len) * k * 1.15;
    y = y * (1 - k) + (y / len) * k * 1.15;
    z = z * (1 - k) + (z / len) * k * 1.15;
    const n = 1 + (rand() - 0.5) * 0.18;
    p.setXYZ(i, (x * 0.5 + (y > 0 ? lean * 0.15 : 0)) * n, y * 0.5 * (1 + (rand() - 0.5) * 0.25), z * 0.5 * n);
  }
  g.computeVertexNormals();
  const out = {
    pos: Float32Array.from(p.array),
    nor: Float32Array.from(g.attributes.normal.array),
    idx: Uint32Array.from(g.index.array),
    shade: new Float32Array(p.count),
  };
  // Darker low down (earth and shadow), lighter on top, small changes per corner
  for (let i = 0; i < p.count; i++) out.shade[i] = (0.66 + 0.34 * Math.min(1, Math.max(0, (p.getY(i) + 0.45) / 0.8))) * (0.92 + rand() * 0.16);
  g.dispose();
  return out;
}

// ---------- The ragged inner edge of the soil strip ----------
// Alpha map (green channel): across = v (0 at the stones, 1 at the strip's inner edge),
// along = u (one copy per 1.2 m, tiles along the kerb). alphaTest cuts the edge.
function edgeAlphaTexture() {
  const W = 256, H = 64;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  const rand = makeRandom(SEED + 5);
  const ph = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
  const edge = new Float32Array(W);
  for (let u = 0; u < W; u++) {
    const t = u / W;
    edge[u] = 0.7 + 0.1 * Math.sin(t * 6.283 * 2 + ph[0]) + 0.07 * Math.sin(t * 6.283 * 5 + ph[1]) + 0.04 * Math.sin(t * 6.283 * 13 + ph[2]);
  }
  // Grass fingers reaching into the soil
  for (let i = 0; i < 70; i++) {
    const u0 = Math.floor(rand() * W), w = 1 + Math.floor(rand() * 3), d = 0.08 + rand() * 0.3;
    for (let k = -w; k <= w; k++) {
      const u = (u0 + k + W) % W;
      edge[u] = Math.min(edge[u], edge[u] - d * (1 - Math.abs(k) / (w + 1)));
    }
  }
  g.fillStyle = '#fff';
  for (let u = 0; u < W; u++) g.fillRect(u, 0, 1, Math.max(4, edge[u] * H));
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.channel = 1; // uses the geometry's second uv set
  return tex;
}

// ---------- Main ----------
// blockers: footprints stones must keep out of (steps, porches, stands, fences, ...);
// floors: raised floors (only those at ground level, not `upper` ones, are used).
export function createLawnEdges(scene, data, { blockers = [], floors = [] } = {}) {
  const started = performance.now();
  const rand = makeRandom(SEED);
  const ring = data.boundary?.polygon;

  const lawns = (data.grounds || []).filter(
    (g) =>
      (g.type === 'grass' || g.type === 'park') && !g.sport3d && g.polygon?.length > 2 &&
      !OWN_EDGE.some((p) => g.id.startsWith(p)) && Math.abs(signedArea(g.polygon)) >= MIN_AREA
  );
  const lawnGrid = makeGrid(32);
  for (const g of lawns) lawnGrid.add({ poly: g.polygon }, ...bboxOf(g.polygon));
  const inLawn = (x, z) => lawnGrid.some(x, z, 0, (it) => pointInPolygon(it.poly, x, z));

  // Visible roads and footpaths, as segments with half widths
  const roads = makeGrid(16);
  let maxHalf = 1;
  const segments = [];
  for (const r of data.roads) {
    if (r.hidden || r.points.length < 2) continue;
    const w = roadWidth(r);
    for (let i = 0; i < r.points.length - 1; i++) {
      const [ax, az] = r.points[i], [bx, bz] = r.points[i + 1];
      const half = (Array.isArray(w) ? Math.max(w[i], w[i + 1]) : w) / 2;
      maxHalf = Math.max(maxHalf, half);
      const s = { ax, az, bx, bz, half };
      segments.push(s);
      roads.add(s, Math.min(ax, bx) - half, Math.min(az, bz) - half, Math.max(ax, bx) + half, Math.max(az, bz) + half);
    }
  }
  // Is (x, z) within `extra` m of any road's surface?
  const onRoad = (x, z, extra) => roads.some(x, z, maxHalf + extra, (s) => segDistance(x, z, s.ax, s.az, s.bx, s.bz) < s.half + extra);

  // Footprints: buildings, cycle stands, rooms, blockers, ground-level raised floors, other
  // ground surfaces (paved courts, planters, sports grounds, water)
  const blocks = makeGrid(16);
  const addPoly = (poly) => poly?.length > 2 && blocks.add({ poly }, ...bboxOf(poly));
  for (const b of data.buildings) addPoly(b.polygon);
  for (const s of data.cycleStands || []) addPoly(s.polygon);
  for (const r of data.rooms || []) addPoly(r.polygon);
  for (const p of blockers) addPoly(p);
  for (const f of floors) if (!f.upper) addPoly(f.polygon);
  for (const g of data.grounds || []) if (!['grass', 'park'].includes(g.type)) addPoly(g.polygon);
  const blocked = (x, z, room) => blocks.some(x, z, room + 0.5, (it) => pointInPolygon(it.poly, x, z) || edgeDistance(it.poly, x, z) < room);

  const placed = makeGrid(4); // stone centres
  const near = (x, z, d) => placed.some(x, z, d, (s) => Math.hypot(s.x - x, s.z - z) < d);

  const shapes = Array.from({ length: 6 }, () => stoneShape(rand));
  const stones = []; // { x, z, dx, dz, len, w, h, shape, tint }
  const strips = []; // { x, z, dx, dz, nx, nz, len, from, s }
  const covered = []; // ground with no tufts (stone + strip), as small rectangles
  const runs = []; // kerb lines for the maps: [[x, z], [x, z]]

  // Lays stones along a -> b, their outer face `offset` m from the line on the side of the
  // unit normal (nx, nz). lawnCheck: the stone and its strip must be on a lawn.
  function lay(ax, az, bx, bz, nx, nz, offset, lawnCheck) {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.6) return;
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    let run = null;
    const close = () => {
      if (run && run.n >= 2) runs.push([run.a, run.b]);
      run = null;
    };
    for (let s = rand() * 0.15; ; ) {
      const L = between(rand, STONE.len), gap = between(rand, STONE.gap), w = between(rand, STONE.width);
      const c = s + L / 2;
      if (c + L / 2 > len) break;
      const off = offset + w / 2;
      const x = ax + dx * c + nx * off, z = az + dz * c + nz * off;
      const sx = x + nx * (w / 2 + STRIP / 2), sz = z + nz * (w / 2 + STRIP / 2); // strip middle
      const ok =
        (!ring || pointInPolygon(ring, x, z)) &&
        (!lawnCheck || (inLawn(x, z) && inLawn(sx, sz))) &&
        !onRoad(x, z, w / 2 + 0.02) && !onRoad(sx, sz, 0.05) &&
        !blocked(x, z, w / 2 + 0.08) && !blocked(sx, sz, 0.05) &&
        !near(x, z, 0.3);
      if (ok) {
        const yaw = (rand() - 0.5) * 0.08;
        const ddx = dx * Math.cos(yaw) - dz * Math.sin(yaw), ddz = dz * Math.cos(yaw) + dx * Math.sin(yaw);
        stones.push({ x, z, dx: ddx, dz: ddz, len: L, w, h: between(rand, STONE.height), shape: Math.floor(rand() * shapes.length), tint: STONE_COLORS[Math.floor(rand() * STONE_COLORS.length)], k: 0.9 + rand() * 0.2 });
        placed.add({ x, z }, x, z, x, z);
        const half = L / 2 + gap / 2 + 0.02;
        strips.push({ x: ax + dx * c + nx * (offset + w - 0.03), z: az + dz * c + nz * (offset + w - 0.03), dx, dz, nx, nz, half, s: c });
        const o0 = offset - 0.02, o1 = offset + w + STRIP;
        covered.push([
          [ax + dx * (c - half) + nx * o0, az + dz * (c - half) + nz * o0],
          [ax + dx * (c + half) + nx * o0, az + dz * (c + half) + nz * o0],
          [ax + dx * (c + half) + nx * o1, az + dz * (c + half) + nz * o1],
          [ax + dx * (c - half) + nx * o1, az + dz * (c - half) + nz * o1],
        ]);
        const kx = ax + dx * c + nx * offset, kz = az + dz * c + nz * offset;
        if (!run) run = { a: [kx, kz], b: [kx, kz], n: 0 };
        run.b = [kx, kz];
        run.n++;
      } else close();
      s += L + gap;
    }
    close();
  }

  // 1. Along both sides of every road and footpath, where the lawn meets it
  for (const s of segments) {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (len < 0.6) continue;
    const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
    if (!lawnGrid.some(mx, mz, len / 2 + s.half + 2, () => true)) continue; // no lawn near
    const dx = (s.bx - s.ax) / len, dz = (s.bz - s.az) / len;
    for (const side of [1, -1]) lay(s.ax, s.az, s.bx, s.bz, -dz * side, dx * side, s.half + ROAD_GAP, true);
  }
  // 2. Along the lawns' own outlines, just inside
  for (const g of lawns) {
    const poly = g.polygon;
    const ccw = signedArea(poly) > 0; // in (x, z): positive = the inside is to the left of each edge
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, az] = poly[j], [bx, bz] = poly[i];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.6) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      const nx = ccw ? -dz : dz, nz = ccw ? dx : -dx; // towards the inside
      lay(ax, az, bx, bz, nx, nz, 0.03, false);
    }
  }

  // ---------- Stones: one merged mesh ----------
  let nv = 0, ni = 0;
  for (const st of stones) {
    nv += shapes[st.shape].pos.length / 3;
    ni += shapes[st.shape].idx.length;
  }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
  const idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  const tints = Object.fromEntries(STONE_COLORS.map((h) => [h, linear(h)]));
  for (const st of stones) {
    const sh = shapes[st.shape];
    const n = sh.pos.length / 3;
    const H = st.h + STONE.sink;
    const px = -st.dz, pz = st.dx; // across
    const t = tints[st.tint];
    for (let i = 0; i < n; i++) {
      const lx = sh.pos[i * 3] * st.len, ly = sh.pos[i * 3 + 1] * H + (st.h - STONE.sink) / 2, lz = sh.pos[i * 3 + 2] * st.w;
      const o = (vo + i) * 3;
      pos[o] = st.x + lx * st.dx + lz * px;
      pos[o + 1] = ly;
      pos[o + 2] = st.z + lx * st.dz + lz * pz;
      // normals under a non-uniform scale: divide by the scale, then turn
      let ax = sh.nor[i * 3] / st.len, ay = sh.nor[i * 3 + 1] / H, az = sh.nor[i * 3 + 2] / st.w;
      const l = Math.hypot(ax, ay, az) || 1;
      ax /= l; ay /= l; az /= l;
      nor[o] = ax * st.dx + az * px;
      nor[o + 1] = ay;
      nor[o + 2] = ax * st.dz + az * pz;
      const k = sh.shade[i] * st.k;
      col[o] = t[0] * k;
      col[o + 1] = t[1] * k;
      col[o + 2] = t[2] * k;
    }
    for (let i = 0; i < sh.idx.length; i++) idx[io + i] = sh.idx[i] + vo;
    vo += n;
    io += sh.idx.length;
  }
  const group = new THREE.Group();
  group.name = 'lawn-edges';
  if (stones.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.name = 'lawn-kerb-stones';
    group.add(mesh);
  }

  // ---------- Soil strip: one merged mesh of quads ----------
  if (strips.length) {
    const sp = new Float32Array(strips.length * 12), suv = new Float32Array(strips.length * 8);
    const suv1 = new Float32Array(strips.length * 8), scol = new Float32Array(strips.length * 12);
    const sidx = new Uint32Array(strips.length * 6);
    strips.forEach((q, i) => {
      const corners = [
        [-q.half, 0], [q.half, 0], [q.half, STRIP + 0.03], [-q.half, STRIP + 0.03],
      ];
      corners.forEach(([a, b], k) => {
        const x = q.x + q.dx * a + q.nx * b, z = q.z + q.dz * a + q.nz * b;
        sp.set([x, STRIP_Y, z], i * 12 + k * 3);
        suv.set([x / SOIL_TILE_M, z / SOIL_TILE_M], i * 8 + k * 2);
        suv1.set([(q.s + a) / 1.2, b / (STRIP + 0.03)], i * 8 + k * 2);
        const shade = b === 0 ? 0.78 : 1; // darker against the stones
        scol.set([shade, shade, shade], i * 12 + k * 3);
      });
      const b = i * 4;
      // faces must point up: check the winding with the normal's side
      const up = q.dx * q.nz - q.dz * q.nx > 0;
      sidx.set(up ? [b, b + 2, b + 1, b, b + 3, b + 2] : [b, b + 1, b + 2, b, b + 2, b + 3], i * 6);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    const sn = new Float32Array(strips.length * 12);
    for (let i = 1; i < sn.length; i += 3) sn[i] = 1;
    geo.setAttribute('normal', new THREE.BufferAttribute(sn, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(suv, 2));
    geo.setAttribute('uv1', new THREE.BufferAttribute(suv1, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(scol, 3));
    geo.setIndex(new THREE.BufferAttribute(sidx, 1));
    geo.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({
      map: groundTextures().soil,
      alphaMap: edgeAlphaTexture(),
      alphaTest: 0.5,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'lawn-soil-strip';
    group.add(mesh);
  }
  scene.add(group);

  data.kerbs = runs; // drawn on the minimap and the full map (mapDraw.js)
  console.log(`Lawn edges: ${lawns.length} lawns, ${stones.length} stones, ${runs.length} kerb lines | ${Math.round(performance.now() - started)} ms`);
  return { group, runs, covered, count: stones.length };
}
