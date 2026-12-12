// Third-person player: loads public/models/character.glb (Idle / Walk / Run
// animations), falls back to a capsule if the model is missing, and moves with
// WASD relative to the camera. Shift = run. Space = a small jump.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const WALK_SPEED = 4; // m/s
const RUN_SPEED = 8; // m/s
const ACCELERATION = 12; // how quickly speed changes (higher = snappier)
const TURN_RATE = 10; // how quickly the character turns to face movement
const MODEL_HEIGHT = 1.75; // m, model is scaled to this height
const FADE_TIME = 0.25; // s, animation cross-fade
const JUMP_HEIGHT = 0.7; // m, a small hop
const GRAVITY = 20; // m/s², a bit more than real so the hop feels snappy
const JUMP_SPEED = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT); // m/s upwards at take-off
const AIR_TIME = (2 * JUMP_SPEED) / GRAVITY; // s, take-off to landing (~0.5 s)
const JUMP_FADE = 0.08; // s, quicker cross-fade in and out of the jump pose

// ---------- Keyboard ----------
function createKeyboard() {
  const down = new Set();
  let jumpPressedAt = -Infinity; // time Space last went down (ms)
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return; // typing in a HUD box, not moving
    down.add(e.code);
    if (e.code === 'Space') {
      e.preventDefault(); // don't "click" a focused button or scroll the page
      if (!e.repeat) jumpPressedAt = performance.now();
    }
  });
  window.addEventListener('keyup', (e) => down.delete(e.code));
  window.addEventListener('blur', () => down.clear());
  const any = (...codes) => codes.some((c) => down.has(c));
  return {
    forward: () => any('KeyW', 'ArrowUp'),
    back: () => any('KeyS', 'ArrowDown'),
    left: () => any('KeyA', 'ArrowLeft'),
    right: () => any('KeyD', 'ArrowRight'),
    run: () => any('ShiftLeft', 'ShiftRight'),
    // True once per Space press (a press older than 0.25 s, e.g. made while the map was open, is dropped).
    takeJump: () => {
      const fresh = performance.now() - jumpPressedAt < 250;
      jumpPressedAt = -Infinity;
      return fresh;
    },
  };
}

// ---------- Model ----------
function makeCapsule() {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.35, 1.1, 4, 12),
    new THREE.MeshLambertMaterial({ color: 0xff7a1a })
  );
  body.position.y = 0.9;
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.15, 0.2),
    new THREE.MeshLambertMaterial({ color: 0x222222 })
  );
  visor.position.set(0, 1.45, 0.3); // front of the capsule = +z
  group.add(body, visor);
  return group;
}

function findClip(clips, patterns) {
  for (const re of patterns) {
    const clip = clips.find((c) => re.test(c.name));
    if (clip) return clip;
  }
  return null;
}

async function loadCharacter(root) {
  const url = `${import.meta.env.BASE_URL}models/character.glb`;
  const gltf = await new GLTFLoader().loadAsync(url);
  const model = gltf.scene;

  // Scale to MODEL_HEIGHT and stand it on the ground.
  let box = new THREE.Box3().setFromObject(model);
  const height = box.max.y - box.min.y;
  if (height > 0) model.scale.multiplyScalar(MODEL_HEIGHT / height);
  box = new THREE.Box3().setFromObject(model);
  model.position.y -= box.min.y;
  root.add(model);

  const mixer = new THREE.AnimationMixer(model);
  const clips = gltf.animations;
  const pick = {
    idle: findClip(clips, [/^idle$/i, /idle/i]),
    walk: findClip(clips, [/^walk(ing)?$/i, /^(?!.*jump).*walk/i]),
    run: findClip(clips, [/^run(ning)?$/i, /^(?!.*jump).*run/i]),
    jump: findClip(clips, [/^jump$/i, /jump/i]),
  };
  const actions = {};
  for (const [name, clip] of Object.entries(pick)) if (clip) actions[name] = mixer.clipAction(clip);
  if (actions.jump) {
    actions.jump.setLoop(THREE.LoopOnce, 1); // play once and hold the last pose until landing
    actions.jump.clampWhenFinished = true;
  }
  console.log('Character loaded. Animations:', clips.map((c) => c.name).join(', '));
  return { mixer, actions };
}

