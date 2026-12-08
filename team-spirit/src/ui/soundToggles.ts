import type Phaser from 'phaser';
import { Sound } from '../audio/sound';
import { COL } from '../config';
import { GameState } from '../state/GameState';
import { Button } from './widgets';

/** Two round buttons that switch the music and the sound effects on and off, remembered on this device. */
export function soundToggles(scene: Phaser.Scene, music: [number, number], sfx: [number, number], size: { w: number; h: number }): void {
  const style = { ...size, quiet: true, stroke: COL.panelLine, radius: size.h / 2 };
  const musicButton: Button = new Button(scene, music[0], music[1], {
    ...style,
    icon: Sound.musicOn ? 'note' : 'noteOff',
    onClick: () => {
      const on = !Sound.musicOn;
      Sound.setMusic(on);
      GameState.setAudio({ music: on });
      musicButton.restyle({ icon: on ? 'note' : 'noteOff', ink: on ? COL.ink : COL.inkDim });
    },
  });
  const sfxButton: Button = new Button(scene, sfx[0], sfx[1], {
    ...style,
    icon: Sound.sfxOn ? 'speaker' : 'speakerOff',
    onClick: () => {
      const on = !Sound.sfxOn;
      Sound.setSfx(on);
      GameState.setAudio({ sfx: on });
      sfxButton.restyle({ icon: on ? 'speaker' : 'speakerOff', ink: on ? COL.ink : COL.inkDim });
      if (on) Sound.play('click');
    },
  });
  if (!Sound.musicOn) musicButton.restyle({ ink: COL.inkDim });
  if (!Sound.sfxOn) sfxButton.restyle({ ink: COL.inkDim });
}
