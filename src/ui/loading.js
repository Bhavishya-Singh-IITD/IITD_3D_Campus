// Loading screen. The "Loading campus…" overlay itself is in index.html, so it shows at
// once, while the game code is still downloading. This file fades it out when the game is
// ready, or tells the player when the start failed.

const overlay = () => document.getElementById('loading');

export function hideLoading() {
  const el = overlay();
  if (!el) return;
  el.classList.add('done');
  setTimeout(() => el.remove(), 700);
}

export function showLoadingError() {
  const el = overlay();
  if (!el) return;
  const note = el.querySelector('.note');
  if (note) note.textContent = 'Something went wrong while loading. Please reload the page.';
  const bar = el.querySelector('.bar');
  if (bar) bar.remove();
}
