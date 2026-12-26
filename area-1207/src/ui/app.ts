/* The top of the game: it owns the campaign, decides which screen is showing (the world map or a
 * mission on the ground), puts the title and the pause menu over them, and saves and loads. */

import type { Campaign, MissionKind } from '../state/types.ts';
import { type Rng, bindRng } from '../state/rng.ts';
import { hasSave, listSaves, loadGame, loadSettings, saveGame, saveSettings, useSavesOf } from '../state/save.ts';
import { battleOf, beginAssault, beginDefence, endAssault, newCampaign } from '../engine/campaign.ts';
import { followGuide, guideButton } from '../engine/guide.ts';
import { GuidePanel } from './guide.ts';
import { clockText } from './worldHud.ts';
import { newGame } from '../engine/mission.ts';
import { campaignAtPhase, devMission } from '../engine/dev.ts';
import { Sfx } from '../audio/sfx.ts';
import { buildAtlas } from '../render/sprites.ts';
import { BaseScreen } from './base.ts';
import { Game } from './game.ts';
import { Agent } from './agent.ts';
import { Shell, type ShellAction } from './shell.ts';
import { WorldScreen } from './world.ts';
import { TitleTown } from './titleTown.ts';
import { here } from '../engine/here.ts';
import { fightOpen, monthOf } from '../engine/world.ts';
import type { Cue } from '../audio/music.ts';

/** The radars look round each time the clock passes ten minutes (engine/world.ts): each look is a tick in the map's music. */
const RADAR_EVERY = 600_000;
/** What the laboratories can learn of them: the more of it is known, the more of the map's music is in their tuning. */
const OF_THEM = ['skitter', 'warder', 'drifter', 'skitterLive', 'warderLive', 'drifterLive'];

export class App {
  /** The game being played, if one is. */
  campaign: Campaign | null = null;
  readonly tactical: Game;
  readonly world: WorldScreen;
  readonly base: BaseScreen;
  /** The game for a program to play (ui/agent.ts): `area1207.agent` in the page. */
  readonly agent: Agent;
  private readonly shell: Shell;
  private readonly guide: GuidePanel;
  private readonly sfx = new Sfx();
  private readonly settings = loadSettings();
  /** Quick mode, from the page's address (?mode=quick): the front page has a card for each. */
  private readonly quick = new URLSearchParams(location.search).get('mode') === 'quick';
  /** A world to turn slowly behind the title screen, until the town that takes its place there is grown. */
  private readonly backdrop = newCampaign(1207);
  private readonly titleTown: TitleTown;
  private townSown = false;
  private mode: 'world' | 'tactical' = 'world';
  private rng: Rng | null = null;
  private last = 0;
  private sinceGuide = 0;

