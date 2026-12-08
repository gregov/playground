import './style.css';
import { drawIcon } from './icon.ts';
import { App } from './ui/app.ts';
import { loadArt } from './render/art.ts';

drawIcon();
const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(id)!;
// The hand-drawn art is loaded first, so that the sprites are made from it; without it they are drawn in code.
void loadArt().then(() => {
  const app = new App(find<HTMLCanvasElement>('#view'), find('#hud'), find('#world'), find('#base'), find('#shell'), find('#guide'));
  // A handle for the browser console and for automated checks.
  (globalThis as { area1207?: App }).area1207 = app;
});
