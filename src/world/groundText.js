// Text painted flat on the ground:
// - "MAIN ROAD" every so often along the main road, from the Main Gate to SAC Circle
//   (route follows OSM roads named "IIT Delhi Main Road", plus short links between them)
// - the name of every named ground (BT Lawn, Hockey Ground, Red Square, ...)
// - names of the other named roads, along the road (like on a map)

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundLabels, roadGroups, boxAlong, pointInPolygon } from '../game/places.js';

const MAIN_ROAD_NAME = /^IIT Delhi Main Road$/i;
const ROUTE_END_ROAD = 'SAC Circle'; // route ends at this roundabout
const LABEL_EVERY = 70; // m between "MAIN ROAD" markings
const TEXT_Y = 0.2; // just above roads (0.12) and footpaths (0.15)

const ROAD_TEXT_EVERY = 150; // m between road names on the same road
const ROAD_TEXT_HEIGHT = { tertiary: 3.2, residential: 2.6, service: 2.2 }; // letter band (m)

// ---------- Route along the main road ----------
const key = (p) => `${p[0]},${p[1]}`;

function mainRoadRoute(data) {
  const gate = (data.gates || []).find((g) => /main gate/i.test(g.name) && g.ref === '1');
  const endPts = data.roads.filter((r) => r.name === ROUTE_END_ROAD).flatMap((r) => r.points);
  if (!gate || !endPts.length) return null;
  const end = endPts.reduce((a, p) => [a[0] + p[0] / endPts.length, a[1] + p[1] / endPts.length], [0, 0]);

  // Graph of drivable roads; main-road edges are "cheaper" so the route sticks to them.
  const adj = new Map();
  const link = (a, b, w) => {
    if (!adj.has(key(a))) adj.set(key(a), { p: a, out: [] });
    adj.get(key(a)).out.push([key(b), w]);
  };
  for (const r of data.roads) {
    if (r.type === 'footway' || r.type === 'path') continue;
    const cost = MAIN_ROAD_NAME.test(r.name || '') ? 1 : 6;
    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i], b = r.points[i + 1];
      const w = Math.hypot(a[0] - b[0], a[1] - b[1]) * cost;
      link(a, b, w);
      link(b, a, w);
    }
  }
  const nearest = (x, z) => {
    let best = null, bd = Infinity;
    for (const [k, n] of adj) {
      const d = Math.hypot(n.p[0] - x, n.p[1] - z);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  };
  const start = nearest(gate.x, gate.z);
  const goal = nearest(end[0], end[1]);

  // Dijkstra with a small binary heap
  const dist = new Map([[start, 0]]);
  const prev = new Map();
  const heap = [[0, start]];
  const push = (item) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, u] = pop();
    if (u === goal) break;
    if (d > (dist.get(u) ?? Infinity)) continue;
    for (const [v, w] of adj.get(u).out) {
      const nd = d + w;
      if (nd < (dist.get(v) ?? Infinity)) {
        dist.set(v, nd);
        prev.set(v, u);
        push([nd, v]);
      }
    }
  }
  if (!dist.has(goal)) return null;
  const path = [];
  for (let k = goal; k; k = prev.get(k)) path.unshift(adj.get(k).p);
  return path;
}

// Points (with direction) every `step` m along a polyline.
function samplesAlong(path, step, startAt, endBefore) {
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) total += Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
  const out = [];
  let walked = 0, next = startAt;
  for (let i = 0; i < path.length - 1 && next <= total - endBefore; i++) {
    const [ax, az] = path[i], [bx, bz] = path[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    while (len > 0 && next <= walked + len && next <= total - endBefore) {
      const t = (next - walked) / len;
      out.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (bx - ax) / len, dz: (bz - az) / len });
      next += step;
    }
    walked += len;
  }
  return out;
}

// ---------- Textures ----------
function roadMarkingTexture() {
  // Road-marking style: tall letters. "MAIN" is the far word and "ROAD" the near one,
  // so from behind the player the screen reads top to bottom "MAIN / ROAD".
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 720;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 92px system-ui, sans-serif';
  for (const [word, y] of [['MAIN', 180], ['ROAD', 540]]) {
    g.save();
    g.translate(128, y);
    g.scale(1, 2.6);
    g.fillText(word, 0, 0);
    g.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function labelTexture(text) {
  const font = 'bold 120px system-ui, sans-serif';
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = font;
  const w = Math.ceil(probe.measureText(text).width) + 60;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = 170;
  const g = c.getContext('2d');
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 14;
  g.strokeStyle = 'rgba(0,0,0,0.45)';
  g.strokeText(text, w / 2, 88);
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.fillText(text, w / 2, 88);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return { tex, aspect: w / 170 };
}

function decalMaterial(map) {
  return new THREE.MeshLambertMaterial({
    map,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -8,
    polygonOffsetUnits: -16,
  });
}

// Flat plane at (x, z): its texture top points along (upX, upZ).
function flatPlane(width, height, x, z, upX, upZ) {
  const geo = new THREE.PlaneGeometry(width, height);
  geo.rotateX(-Math.PI / 2); // lie flat, texture top -> north (-z)
  geo.rotateY(Math.atan2(-upX, -upZ)); // texture top -> (upX, upZ)
  geo.translate(x, TEXT_Y, z);
  return geo;
}

// Closest point of a polyline to (x, z), with the direction of that piece.
function nearestOnPath(path, x, z) {
  let best = null;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i], [bx, bz] = path[i + 1];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    if (!len2) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
    const px = ax + dx * t, pz = az + dz * t;
    const d = Math.hypot(px - x, pz - z);
    if (!best || d < best.d) {
      const len = Math.sqrt(len2);
      best = { d, x: px, z: pz, dx: dx / len, dz: dz / len };
    }
  }
  return best;
}

