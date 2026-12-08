import { RULES } from '../config';
import type { BadgeId } from '../data/badges';
import type { OpponentDef } from '../data/opponents';
import type { PlayerDef, TraitId } from '../data/players';
import type { CrisisTag, Effects } from '../data/scenarios';
import { TUNING as T } from './tuning';

/**
 * The match, as pure rules: no drawing, no timers. The match scene asks for one "beat" (one touch of the ball)
 * at a time and animates it, so anything the coach does between two beats changes what happens next.
 *
 * Court positions follow volleyball numbering. A lineup is an array of six where index 0 is position 1
 * (back right, the server), 1–3 are positions 2–4 (the front row) and 4–5 are positions 5–6 (back row).
 */

export type Side = 'home' | 'away';
export type Stance = 'attack' | 'balanced' | 'safe';
export type ActiveBadge = 'tacticalTimeout' | 'inspiringSpeech' | 'straightTalk' | 'secondWind';

export const FRONT_ROW = [1, 2, 3] as const;
export const BACK_ROW = [0, 5, 4] as const;

export interface PlayerStats {
  points: number;
  kills: number;
  aces: number;
  blocks: number;
  digs: number;
  errors: number;
}

export interface CourtPlayer {
  def: PlayerDef;
  morale: number;
  stamina: number;
  stats: PlayerStats;
}

export type BeatKind = 'serve' | 'receive' | 'set' | 'attack' | 'dig';
export type BeatResult = 'in' | 'fault' | 'pass' | 'ace' | 'set' | 'kill' | 'out' | 'stuffed' | 'dug';
export type PointReason = 'ace' | 'serviceError' | 'kill' | 'block' | 'attackError';

export interface PointInfo {
  winner: Side;
  reason: PointReason;
  /** The home player who scored, when the home team won the point with a kill, an ace or a block. */
  scorer?: CourtPlayer;
  /** The home player whose touch lost the point. */
  culprit?: CourtPlayer;
  /** Number of attacks in the rally. */
  attacks: number;
  /** The serve changed hands (and the winning team rotated). */
  sideOut: boolean;
}

export interface Beat {
  kind: BeatKind;
  /** The team touching the ball. */
  side: Side;
  /** Position index (0–5) of the player touching it. */
  slot: number;
  result: BeatResult;
  /** Where the ball goes: for a serve or an attack, a slot on the other side; for a set, the hitter's slot. */
  target: number;
  /** Attack only: the slot of the defender at the net who got a hand on it, or stuffed it. */
  blocker?: number;
  touched?: boolean;
  point?: PointInfo;
}

export interface Crisis {
  /** What the last rally looked like, to choose a fitting scene. */
  tag: CrisisTag;
  culpritId?: string;
  why: 'tension' | 'errors' | 'streak' | 'wobble';
}

export interface PlayerInput {
  def: PlayerDef;
  morale: number;
  stamina: number;
}

export interface MatchSetup {
  opponent: OpponentDef;
  /** Six players, index 0 = position 1. */
  lineup: PlayerInput[];
  bench: PlayerInput[];
  badges: BadgeId[];
  spirit: number;
  rng?: () => number;
}

interface Rally {
  next: BeatKind;
  attackSide: Side;
  attacks: number;
  servePower: number;
  passQuality: number;
  setQuality: number;
  /** Slot of the player who last played the ball on the attacking side. */
  passer: number;
  setter: number;
  trueSetter: boolean;
  hitter: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const logistic = (x: number): number => 1 / (1 + Math.exp(-x));
const other = (side: Side): Side => (side === 'home' ? 'away' : 'home');

const newStats = (): PlayerStats => ({ points: 0, kills: 0, aces: 0, blocks: 0, digs: 0, errors: 0 });

export class MatchEngine {
  readonly opponent: OpponentDef;
  readonly badges: ReadonlySet<BadgeId>;
  /** Home players by court position; rotates on every side-out won. */
  readonly home: CourtPlayer[];
  readonly bench: CourtPlayer[];
  /** How many times the away team has rotated (only matters for which token stands where). */
  awayRotation = 0;

