// On-screen HUD: control hints (bottom left) and the speed control (bottom right).

export function createControlsHint() {
  const el = document.createElement('div');
  el.textContent =
    'Click: look around · Esc: free mouse · WASD: move · Shift: run · Space: jump · Scroll: zoom · [ ]: speed · M: map · Option+click: building info';
  el.style.cssText =
    'position:fixed;left:12px;bottom:12px;padding:6px 10px;border-radius:6px;' +
    'background:rgba(0,0,0,0.45);color:#fff;font:12px/1.4 system-ui,sans-serif;pointer-events:none;';
  document.body.appendChild(el);
  return el;
}

// ---------- Speed control ----------
// 1x = normal speed (also the slowest), 25x the fastest (owner, 13 Dec). The slider
// covers the whole range. Saved in the browser so it survives a refresh.
const STORAGE_KEY = 'iitd-campus-game.speed';
const MIN_SPEED = 1;
const MAX_SPEED = 25;
const KEY_STEP = 0.5;

const format = (v) => `${Number(v.toFixed(2))}x`;

function loadSaved() {
  try {
    const v = parseFloat(localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(v) ? Math.min(MAX_SPEED, Math.max(MIN_SPEED, v)) : MIN_SPEED;
  } catch {
    return MIN_SPEED;
  }
}

export function createSpeedControl({ onChange } = {}) {
  let value = loadSaved();

  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;right:12px;bottom:12px;display:flex;align-items:center;gap:8px;' +
    'padding:6px 10px;border-radius:6px;background:rgba(0,0,0,0.45);color:#fff;' +
    'font:12px/1.4 system-ui,sans-serif;user-select:none;';

  const label = document.createElement('span');
  label.textContent = 'Speed';

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = String(MIN_SPEED);
  slider.max = String(MAX_SPEED);
  slider.step = '0.1';
  slider.style.cssText = 'width:140px;cursor:pointer;';

  const number = document.createElement('span');
  number.title = 'Double-click to type a speed';
  number.style.cssText =
    'min-width:44px;text-align:right;font-weight:600;cursor:text;padding:1px 4px;border-radius:4px;' +
    'background:rgba(255,255,255,0.12);';

  box.append(label, slider, number);
  document.body.appendChild(box);

  function set(v) {
    if (!Number.isFinite(v)) return;
    value = Math.min(MAX_SPEED, Math.max(MIN_SPEED, v));
    slider.value = String(value);
    number.textContent = format(value);
    try {
      localStorage.setItem(STORAGE_KEY, String(value));
    } catch {
      /* private mode etc. — just don't save */
    }
    onChange?.(value);
  }

  slider.addEventListener('input', () => set(parseFloat(slider.value)));
  slider.addEventListener('change', () => slider.blur()); // so arrow keys move the player again

  // Double-click the number to type any speed.
  number.addEventListener('dblclick', () => {
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.value = String(Number(value.toFixed(2)));
    input.style.cssText =
      'width:52px;font:600 12px system-ui,sans-serif;text-align:right;border:none;border-radius:4px;padding:1px 4px;';
    number.replaceWith(input);
    input.focus();
    input.select();

    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      if (save) {
        const v = parseFloat(input.value.replace(',', '.').replace(/x$/i, ''));
        if (Number.isFinite(v)) set(v);
      }
      input.replaceWith(number);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  });

  // [ and ] change speed from the keyboard (works with the mouse locked too).
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'BracketRight') set(value + KEY_STEP);
    else if (e.code === 'BracketLeft') set(value - KEY_STEP);
  });

  set(value);
  return {
    get value() {
      return value;
    },
  };
}