// ---------- Main ----------
export function createGroundText(scene, data) {
  const route = mainRoadRoute(data);
  let markings = 0;
  // Nothing is painted outside the campus boundary (the 3D world ends at the wall).
  const ring = data.boundary?.polygon;
  const inCampus = (x, z) => !ring || pointInPolygon(ring, x, z);

  const textSpots = []; // where "MAIN ROAD" is painted: lane markings leave a gap there
  if (route) {
    const geos = [];
    samplesAlong(route, LABEL_EVERY, 25, 20).forEach((s, i) => {
      if (!inCampus(s.x, s.z)) return;
      // Alternate direction so people coming from either end can read some.
      const sign = i % 2 === 0 ? 1 : -1;
      geos.push(flatPlane(3.2, 9, s.x, s.z, s.dx * sign, s.dz * sign));
      textSpots.push({ x: s.x, z: s.z, dx: s.dx, dz: s.dz, halfLength: 4.5, halfWidth: 1.6 });
    });
    if (geos.length) {
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), decalMaterial(roadMarkingTexture()));
      mesh.name = 'main-road-text';
      mesh.renderOrder = 1;
      scene.add(mesh);
      markings = geos.length;
    }
  } else {
    console.warn('Main road route not found; "MAIN ROAD" text skipped.');
  }

  // ----- Ground names -----
  const placed = [];
  const nameSpots = [];
  for (const g of groundLabels(data)) {
    if (!inCampus(g.cx, g.cz)) continue;
    // Sports grounds have their name on a board over the gate instead (sportsGrounds.js)
    if (g.ids.some((id) => data.grounds.find((x) => x.id === id)?.sport3d)) continue;
    let box = g.box;
    const near = route && nearestOnPath(route, box.cx, box.cz);
    // Long grounds: text along their length. Roundish ones: text parallel to the main road.
    if (!box.band && near && box.long < box.short * 1.3) box = boxAlong(g.polygons.flat(), near.dx, near.dz);

    const { tex, aspect } = labelTexture(g.name);
    let h = Math.min(box.short * (box.band ? 0.6 : 0.4), 24);
    let w = h * aspect;
    const maxW = box.band ? box.long : box.long * 0.8;
    if (w > maxW) { w = maxW; h = w / aspect; }

    let upX = -box.az, upZ = box.ax;
    if (box.band) {
      // In the end band of a ground: reads upright when looking in from that end.
      if ((g.cx - box.cx) * upX + (g.cz - box.cz) * upZ < 0) { upX = -upX; upZ = -upZ; }
    } else if (near && (box.cx - near.x) * upX + (box.cz - near.z) * upZ < 0) {
      // Text "up" points away from the main road, so it reads upright from the road.
      upX = -upX; upZ = -upZ;
    }
    const mesh = new THREE.Mesh(flatPlane(w, h, box.cx, box.cz, upX, upZ), decalMaterial(tex));
    nameSpots.push({ cx: box.cx, cz: box.cz, ux: upX, uz: upZ, w, h }); // grass.js keeps tufts off it
    mesh.name = `ground-text-${g.name}`;
    mesh.renderOrder = 1;
    scene.add(mesh);
    placed.push(g.name);
  }

  // ----- Road names, lying along the road (Main Road has its own markings) -----
  let roadNames = 0;
  for (const road of roadGroups(data)) {
    if (road.name === 'Main Road') continue;
    const { tex, aspect } = labelTexture(road.name);
    const spots = [];
    const geos = [];
    for (const { points, type } of road.lines) {
      const h = ROAD_TEXT_HEIGHT[type] || 1.8;
      const w = h * aspect;
      for (let i = 0; i < points.length - 1; i++) {
        const [ax, az] = points[i], [bx, bz] = points[i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < w + 4) continue;
        if (!inCampus(ax, az) || !inCampus(bx, bz)) continue;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        if (spots.some(([sx, sz]) => Math.hypot(sx - mx, sz - mz) < ROAD_TEXT_EVERY)) continue;
        // Read left to right as on a north-up map: text runs east-ish (or north on N-S roads).
        let rx = (bx - ax) / len, rz = (bz - az) / len;
        if (rx < -0.01 || (Math.abs(rx) <= 0.01 && rz > 0)) { rx = -rx; rz = -rz; }
        geos.push(flatPlane(w, h, mx, mz, rz, -rx));
        spots.push([mx, mz]);
      }
    }
    if (!geos.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), decalMaterial(tex));
    mesh.name = `road-text-${road.name}`;
    mesh.renderOrder = 1;
    scene.add(mesh);
    roadNames += geos.length;
  }

  console.log(`Ground text: ${markings} "MAIN ROAD" markings; ${roadNames} road names; grounds: ${placed.join(', ')}`);
  return { route, textSpots, nameSpots };
}
