// Info card (bottom left, above the character picker): a title, a coloured tag, facts or text lines, a note at the
// bottom, and a × button (top right) to close it.
// Used by the building inspector (Option+click) and the landmark info card.

const CSS = `
.ic{position:fixed;left:12px;bottom:184px;max-height:calc(100vh - 196px);overflow-y:auto;width:300px;max-width:calc(100vw - 24px);z-index:20;
  color:#f3f5f8;font:13px/1.45 system-ui,-apple-system,sans-serif;
  background:linear-gradient(165deg,rgba(34,40,54,.94),rgba(17,20,28,.94));
  border:1px solid rgba(255,255,255,.1);border-radius:14px;overflow-x:hidden;
  box-shadow:0 12px 32px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,255,255,.06);
  backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
.ic[hidden]{display:none}
.ic::before{content:"";position:absolute;inset:0 0 auto 0;height:3px;background:var(--ic-accent)}
.ic-in{animation:ic-in .16s ease-out}
@keyframes ic-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.ic-in{animation:none}}
.ic-close{position:absolute;top:10px;right:10px;width:28px;height:28px;border:0;border-radius:50%;padding:0;
  background:rgba(255,255,255,.08);color:#fff;font:400 20px/28px system-ui,sans-serif;cursor:pointer;transition:background .12s}
.ic-close:hover{background:rgba(255,255,255,.2)}
.ic-close:focus-visible{outline:2px solid var(--ic-accent);outline-offset:2px}
.ic-head{padding:15px 46px 10px 16px}
.ic-title{font-weight:700;font-size:16px;line-height:1.25;overflow-wrap:anywhere}
.ic-untitled{font-weight:600;font-style:italic;color:rgba(255,255,255,.6)}
.ic-tag{display:inline-flex;align-items:center;gap:6px;margin-top:7px;padding:2px 9px 2px 7px;border-radius:999px;
  background:color-mix(in srgb,var(--ic-accent) 18%,transparent);color:var(--ic-accent);
  font-weight:600;font-size:11.5px;text-transform:capitalize}
.ic-tag::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--ic-accent)}
.ic-tag[hidden]{display:none}
.ic-body{padding:2px 16px 12px}
.ic-body:empty{display:none}
.ic-grid{display:grid;grid-template-columns:auto 1fr;gap:5px 12px;align-items:center}
.ic-label{color:rgba(255,255,255,.5);font-size:12px}
.ic-value{min-width:0;display:flex;align-items:center;gap:8px}
.ic-mono{font:12.5px ui-monospace,SFMono-Regular,Menlo,monospace;user-select:all;overflow-wrap:anywhere}
.ic-copy{flex:none;border:0;border-radius:6px;padding:2px 8px;background:rgba(255,255,255,.1);color:#fff;
  font:600 11px system-ui,sans-serif;cursor:pointer}
.ic-copy:hover{background:rgba(255,255,255,.2)}
.ic-line{margin:3px 0}
.ic-note{padding:9px 16px 12px;border-top:1px solid rgba(255,255,255,.08);color:rgba(255,255,255,.55);font-size:12px}
.ic-note[hidden]{display:none}
`;

let styled = false;
function addStyle() {
  if (styled) return;
  styled = true;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
}

const make = (tag, cls, text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
};

// Small "Copy" button next to a value (e.g. a building ID).
function copyButton(value) {
  const btn = make('button', 'ic-copy', 'Copy');
  btn.type = 'button';
  btn.addEventListener('click', async () => {
    btn.blur();
    try {
      await navigator.clipboard.writeText(value);
      btn.textContent = 'Copied';
    } catch {
      btn.textContent = 'Select it'; // clipboard refused: the value is still selectable
    }
    setTimeout(() => (btn.textContent = 'Copy'), 1500);
  });
  return btn;
}

// onClose: called after the × button hides the card.
export function createInfoCard({ onClose } = {}) {
  addStyle();
  const el = make('div', 'ic');
  el.hidden = true;
  const close = make('button', 'ic-close', '×');
  close.type = 'button';
  close.title = 'Close';
  close.setAttribute('aria-label', 'Close');
  const head = make('div', 'ic-head');
  const title = make('div', 'ic-title');
  const tag = make('span', 'ic-tag');
  head.append(title, tag);
  const body = make('div', 'ic-body');
  const note = make('div', 'ic-note');
  el.append(close, head, body, note);
  document.body.appendChild(el);

  const hide = () => (el.hidden = true);
  close.addEventListener('click', () => {
    close.blur(); // so WASD goes back to the player
    hide();
    onClose?.();
  });

  // title; untitled = show it greyed (e.g. "no name"); tag + color = small coloured label;
  // rows = [{ label, value, mono, copy }]; lines = plain text lines; note = small text at the bottom.
  function show({ title: t, untitled = false, tag: tg, color = '#7fb3ff', rows = [], lines = [], note: n }) {
    el.style.setProperty('--ic-accent', color);
    title.textContent = t;
    title.classList.toggle('ic-untitled', untitled);
    tag.textContent = tg || '';
    tag.hidden = !tg;
    body.replaceChildren();
    if (rows.length) {
      const grid = make('div', 'ic-grid');
      for (const r of rows) {
        const value = make('div', 'ic-value');
        const text = make('span', r.mono ? 'ic-mono' : '', String(r.value));
        value.append(text);
        if (r.copy) value.append(copyButton(String(r.value)));
        grid.append(make('div', 'ic-label', r.label), value);
      }
      body.append(grid);
    }
    for (const line of lines) body.append(make('div', 'ic-line', line));
    note.textContent = n || '';
    note.hidden = !n;
    const wasHidden = el.hidden;
    el.hidden = false;
    if (wasHidden) {
      el.classList.remove('ic-in');
      void el.offsetWidth; // restart the slide-in
      el.classList.add('ic-in');
    }
  }

  return {
    show,
    hide,
    element: el,
    get visible() {
      return !el.hidden;
    },
  };
}
