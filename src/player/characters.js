// The characters the player can pick (bottom-left picker, src/ui/characterPicker.js).
// Both are from Quaternius's "Ultimate Modular Characters" packs (CC0, quaternius.com),
// trimmed to four animations: Idle, Walk, Run, Wave. They have no jump animation.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const CHARACTERS = [
  { id: 'male', name: 'Male', file: 'models/male.glb', height: 1.75 },
  { id: 'female', name: 'Female', file: 'models/female.glb', height: 1.68 },
];
export const DEFAULT_CHARACTER = 'male';

const STORAGE_KEY = 'iitd-campus-game.character';

export function savedCharacter() {
  try {
    const id = localStorage.getItem(STORAGE_KEY);
    return CHARACTERS.some((c) => c.id === id) ? id : DEFAULT_CHARACTER;
  } catch {
    return DEFAULT_CHARACTER;
  }
}

export function saveCharacter(id) {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    /* private mode etc.: just don't save */
  }
}

function findClip(clips, patterns) {
  for (const re of patterns) {
    const clip = clips.find((c) => re.test(c.name));
    if (clip) return clip;
  }
  return null;
}

// Loads one character: { def, model, mixer, actions }. The model is scaled to the
// character's height and stands on y = 0, facing +z.
export async function loadCharacter(def) {
  const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}${def.file}`);
  const model = gltf.scene;
  model.traverse((o) => {
    if (o.isSkinnedMesh) o.frustumCulled = false; // its bounds don't follow the animation
  });

  let box = new THREE.Box3().setFromObject(model);
  const height = box.max.y - box.min.y;
  if (height > 0) model.scale.multiplyScalar(def.height / height);
  box = new THREE.Box3().setFromObject(model);
  model.position.y -= box.min.y;

  const mixer = new THREE.AnimationMixer(model);
  const clips = gltf.animations;
  const pick = {
    idle: findClip(clips, [/^idle$/i, /idle/i]),
    walk: findClip(clips, [/^walk(ing)?$/i, /^(?!.*jump).*walk/i]),
    run: findClip(clips, [/^run(ning)?$/i, /^(?!.*jump).*run/i]),
    jump: findClip(clips, [/^jump$/i, /jump/i]),
    wave: findClip(clips, [/^wave$/i, /wave/i]),
  };
  const actions = {};
  for (const [name, clip] of Object.entries(pick)) if (clip) actions[name] = mixer.clipAction(clip);
  for (const once of ['jump', 'wave']) {
    if (!actions[once]) continue;
    actions[once].setLoop(THREE.LoopOnce, 1); // play once and hold the last pose
    actions[once].clampWhenFinished = true;
  }
  console.log(`Character "${def.name}" loaded. Animations:`, clips.map((c) => c.name).join(', '));
  return { def, model, mixer, actions };
}

// A small full-body picture of a character for the picker (PNG data URL), drawn with a
// throw-away renderer so the game's own renderer and scene are not touched.
export function renderPortrait(character, width = 112, height = 144) {
  const { model, mixer, actions } = character;
  const parent = model.parent;
  const savedPos = model.position.clone();
  const savedRot = model.rotation.y;

  // Standing pose: the first moment of Idle (only if this mixer isn't already in use).
  const idle = actions.idle;
  const posed = idle && !idle.isRunning();
  if (posed) {
    idle.reset().play();
    mixer.update(0.4);
  }

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xe6f0ff, 0x5a6b45, 1.8));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(2, 3, 4);
  scene.add(key);
  model.rotation.y = -0.35; // a little turned, so it doesn't look flat
  model.position.set(0, savedPos.y, 0);
  scene.add(model);
  model.updateMatrixWorld(true);

  const h = character.def.height;
  const cam = new THREE.PerspectiveCamera(24, width / height, 0.1, 50);
  const dist = (h * 0.55) / Math.tan(THREE.MathUtils.degToRad(12));
  cam.position.set(0, h * 0.52, dist);
  cam.lookAt(0, h * 0.5, 0);

  const canvas = document.createElement('canvas');
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(width, height, false);
  r.setClearColor(0x000000, 0);
  r.render(scene, cam);
  const url = canvas.toDataURL('image/png');
  r.dispose();
  r.forceContextLoss();

  // Put everything back.
  scene.remove(model);
  model.position.copy(savedPos);
  model.rotation.y = savedRot;
  if (parent) parent.add(model);
  if (posed) {
    idle.stop();
    mixer.update(0);
  }
  return url;
}
