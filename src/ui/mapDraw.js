// Drawing shared by the minimap and the full map: the campus picture (with the
// trees, bushes and flower beds, the rooms inside buildings, the stones and the gates), names of places and roads
// (overlapping names are skipped, most important first), the tiranga marker, the
// player with its view cone and the north arrow.

export const MAP_COLORS = {
  background: '#9aa77a',
  grass: '#6aa84f',
  wood: '#3f7a3a',
  sports: '#4c9a45',
  water: '#3a7bd5',
  paved: '#c4bcac', // paved courts (hostel entrances, RnI Park)
  planter: '#5b8a40', // planters in a paved court (RnI Park)
  // Sports grounds (groundsLayout.js): surfaces inside them, and their fences
  runningTrack: '#b44c34',
  turf: '#4c9a45',
  turfSquare: '#8aab5c',
  cricketPitch: '#d3c191',
  courtSurround: '#3d7a52',
  courtHard: '#2f5f8e',
  courtClay: '#b65a33',
  sand: '#dcc795',
  concrete: '#aaa79f',
  courtPaint: '#4c7d59',
  fence: 'rgba(30,45,35,0.85)',
  kerb: '#d8d0bf', // small kerb stones round the lawns (lawnEdges.js)
  road: '#5a5a5a',
  footway: '#c9c9c9',
  cycleStand: '#7d8a96',
  rooms: { cafe: '#f4e2c6', computers: '#dbe7f3', lecture: '#e8c9c4', auditorium: '#e6c7a3', library: '#dfe3cf' },
  // The way up to Dogra Hall (dograLayout.js): library stairs, bridge, landing, spiral stairs
  walkways: { stairs: '#dba596', bridge: '#e3b1a3', landing: '#d6c3ad', spiral: '#cdb48f' },
  stone: '#8b8378',
  tree: 'rgba(47,102,40,0.82)',
  flameTree: 'rgba(196,92,40,0.82)',
  bush: 'rgba(52,100,40,0.9)',
  gate: '#b4654a',
  buildings: { academic: '#b8c4d6', hostel: '#b5583c', housing: '#e3d3b0', sports: '#f5f5f5', food: '#e8a33d' },
};
const GROUND_STYLE = {
  grass: 'grass', park: 'grass', wood: 'wood', water: 'water',
  pitch: 'sports', track: 'sports', sports_centre: 'sports', stadium: 'sports',
  paved: 'paved', planter: 'planter',
  'running-track': 'runningTrack', turf: 'turf', 'turf-square': 'turfSquare', 'cricket-pitch': 'cricketPitch',
  'court-surround': 'courtSurround', 'court-hard': 'courtHard', 'court-clay': 'courtClay', sand: 'sand',
  concrete: 'concrete', 'court-paint': 'courtPaint',
};
const ROAD_WIDTH = { tertiary: 8, residential: 6, service: 4, footway: 2, path: 1.5 };

// Text colours on the map, by category.
const TEXT_COLORS = {
  hostel: '#7a2a10', ground: '#1d5c1f', sports: '#1d5c1f', food: '#7a4a00', shop: '#8a1f4a',
  services: '#00626e', housing: '#6b5530', circle: '#6b4a00', gate: '#7a5200', stones: '#4a4540',
  'student life': '#5a2a8a', academic: '#1d2a3a',
};

