import * as THREE from 'three';
import { loadCampus, pickBuilding, highlightBuilding } from './world/campus.js';
import { createCollision } from './player/collision.js';
import { createPlayer, spawnAtGate } from './player/player.js';
import { createFollowCamera } from './player/camera.js';
import { createControlsHint, createSpeedControl } from './ui/hud.js';
import { createLandmarks, CATEGORY_COLORS } from './game/landmarks.js';
import { createInfoCard } from './ui/card.js';
import { createProps } from './world/props.js';
import { createGroundText } from './world/groundText.js';
import { createRoadMarkings } from './world/roadMarkings.js';
import { createVegetation } from './world/environment.js';
import { createQuickTravel } from './ui/menu.js';
import { createMinimap } from './ui/minimap.js';
import { createFullMap } from './ui/fullmap.js';
import { createCoords } from './ui/coords.js';
import { createBoundaryWall, WALL_HEIGHT } from './world/boundary.js';
import { createGates } from './world/gates.js';
import { createInteriors } from './world/interiors.js';
import { createMainBuilding } from './world/mainBuilding.js';
import { createDograHall } from './world/dograHall.js';
import { createLHC } from './world/lhc.js';
import { createDograRoute } from './world/dograRoute.js';
import { createDograInside } from './world/dograInside.js';
import { createLibrary } from './world/library.js';
import { createLibraryInside } from './world/libraryInside.js';
import { createShopKiosks } from './world/shopKiosks.js';
import { createSatpuraInside } from './world/satpuraInside.js';
import { createHostels } from './world/hostels.js';
import { createStyledHostels } from './world/styledHostels.js';
import { createSportsGrounds } from './world/sportsGrounds.js';
import { createPool } from './world/pool.js';
import { createGroundMaterial } from './world/groundCover.js';
import { createLawnEdges } from './world/lawnEdges.js';
import { createGrass } from './world/grass.js';
import { hideLoading, showLoadingError } from './ui/loading.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 3000);
camera.position.set(0, 300, 400);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);

// Light
scene.add(new THREE.HemisphereLight(0xe6f0ff, 0x5a6b45, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.8);
sun.position.set(600, 1000, 400);
scene.add(sun);

// Base ground under the whole campus: rough wild grass (groundCover.js). Cut into 50 m
// squares: as two huge triangles its depth came out a few centimetres wrong close to the
// camera, so flat paving laid just above it (e.g. Satpura's forecourt) vanished when seen
// from eye height.
const ground = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000, 100, 100), createGroundMaterial('wild'));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

createControlsHint();
const followCam = createFollowCamera(camera, renderer.domElement);

// ---------- Load campus, then the player ----------
let campus = null;
let collision = null;
let player = null;
let landmarks = null;
let props = null;
let mainBuilding = null;
let grass = null;
let minimap = null;
let coords = null;
let fullMap = null;
const speedControl = createSpeedControl({ onChange: (v) => player?.setSpeedMultiplier(v) });

// Horizontal field of view of the camera, for the minimap's view cone.
const horizontalFov = () =>
  (2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect) * 180) / Math.PI;

// Jump to a place from the list: nearest open spot, facing the place.
// Returns true if the player was moved.
function goTo(place) {
  if (!player || !collision) return false;
  let spot;
  if (place.spawn) spot = spawnAtGate(campus.data, collision);
  else {
    const s = place.stand;
    // (checked at the stand's own height: a first-floor spot is inside walls at ground level)
    spot = s && !collision.isBlocked(s.x, s.z, s.y ?? 0) ? { x: s.x, z: s.z } : collision.findFreeSpot(place.x, place.z);
    if (spot) {
      const dx = place.x - spot.x, dz = place.z - spot.z;
      spot.yaw = Math.hypot(dx, dz) > 0.5 ? Math.atan2(dx, dz) : player.object.rotation.y;
    }
  }
  if (!spot) {
    console.warn(`No open spot found near ${place.name}`);
    return false;
  }
  // Start on the floor there (e.g. the top landing inside Dogra Hall), not under it.
  player.place(spot.x, spot.z, spot.yaw, collision.floorAt(spot.x, spot.z, place.stand?.y ?? 0));
  followCam.setBehind(spot.yaw);
  if (place.lookUp) followCam.lookUp(); // e.g. the tall flag at Himadri Circle
  else followCam.setPitch(0.2); // a bit flatter than normal, so the building and its name fit
  return true;
}

// A name clicked on the full map (see mapDraw.js drawLabels).
// Places in the jump list go to the same spot as the list; other places to the nearest
// open spot; a road name puts the player on that road, facing along it.
function goToMapName(label) {
  if (!player || !collision) return false;
  const p = label.place;
  if (!p) {
    const spot = collision.findFreeSpot(label.x, label.z);
    if (!spot) return false;
    player.place(spot.x, spot.z, label.yaw);
    followCam.setBehind(label.yaw);
    followCam.setPitch(0.2);
    return true;
  }
  const jump = (landmarks?.jumps || []).find(
    (j) =>
      !j.spawn &&
      ((p.landmark && j.landmark === p.landmark.id) || (j.name === p.name && Math.hypot(j.x - p.x, j.z - p.z) < 80))
  );
  return goTo(jump || { name: p.name, x: p.x, z: p.z });
}