  readonly score: Record<Side, number> = { home: 0, away: 0 };
  serving: Side;
  /** -100 (theirs) to 100 (ours). */
  momentum = 0;
  tension: number;
  spirit: number;
  /** Team spirit lent by a badge for this match only; taken back off before it is saved. */
  readonly spiritLoan: number;
  timeouts: number;
  readonly timeoutsMax: number;
  /** Changes of player left in the set. */
  subsLeft: number = RULES.subsPerSet;
  readonly subsMax: number = RULES.subsPerSet;
  /** Everyone who has been on court, starters included. */
  readonly played = new Set<string>();
  readonly starters: ReadonlySet<string>;
  stance: Stance = 'balanced';

  /** Rallies left on each temporary effect. */
  readonly buffs = { freeze: 0, focus: 0, speech: 0, clear: 0 };
  readonly used: Record<ActiveBadge, boolean> = {
    tacticalTimeout: false,
    inspiringSpeech: false,
    straightTalk: false,
    secondWind: false,
  };

  wonStreak = 0;
  lostStreak = 0;
  errorStreak = 0;
  bestRun = 0;
  rallies = 0;
  tensionPeak = 0;
  crises = 0;
  pendingCrisis: Crisis | null = null;
  finished = false;
  winner: Side | null = null;
  readonly totals = { kills: 0, aces: 0, blocks: 0, digs: 0, errors: 0, gifts: 0 };

  private crisisCooldown = 4;
  private rally: Rally | null = null;
  private readonly rng: () => number;

  constructor(setup: MatchSetup) {
    this.opponent = setup.opponent;
    this.badges = new Set(setup.badges);
    this.rng = setup.rng ?? Math.random;
    const enter = (p: PlayerInput): CourtPlayer => ({ def: p.def, morale: p.morale, stamina: p.stamina, stats: newStats() });
    this.home = setup.lineup.map(enter);
    this.bench = setup.bench.map(enter);
    this.starters = new Set(this.home.map((p) => p.def.id));
    for (const id of this.starters) this.played.add(id);

    this.spiritLoan = this.badges.has('roundTable') ? T.badge.roundTableSpirit : 0;
    this.spirit = clamp(setup.spirit + this.spiritLoan, 0, 100);
    this.timeoutsMax = RULES.timeoutsPerSet + (this.badges.has('balancedLeader') ? 1 : 0);
    this.timeouts = this.timeoutsMax;

    const mood = this.home.reduce((sum, p) => sum + p.morale, 0) / this.home.length;
    this.tension = clamp(T.tensionStart + (70 - mood) * 0.35, 5, 45);
    this.tensionPeak = this.tension;
    this.serving = this.rng() < 0.5 ? 'home' : 'away';
  }

  // ───────────────────────────────────────────────────────────── reading the state

  hasTrait(trait: TraitId): boolean {
    return this.home.some((p) => p.def.trait === trait);
  }

  /** How much of her skill a player can use right now: 1 is fresh and confident. */
  condition(p: CourtPlayer): number {
    return this.staminaFactor(p) * this.moraleFactor(p);
  }

  staminaFactor(p: CourtPlayer): number {
    if (this.buffs.speech > 0 || p.stamina >= T.staminaComfort) return 1;
    return T.staminaFloor + (1 - T.staminaFloor) * (p.stamina / T.staminaComfort);
  }

  moraleFactor(p: CourtPlayer): number {
    return T.moraleLow + (T.moraleHigh - T.moraleLow) * (p.morale / 100);
  }

  effectiveAttack(p: CourtPlayer): number {
    let value = p.def.attack * this.condition(p);
    if (p.def.trait === 'hotHeaded' && this.momentum > T.trait.hotHeadedMomentum) value += T.trait.hotHeadedAttack;
    if (p.def.trait === 'clutch' && Math.max(this.score.home, this.score.away) >= T.trait.clutchFrom) value += T.trait.clutchAttack;
    return value;
  }

  effectiveDefense(p: CourtPlayer): number {
    return p.def.defense * this.condition(p);
  }

