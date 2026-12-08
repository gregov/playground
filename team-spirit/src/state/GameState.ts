import { STARTER_BADGES, type BadgeId } from '../data/badges';
import { OPPONENTS, type OpponentDef } from '../data/opponents';
import { PLAYERS } from '../data/players';
import type { Rating, StyleId } from '../data/scenarios';
import { LANGS, setLang, type Lang } from '../i18n';
import { TUNING as T } from '../sim/tuning';

/**
 * Everything that outlives a scene: the season in progress (roster condition, results, leadership record)
 * and the profile that survives from one season to the next (language, badges earned).
 * Both are kept in localStorage; a match in progress is not saved, so reloading mid-match replays it.
 */

const PROFILE_KEY = 'esprit-d-equipe.profile.v1';
const SEASON_KEY = 'esprit-d-equipe.season.v1';

export interface StyleTally {
  used: number;
  great: number;
  poor: number;
}
export type StyleStats = Record<StyleId, StyleTally>;

export interface Profile {
  lang: Lang;
  badges: BadgeId[];
  seasonsFinished: number;
  bestWins: number;
  /** Sound effects and music, each on or off. */
  sfx: boolean;
  music: boolean;
}

export interface MatchRecord {
  opponentId: string;
  home: number;
  away: number;
  won: boolean;
}

export interface Season {
  /** Index into OPPONENTS of the next match to play. */
  matchIndex: number;
  roster: Record<string, { morale: number; stamina: number }>;
  /** Team spirit, 0 to 100. */
  spirit: number;
  /** Last starting six, by court position (index 0 = position 1). */
  lineup: string[];
  equipped: BadgeId[];
  results: MatchRecord[];
  styles: StyleStats;
  seenScenarios: string[];
  /** Players who have started at least one match. */
  started: string[];
}

export interface ChoiceRecord {
  style: StyleId;
  rating: Rating;
  scenarioId: string;
}

/** What the match scene hands back when the last point is played. */
export interface MatchOutcome {
  opponentId: string;
  home: number;
  away: number;
  won: boolean;
  /** `played`: on court for at least one rally. `started`: in the starting six. */
  players: { id: string; morale: number; stamina: number; played: boolean; started: boolean }[];
  spirit: number;
  choices: ChoiceRecord[];
}

export interface SeasonReport {
  newBadges: BadgeId[];
  spiritBefore: number;
  spiritAfter: number;
  seasonOver: boolean;
  wins: number;
  losses: number;
}

const emptyStyles = (): StyleStats => ({
  empathy: { used: 0, great: 0, poor: 0 },
  assertive: { used: 0, great: 0, poor: 0 },
  debate: { used: 0, great: 0, poor: 0 },
});

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function read<V>(key: string): V | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as V) : null;
  } catch {
    return null; // storage blocked or corrupted: play without it
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked: the game still works, it just won't remember
  }
}

class GameStateManager {
  profile: Profile = { lang: 'en', badges: [...STARTER_BADGES], seasonsFinished: 0, bestWins: 0, sfx: true, music: true };
  season: Season | null = null;

  load(): void {
    const profile = read<Partial<Profile>>(PROFILE_KEY);
    if (profile) {
      this.profile = {
        lang: LANGS.includes(profile.lang as Lang) ? (profile.lang as Lang) : 'en',
        badges: [...new Set([...STARTER_BADGES, ...(Array.isArray(profile.badges) ? profile.badges : [])])],
        seasonsFinished: Number(profile.seasonsFinished) || 0,
        bestWins: Number(profile.bestWins) || 0,
        sfx: profile.sfx !== false,
        music: profile.music !== false,
      };
    }
    setLang(this.profile.lang);

    const season = read<Season>(SEASON_KEY);
    const valid =
      season &&
      Number.isInteger(season.matchIndex) &&
      season.matchIndex >= 0 &&
      season.matchIndex < OPPONENTS.length &&
      season.roster &&
      PLAYERS.every((p) => season.roster[p.id]);
    this.season = valid ? { ...this.freshSeason(), ...season } : null;
  }

  private freshSeason(): Season {
    return {
      matchIndex: 0,
      roster: Object.fromEntries(PLAYERS.map((p) => [p.id, { morale: p.morale, stamina: p.stamina }])),
      spirit: 40,
      lineup: [],
      equipped: [],
      results: [],
      styles: emptyStyles(),
      seenScenarios: [],
      started: [],
    };
  }

  hasSeason(): boolean {
    return this.season !== null && this.season.matchIndex < OPPONENTS.length;
  }

  newSeason(): Season {
    this.season = this.freshSeason();
    write(SEASON_KEY, this.season);
    return this.season;
  }

