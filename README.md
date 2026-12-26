# playground

Small games to play in the browser: **https://gregov.github.io/playground/**

Each game has its own folder. Most are plain HTML, CSS and JavaScript and run as they are. `area-1207` and
`team-spirit` are built with Vite: `npm ci && npm run build` in their folder writes their `dist/`, which the front
page links to. `dist/` is not committed: the Pages run builds it.

Every push to `main` publishes the site on GitHub Pages. [`.github/workflows/pages.yml`](.github/workflows/pages.yml)
tests and builds the Vite games, and [`.github/scripts/build-site.sh`](.github/scripts/build-site.sh) picks what
goes on the site: the playable files only, without READMEs, TODOs or sources.

Every game also plays with a game controller, for example one clipped to a phone, through
[`gamepad.js`](gamepad.js) (Signal Decay and La Crèche read controllers themselves):

- Neon Whiskers, Run Kitty Run, Pico the Squirrel, Maple's Treehouse and Aurora Volley (against the computer) get
  the keys they know: D-pad or left stick for the arrows, A for Space, B for Enter, X for Escape, Y for Backspace,
  Start to pause, Select for sound.
- Perigee gets keys too: the D-pad or left stick turns the craft (left, right) and sets the throttle (up, down),
  A stages, B hands the controls back to the flight computer, Y cuts the engines, Select opens the map and X or
  Start the menu.
- Team Spirit, Area 1207, Marées d'acier and La Pastorale des santons, played with a mouse, get a pointer: the left
  stick moves it, A is the left button (hold it to drag), B the right one, LB and RB the wheel; the D-pad and right
  stick are the arrows, X is Escape, Y Space, Start Enter and Select Tab.

## License

- **Code** (HTML, CSS, JavaScript, TypeScript, scripts and configuration): [MIT](LICENSE).
- **Art, sound, music and writing** (pictures and sprite sheets, sound effects and music, and the text of Area
  1207's player's manual): [CC BY 4.0](LICENSE-ASSETS). Reuse them freely, crediting Grégoire Reboul with a link to
  this repository.
- The libraries the Vite games are built with (Phaser, Vite, Tailwind CSS and others) keep their own licenses. The
  built `dist/` folders contain parts of them.