  setPoint(): Side | null {
    for (const side of ['home', 'away'] as const) {
      const mine = this.score[side];
      const theirs = this.score[other(side)];
      if (mine + 1 >= RULES.pointsToWin && mine + 1 - theirs >= RULES.minLead) return side;
    }
    return null;
  }

  /** True while a change of player can still be called this set. */
  canSubstitute(): boolean {
    return !this.finished && this.subsLeft > 0;
  }

  canUse(badge: ActiveBadge): boolean {
    if (this.finished || !this.badges.has(badge)) return false;
    if (badge === 'tacticalTimeout') return this.timeouts > 0;
    return !this.used[badge];
  }

  // ───────────────────────────────────────────────────────────── the coach's actions

  use(badge: ActiveBadge): boolean {
    if (!this.canUse(badge)) return false;
    this.used[badge] = true;
    const B = T.badge;
    switch (badge) {
      case 'tacticalTimeout':
        this.timeouts -= 1;
        this.buffs.freeze = B.tacticalFreeze;
        this.buffs.focus = B.tacticalFocus;
        this.addTension(B.tacticalTension);
        if (this.momentum < 0) this.momentum *= 0.4;
        this.lostStreak = 0;
        this.errorStreak = 0;
        break;
      case 'inspiringSpeech':
        this.buffs.speech = B.speechRallies;
        for (const p of this.home) this.addMorale(p, B.speechMorale);
        break;
      case 'straightTalk':
        this.addTension(B.straightTension);
        this.buffs.clear = B.straightRallies;
        this.lostStreak = 0;
        this.errorStreak = 0;
        break;
      case 'secondWind':
        for (const p of [...this.home].sort((x, y) => x.stamina - y.stamina).slice(0, 3)) {
          p.stamina = clamp(p.stamina + B.secondWindStamina, 0, 100);
        }
        break;
    }
    return true;
  }

  /**
   * Send a bench player on in place of one on court. Only between rallies: the newcomer takes over the
   * leaver's court position, and the leaver sits down to recover. Returns that position, or -1 if refused.
   */
  substitute(outId: string, inId: string): number {
    if (this.rally || !this.canSubstitute()) return -1;
    const slot = this.home.findIndex((p) => p.def.id === outId);
    const seat = this.bench.findIndex((p) => p.def.id === inId);
    if (slot < 0 || seat < 0) return -1;
    const entering = this.bench[seat];
    this.bench[seat] = this.home[slot];
    this.home[slot] = entering;
    this.subsLeft -= 1;
    this.played.add(entering.def.id);
    // Being sent on is a vote of confidence.
    this.addMorale(entering, T.subMorale, false);
    return slot;
  }

  /** A high-stakes timeout starts: it costs a timeout if one is left, otherwise there is only time for a quick word. */
  beginCrisis(): { quick: boolean } {
    const quick = this.timeouts <= 0;
    if (!quick) this.timeouts -= 1;
    this.addTension(quick ? T.quickRelief : T.timeoutRelief);
    this.crises += 1;
    this.crisisCooldown = T.crisisCooldown;
    this.lostStreak = 0;
    this.errorStreak = 0;
    return { quick };
  }

  endCrisis(): void {
    this.pendingCrisis = null;
  }

  /** Apply what a timeout choice did. Returns the changes that actually landed, for display. */
  applyEffects(effects: Effects, cast: { a?: CourtPlayer; b?: CourtPlayer }, scale = 1): Effects {
    const landed: Effects = {};
    const amount = (v: number | undefined): number => (v ? Math.round(v * scale) : 0);
    const tension = amount(effects.tension);
    if (tension) {
      const before = this.tension;
      this.addTension(tension);
      landed.tension = Math.round(this.tension - before);
    }
    const spirit = amount(effects.spirit);
    if (spirit) {
      const before = this.spirit;
      this.spirit = clamp(this.spirit + spirit, 0, 100);
      landed.spirit = Math.round(this.spirit - before);
    }
    const momentum = amount(effects.momentum);
    if (momentum) {
      const before = this.momentum;
      this.momentum = clamp(this.momentum + momentum, -100, 100);
      landed.momentum = Math.round(this.momentum - before);
    }
    const team = amount(effects.team);
    if (team) {
      for (const p of this.home) this.addMorale(p, team, false);
      landed.team = team;
    }
    for (const key of ['a', 'b'] as const) {
      const player = cast[key];
      const delta = amount(effects[key]);
      if (!player || !delta) continue;
      const before = player.morale;
      this.addMorale(player, delta, false);
      landed[key] = Math.round(player.morale - before);
    }
    return landed;
  }

