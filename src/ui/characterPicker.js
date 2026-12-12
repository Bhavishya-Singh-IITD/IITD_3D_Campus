// Character picker (bottom left, just above the controls hint): a small picture of each
// character; click one and the player becomes that character. The choice is saved in
// the browser (src/player/characters.js).

const CSS = `
.cp{position:fixed;left:12px;bottom:48px;z-index:15;display:flex;flex-direction:column;gap:5px;
  padding:7px 8px 8px;border-radius:12px;color:#fff;font:12px/1.3 system-ui,-apple-system,sans-serif;
  background:rgba(0,0,0,0.45);user-select:none}
.cp-title{font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:rgba(255,255,255,.7);padding-left:2px}
.cp-row{display:flex;gap:6px}
.cp-btn{position:relative;width:60px;padding:0 0 4px;border:2px solid rgba(255,255,255,.18);border-radius:10px;
  background:linear-gradient(180deg,rgba(150,190,230,.35),rgba(40,55,80,.55));color:#fff;cursor:pointer;
  display:flex;flex-direction:column;align-items:center;gap:1px;font:600 11px system-ui,sans-serif;
  transition:border-color .12s,transform .12s,background .12s}
.cp-btn:hover{border-color:rgba(255,255,255,.55);transform:translateY(-1px)}
.cp-btn:focus-visible{outline:2px solid #ffd24a;outline-offset:2px}
.cp-btn[aria-pressed="true"]{border-color:#ffd24a;background:linear-gradient(180deg,rgba(255,220,120,.45),rgba(80,60,20,.55))}
.cp-img{width:56px;height:72px;display:block;object-fit:contain}
.cp-img:not([src]){visibility:hidden}
`;

export function createCharacterPicker({ characters, current, onPick }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const box = document.createElement('div');
  box.className = 'cp';
  const title = document.createElement('div');
  title.className = 'cp-title';
  title.textContent = 'Character';
  const row = document.createElement('div');
  row.className = 'cp-row';
  box.append(title, row);

  const buttons = new Map();
  for (const c of characters) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cp-btn';
    btn.title = `Play as ${c.name}`;
    const img = document.createElement('img');
    img.className = 'cp-img';
    img.alt = '';
    const name = document.createElement('span');
    name.textContent = c.name;
    btn.append(img, name);
    btn.addEventListener('click', () => {
      if (onPick?.(c.id) !== false) select(c.id);
      btn.blur(); // so Space jumps instead of clicking the button again
    });
    row.appendChild(btn);
    buttons.set(c.id, { btn, img });
  }
  document.body.appendChild(box);

  function select(id) {
    for (const [cid, { btn }] of buttons) btn.setAttribute('aria-pressed', String(cid === id));
  }
  select(current);

  return {
    element: box,
    select,
    setPicture(id, url) {
      const b = buttons.get(id);
      if (b) b.img.src = url;
    },
  };
}
