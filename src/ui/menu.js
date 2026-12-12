// Jump list (top left): click a place name to go there straight away.
// Places with a `group` (e.g. Hostels) sit in a sub-list that opens and closes;
// its open/closed state is remembered. A long list scrolls.
// Order is the order in landmarks.json; a group sits where its first place is.
// The box is see-through so the game shows behind it.
// Clicking the "Jump to" title folds the whole list away or opens it again (remembered).

const STORAGE_KEY = 'iitd-campus-game.open-groups';
const FOLDED_KEY = 'iitd-campus-game.jump-folded';

function loadOpenGroups() {
  try {
    return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY)) || []);
  } catch {
    return new Set();
  }
}

export function createQuickTravel(places, onGo) {
  const openGroups = loadOpenGroups();
  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;top:12px;left:12px;width:190px;padding:10px;border-radius:10px;' +
    'background:rgba(20,24,32,0.4);color:#fff;font:13px/1.4 system-ui,sans-serif;' +
    'text-shadow:0 1px 2px rgba(0,0,0,0.7);user-select:none;z-index:10;' +
    'max-height:calc(100vh - 300px);overflow-y:auto;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,0.3) transparent;';

  // Title: click to fold the whole list away, click again to open it.
  const title = document.createElement('button');
  title.type = 'button';
  title.title = 'Click to hide or show the list';
  title.style.cssText =
    'display:flex;justify-content:space-between;align-items:center;width:100%;padding:0 2px;border:none;' +
    'background:none;color:#fff;cursor:pointer;font:700 12px system-ui,sans-serif;letter-spacing:0.06em;' +
    'text-transform:uppercase;text-shadow:inherit;opacity:0.85;';
  const titleText = document.createElement('span');
  titleText.textContent = 'Jump to';
  const titleArrow = document.createElement('span');
  titleArrow.style.cssText = 'font-size:13px;';
  title.append(titleText, titleArrow);
  // Everything under the title lives in `content`, so one switch hides it all.
  const content = document.createElement('div');
  content.style.cssText = 'margin-top:6px;';
  box.append(title, content);

  let folded = false;
  try {
    folded = localStorage.getItem(FOLDED_KEY) === '1';
  } catch {
    /* private mode: start open */
  }
  const renderFold = () => {
    content.style.display = folded ? 'none' : 'block';
    titleArrow.textContent = folded ? '▸' : '▾';
    box.style.width = folded ? 'auto' : '190px';
    title.style.gap = folded ? '10px' : '0';
  };
  title.addEventListener('click', () => {
    title.blur(); // so WASD goes back to the player
    folded = !folded;
    try {
      localStorage.setItem(FOLDED_KEY, folded ? '1' : '0');
    } catch {
      /* just don't save */
    }
    renderFold();
  });
  renderFold();

  const button = (place) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = place.name;
    btn.style.cssText =
      'display:block;width:100%;margin:3px 0;padding:6px 9px;border:none;border-radius:6px;cursor:pointer;' +
      'background:rgba(255,255,255,0.08);color:#fff;font:600 13px system-ui,sans-serif;text-align:left;';
    btn.addEventListener('mouseenter', () => (btn.style.background = 'rgba(255,255,255,0.2)'));
    btn.addEventListener('mouseleave', () => (btn.style.background = 'rgba(255,255,255,0.08)'));
    btn.addEventListener('click', () => {
      btn.blur(); // so WASD goes back to the player
      onGo(place);
    });
    return btn;
  };

  // Each group as a sub-list, placed where its first member is in the list.
  const addGroup = (name) => {
    const members = places.filter((p) => p.group === name);
    const head = document.createElement('button');
    head.type = 'button';
    head.style.cssText =
      'display:flex;justify-content:space-between;width:100%;margin:8px 0 3px;padding:6px 9px;border:none;' +
      'border-radius:6px;cursor:pointer;background:rgba(255,255,255,0.16);color:#fff;' +
      'font:700 13px system-ui,sans-serif;text-align:left;';
    const list = document.createElement('div');
    list.style.cssText = 'padding-left:8px;border-left:2px solid rgba(255,255,255,0.15);margin-left:4px;';
    members.forEach((p) => list.append(button(p)));
    const render = () => {
      const open = openGroups.has(name);
      head.textContent = '';
      const label = document.createElement('span');
      label.textContent = `${name} (${members.length})`;
      const arrow = document.createElement('span');
      arrow.textContent = open ? '▾' : '▸';
      head.append(label, arrow);
      list.style.display = open ? 'block' : 'none';
    };
    head.addEventListener('click', () => {
      head.blur();
      if (openGroups.has(name)) openGroups.delete(name);
      else openGroups.add(name);
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...openGroups]));
      render();
    });
    render();
    content.append(head, list);
  };

  const groupsDone = new Set();
  for (const place of places) {
    if (!place.group) content.append(button(place));
    else if (!groupsDone.has(place.group)) {
      groupsDone.add(place.group);
      addGroup(place.group);
    }
  }

  document.body.appendChild(box);
  return { element: box };
}