  // ───────────────────────────────────────────────────────────── playing a rally

  startRally(): void {
    this.rally = {
      next: 'serve',
      attackSide: other(this.serving),
      attacks: 0,
      servePower: 0,
      passQuality: 0.6,
      setQuality: 0.6,
      passer: 0,
      setter: 1,
      trueSetter: false,
      hitter: 2,
    };
  }

  /** Resolve the next touch of the ball. The rally is over when the beat carries a `point`. */
  nextBeat(): Beat {
    const rally = this.rally;
    if (!rally) throw new Error('nextBeat() called outside a rally');
    switch (rally.next) {
      case 'serve':
        return this.serve(rally);
      case 'receive':
        return this.receive(rally);
      case 'dig':
        return this.dig(rally);
      case 'set':
        return this.set(rally);
      case 'attack':
        return this.attack(rally);
    }
  }

  private serve(rally: Rally): Beat {
    const side = this.serving;
    const beat: Beat = { kind: 'serve', side, slot: 0, result: 'in', target: this.pick(BACK_ROW) };
    const quirk = T.quirk;

    if (side === 'home') {
      const server = this.home[0];
      this.drain(server, T.drain.serve);
      const fault = this.errorChance(server, T.serveFault);
      if (this.rng() < fault) {
        beat.result = 'fault';
        return this.award(beat, 'away', 'serviceError', { culprit: server });
      }
      rally.servePower =
        T.serveBase + server.def.attack * T.servePerAttack * this.condition(server) + T.stance[this.stance].serve + this.spread(0.6);
    } else {
      let fault: number = this.opponent.quirk === 'fastServers' ? quirk.fastServerFault : T.serveFault;
      if (this.opponent.quirk === 'champions' && this.score.home >= quirk.championsNervesFrom) fault += quirk.championsNervesError;
      if (this.rng() < fault) {
        beat.result = 'fault';
        return this.award(beat, 'home', 'serviceError', {});
      }
      rally.servePower = this.opponent.serve + this.spread(0.6);
    }
    rally.passer = beat.target;
    rally.next = 'receive';
    return beat;
  }

  private receive(rally: Rally): Beat {
    const side = other(this.serving);
    const slot = rally.passer;
    const beat: Beat = { kind: 'receive', side, slot, result: 'pass', target: slot };

    let pass: number;
    let receiver: CourtPlayer | undefined;
    if (side === 'home') {
      receiver = this.home[slot];
      this.drain(receiver, T.drain.receive);
      pass = this.effectiveDefense(receiver) * this.coordination() + this.defenseBonus();
    } else {
      pass = this.opponent.defense;
    }
    const margin = pass + T.receiveBias - rally.servePower;
    const aceChance = Math.min(0.32, logistic(-(margin + T.aceOffset) / 1.8));
    if (this.rng() < aceChance) {
      beat.result = 'ace';
      return side === 'home'
        ? this.award(beat, 'away', 'ace', { culprit: receiver })
        : this.award(beat, 'home', 'ace', { scorer: this.home[0] });
    }
    rally.passQuality = clamp(0.55 + margin * 0.08 + this.spread(0.12), 0.15, 1);
    rally.attackSide = side;
    return this.planAttack(rally, beat);
  }

  private dig(rally: Rally): Beat {
    // The ball was kept alive on the attack beat; this one sends it up to the setter.
    const beat: Beat = { kind: 'dig', side: rally.attackSide, slot: rally.passer, result: 'pass', target: rally.passer };
    return this.planAttack(rally, beat);
  }

