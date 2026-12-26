# Esprit d'Équipe: Volleyball Tactics

A leadership game for young volleyball players. You coach a youth team through a five-match season: read the
scouting report, pick six starters from eight, equip two coaching badges, and watch the set play out on a
top-down court. Two changes of player per match let you rest tired legs or lift a player on the bench. When
errors pile up or tension spikes, a high-stakes timeout starts and you choose what to say: listen, decide, or
let the team debate. The right style depends on the moment. There are twelve of these scenes.

Built with Phaser 3, TypeScript and Vite. There are no image or sound files: everything is drawn with shapes
and system fonts, and the music and sound effects are synthesised as the game plays, with the Web Audio API.
Both can be switched off from the title screen or during a match. The game is playable in English and French
(switch on the title screen).

## Run it

```sh
npm install
npm run dev       # play at the address Vite prints
npm run build     # type-check, then write the static site to dist/
npm run preview   # serve dist/ locally
```

`dist/` is a plain static folder with relative URLs (`base: './'`), so it works from any path:

- **GitHub Pages**: publish the contents of `dist/`, or serve the folder as it is from a project site.
- **Netlify**: build command `npm run build`, publish directory `dist`.

The built game has to be served over http(s); browsers refuse to load its script modules from `file://`.

In this repository the playground's home page links to `team-spirit/dist/index.html`. `dist/` is not committed:
the Pages run builds it afresh on every push to main; to play from a local copy, run `npm run build` here first. The folder's own `index.html` is the source page, which a plain file server
cannot run; a few lines at its top notice that case and forward the visitor to `dist/`. The "All games" button on the title screen leads back there; its address
is `VITE_HOME_URL` in `.env.production`. Remove that line to build the game for a site of its own.

## Where things are

| Path | What it holds |
| --- | --- |
| `src/data/` | All content and all text: players and traits, opponents, badges, timeout dialogue trees, interface strings |
| `src/sim/MatchEngine.ts` | The match rules, with no drawing: one touch of the ball at a time |
| `src/sim/tuning.ts` | Every number the simulation runs on |
| `src/state/GameState.ts` | Season and profile (including the sound settings), saved to `localStorage` |
| `src/audio/` | The sound effects (`synth.ts`), the music loops written as step patterns (`music.ts`), and the player that unlocks audio on the first touch (`sound.ts`) |
| `src/scenes/` | The five Phaser scenes: Menu, PreMatch, Match, Timeout (overlay), PostMatch |
| `src/ui/` | Text, panels, buttons, meters, player tokens and vector icons |

## Translating

Every string is an object with one entry per language, for example `{ en: 'Timeouts', fr: 'Temps morts' }`.
To add a language, add its code to `Lang` and `LANGS` in `src/i18n.ts`; TypeScript then lists every string
that still needs it. Add the language to the switch in `src/scenes/MenuScene.ts` to make it selectable.

## Adding a timeout scenario

Append an entry to `SCENARIOS` in `src/data/scenarios.ts`. A scenario names its cast by rule (for example
"a hot-headed player on court" and "the captain"), so it works with whatever lineup is playing; `{a}` and
`{b}` in the text become the names of the players cast. A part marked `strict` is only given to a player who
fits it, and the scene waits for a lineup that has one. Each choice has a leadership style, a rating, its
effects on morale, tension, team spirit and momentum, and optionally the next three choices.
