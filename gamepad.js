'use strict';
/* Game controllers, shared by the action games. Load it with the page's other scripts:
 *
 *   <script src="../gamepad.js"></script>
 *
 * A controller stands in for the keyboard: each button sends the key the game already knows.
 *   D-pad, left stick   arrow keys
 *   A                   Space (jump, OK)
 *   B                   Enter (start, confirm)
 *   X                   Escape (pause, back)
 *   Y                   Backspace (take back, where a game has it)
 *   Start (menu)        P (pause)
 *   Select (view)       M (sound on or off)
 * The buttons are the standard layout (Xbox style), which phone controllers such as GameSir's report.
 * While a controller is in use the page carries the class "gamepad", so a game can hide its thumb controls. */
(() => {
  const BUTTONS = { 0: 'Space', 1: 'Enter', 2: 'Escape', 3: 'Backspace', 8: 'KeyM', 9: 'KeyP',
    12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight' };
  const KEY = { Space: ' ', KeyM: 'm', KeyP: 'p' };   // the key's text, for games that read it instead of its place
  const STICK = 0.5;                                  // how far the stick goes before it counts as an arrow
  const held = new Set();
  let running = false;

  function send(type, code) {
    const target = document.activeElement || document.body;
    target.dispatchEvent(new KeyboardEvent(type, { code, key: KEY[code] || code, bubbles: true, cancelable: true }));
  }

  function frame() {
    const now = new Set();
    let any = false;
    for (const p of navigator.getGamepads()) {
      if (!p || !p.connected) continue;
      any = true;
      for (const i in BUTTONS) if (p.buttons[i] && p.buttons[i].pressed) now.add(BUTTONS[i]);
      const x = p.axes[0] || 0, y = p.axes[1] || 0;
      if (x < -STICK) now.add('ArrowLeft');
      if (x > STICK) now.add('ArrowRight');
      if (y < -STICK) now.add('ArrowUp');
      if (y > STICK) now.add('ArrowDown');
    }
    for (const code of held) if (!now.has(code)) { held.delete(code); send('keyup', code); }
    for (const code of now) if (!held.has(code)) {
      held.add(code);
      document.documentElement.classList.add('gamepad');
      send('keydown', code);
    }
    running = any;
    if (running) requestAnimationFrame(frame);
  }

  function start() {
    if (!running) { running = true; requestAnimationFrame(frame); }
  }

  if (!navigator.getGamepads) return;
  addEventListener('gamepadconnected', start);
  if ([...navigator.getGamepads()].some(Boolean)) start();
  // a finger on the screen brings the thumb controls back
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') document.documentElement.classList.remove('gamepad');
  }, true);
})();