  setLanguage(lang: Lang): void {
    this.profile.lang = lang;
    setLang(lang);
    write(PROFILE_KEY, this.profile);
  }

  setAudio(prefs: { sfx?: boolean; music?: boolean }): void {
    if (prefs.sfx !== undefined) this.profile.sfx = prefs.sfx;
    if (prefs.music !== undefined) this.profile.music = prefs.music;
    write(PROFILE_KEY, this.profile);
  }

  /** The season being played. Scenes that need one are only ever started with one. */
  get current(): Season {
    if (!this.season) this.newSeason();
    return this.season!;
  }

  opponent(): OpponentDef {
    return OPPONENTS[Math.min(this.current.matchIndex, OPPONENTS.length - 1)];
  }

  isUnlocked(badge: BadgeId): boolean {
    return this.profile.badges.includes(badge);
  }

  /** Remember the choices made on the prep screen. */
  setPrep(lineup: string[], equipped: BadgeId[]): void {
    this.current.lineup = [...lineup];
    this.current.equipped = [...equipped];
    write(SEASON_KEY, this.season);
  }

  markScenarioSeen(id: string): void {
    const seen = this.current.seenScenarios;
    if (!seen.includes(id)) seen.push(id);
  }

  /** Progress toward a locked badge, as [done, needed]. */
  badgeProgress(badge: BadgeId): [number, number] | null {
    const s = this.current;
    switch (badge) {
      case 'activeListener':
        return [Math.min(2, s.styles.empathy.great), 2];
      case 'straightTalk':
        return [Math.min(2, s.styles.assertive.great), 2];
      case 'roundTable':
        return [Math.min(2, s.styles.debate.great), 2];
      case 'benchOnFire':
        return [s.results.some((r) => r.won) ? 1 : 0, 1];
      case 'secondWind':
        return [s.started.length, PLAYERS.length];
      case 'balancedLeader':
        return [(['empathy', 'assertive', 'debate'] as const).filter((k) => s.styles[k].great > 0).length, 3];
      default:
        return null;
    }
  }

  /** Close a match: rest the roster, bank the leadership record, hand out badges, move the season on. */
  recordMatch(outcome: MatchOutcome): SeasonReport {
    const s = this.current;
    const spiritBefore = s.spirit;

    for (const p of outcome.players) {
      const def = PLAYERS.find((d) => d.id === p.id);
      if (!def) continue;
      const moraleShift = p.played ? (outcome.won ? T.moraleWin : T.moraleLoss) : T.moraleBenched + (outcome.won ? T.moraleWin / 2 : 0);
      s.roster[p.id] = {
        morale: Math.round(clamp(p.morale + moraleShift, 5, 100)),
        stamina: Math.round(clamp(p.stamina + (p.played ? T.recoveryPlayed : T.recoveryRested), 0, def.stamina)),
      };
      if (p.started && !s.started.includes(p.id)) s.started.push(p.id);
    }
    s.spirit = Math.round(clamp(outcome.spirit + (outcome.won ? T.spiritWin : 0), 0, 100));

    for (const choice of outcome.choices) {
      const tally = s.styles[choice.style];
      tally.used += 1;
      if (choice.rating === 'great') tally.great += 1;
      if (choice.rating === 'poor') tally.poor += 1;
      if (!s.seenScenarios.includes(choice.scenarioId)) s.seenScenarios.push(choice.scenarioId);
    }

    s.results.push({ opponentId: outcome.opponentId, home: outcome.home, away: outcome.away, won: outcome.won });
    s.matchIndex += 1;

    const newBadges: BadgeId[] = [];
    for (const badge of ['activeListener', 'straightTalk', 'roundTable', 'benchOnFire', 'secondWind', 'balancedLeader'] as const) {
      const progress = this.badgeProgress(badge);
      if (progress && progress[0] >= progress[1] && !this.profile.badges.includes(badge)) {
        this.profile.badges.push(badge);
        newBadges.push(badge);
      }
    }

    const wins = s.results.filter((r) => r.won).length;
    const seasonOver = s.matchIndex >= OPPONENTS.length;
    if (seasonOver) {
      this.profile.seasonsFinished += 1;
      this.profile.bestWins = Math.max(this.profile.bestWins, wins);
      write(SEASON_KEY, null); // nothing left to continue; the finished season stays in memory for the summary
    } else {
      write(SEASON_KEY, s);
    }
    write(PROFILE_KEY, this.profile);

    return { newBadges, spiritBefore, spiritAfter: s.spirit, seasonOver, wins, losses: s.results.length - wins };
  }
}

export const GameState = new GameStateManager();