  /** Decide who sets and who hits the ball that has just been passed, and aim the pass at the setter. */
  private planAttack(rally: Rally, beat: Beat): Beat {
    const side = rally.attackSide;
    let setter = 1;
    let trueSetter = false;
    if (side === 'home') {
      const own = this.home.findIndex((p) => p.def.role === 'setter');
      if (own >= 0 && own !== rally.passer) {
        setter = own;
        trueSetter = true;
      } else if (rally.passer === 1) {
        setter = 2;
      }
    }
    const hitters = FRONT_ROW.filter((s) => s !== setter);
    let hitter: number;
    if (side === 'home') {
      hitter = this.weighted(hitters, (s) => this.effectiveAttack(this.home[s]) ** 2);
    } else {
      hitter = this.pick(hitters);
    }
    rally.setter = setter;
    rally.trueSetter = trueSetter;
    rally.hitter = hitter;
    rally.next = 'set';
    beat.target = setter;
    return beat;
  }

  private set(rally: Rally): Beat {
    const side = rally.attackSide;
    let quality = rally.passQuality + this.spread(0.08);
    if (side === 'home') {
      const setter = this.home[rally.setter];
      this.drain(setter, T.drain.set);
      if (rally.trueSetter) quality += T.setterBonus * this.condition(setter);
      quality += ((this.spirit - 50) / 50) * 0.06;
      quality -= T.tensionSet * (this.tension / 100);
      if (this.buffs.focus > 0) quality += 0.05;
    } else {
      quality += 0.06;
    }
    rally.setQuality = clamp(quality, 0.1, 1.05);
    rally.next = 'attack';
    return { kind: 'set', side, slot: rally.setter, result: 'set', target: rally.hitter };
  }

  private attack(rally: Rally): Beat {
    rally.attacks += 1;
    return rally.attackSide === 'home' ? this.homeAttack(rally) : this.awayAttack(rally);
  }

  private homeAttack(rally: Rally): Beat {
    const hitter = this.home[rally.hitter];
    const digSlot = this.pick(BACK_ROW);
    const beat: Beat = { kind: 'attack', side: 'home', slot: rally.hitter, result: 'kill', target: digSlot };
    this.drain(hitter, T.drain.attack);

    const error = this.errorChance(hitter, T.attackError + (1 - rally.setQuality) * T.attackErrorPoorSet);
    if (this.rng() < error) {
      beat.result = 'out';
      return this.award(beat, 'away', 'attackError', { culprit: hitter });
    }

    const wild = hitter.def.trait === 'freeSpirit' ? this.spread(T.trait.freeSpiritSpread) : 0;
    let power =
      this.effectiveAttack(hitter) * (T.setFloor + T.setWeight * rally.setQuality) +
      T.stance[this.stance].attack +
      this.momentum * T.momentumOnAttack +
      wild;

    const block = this.opponent.block;
    const stuff = clamp(T.stuffBase + (block - power) * T.stuffPerPoint, 0.02, T.stuffMax);
    if (this.rng() < stuff) {
      beat.result = 'stuffed';
      beat.blocker = this.pick(FRONT_ROW);
      return this.award(beat, 'away', 'block', { culprit: hitter });
    }
    if (this.rng() < T.touchChance + (block - 6) * 0.03) {
      beat.touched = true;
      beat.blocker = this.pick(FRONT_ROW);
      power -= T.touchCost;
    }

    let dig = this.opponent.defense;
    if (this.opponent.quirk === 'scrappy' && rally.attacks >= 2) dig += T.quirk.scrappyDig;
    if (this.rng() < logistic((power - dig + T.killBias) / T.killScale)) {
      return this.award(beat, 'home', 'kill', { scorer: hitter });
    }
    beat.result = 'dug';
    rally.passQuality = clamp(0.5 + (dig - power) * 0.07 + this.spread(0.14), 0.15, 0.95);
    rally.attackSide = 'away';
    rally.passer = digSlot;
    rally.next = 'dig';
    return beat;
  }

