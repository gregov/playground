import Phaser from 'phaser';
import { Sound } from './audio/sound';
import { COL, H, RES, W, css } from './config';
import { MatchScene } from './scenes/MatchScene';
import { MenuScene } from './scenes/MenuScene';
import { PostMatchScene } from './scenes/PostMatchScene';
import { PreMatchScene } from './scenes/PreMatchScene';
import { TimeoutScene } from './scenes/TimeoutScene';
import { GameState } from './state/GameState';

GameState.load();
Sound.init({ sfx: GameState.profile.sfx, music: GameState.profile.music });

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: css(COL.bg),
  // The canvas holds RES real pixels per design unit; Scale.FIT then shrinks or grows it to the window.
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: W * RES,
    height: H * RES,
  },
  render: { antialias: true, powerPreference: 'high-performance' },
  input: { activePointers: 2 },
  // Every sound is synthesised by src/audio, which keeps its own audio context: Phaser's would sit unused.
  audio: { noAudio: true },
  banner: false,
  scene: [MenuScene, PreMatchScene, MatchScene, TimeoutScene, PostMatchScene],
});

// For poking at the game from the browser console: add ?debug to the address.
if (import.meta.env.DEV || new URLSearchParams(window.location.search).has('debug')) {
  Object.assign(window, { esprit: { game, GameState, Sound } });
}
