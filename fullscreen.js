'use strict';
/* Full screen, shared by the games. Load it after the page's markup:
 *
 *   <button type="button" data-fullscreen></button>
 *   <script src="../fullscreen.js"></script>
 *
 * The button gets its icon and its label from here, and the F key does the same as a click.
 * Where there is no full screen to offer (an iPhone, or a game already opened from the home screen),
 * the button is hidden and the key does nothing.
 * Add data-turn="landscape" to the script tag to turn a phone on its side as well. */
(() => {
  const doc = document, root = doc.documentElement;
  const enter = root.requestFullscreen || root.webkitRequestFullscreen;
  const leave = doc.exitFullscreen || doc.webkitExitFullscreen;
  const turn = doc.currentScript && doc.currentScript.dataset.turn;
  const buttons = [...doc.querySelectorAll('[data-fullscreen]')];

  const allowed = doc.fullscreenEnabled !== false && doc.webkitFullscreenEnabled !== false;
  const installed = navigator.standalone || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  if (!enter || !leave || !allowed || installed) {
    for (const b of buttons) b.hidden = true;
    return;
  }

  const GROW = 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5';       // four corners pointing out
  const SHRINK = 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5';      // and pointing back in
  const isFull = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);

  function show() {
    const full = isFull();
    for (const b of buttons) {
      b.querySelector('path').setAttribute('d', full ? SHRINK : GROW);
      b.setAttribute('aria-label', full ? 'Leave full screen' : 'Full screen');
      b.title = full ? 'Leave full screen (F)' : 'Full screen (F)';
    }
  }

  function toggle() {
    try {
      if (isFull()) Promise.resolve(leave.call(doc)).catch(() => {});
      else Promise.resolve(enter.call(root)).then(() => turn && screen.orientation.lock(turn)).catch(() => {});
    } catch (e) { /* refused: carry on in the window */ }
  }

  for (const b of buttons) {
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path/></svg>';
    // let go of the button, or the next press of Space or Enter in the game would click it again
    b.addEventListener('click', () => { b.blur(); toggle(); });
  }
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyF' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) toggle();
  });
  for (const type of ['fullscreenchange', 'webkitfullscreenchange']) doc.addEventListener(type, show);
  show();
})();
