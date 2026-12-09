/* Where the raised hand is in each picture of the operative with an arm raised (operative-ready), in game pixels:
 * across from where the figure's feet are, and up from its soles. Rows are the frames (0 standing, 1 and 2 walking, 3
 * kneeling), columns the eight facings. Measured from the art by scripts/import-art/grips.py: after a change to the
 * sheet, run it and put what it prints here (the standing row has the walking frames' arm, and the facing that looks
 * away, with no raised arm to see, is set by hand). */

export const GRIPS: readonly (readonly (readonly [number, number])[])[] = [
  [[10.5, 19.5], [11.5, 17], [6.5, 13], [-6.5, 12], [-10.5, 12.5], [-12, 15.5], [-9, 18], [4.5, 14]],
  [[10.5, 19.5], [11.5, 17], [6.5, 13], [-6.5, 12], [-10.5, 12.5], [-12, 15.5], [-9, 18], [4.5, 14]],
  [[12, 21.5], [11.5, 16.5], [6.5, 13.5], [-7, 13.5], [-10, 12], [-11.5, 16], [-11, 20], [4.5, 14]],
  [[11.5, 15], [12, 13], [7, 8.5], [-7, 11], [-10.5, 9], [-13, 13], [-14, 17.5], [4.5, 10]],
];