  private awayAttack(rally: Rally): Beat {
    const digSlot = this.pick(BACK_ROW);
    const beat: Beat = { kind: 'attack', side: 'away', slot: rally.hitter, result: 'kill', target: digSlot };

    let error: number = T.attackError + 0.01 + (1 - rally.setQuality) * T.attackErrorPoorSet;
    if (this.opponent.quirk === 'intimidation' && rally.attacks >= 2) error += 0.04;
    if (this.opponent.quirk === 'champions' && this.score.home >= T.quirk.championsNervesFrom) error += T.quirk.championsNervesError;
    if (this.rng() < error) {
      beat.result = 'out';
      return this.award(beat, 'home', 'attackError', {});
    }

    let power =
      this.opponent.attack * (T.setFloor + T.setWeight * rally.setQuality) - this.momentum * T.momentumOnAttack + this.spread(0.5);

    const front = FRONT_ROW.map((s) => this.home[s]);
    const blockSkill = (p: CourtPlayer): number => ((p.def.attack + p.def.defense) / 2) * this.condition(p);
    for (const p of front) this.drain(p, T.drain.block);
    const block = front.reduce((sum, p) => sum + blockSkill(p), 0) / front.length + T.stance[this.stance].defense * 0.5;
    const blockerSlot = this.weighted(FRONT_ROW, (s) => blockSkill(this.home[s]) ** 2);
    const stuff = clamp(T.stuffBase + (block - power) * T.stuffPerPoint, 0.02, T.stuffMax);
    if (this.rng() < stuff) {
      beat.result = 'stuffed';
      beat.blocker = blockerSlot;
      this.defensivePlay();
      return this.award(beat, 'home', 'block', { scorer: this.home[blockerSlot] });
    }
    if (this.rng() < T.touchChance + (block - 6) * 0.03) {
      beat.touched = true;
      beat.blocker = blockerSlot;
      power -= T.touchCost;
    }

    const digger = this.home[digSlot];
    this.drain(digger, T.drain.dig);
    const wild = digger.def.trait === 'freeSpirit' ? this.spread(T.trait.freeSpiritSpread) : 0;
    const dig = this.effectiveDefense(digger) * this.coordination() + this.defenseBonus() + wild;
    if (this.rng() < logistic((power - dig + T.killBias) / T.killScale)) {
      return this.award(beat, 'away', 'kill', {});
    }
    beat.result = 'dug';
    digger.stats.digs += 1;
    this.totals.digs += 1;
    this.defensivePlay();
    rally.passQuality = clamp(0.5 + (dig - power) * 0.07 + this.spread(0.14), 0.15, 0.95);
    rally.attackSide = 'home';
    rally.passer = digSlot;
    rally.next = 'dig';
    return beat;
  }

  // ───────────────────────────────────────────────────────────── scoring a point

  private award(beat: Beat, winner: Side, reason: PointReason, who: { scorer?: CourtPlayer; culprit?: CourtPlayer }): Beat {
    const rally = this.rally!;
    const long = rally.attacks >= 3;
    const sideOut = winner !== this.serving;
    this.score[winner] += 1;
    this.rallies += 1;

    if (winner === 'home') this.homePoint(reason, who.scorer, long);
    else this.awayPoint(reason, who.culprit);

    // Things that happen after every rally, whoever won it.
    const drain = T.drain.rally;
    for (const p of this.home) {
      this.drain(p, drain);
      if (this.badges.has('activeListener') && p.morale < 40) this.addMorale(p, T.badge.listenerRecover, false);
      if (p.def.trait === 'quietStrategist' && this.tension >= 60) this.addMorale(p, T.trait.quietStrategistSulk, false);
    }
    for (const p of this.bench) {
      if (p.stamina < p.def.stamina) p.stamina = Math.min(p.def.stamina, p.stamina + T.benchRecovery);
    }
    if (this.hasTrait('teamGlue')) this.addTension(T.trait.teamGlueTension);
    this.momentum = clamp(this.momentum * (1 - T.momentumDecay), -100, 100);
    for (const key of ['freeze', 'focus', 'speech', 'clear'] as const) {
      if (this.buffs[key] > 0) this.buffs[key] -= 1;
    }
    this.tensionPeak = Math.max(this.tensionPeak, this.tension);
    this.crisisCooldown -= 1;

    if (sideOut) {
      if (winner === 'home') this.home.push(this.home.shift()!);
      else this.awayRotation += 1;
      this.serving = winner;
    }

    const lead = this.score[winner] - this.score[other(winner)];
    if (this.score[winner] >= RULES.pointsToWin && lead >= RULES.minLead) {
      this.finished = true;
      this.winner = winner;
    } else if (winner === 'away') {
      this.checkCrisis(reason, who.culprit);
    }

    beat.point = { winner, reason, scorer: who.scorer, culprit: who.culprit, attacks: rally.attacks, sideOut };
    this.rally = null;
    return beat;
  }

