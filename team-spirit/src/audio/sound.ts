import { MusicPlayer, type TrackId } from './music';
import { SFX, type SfxName } from './synth';

export type { SfxName, TrackId };

/** Overall levels. Music sits well under the effects so the rallies stay readable by ear. */
const LEVEL = { master: 0.85, music: 0.42, sfx: 0.8 };

/**
 * The game's sound: effects on demand and one music track at a time.
 *
 * Browsers only let a page make sound after the player has touched or clicked it, so nothing is created until
 * then; a track asked for before that starts as soon as the first touch arrives. The game itself never waits
 * for sound: every call here is safe to make at any time, and does nothing if sound is off or unavailable.
 */
class SoundSystem {
  sfxOn = true;
  musicOn = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private wanted: TrackId | null = null;
  private player: MusicPlayer | null = null;
  private intensity = 0;
  private recent = new Map<SfxName, number>();
  private listening = false;

  /** Called once at start-up with the saved preferences. */
  init(prefs: { sfx: boolean; music: boolean }): void {
    this.sfxOn = prefs.sfx;
    this.musicOn = prefs.music;
    if (typeof window === 'undefined' || this.listening) return;
    this.listening = true;
    const unlock = (): void => this.unlock();
    for (const type of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(type, unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  /** The audio context, created on the first touch. Exposed for checking levels from the console. */
  get context(): AudioContext | null {
    return this.ctx;
  }

  private unlock(): void {
    if (!this.ctx) {
      const Ctor: typeof AudioContext | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor({ latencyHint: 'interactive' });
      } catch {
        return;
      }
      const ctx = this.ctx;
      // A gentle limiter on everything, so a loud moment (a spike over a cheer over the music) never clips.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 8;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.2;
      limiter.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.gain.value = LEVEL.master;
      this.master.connect(limiter);
      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = this.sfxOn ? LEVEL.sfx : 0;
      this.sfxBus.connect(this.master);
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = LEVEL.music;
      this.musicBus.connect(this.master);
    }
    if (this.ctx.state !== 'running' && !document.hidden) {
      void this.ctx.resume().then(() => this.startWanted());
    } else {
      this.startWanted();
    }
  }

  private ready(): AudioContext | null {
    return this.ctx && this.ctx.state === 'running' ? this.ctx : null;
  }

  /** Play an effect now, or `delay` seconds from now. Repeats of the same effect within 40 ms are dropped. */
  play(name: SfxName, delay = 0): void {
    const ctx = this.ready();
    if (!ctx || !this.sfxOn || !this.sfxBus) return;
    const now = ctx.currentTime;
    const last = this.recent.get(name) ?? -1;
    if (delay === 0 && now - last < 0.04) return;
    this.recent.set(name, now);
    try {
      SFX[name](ctx, this.sfxBus, now + 0.005 + delay);
    } catch (error) {
      console.warn('sound', name, error);
    }
  }

  /** Switch to a track (or to silence with null). Asking for the track already playing changes nothing. */
  music(id: TrackId | null): void {
    this.wanted = id;
    this.startWanted();
  }

  /** How heated the music should sound, 0 to 1. Only the match track listens. */
  setIntensity(value: number): void {
    this.intensity = Math.max(0, Math.min(1, value));
    if (this.player) this.player.intensity = this.intensity;
  }

  setSfx(on: boolean): void {
    this.sfxOn = on;
    const ctx = this.ctx;
    if (ctx && this.sfxBus) this.sfxBus.gain.setTargetAtTime(on ? LEVEL.sfx : 0, ctx.currentTime, 0.03);
  }

  setMusic(on: boolean): void {
    this.musicOn = on;
    if (on) this.startWanted();
    else {
      this.player?.stop(0.4);
      this.player = null;
    }
  }

  private startWanted(): void {
    const ctx = this.ready();
    if (!ctx || !this.musicBus) return;
    const id = this.musicOn ? this.wanted : null;
    if (this.player?.id === id) return;
    this.player?.stop();
    this.player = null;
    if (!id) return;
    this.player = new MusicPlayer(ctx, this.musicBus, id);
    this.player.intensity = this.intensity;
  }
}

export const Sound = new SoundSystem();