// ---------- Campus picture ----------
// Draws in world metres: the caller sets the canvas transform (metres -> pixels).
// pxPerMetre is only used to keep thin lines about 1 px wide.
export function drawCampus(g, data, pxPerMetre) {
  const path = (pts, close) => {
    g.beginPath();
    pts.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
    if (close) g.closePath();
  };

  g.lineCap = 'round';
  g.lineJoin = 'round';

  // Nothing outside the campus boundary shows: everything up to the stones is cut
  // at the boundary line. The boundary line and the gates (which sit on it) are not.
  g.save();
  if (data.boundary) {
    path(data.boundary.polygon, true);
    g.clip();
  }

  for (const gr of data.grounds || []) {
    const style = GROUND_STYLE[gr.type];
    if (!style) continue;
    path(gr.polygon, true);
    g.fillStyle = MAP_COLORS[style];
    g.fill();
  }

  // Kerb stones round the lawns (gaps where paths join)
  if (data.kerbs?.length) {
    g.strokeStyle = MAP_COLORS.kerb;
    g.lineWidth = Math.max(0.3, 0.8 / pxPerMetre);
    g.beginPath();
    for (const [a, b] of data.kerbs) {
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
    }
    g.stroke();
  }

  // Fences round the sports grounds (gaps at the gates)
  g.strokeStyle = MAP_COLORS.fence;
  g.lineWidth = Math.max(0.4, 1 / pxPerMetre);
  for (const f of data.fences || []) for (const run of f.runs) {
    path(run, false);
    g.stroke();
  }

  for (const pass of ['road', 'footway']) {
    g.strokeStyle = MAP_COLORS[pass];
    for (const r of data.roads) {
      if (r.hidden) continue; // OSM halves of Main Road (overrides.js MAIN_ROAD)
      const isFoot = r.type === 'footway' || r.type === 'path';
      if ((pass === 'footway') !== isFoot) continue;
      if (r.widths) {
        // Width changes along the road: one piece at a time (round ends join them).
        for (let i = 0; i < r.points.length - 1; i++) {
          path([r.points[i], r.points[i + 1]], false);
          g.lineWidth = (r.widths[i] + r.widths[i + 1]) / 2;
          g.stroke();
        }
        continue;
      }
      path(r.points, false);
      g.lineWidth = r.width || ROAD_WIDTH[r.type] || 4;
      g.stroke();
    }
  }

  g.fillStyle = MAP_COLORS.cycleStand;
  for (const s of data.cycleStands || []) {
    path(s.polygon, true);
    g.fill();
  }
  // Plants (environment.js): flower beds, bushes, then tree tops, at their real size.
  const veg = data.vegetation;
  if (veg) {
    for (const f of veg.beds) {
      g.save();
      g.translate(f.x, f.z);
      g.rotate(-f.rot);
      g.fillStyle = f.color;
      g.fillRect(-1.2, -0.45, 2.4, 0.9);
      g.restore();
    }
    for (const b of veg.bushes) {
      g.beginPath();
      g.arc(b.x, b.z, b.r, 0, Math.PI * 2);
      g.fillStyle = b.color || MAP_COLORS.bush;
      g.fill();
    }
    for (const t of veg.trees) {
      g.beginPath();
      g.arc(t.x, t.z, t.r, 0, Math.PI * 2);
      g.fillStyle = t.kind === 'flame' ? MAP_COLORS.flameTree : MAP_COLORS.tree;
      g.fill();
    }
  }

  g.strokeStyle = 'rgba(0,0,0,0.18)';
  g.lineWidth = 1 / pxPerMetre;
  for (const b of data.buildings) {
    if (b.minHeight > 0) continue; // roof pieces over passages: the passage shows as open
    path(b.polygon, true);
    for (const h of b.holes || []) { // courtyards stay open (what is in them shows)
      h.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
      g.closePath();
    }
    g.fillStyle = MAP_COLORS.buildings[b.kind] || MAP_COLORS.buildings.academic;
    g.fill('evenodd');
    if (!b.passage && !b.interior) g.stroke(); // no seams across a building cut into pieces
  }

  // Rooms inside buildings (CCD, CSC), in their own light colour
  for (const r of data.rooms || []) {
    path(r.polygon, true);
    g.fillStyle = MAP_COLORS.rooms[r.type] || MAP_COLORS.rooms.cafe;
    g.fill();
  }

  // Stairs, bridge and landing on the way up to Dogra Hall, drawn over the ground and
  // buildings (the bridge crosses open ground; the stairs stand against the library)
  g.strokeStyle = 'rgba(90,60,50,0.45)';
  g.lineWidth = 1 / pxPerMetre;
  for (const w of data.walkways || []) {
    path(w.polygon, true);
    g.fillStyle = MAP_COLORS.walkways[w.kind] || MAP_COLORS.walkways.landing;
    g.fill();
    g.stroke();
  }

  // Stones: small ovals
  g.fillStyle = MAP_COLORS.stone;
  for (const s of data.stones || []) {
    for (const r of s.rocks) {
      g.beginPath();
      g.ellipse(r.center[0], r.center[1], r.size[0] / 2, r.size[2] / 2, ((r.angle || 0) * Math.PI) / 180, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.restore();

  if (data.boundary) {
    path(data.boundary.polygon, true);
    g.setLineDash([10, 8]);
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.lineWidth = Math.max(2.5, 1.5 / pxPerMetre);
    g.stroke();
    g.setLineDash([]);
  }

  // Gates: the two pillars and the beam across the road
  for (const gt of data.gateways || []) {
    const half = gt.width / 2 + 0.7;
    const p1 = [gt.x - gt.wx * half, gt.z - gt.wz * half], p2 = [gt.x + gt.wx * half, gt.z + gt.wz * half];
    g.strokeStyle = MAP_COLORS.gate;
    g.lineWidth = Math.max(1.2, 2 / pxPerMetre);
    path([p1, p2], false);
    g.stroke();
    g.fillStyle = MAP_COLORS.gate;
    const s = Math.max(1.4, 3 / pxPerMetre);
    for (const [x, z] of [p1, p2]) g.fillRect(x - s / 2, z - s / 2, s, s);
  }
}

// ---------- Names ----------
const widths = new Map();
function measure(g, font, text) {
  const key = font + '|' + text;
  let w = widths.get(key);
  if (w == null) {
    g.font = font;
    w = g.measureText(text).width;
    widths.set(key, w);
  }
  return w;
}

// Splits a long name into at most 2 lines of about maxWidth px.
function wrap(g, font, text, maxWidth) {
  if (measure(g, font, text) <= maxWidth) return [text];
  const words = text.split(/\s+/);
  let first = words[0];
  let i = 1;
  while (i < words.length && measure(g, font, first + ' ' + words[i]) <= maxWidth) first += ' ' + words[i++];
  if (i >= words.length) return [first];
  let rest = words.slice(i).join(' ');
  if (measure(g, font, rest) > maxWidth * 1.15) {
    while (rest.length > 1 && measure(g, font, rest + '…') > maxWidth * 1.15) rest = rest.slice(0, -1);
    rest = rest.trimEnd() + '…';
  }
  return [first, rest];
}

const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

function haloText(g, text, x, y) {
  g.strokeText(text, x, y);
  g.fillText(text, x, y);
}

// places: from places.js. roads: from places.js (roadGroups).
// project(x, z) -> [px, py] in canvas pixels. reserved: rects to keep clear.
// small = minimap sizes.
// Returns the names drawn, for clicking: [{ rect, name, place }] for places and
// [{ rect, name, x, z, yaw }] for roads (x, z = point on the road, yaw = along it).
export function drawLabels(g, { places, roads, project, width, height, reserved = [], small = false }) {
  const taken = [...reserved];
  const drawn = [];
  const free = (r) => !taken.some((o) => overlaps(r, o));
  const size = small ? 10 : 12;
  const maxWidth = small ? 88 : 130;

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(255,255,255,0.92)';
  g.lineWidth = 3;

  const drawPlace = (p) => {
    const [sx, sy] = project(p.labelX, p.labelZ);
    if (sx < -60 || sy < -30 || sx > width + 60 || sy > height + 30) return;
    const bold = p.kind === 'landmark' || p.kind === 'circle';
    const font = p.kind === 'ground'
      ? `italic 600 ${size}px system-ui, sans-serif`
      : `${bold ? 700 : 500} ${bold ? size + 1 : size}px system-ui, sans-serif`;
    const lines = wrap(g, font, p.name, maxWidth);
    const lh = (bold ? size + 1 : size) * 1.2;
    const w = Math.max(...lines.map((l) => measure(g, font, l))) + 4;
    const h = lines.length * lh + 2;
    const rect = { x: sx - w / 2, y: sy - h / 2, w, h };
    if (!free(rect)) return;
    taken.push(rect);
    drawn.push({ rect, name: p.name, place: p });
    g.font = font;
    g.fillStyle = TEXT_COLORS[p.category] || TEXT_COLORS.academic;
    lines.forEach((l, i) => haloText(g, l, sx, sy - h / 2 + lh * (i + 0.5) + 1));
  };

  const drawRoad = (road) => {
    const font = `italic 500 ${size}px system-ui, sans-serif`;
    const tw = measure(g, font, road.name);
    const segs = [];
    for (const { points } of road.lines) {
      for (let i = 0; i < points.length - 1; i++) {
        const [ax, ay] = project(points[i][0], points[i][1]);
        const [bx, by] = project(points[i + 1][0], points[i + 1][1]);
        const len = Math.hypot(bx - ax, by - ay);
        if (len >= tw + 12) segs.push({ ax, ay, bx, by, len, a: points[i], b: points[i + 1] });
      }
    }
    segs.sort((a, b) => b.len - a.len);
    const done = [];
    for (const s of segs) {
      const mx = (s.ax + s.bx) / 2, my = (s.ay + s.by) / 2;
      if (mx < 0 || my < 0 || mx > width || my > height) continue;
      if (done.some(([x, y]) => Math.hypot(x - mx, y - my) < (small ? 1e9 : 260))) continue;
      let ang = Math.atan2(s.by - s.ay, s.bx - s.ax);
      if (ang > Math.PI / 2) ang -= Math.PI;
      if (ang < -Math.PI / 2) ang += Math.PI;
      const c = Math.abs(Math.cos(ang)), sn = Math.abs(Math.sin(ang));
      const bw = tw * c + size * sn, bh = tw * sn + size * c;
      const rect = { x: mx - bw / 2, y: my - bh / 2, w: bw, h: bh };
      if (!free(rect)) continue;
      taken.push(rect);
      done.push([mx, my]);
      drawn.push({
        rect, name: road.name,
        x: (s.a[0] + s.b[0]) / 2, z: (s.a[1] + s.b[1]) / 2,
        yaw: Math.atan2(s.b[0] - s.a[0], s.b[1] - s.a[1]),
      });
      g.save();
      g.translate(mx, my);
      g.rotate(ang);
      g.font = font;
      g.fillStyle = '#3a3a3a';
      haloText(g, road.name, 0, 0);
      g.restore();
    }
  };

  // Most important first: landmarks and roundabouts, then road names, then the rest
  // (bigger buildings before smaller ones).
  const sorted = places.slice().sort((a, b) => a.priority - b.priority || b.area - a.area);
  sorted.filter((p) => p.priority <= 1).forEach(drawPlace);
  (roads || []).forEach(drawRoad);
  sorted.filter((p) => p.priority > 1).forEach(drawPlace);
  return drawn;
}

// ---------- Markers ----------
// Small tiranga on a pole; (sx, sy) = foot of the pole. Returns the rect it covers.
export function drawFlag(g, sx, sy, scale = 1) {
  const pole = 18 * scale, fw = 14 * scale, fh = 9.5 * scale;
  const top = sy - pole;
  g.strokeStyle = '#4a4a4a';
  g.lineWidth = 1.6 * scale;
  g.beginPath();
  g.moveTo(sx, sy);
  g.lineTo(sx, top - 1);
  g.stroke();
  const colors = ['#FF9933', '#FFFFFF', '#138808'];
  colors.forEach((c, i) => {
    g.fillStyle = c;
    g.fillRect(sx, top + (fh / 3) * i, fw, fh / 3);
  });
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.lineWidth = 0.8;
  g.strokeRect(sx, top, fw, fh);
  g.fillStyle = '#000080';
  g.beginPath();
  g.arc(sx + fw / 2, top + fh / 2, 1.2 * scale, 0, Math.PI * 2);
  g.fill();
  return { x: sx - 2, y: top - 2, w: fw + 4, h: pole + 4 };
}

// Player dot with the dark "headlight" view cone. yaw = camera yaw.
export function drawPlayer(g, sx, sy, yaw, coneHalf, radius, scale = 1) {
  const ang = Math.atan2(-Math.cos(yaw), -Math.sin(yaw)); // forward = (-sin yaw, -cos yaw) in x/z
  const grad = g.createRadialGradient(sx, sy, 0, sx, sy, radius);
  grad.addColorStop(0, 'rgba(0,0,0,0.5)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.beginPath();
  g.moveTo(sx, sy);
  g.arc(sx, sy, radius, ang - coneHalf, ang + coneHalf);
  g.closePath();
  g.fillStyle = grad;
  g.fill();

  g.beginPath();
  g.arc(sx, sy, 5.5 * scale, 0, Math.PI * 2);
  g.fillStyle = '#ff7a1a';
  g.fill();
  g.lineWidth = 2 * scale;
  g.strokeStyle = '#ffffff';
  g.stroke();
  return { x: sx - 8 * scale, y: sy - 8 * scale, w: 16 * scale, h: 16 * scale };
}

// Red north arrow with "N" under it, centred at x, starting at y = top.
export function drawNorth(g, x, top) {
  g.beginPath();
  g.moveTo(x, top);
  g.lineTo(x - 7, top + 12);
  g.lineTo(x + 7, top + 12);
  g.closePath();
  g.fillStyle = '#e53935';
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.stroke();
  g.font = 'bold 13px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'top';
  g.lineWidth = 3;
  g.strokeText('N', x, top + 14);
  g.fillStyle = '#e53935';
  g.fillText('N', x, top + 14);
  return { x: x - 10, y: top - 2, w: 20, h: 32 };
}
