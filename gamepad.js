'use strict';
/* Game controllers, shared by the games. Load it with the page's other scripts:
 *
 *   <script src="../gamepad.js"></script>              a game played with keys
 *   <script src="../gamepad.js" data-pointer></script>  a game played with a mouse
 *
 * The buttons are the standard layout (Xbox style), which phone controllers such as GameSir's report.
 *
 * In a game played with keys, each button sends the key the game already knows:
 *   D-pad, left stick   arrow keys
 *   A                   Space (jump, OK)
 *   B                   Enter (start, confirm)
 *   X                   Escape (pause, back)
 *   Y                   Backspace (take back, where a game has it)
 *   Start (menu)        P (pause)
 *   Select (view)       M (sound on or off)
 *
 * In a game played with a mouse, the left stick moves a pointer drawn on the page:
 *   A                   left button (hold it and move to drag)
 *   B                   right button
 *   LB, RB              wheel down, up (zoom out, in)
 *   D-pad, right stick  arrow keys
 *   X                   Escape
 *   Y                   Space
 *   Start (menu)        Enter
 *   Select (view)       Tab
 *
 * While a controller is in use the page carries the class "gamepad", so a game can hide its thumb controls.
 * A finger on the screen takes it away again. */
(() => {
  if (!navigator.getGamepads) return;
  const doc = document, root = doc.documentElement;
  const pointerMode = !!(doc.currentScript && 'pointer' in doc.currentScript.dataset);

  const KEYS = pointerMode
    ? { 2: 'Escape', 3: 'Space', 8: 'Tab', 9: 'Enter', 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight' }
    : { 0: 'Space', 1: 'Enter', 2: 'Escape', 3: 'Backspace', 8: 'KeyM', 9: 'KeyP',
      12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight' };
  const STICK_KEYS = pointerMode ? 2 : 0;             // the stick that stands in for the arrows: right or left
  const KEY = { Space: ' ', KeyM: 'm', KeyP: 'p' };   // the key's text, for games that read it instead of its place
  const KEY_CODE = { Space: 32, Enter: 13, Escape: 27, Backspace: 8, Tab: 9, KeyM: 77, KeyP: 80,
    ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };  // the old numbers, which some libraries still read
  const STICK = 0.5;                                  // how far a stick goes before it counts as an arrow
  const held = new Set(), heldMouse = new Set();    // keys, and mouse buttons, down now
  let running = false, last = 0;

  function inUse() {
    if (root.classList.contains('gamepad')) return;
    root.classList.add('gamepad');
    if (cursor) showCursor();
  }

  function sendKey(type, code) {
    const e = new KeyboardEvent(type, { code, key: KEY[code] || code, bubbles: true, cancelable: true });
    for (const name of ['keyCode', 'which']) Object.defineProperty(e, name, { get: () => KEY_CODE[code] || 0 });
    (doc.activeElement || doc.body).dispatchEvent(e);
  }

  /* ------------------------------------------------ the pointer, for games played with a mouse */
  const ID = 47;                     // the pointer's id: any number no real mouse or finger uses
  const SPEED = 900;                 // pixels a second, with the stick all the way over
  const DEAD = 0.18;                 // a stick at rest is seldom quite at 0
  const BUTTON = { 0: 0, 1: 2 };     // A is the left mouse button, B the right one
  const MASK = { 0: 1, 2: 2 };
  let cursor = null, x = innerWidth / 2, y = innerHeight / 2, buttons = 0;
  let captured = null, downOn = {}, quiet = false, modals = 0;

  if (pointerMode) {
    cursor = doc.createElement('div');
    cursor.setAttribute('popover', 'manual');       // a popover is drawn above everything, open dialogs included
    cursor.setAttribute('aria-hidden', 'true');
    cursor.style.cssText = 'position:fixed;inset:auto;left:0;top:0;margin:0;padding:0;border:0;background:none;' +
      'overflow:visible;pointer-events:none;width:26px;height:26px';
    cursor.innerHTML = '<svg viewBox="0 0 26 26" width="26" height="26"><path d="M2 2 2 21 7.5 16 11 24 15 22.5 11.5 14.5 19 14.5Z" ' +
      'fill="#fff" stroke="#111" stroke-width="1.8" stroke-linejoin="round"/></svg>';
    // a game may take the pointer for itself, as a real mouse does: then it keeps getting the moves wherever it goes
    const take = Element.prototype.setPointerCapture, give = Element.prototype.releasePointerCapture;
    const has = Element.prototype.hasPointerCapture;
    Element.prototype.setPointerCapture = function (id) { if (id === ID) captured = this; else take.call(this, id); };
    Element.prototype.releasePointerCapture = function (id) { if (id === ID) { if (captured === this) captured = null; } else give.call(this, id); };
    Element.prototype.hasPointerCapture = function (id) { return id === ID ? captured === this : has.call(this, id); };
  }

  function showCursor() {
    if (!cursor.isConnected) doc.body.appendChild(cursor);
    try { if (cursor.matches(':popover-open')) cursor.hidePopover(); cursor.showPopover(); } catch (e) { /* no popovers here */ }
    cursor.style.transform = `translate(${x - 2}px, ${y - 2}px)`;
  }

  function hideCursor() {
    try { cursor.hidePopover(); } catch (e) { /* not shown */ }
  }

  function under() {
    return doc.elementFromPoint(x, y) || doc.body;
  }

  function sendMouse(target, type, button) {
    const pointer = type.startsWith('pointer');
    const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y,
      screenX: x, screenY: y, button, buttons };
    const e = pointer
      ? new PointerEvent(type, { ...init, pointerId: ID, pointerType: 'mouse', isPrimary: true, width: 1, height: 1,
        pressure: buttons ? 0.5 : 0 })
      : new MouseEvent(type, init);
    return target.dispatchEvent(e);
  }

  function press(button) {
    const target = under();
    buttons |= MASK[button];
    // as with a real mouse: a game that cancels the pointer's press gets no mouse events for it
    quiet = !sendMouse(target, 'pointerdown', button);
    if (!quiet) sendMouse(target, 'mousedown', button);
    if (button === 2) sendMouse(target, 'contextmenu', button);
    downOn[button] = target;
  }

  function release(button) {
    const at = under(), target = captured || at;
    buttons &= ~MASK[button];
    sendMouse(target, 'pointerup', button);
    if (!quiet) sendMouse(target, 'mouseup', button);
    // a click goes to what both the press and the release were on
    let both = captured || at;
    while (both && downOn[button] && !both.contains(downOn[button])) both = both.parentElement;
    if (button === 0 && both) sendMouse(both, 'click', 0);
    if (!buttons) { captured = null; quiet = false; }
    downOn[button] = null;
  }

  function wheel(dy) {
    const target = under();
    const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, view: window,
      clientX: x, clientY: y, deltaY: dy, deltaMode: 0 });
    if (!target.dispatchEvent(e)) return;
    // nobody wanted it: scroll what is under the pointer, as the browser would
    for (let el = target; el; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) { el.scrollBy(0, dy); return; }
    }
    (doc.scrollingElement || root).scrollBy(0, dy);
  }

  function movePointer(p, dt) {
    let sx = p.axes[0] || 0, sy = p.axes[1] || 0;
    const r = Math.hypot(sx, sy);
    if (r < DEAD) return false;
    const speed = SPEED * Math.min(1, (r - DEAD) / (1 - DEAD)) ** 2 / r;   // slow near the middle, for aiming
    x = Math.min(innerWidth - 1, Math.max(0, x + sx * speed * dt));
    y = Math.min(innerHeight - 1, Math.max(0, y + sy * speed * dt));
    return true;
  }

  /* ------------------------------------------------ every frame */
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    const keys = new Set(), mouse = new Set();
    let any = false, moved = false;
    for (const p of navigator.getGamepads()) {
      if (!p || !p.connected) continue;
      any = true;
      const down = (i) => p.buttons[i] && p.buttons[i].pressed;
      for (const i in KEYS) if (down(i)) keys.add(KEYS[i]);
      const sx = p.axes[STICK_KEYS] || 0, sy = p.axes[STICK_KEYS + 1] || 0;
      if (sx < -STICK) keys.add('ArrowLeft');
      if (sx > STICK) keys.add('ArrowRight');
      if (sy < -STICK) keys.add('ArrowUp');
      if (sy > STICK) keys.add('ArrowDown');
      if (pointerMode) {
        if (movePointer(p, dt)) moved = true;
        for (const i in BUTTON) if (down(i)) mouse.add(BUTTON[i]);
        for (const i of [4, 5]) if (down(i)) mouse.add('wheel' + i);
      }
    }

    for (const code of held) if (!keys.has(code)) { held.delete(code); sendKey('keyup', code); }
    for (const code of keys) if (!held.has(code)) { held.add(code); inUse(); sendKey('keydown', code); }

    if (pointerMode) {
      if (moved) {
        inUse();
        cursor.style.transform = `translate(${x - 2}px, ${y - 2}px)`;
        const target = captured || under();
        sendMouse(target, 'pointermove', -1);
        if (!quiet) sendMouse(target, 'mousemove', 0);
      }
      for (const b of heldMouse) if (!mouse.has(b)) { heldMouse.delete(b); if (typeof b === 'number') release(b); }
      for (const b of mouse) {
        if (heldMouse.has(b)) continue;
        heldMouse.add(b);
        inUse();
        if (b === 'wheel4') wheel(100);
        else if (b === 'wheel5') wheel(-100);
        else press(b);
      }
      // a dialog opened since: put the pointer back on top of it
      const open = doc.querySelectorAll('dialog:modal').length;
      if (open !== modals) { modals = open; if (root.classList.contains('gamepad')) showCursor(); }
    }

    running = any;
    if (running) requestAnimationFrame(frame);
  }

  function start() {
    if (!running) { running = true; requestAnimationFrame((now) => { last = now; frame(now); }); }
  }

  addEventListener('gamepadconnected', start);
  if ([...navigator.getGamepads()].some(Boolean)) start();
  addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !root.classList.contains('gamepad')) return;
    root.classList.remove('gamepad');
    if (cursor) hideCursor();
  }, true);
})();