  constructor(canvas: HTMLCanvasElement, tacticalRoot: HTMLElement, worldRoot: HTMLElement, baseRoot: HTMLElement, shellRoot: HTMLElement, guideRoot: HTMLElement) {
    useSavesOf(this.quick ? 'quick' : 'classic');
    this.sfx.enabled = this.settings.sound;
    this.sfx.music.enabled = this.settings.music;
    const blocked = (): boolean => this.shell.open !== null || this.base.open;
    this.shell = new Shell(shellRoot, this.quick, (action, arg) => this.act(action, arg));
    // one set of sprites, for the site and for the archive's pictures
    const atlas = buildAtlas();
    this.titleTown = new TitleTown(canvas, atlas);
    this.tactical = new Game(canvas, tacticalRoot, atlas, this.sfx, this.settings, {
      blocked,
      save: (announce) => this.save(announce),
      openMenu: () => this.openMenu(),
      finish: () => this.missionOver(),
      finishLabel: () => (this.campaign?.world ? 'Return to base' : 'Back to the title'),
    });
    this.world = new WorldScreen(canvas, worldRoot, this.sfx, {
      campaign: () => this.campaign ?? this.backdrop,
      rng: () => this.rng ?? bindRng(this.backdrop),
      blocked,
      save: (announce) => this.save(announce),
      openMenu: () => this.openMenu(),
      assault: (craftId) => this.assault(craftId),
      openBase: (tab) => this.openBase(tab),
      quit: () => this.quit(),
      defend: () => this.defend(),
    });
    this.base = new BaseScreen(baseRoot, this.sfx, atlas, {
      campaign: () => this.campaign,
      save: (announce) => this.save(announce),
      close: () => this.closeBase(),
      openMenu: () => this.openMenu(),
    });
    this.guide = new GuidePanel(guideRoot, this.base.guideSlot, (action) => {
      if (!this.campaign) return;
      this.sfx.click();
      if (action === 'guideSkip') this.campaign.guide = null;
      else guideButton(this.campaign);
      this.watchGuide(true);
    }, () => {
      // the map's header, measured: it takes two rows in a narrow window
      const box = worldRoot.querySelector('header')?.getBoundingClientRect();
      return box && box.height > 0 ? box.bottom - guideRoot.getBoundingClientRect().top : null;
    });

    this.agent = new Agent({
      screen: () => this.shell.open ?? (this.mode === 'tactical' ? 'ground' : this.base.open ? 'base' : 'map'),
      campaign: () => this.campaign,
      game: this.tactical,
      speed: () => this.world.speed,
      roots: { title: shellRoot, map: worldRoot, base: baseRoot, ground: tacticalRoot },
    });

    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    addEventListener('pointerdown', () => this.sfx.unlock(), true);
    addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // a name being typed is not a stream of orders
      if ((event.target as HTMLElement | null)?.closest?.('input, textarea')) {
        if (event.code === 'Escape') (event.target as HTMLElement).blur();
        return;
      }
      this.sfx.unlock();
      // keys go by where they are on the keyboard, except + and −, which go by what is printed on them: on many
      // keyboards they are not where they are on an American one (on a Swiss one, + is shift and 1)
      const code = event.key === '+' ? 'NumpadAdd' : event.key === '-' ? 'NumpadSubtract' : event.code;
      if (this.onKey(code, event.shiftKey, event.repeat)) event.preventDefault();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.save(false);
    });
    addEventListener('pagehide', () => this.save(false));

    this.shell.showTitle(hasSave());
    requestAnimationFrame((now) => this.frame(now));
  }

  private seedFromUrl(): number | null {
    const text = new URLSearchParams(location.search).get('seed');
    const seed = text === null ? NaN : Number(text);
    return Number.isFinite(seed) ? seed >>> 0 : null;
  }

  private newSeed(): number {
    return this.seedFromUrl() ?? ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
  }

  /** Takes up a game: binds the dice to it and shows the screen it belongs on. */
  private play(campaign: Campaign, view: Parameters<Game['enter']>[1] = null): void {
    this.campaign = campaign;
    this.rng = bindRng(campaign);
    this.shell.close();
    this.base.hide();
    const battle = battleOf(campaign);
    if (battle) {
      this.mode = 'tactical';
      this.world.leave();
      this.tactical.enter(battle, view);
    } else {
      this.mode = 'world';
      this.tactical.leave();
      this.world.enter();
    }
  }

  /** Saves the game, if it is at rest. Announced or not, it never interrupts. */
  private save(announce: boolean): void {
    if (!this.campaign || this.shell.open === 'title') return;
    if (this.mode === 'tactical' && !this.tactical.settled) {
      if (announce) this.tactical.say('Not saved: wait until things have settled.', 'warn');
      return;
    }
    const ok = saveGame(this.campaign, this.mode === 'tactical' ? this.tactical.view : null);
    if (!announce) return;
    const text = ok ? 'Game saved.' : 'Could not save: storage is not available.';
    if (this.mode === 'tactical') this.tactical.say(text, ok ? 'good' : 'bad');
    else this.world.say(text);
  }

  private openMenu(): void {
    if (this.shell.open || !this.campaign) return;
    this.sfx.click();
    this.showMenu();
  }

  private showMenu(): void {
    if (!this.campaign) return;
    const left = this.mode === 'tactical' ? this.tactical.leftBehind() : [];
    this.shell.showMenu({
      hasSave: hasSave(),
      canSave: this.canSave(),
      canWithdraw: this.mode === 'tactical' && this.tactical.settled && this.campaign.world !== null && this.campaign.mission?.outcome === null,
      leftBehind: this.campaign.mission?.kind === 'defence' ? 'Giving up the base ends the campaign.'
        : left.length ? `Not on the way out, and so left behind: ${left.join(', ')}.` : '',
      settings: this.settings,
      abandon: this.campaign.mission?.kind === 'defence',
    });
  }

  /** Can the game be saved as it stands? Not in the middle of something happening on the ground. */
  private canSave(): boolean {
    return this.campaign !== null && (this.mode === 'world' || this.tactical.settled);
  }

  /** The name a save is offered under: the base and the date, or the skirmish and its turn. */
  private suggestedName(): string {
    const world = this.campaign?.world;
    if (world) return `${here(world).name}, ${clockText(world.time).split(' · ')[0]}`;
    return `Skirmish, turn ${this.campaign?.mission?.turn ?? 1}`;
  }

  /** Moves the guide on if what it asked for has been done, and shows where it stands. Checked a few times a
   *  second, and at once when something that may have moved it has happened. */
  private watchGuide(now = false): void {
    const campaign = this.campaign;
    const screen = !campaign || this.shell.open === 'title' || (campaign.world && !campaign.world.sited) ? null
      : this.mode === 'tactical' ? 'ground' : this.base.open ? 'base' : 'map';
    if (campaign && screen && followGuide(campaign, { screen })) now = true;
    void now;
    this.guide.show(campaign, screen);
  }

  /** From the map into the base. The clock stands still while it is open. */
  private openBase(tab?: 'Archive'): void {
    const world = this.campaign?.world;
    if (!world || !world.sited || this.mode !== 'world' || this.shell.open || world.dogfights.some((f) => !f.minimised) || world.away || world.outcome) return;
    this.base.show(tab);
  }

  private closeBase(): void {
    this.base.hide();
    this.world.refresh();
    this.save(false);
  }

  /** The transport is over a site and the squad is going down. */
  private assault(craftId: number): void {
    const campaign = this.campaign;
    if (!campaign) return;
    const mission = beginAssault(campaign, craftId);
    if (typeof mission === 'string') return this.world.say(`${mission}.`);
    this.play(campaign);
    this.save(false);
  }

  /** A raider is at the base: everyone there turns out. */
  private defend(): void {
    const campaign = this.campaign;
    if (!campaign) return;
    const mission = beginDefence(campaign);
    if (typeof mission === 'string') {
      this.world.say(`${mission}.`);
      this.play(campaign);
      return;
    }
    this.play(campaign);
    this.save(false);
  }

  /** The summary has been read: back to the map with whoever is left, or to the title after a skirmish. */
  private missionOver(): void {
    const campaign = this.campaign;
    if (!campaign) return;
    if (!campaign.world) {
      this.quit();
      return;
    }
    const report = endAssault(campaign);
    this.play(campaign);
    if (report) this.world.showReport(report);
    this.save(false);
  }

  private quit(): void {
    this.save(false);
    this.campaign = null;
    this.rng = null;
    this.base.hide();
    this.tactical.leave();
    this.world.leave();
    this.guide.show(null, null);
    this.shell.showTitle(hasSave());
  }

  private act(action: ShellAction, arg = ''): void {
    this.sfx.unlock();
    this.sfx.click();
    switch (action) {
      case 'setting': {
        const [key, value] = arg.split(':');
        const s = this.settings as unknown as Record<string, number | string | boolean>;
        if (key && key in s && value !== undefined) {
          s[key] = typeof s[key] === 'string' ? value : typeof s[key] === 'boolean' ? value === 'on' : Number(value);
        }
        this.sfx.music.enabled = this.settings.music;
        this.sfx.setEnabled(this.settings.sound);
        this.sfx.music.setEnabled(this.settings.music);
        this.sfx.unlock(); // the music turned on with the sound off still needs the audio context
        saveSettings(this.settings);
        this.shell.showSettings(this.settings);
        break;
      }
      case 'campaign':
        this.shell.showSetup();
        break;
      case 'level':
        this.shell.level = Number(arg);
        this.shell.showSetup();
        break;
      case 'guide':
        this.shell.guide = !this.shell.guide;
        this.shell.showSetup();
        break;
      case 'start':
        this.play(newCampaign(this.newSeed(), { level: this.shell.level, unsited: true, guide: this.shell.guide, quick: this.quick }));
        break;
      case 'back':
        if (this.shell.backTo === 'menu' && this.campaign) this.showMenu();
        else this.shell.showTitle(hasSave());
        break;
      case 'skirmish':
        this.play({ ...newGame(this.newSeed(), this.quick), world: null });
        break;
      case 'dev':
        this.shell.showDev(this.shell.open === 'menu' ? 'menu' : 'title');
        break;
      case 'devSet': {
        const [key, value] = arg.split(':') as [string, string];
        const d = this.shell.dev;
        if (key === 'craft') d.craft = value as typeof d.craft;
        else if (key === 'landed') d.landed = value === 'landed';
        else if (key === 'night') d.night = value === 'night';
        else if (key === 'months') d.months = Number(value);
        this.shell.showDev(this.shell.backTo);
        break;
      }
      case 'devMission':
        this.play({ ...devMission(this.newSeed(), { ...this.shell.dev, kind: arg as MissionKind }, this.quick), world: null });
        break;
      case 'devPhase':
        this.play(campaignAtPhase(this.newSeed(), arg, this.quick));
        break;
      case 'continue': {
        const file = loadGame();
        if (file) this.play(file.game, file.view);
        break;
      }
      case 'load':
        this.shell.showSlots('load', listSaves(), '', this.campaign && this.shell.open === 'menu' ? 'menu' : 'title');
        break;
      case 'loadSlot': {
        const file = loadGame(Number(arg));
        if (file) this.play(file.game, file.view);
        break;
      }
      case 'resume':
        this.shell.close();
        break;
      case 'save':
        if (this.canSave()) this.shell.showSlots('save', listSaves(), this.suggestedName(), 'menu');
        break;
      case 'saveSlot': {
        const campaign = this.campaign;
        if (!campaign || !this.canSave()) break;
        const name = this.shell.typedName().replace(/\s+/g, ' ').trim().slice(0, 40) || this.suggestedName();
        const ok = saveGame(campaign, this.mode === 'tactical' ? this.tactical.view : null, Number(arg), name);
        this.shell.close();
        const text = ok ? `Saved in slot ${arg}: ${name}.` : 'Could not save: storage is not available.';
        if (this.mode === 'tactical') this.tactical.say(text, ok ? 'good' : 'bad');
        else if (this.base.open) this.base.say(text, ok ? 'good' : 'bad');
        else this.world.say(text);
        break;
      }
      case 'withdraw':
        this.shell.close();
        this.tactical.withdraw();
        break;
      case 'quit':
        this.quit();
        break;
    }
  }

  private onKey(code: string, shift: boolean, repeat: boolean): boolean {
    // the hidden developer menu, from the title screen or the pause menu; and the way back from it
    if (code === 'Backquote' && !repeat && (this.shell.open === 'title' || this.shell.open === 'menu')) {
      this.act('dev');
      return true;
    }
    if (this.shell.open === 'dev') {
      if (code === 'Escape' && !repeat) this.act('back');
      return code === 'Escape';
    }
    if (this.shell.open === 'title') {
      if (code === 'Enter' && !repeat) this.act(hasSave() ? 'continue' : 'campaign');
      return code === 'Enter';
    }
    if (this.shell.open === 'setup' || this.shell.open === 'slots') {
      if (code === 'Escape' && !repeat) this.act('back');
      return code === 'Escape';
    }
    if (this.shell.open === 'menu') {
      if (code === 'Escape' && !repeat) this.act('resume');
      return code === 'Escape';
    }
    if (this.base.open) return this.base.onKey(code, repeat);
    return this.mode === 'tactical' ? this.tactical.onKey(code, shift, repeat) : this.world.onKey(code, repeat);
  }

  /** The music the screen on show wants. The ground's is the mission screen's to ask for. */
  private musicCue(): Cue {
    const world = this.campaign?.world;
    if (!this.campaign || this.shell.open === 'title') return { piece: 'title' };
    // the end of the campaign has its own music (world.ts), and nothing after it
    if (!world || world.outcome) return { piece: 'silence' };
    if (this.base.open) return { piece: 'base', psi: here(world).facilities.some((f) => f.kind === 'psiLab' && f.doneAt <= world.time) };
    const fight = fightOpen(world);
    if (fight && fight.result === null) {
      return { piece: 'interception', closeness: Math.max(0, Math.min(1, 1 - fight.distance / 45)), stance: fight.stance };
    }
    const months = monthOf(world.time) - monthOf(world.started);
    return {
      piece: 'map',
      mood: {
        contact: world.intruders.some((i) => i.detected),
        stage: months >= 4 ? 2 : months >= 2 ? 1 : 0,
        fast: this.world.speed >= 5,
        learnt: OF_THEM.filter((id) => world.research.done.includes(id)).length / OF_THEM.length,
        sweeps: Math.floor(world.time / RADAR_EVERY),
      },
    };
  }

  /** Behind the title: the globe at first, so that the title shows at once; the town once it is grown, a moment
   *  later. */
  private titleFrame(dt: number): void {
    if (this.titleTown.ready) return this.titleTown.frame(dt);
    this.world.frame(dt, true);
    if (this.townSown) return;
    this.townSown = true;
    setTimeout(() => this.titleTown.grow(this.newSeed()), 50);
  }

  private frame(now: number): void {
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0);
    this.last = now;
    if (!this.campaign) this.titleFrame(dt);
    else if (this.mode === 'tactical') this.tactical.frame(dt);
    else if (this.base.open) this.base.frame(dt);
    else this.world.frame(dt);
    // what the place sounds like: on the ground the mission says; in the base, the workshop is heard when it has work
    const world = this.campaign?.world;
    if (!this.campaign || this.mode !== 'tactical') {
      this.sfx.place(this.base.open && world
        ? { kind: 'base', busy: here(world).jobs.some((job) => job.engineers > 0 && job.made < job.quantity) }
        : { kind: 'map' });
      this.sfx.music.want(this.musicCue());
    }
    // the pause menu, and the saves opened from it: the game stands still, and is silent
    this.sfx.pause(this.campaign !== null && this.shell.open !== null);
    this.sfx.tick(dt);
    this.sinceGuide += dt;
    if (this.sinceGuide > 0.25) {
      this.sinceGuide = 0;
      this.watchGuide();
    }
    requestAnimationFrame((next) => this.frame(next));
  }
}