  private homePoint(reason: PointReason, scorer: CourtPlayer | undefined, long: boolean): void {
    this.wonStreak += 1;
    this.lostStreak = 0;
    this.errorStreak = 0;
    this.bestRun = Math.max(this.bestRun, this.wonStreak);

    const M = T.momentum;
    let gain = reason === 'kill' ? M.kill : reason === 'ace' ? M.ace : reason === 'block' ? M.block : M.oppError;
    if (long) gain += M.longRally;
    gain += M.streakStep * Math.min(this.wonStreak - 1, 3);
    if (this.badges.has('benchOnFire')) gain *= T.badge.benchMomentum;
    if (this.opponent.quirk === 'champions') gain *= T.quirk.championsMomentum;
    this.momentum = clamp(this.momentum + gain, -100, 100);

    let calm = T.tensionWonPoint + (long ? T.tensionLongRallyWon : 0);
    if (scorer?.def.trait === 'freeSpirit') calm += T.trait.freeSpiritTension;
    this.addTension(calm);

    if (scorer) {
      scorer.stats.points += 1;
      if (reason === 'kill') {
        scorer.stats.kills += 1;
        this.totals.kills += 1;
      } else if (reason === 'ace') {
        scorer.stats.aces += 1;
        this.totals.aces += 1;
      } else if (reason === 'block') {
        scorer.stats.blocks += 1;
        this.totals.blocks += 1;
      }
      this.addMorale(scorer, T.moraleScorer);
    } else {
      this.totals.gifts += 1;
    }
    const lift = T.moraleTeamWon * (this.hasTrait('vocalLeader') ? T.trait.vocalLeaderMorale : 1);
    for (const p of this.home) this.addMorale(p, lift);
  }

  private awayPoint(reason: PointReason, culprit: CourtPlayer | undefined): void {
    this.lostStreak += 1;
    this.wonStreak = 0;
    const ownTouch = reason !== 'kill';
    this.errorStreak = ownTouch ? this.errorStreak + 1 : 0;

    const M = T.momentum;
    if (this.buffs.freeze <= 0) {
      let loss = reason === 'kill' ? M.kill : reason === 'ace' ? M.ace : reason === 'block' ? M.block : M.oppError + 2;
      loss += M.streakStep * Math.min(this.lostStreak - 1, 3);
      this.momentum = clamp(this.momentum - loss, -100, 100);
    }

    let heat: number =
      reason === 'kill' ? T.tensionOppKill : reason === 'block' ? T.tensionStuffed : reason === 'ace' ? T.tensionAced : T.tensionOwnError;
    if (reason === 'block' && this.opponent.quirk === 'wall') heat += T.quirk.wallTension;
    if (ownTouch && this.hasTrait('hotHeaded')) heat += T.trait.hotHeadedTension;
    if (this.lostStreak >= 3) {
      heat += T.tensionStreakStep * Math.min(this.lostStreak - 2, 3);
      if (this.hasTrait('vocalLeader')) heat += T.trait.vocalLeaderStreakTension;
    }
    if (this.score.away - this.score.home >= 4) heat += 1;
    // The calmer the team, the harder a lost point lands; a team already on edge has less far to climb.
    this.addTension(heat * this.tensionRate() * (1.15 - this.tension / 120));

    if (culprit) {
      culprit.stats.errors += 1;
      this.totals.errors += 1;
      let blow: number = reason === 'block' ? T.moraleError * 0.6 : T.moraleError;
      if (culprit.def.trait === 'perfectionist') blow *= T.trait.perfectionistMorale;
      if (this.badges.has('activeListener')) blow *= T.badge.listenerMorale;
      this.addMorale(culprit, blow);
    }
    for (const p of this.home) this.addMorale(p, T.moraleTeamLost);
  }