// Strips to keep free of trees for each jump-list spot with a stand: from the stand
// back to where the camera ends up (goTo puts it behind the player, facing the place),
// and a narrower one towards the place, so it stays in view.
function jumpViews(jumps = []) {
  return jumps
    .filter((j) => j.stand)
    .flatMap((j) => {
      const { x, z } = j.stand;
      const dx = j.x - x, dz = j.z - z;
      const l = Math.hypot(dx, dz) || 1;
      const ux = dx / l, uz = dz / l;
      const ahead = Math.min(l, 30);
      return [
        { ax: x, az: z, bx: x - ux * 9, bz: z - uz * 9, r: 4.5 },
        { ax: x, az: z, bx: x + ux * ahead, bz: z + uz * ahead, r: 3 },
      ];
    });
}

async function start() {
  campus = await loadCampus(scene);
  const wall = createBoundaryWall(scene, campus.data);
  const gates = createGates(scene, campus.data);
  const rooms = createInteriors(scene, campus.data);
  // Main Building's fins, roof structures, name, staircase and flags (owner's photos)
  mainBuilding = createMainBuilding(scene, campus.data);
  // Dogra Hall's raised shell roof on the front block (owner's photos)
  createDograHall(scene, campus.data);
  // Lecture Hall Complex: glass front, canopy, steps, lobby, courtyard, a lecture hall
  const lhc = createLHC(scene, campus.data);
  // The way up to Dogra Hall: library stairs, bridge, landing, door, ramp tower ("spiral
  // stairs"); and the hall inside (seats, stage, screen, projector)
  const dograRoute = createDograRoute(scene);
  const dograInside = createDograInside(scene, campus.data);
  // Central Library: first-floor entrance, roof, the AMUL / Nescafe / Shiru kiosks; and the
  // first floor inside (reading room, stacks, seminar room)
  const library = createLibrary(scene);
  const libraryInside = createLibraryInside(scene, campus.data);
  // Mother Dairy (both) and SCOOPS: simple kiosks like AMUL / Nescafe / Shiru
  createShopKiosks(scene, campus.data);
  // Hostels in the design of the owner's Jwalamukhi photo: sunshades, entrance canopy,
  // name board, planter, pots, roof tanks (walls and roofs come from campus.js)
  const hostels = createHostels(scene, campus.data);
  // Hostels with a design file of their own (Kumaon, ...): porches, boards, plants, tanks;
  // also RnI Park (its court, planters, entrance, roof plant)
  const styled = createStyledHostels(scene, campus.data);
  // Inside Satpura's sandstone block: lobby, corridor, a room, the common room
  const satpuraInside = createSatpuraInside(scene, campus.data);
  // Sports grounds: fences and gates, and the pitches, courts, goals, nets, stands inside them
  const sports = createSportsGrounds(scene, campus.data);
  const pool = createPool(scene, campus.data); // the SAC's swimming pool
  props = createProps(scene, campus.data);
  const groundText = createGroundText(scene, campus.data);
  createRoadMarkings(scene, campus.shown, { avoid: groundText.textSpots });
  // Landmarks are extra: if they fail to load, the game still runs. They load before
  // the trees, so the jump-list spots (and the views from them) are kept free of trees.
  try {
    landmarks = await createLandmarks(scene, campus.data, campus.shown);
    console.log(`Landmarks: ${landmarks.count}`);
  } catch (err) {
    console.warn('Landmarks not loaded:', err.message);
  }
  const blockers = [...props.colliders, ...gates.colliders, ...rooms.colliders, ...mainBuilding.colliders, ...lhc.colliders, ...dograInside.colliders, ...hostels.colliders, ...styled.colliders, ...sports.colliders, ...pool.colliders];
  const floors = [...lhc.floors, ...dograInside.floors, ...dograRoute.floors, ...library.floors, ...libraryInside.floors, ...hostels.floors, ...styled.floors, ...satpuraInside.floors, ...sports.floors, ...pool.floors];
  // Small kerb stones and a soil strip round every lawn (also sets campus.shown.kerbs for the
  // maps), and 3D grass tufts near the camera on open ground and lawns. Both are extras: if
  // one fails, the game still runs without it.
  let lawnEdges = { covered: [] };
  try {
    lawnEdges = createLawnEdges(scene, campus.shown, { blockers, floors });
  } catch (err) {
    console.warn('Lawn edges not built:', err.message);
  }
  try {
    grass = createGrass(scene, campus.shown, { covered: lawnEdges.covered, blockers, floors, spots: groundText.nameSpots });
  } catch (err) {
    console.warn('Grass not built:', err.message);
  }
  // Trees, bushes, flower beds (also sets campus.shown.vegetation for the maps)
  const plants = createVegetation(scene, campus.shown, { avoid: [...blockers, ...lhc.avoid, ...dograRoute.avoid, ...hostels.avoid, ...styled.avoid, ...pool.avoid], keepClear: jumpViews(landmarks?.jumps) });
  collision = createCollision(campus.data, {
    extraPolygons: blockers,
    floors,
    ranged: [...dograRoute.ranged, ...dograInside.ranged, ...libraryInside.ranged, ...satpuraInside.ranged, ...styled.ranged, ...pool.ranged],
    ceilings: [...satpuraInside.ceilings, ...styled.ceilings],
    trunks: plants.trunks,
    walls: wall?.segments || [],
    wallHeight: WALL_HEIGHT,
  });
  player = await createPlayer(scene);
  player.setSpeedMultiplier(speedControl.value);

  const spawn = spawnAtGate(campus.data, collision);
  if (spawn) {
    player.place(spawn.x, spawn.z, spawn.yaw);
    console.log(`Spawned at ${spawn.gate.name} (x ${spawn.x.toFixed(1)}, z ${spawn.z.toFixed(1)})`);
  } else {
    console.warn('Main Gate not found in campus.json, spawning at the centre.');
    player.place(0, 0, 0);
  }
  followCam.setBehind(player.object.rotation.y);

  // The maps show only what's inside the campus boundary, like the 3D world.
  fullMap = createFullMap(campus.shown, { horizontalFov: horizontalFov(), onPick: goToMapName });
  minimap = createMinimap(campus.shown, { horizontalFov: horizontalFov(), onClick: () => fullMap.open() });
  coords = createCoords(minimap.element);
  if (props.flag) {
    minimap.setFlag(props.flag);
    fullMap.setFlag(props.flag);
  }

  if (landmarks) {
    minimap.setPlaces(landmarks.places, landmarks.roads);
    fullMap.setPlaces(landmarks.places, landmarks.roads);
    if (landmarks.jumps.length) createQuickTravel(landmarks.jumps, goTo);
  }
}
start()
  // Hide the loading screen after the first frame with the player in it has been drawn.
  .then(() => requestAnimationFrame(() => requestAnimationFrame(hideLoading)))
  .catch((err) => {
    console.error('Game failed to start:', err);
    showLoadingError();
  });