// ---------- Player ----------
export async function createPlayer(scene) {
  const root = new THREE.Group();
  root.name = 'player';
  scene.add(root);

  let mixer = null;
  let actions = {};
  try {
    ({ mixer, actions } = await loadCharacter(root));
  } catch (err) {
    console.warn('character.glb could not be loaded, using a capsule instead.', err?.message || err);
    root.add(makeCapsule());
  }

  let current = null;
  function play(name, fade = FADE_TIME) {
    const next = actions[name] || (name === 'run' ? actions.walk : null) || actions.idle;
    if (!next || next === current) return;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (current) current.fadeOut(fade);
    current = next;
  }
  play('idle');

  const keys = createKeyboard();
  const velocity = new THREE.Vector2(); // x, z in m/s
  let facing = 0; // yaw; 0 = facing +z
  let speedMultiplier = 1; // set from the HUD speed slider (1 = normal)
  let verticalSpeed = 0; // m/s, + = up
  let airborne = false;

  function update(dt, cameraYaw, collision) {
    // Direction from keys, relative to where the camera looks.
    const fx = -Math.sin(cameraYaw), fz = -Math.cos(cameraYaw); // camera forward
    const rx = Math.cos(cameraYaw), rz = -Math.sin(cameraYaw); // camera right
    const ax = (keys.right() ? 1 : 0) - (keys.left() ? 1 : 0);
    const az = (keys.forward() ? 1 : 0) - (keys.back() ? 1 : 0);
    let dx = fx * az + rx * ax;
    let dz = fz * az + rz * ax;
    const len = Math.hypot(dx, dz);
    const moving = len > 0;
    if (moving) { dx /= len; dz /= len; }

    const running = moving && keys.run();
    const targetSpeed = moving ? (running ? RUN_SPEED : WALK_SPEED) * speedMultiplier : 0;
    const k = 1 - Math.exp(-ACCELERATION * dt);
    velocity.x += (dx * targetSpeed - velocity.x) * k;
    velocity.y += (dz * targetSpeed - velocity.y) * k;

    // Move with collision (slides along walls).
    const before = { x: root.position.x, z: root.position.z };
    const after = collision
      ? collision.move(before, velocity.x * dt, velocity.y * dt, root.position.y)
      : { x: before.x + velocity.x * dt, z: before.z + velocity.y * dt };
    root.position.x = after.x;
    root.position.z = after.z;
    const actualSpeed = dt > 0 ? Math.hypot(after.x - before.x, after.z - before.z) / dt : 0;

    // Jump: straight up and back down (moving keeps working in the air).
    const jumped = keys.takeJump();
    if (jumped && !airborne) {
      airborne = true;
      verticalSpeed = JUMP_SPEED;
      if (actions.jump) {
        // Stretch the jump pose over the time in the air (mixer.timeScale follows the speed slider).
        actions.jump.timeScale = actions.jump.getClip().duration / AIR_TIME / (mixer.timeScale || 1);
        play('jump', JUMP_FADE);
      }
    }
    // Height of the floor here: 0 outside; steps, raised floors, rows of seats, the library
    // roof, the bridge and the spiral stairs are higher (collision.floorAt). The current
    // height matters: under the bridge the floor is the ground, on it the bridge.
    const floor = collision?.floorAt ? collision.floorAt(root.position.x, root.position.z, root.position.y) : 0;
    let landed = false;
    if (airborne) {
      verticalSpeed -= GRAVITY * dt;
      root.position.y += verticalSpeed * dt;
      if (root.position.y <= floor) {
        root.position.y = floor;
        verticalSpeed = 0;
        airborne = false;
        landed = true;
      }
    } else {
      // Walk up and down steps smoothly instead of jumping to each new height.
      const dy = floor - root.position.y;
      root.position.y = Math.abs(dy) < 0.005 ? floor : root.position.y + dy * (1 - Math.exp(-18 * dt));
    }

    // Turn smoothly toward the movement direction.
    if (moving) {
      const target = Math.atan2(dx, dz);
      let diff = target - facing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff)); // shortest way round
      facing += diff * (1 - Math.exp(-TURN_RATE * dt));
      root.rotation.y = facing;
    }

    // Animation
    const fade = landed ? JUMP_FADE : FADE_TIME;
    if (airborne && actions.jump) {
      // keep the jump pose
    } else if (!moving || actualSpeed < 0.3) play('idle', fade);
    else play(running ? 'run' : 'walk', fade);
    if (mixer) mixer.update(dt);
  }

  function place(x, z, yaw, y = 0) {
    root.position.set(x, y, z);
    facing = yaw;
    root.rotation.y = yaw;
    velocity.set(0, 0);
    verticalSpeed = 0;
    airborne = false;
  }

  // Faster player = faster legs too (capped so the animation doesn't blur).
  function setSpeedMultiplier(m) {
    speedMultiplier = m;
    if (mixer) mixer.timeScale = Math.min(m, 3);
  }

  return { object: root, update, place, setSpeedMultiplier };
}

// ---------- Spawn ----------
// Finds a spot just inside the given gate, facing into campus.
// Returns { x, z, yaw } or null if the gate isn't in the data.
export function spawnAtGate(data, collision, match = (g) => /main gate/i.test(g.name) && g.ref === '1') {
  const gate = (data.gates || []).find(match);
  const boundary = data.boundary?.polygon;
  if (!gate || !boundary) return null;

  // Nearest boundary edge to the gate, and the direction pointing into campus.
  let best = null;
  for (let i = 0; i < boundary.length; i++) {
    const [ax, az] = boundary[i];
    const [bx, bz] = boundary[(i + 1) % boundary.length];
    const sx = bx - ax, sz = bz - az;
    const len2 = sx * sx + sz * sz || 1e-9;
    const t = Math.max(0, Math.min(1, ((gate.x - ax) * sx + (gate.z - az) * sz) / len2));
    const qx = ax + t * sx, qz = az + t * sz;
    const d = Math.hypot(gate.x - qx, gate.z - qz);
    if (!best || d < best.d) best = { d, qx, qz, nx: -sz / Math.sqrt(len2), nz: sx / Math.sqrt(len2) };
  }
  let { nx, nz } = best;
  if (collision.isBlocked(best.qx + nx * 2, best.qz + nz * 2)) { nx = -nx; nz = -nz; } // point inward

  // Start from the gate (or the boundary, if the gate sits outside it) and walk
  // inward until there's a free spot, normally ~8 m in.
  const base = collision.isBlocked(gate.x, gate.z) ? { x: best.qx, z: best.qz } : gate;
  for (let step = 8; step <= 60; step += 2) {
    const x = base.x + nx * step, z = base.z + nz * step;
    if (!collision.isBlocked(x, z)) return { x, z, yaw: Math.atan2(nx, nz), gate };
  }
  return null;
}
