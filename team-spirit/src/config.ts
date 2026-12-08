/** Design size: every scene lays itself out in these units, whatever the real canvas size. */
export const W = 1280;
export const H = 720;

/**
 * Backing-store scale. The canvas holds W×RES by H×RES real pixels and each scene's camera zooms by RES,
 * so shapes and type stay sharp on high-density and large screens instead of being stretched by CSS.
 */
export const RES: number = (() => {
  if (typeof window === 'undefined') return 1;
  const dpr = window.devicePixelRatio || 1;
  const longSide = Math.max(window.screen?.width ?? W, window.screen?.height ?? H, window.innerWidth);
  const wanted = (longSide * dpr) / W;
  return Math.min(3, Math.max(1, Math.ceil(wanted * 2) / 2));
})();

export const FONT = '"Avenir Next", "Nunito", "Segoe UI", "Helvetica Neue", Roboto, Arial, sans-serif';

/** Palette, as 0xRRGGBB numbers (use css() for text colours). */
export const COL = {
  bg: 0x101536,
  bgDeep: 0x0a0e27,
  panel: 0x1b2250,
  panelHi: 0x272f66,
  panelLine: 0x3b4590,
  ink: 0xffffff,
  inkSoft: 0xb9c0ea,
  inkDim: 0x7d86bd,
  gold: 0xffd23f,
  coral: 0xff6b5e,
  mint: 0x3ddc97,
  sky: 0x4cc9f0,
  violet: 0x7b4dff,
  violetHi: 0xa58bff,
  red: 0xff4d6d,
  amber: 0xffa62b,
  // the court
  floor: 0x16406a,
  court: 0xf2914a,
  courtFront: 0xf6a862,
  line: 0xffffff,
  // home team jersey
  home: 0x7b4dff,
  homeTrim: 0xffffff,
} as const;

export function css(color: number): string {
  return '#' + color.toString(16).padStart(6, '0');
}

/** Rules of a set. */
export const RULES = {
  pointsToWin: 15,
  minLead: 2,
  timeoutsPerSet: 2,
  /** Changes of player allowed per set (a match is one set). */
  subsPerSet: 2,
  startersCount: 6,
  badgeSlots: 2,
} as const;