// ---------- Building inspector ----------
// Option+click a building to see its name and OSM ID (kept on purpose, so the
// owner can point at exact buildings when asking for changes). The card sits at the
// bottom left; its × button (or Option+click on empty ground) closes it.
const info = createInfoCard({ onClose: () => campus && highlightBuilding(campus, null) });

function showInfo(b) {
  if (!b) {
    info.hide();
    return;
  }
  let cx = 0, cz = 0;
  for (const [x, z] of b.polygon) { cx += x; cz += z; }
  info.show({
    title: b.name || 'No name in OSM',
    untitled: !b.name,
    tag: b.kind,
    color: CATEGORY_COLORS[b.kind] || CATEGORY_COLORS.academic,
    rows: [
      { label: 'ID', value: b.id, mono: true, copy: true },
      { label: 'Height', value: `${b.height} m` },
      { label: 'OSM tag', value: `building=${b.tags.building}`, mono: true },
      { label: 'Position', value: `x ${Math.round(cx / b.polygon.length)}, z ${Math.round(cz / b.polygon.length)}` },
    ],
    note: 'Send this ID to Claude to change the building.',
  });
}

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
renderer.domElement.addEventListener('click', (e) => {
  if (!e.altKey || !campus || document.pointerLockElement) return;
  pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const b = pickBuilding(campus, raycaster);
  highlightBuilding(campus, b);
  showInfo(b);
});

// ---------- Full map keys: M opens / closes, Esc closes ----------
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || !fullMap) return;
  if (e.code === 'KeyM' && !e.repeat) fullMap.toggle();
  else if (e.code === 'Escape') fullMap.close();
});

// ---------- Resize ----------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  landmarks?.setSize(window.innerWidth, window.innerHeight);
  minimap?.setFov(horizontalFov());
  fullMap?.setFov(horizontalFov());
});

// ---------- Game loop ----------
const timer = new THREE.Timer();
timer.connect(document); // pauses time while the tab is hidden
function animate() {
  requestAnimationFrame(animate);
  timer.update();
  const dt = Math.min(Math.max(timer.getDelta(), 0), 0.05); // avoid huge jumps on a slow frame
  if (player) {
    if (!fullMap?.isOpen) {
      // The game pauses while the full map is open.
      player.update(dt, followCam.yaw, collision);
      followCam.update(dt, player.object.position, collision);
      // In a small room the camera is pulled in to just behind the head: hide the player
      // then, so the view isn't one big helmet (e.g. the room inside Satpura).
      player.object.visible = followCam.distanceNow > 1.5;
    }
    minimap?.update(player.object.position, followCam.yaw);
    coords?.update(player.object.position);
    fullMap?.setPlayer(player.object.position, followCam.yaw);
  }
  props?.update(timer.getElapsed());
  grass?.update(camera, timer.getElapsed());
  mainBuilding?.update(timer.getElapsed());
  renderer.render(scene, camera);
  if (landmarks && player) {
    landmarks.update(player.object.position);
    landmarks.render(scene, camera);
  }
}
animate();