  private checkCrisis(reason: PointReason, culprit: CourtPlayer | undefined): void {
    if (this.crisisCooldown > 0 || this.crises >= T.crisisMax) return;
    const why: Crisis['why'] | null =
      this.tension >= T.crisisTension
        ? 'tension'
        : this.errorStreak >= T.crisisErrorStreak
          ? 'errors'
          : this.lostStreak >= T.crisisLostStreak
            ? 'streak'
            : this.crises === 0 && this.rallies >= T.crisisWobbleFrom && reason !== 'kill'
              ? 'wobble'
              : null;
    if (!why) return;
    const tag: CrisisTag =
      reason === 'serviceError'
        ? 'serviceError'
        : reason === 'attackError'
          ? 'attackError'
          : reason === 'block'
            ? 'stuffed'
            : reason === 'ace'
              ? 'aced'
              : 'oppKill';
    this.pendingCrisis = { tag, culpritId: culprit?.def.id, why };
  }

  // ───────────────────────────────────────────────────────────── small rules

  /** A dig or a block by the home team: the heart of "Esprit de Corps". */
  private defensivePlay(): void {
    if (!this.badges.has('espritDeCorps')) return;
    const B = T.badge;
    this.spirit = clamp(this.spirit + B.espritSpirit, 0, 100);
    this.momentum = clamp(this.momentum + B.espritMomentum, -100, 100);
    this.addTension(B.espritTension);
  }

  /** Chance that a home player makes an unforced error on a touch with this base risk. */
  private errorChance(p: CourtPlayer, base: number): number {
    let chance = base + T.tensionErrors * (this.tension / 100) + T.stance[this.stance].error + (1 - this.staminaFactor(p)) * 0.12;
    if (this.buffs.focus > 0) chance += T.badge.focusErrors;
    if (this.buffs.clear > 0) chance += T.badge.straightErrors;
    if (p.def.trait === 'perfectionist') chance *= T.trait.perfectionistErrors;
    if (p.def.trait === 'freeSpirit') chance *= 1.15;
    return clamp(chance, 0.015, 0.45);
  }

  /** How well the back row moves together: hurt by tension, helped by team spirit. */
  private coordination(): number {
    return 1 - T.tensionCoordination * (this.tension / 100) + ((this.spirit - 50) / 50) * 0.05;
  }

  private defenseBonus(): number {
    return T.stance[this.stance].defense + (this.buffs.focus > 0 ? T.badge.focusDefense : 0);
  }

  private tensionRate(): number {
    let rate = 1.25 - this.spirit / 200;
    if (this.hasTrait('quietStrategist')) rate *= T.trait.quietStrategistTension;
    if (this.badges.has('roundTable')) rate *= T.badge.roundTableTension;
    if (this.opponent.quirk === 'intimidation') rate *= T.quirk.intimidationTension;
    return rate;
  }

  private addTension(delta: number): void {
    this.tension = clamp(this.tension + delta, 0, 100);
  }

  private addMorale(p: CourtPlayer, delta: number, swing = true): void {
    const factor = swing && p.def.trait === 'rookie' ? T.trait.rookieMorale : 1;
    p.morale = clamp(p.morale + delta * factor, 0, 100);
  }

  private drain(p: CourtPlayer, amount: number): void {
    const factor = T.stance[this.stance].drain * (p.def.trait === 'rookie' ? T.trait.rookieDrain : 1);
    p.stamina = clamp(p.stamina - amount * factor, 0, 100);
  }

  private spread(size: number): number {
    return (this.rng() * 2 - 1) * size;
  }

  private pick<V>(items: readonly V[]): V {
    return items[Math.floor(this.rng() * items.length)];
  }

  private weighted<V>(items: readonly V[], weight: (item: V) => number): V {
    const weights = items.map((item) => Math.max(0.01, weight(item)));
    let roll = this.rng() * weights.reduce((sum, w) => sum + w, 0);
    for (let i = 0; i < items.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return items[i];
    }
    return items[items.length - 1];
  }
}
