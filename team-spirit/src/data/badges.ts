import type { L } from '../i18n';

export type BadgeId =
  | 'tacticalTimeout'
  | 'inspiringSpeech'
  | 'espritDeCorps'
  | 'activeListener'
  | 'straightTalk'
  | 'roundTable'
  | 'benchOnFire'
  | 'secondWind'
  | 'balancedLeader';

export type IconId =
  | 'timeout'
  | 'megaphone'
  | 'rings'
  | 'ear'
  | 'target'
  | 'table'
  | 'flame'
  | 'battery'
  | 'scale';

export interface BadgeDef {
  id: BadgeId;
  name: L;
  /** active: a button to press during the match. passive: always on once equipped. */
  kind: 'active' | 'passive';
  effect: L;
  /** How the badge is earned (starter badges have none). */
  unlock?: L;
  icon: IconId;
  color: number;
}

/** Coaching badges. Two can be equipped per match; the numbers behind them live in src/sim/tuning.ts. */
export const BADGES: BadgeDef[] = [
  {
    id: 'tacticalTimeout',
    name: { en: 'Tactical Timeout', fr: 'Temps mort tactique' },
    kind: 'active',
    effect: {
      en: 'Spend a timeout: the opponent’s momentum is frozen for 3 rallies and your team is focused (better passes and digs).',
      fr: 'Dépense un temps mort : l’élan adverse est gelé pendant 3 échanges et ton équipe est concentrée (meilleures réceptions et défenses).',
    },
    icon: 'timeout',
    color: 0x4cc9f0,
  },
  {
    id: 'inspiringSpeech',
    name: { en: 'Inspiring Speech', fr: 'Discours inspirant' },
    kind: 'active',
    effect: {
      en: 'Once per match: for 5 rallies nobody feels tired, and everyone on court gains morale.',
      fr: 'Une fois par match : pendant 5 échanges plus personne ne sent la fatigue, et toutes les joueuses sur le terrain gagnent du moral.',
    },
    icon: 'megaphone',
    color: 0xffd23f,
  },
  {
    id: 'espritDeCorps',
    name: { en: 'Esprit de Corps', fr: 'Esprit de corps' },
    kind: 'passive',
    effect: {
      en: 'Every dig or block your team makes builds team spirit, adds momentum and eases tension.',
      fr: 'Chaque défense ou contre réussi renforce l’esprit d’équipe, donne de l’élan et fait baisser la tension.',
    },
    icon: 'rings',
    color: 0x3ddc97,
  },
  {
    id: 'activeListener',
    name: { en: 'Active Listener', fr: 'Écoute active' },
    kind: 'passive',
    effect: {
      en: 'Players lose half as much morale after their own errors, and anyone who is down slowly recovers.',
      fr: 'Les joueuses perdent deux fois moins de moral après leurs propres fautes, et celles qui sont au plus bas remontent doucement.',
    },
    unlock: {
      en: 'Make 2 effective Empathetic Listening choices in timeouts.',
      fr: 'Fais 2 choix d’Écoute empathique efficaces en temps mort.',
    },
    icon: 'ear',
    color: 0xff9ecb,
  },
  {
    id: 'straightTalk',
    name: { en: 'Straight Talk', fr: 'Franc-parler' },
    kind: 'active',
    effect: {
      en: 'Once per match: one clear call from the bench. Tension drops sharply and the next 3 rallies see fewer errors.',
      fr: 'Une fois par match : une consigne claire depuis le banc. La tension chute et les 3 échanges suivants comptent moins de fautes.',
    },
    unlock: {
      en: 'Make 2 effective Direct / Assertive choices in timeouts.',
      fr: 'Fais 2 choix Directs / Affirmés efficaces en temps mort.',
    },
    icon: 'target',
    color: 0xff6b5e,
  },
  {
    id: 'roundTable',
    name: { en: 'Round Table', fr: 'Table ronde' },
    kind: 'passive',
    effect: {
      en: 'The team has agreed its own rules: start the match with +15 team spirit, and tension builds 20% slower.',
      fr: 'L’équipe a fixé ses propres règles : le match commence avec +15 d’esprit d’équipe, et la tension monte 20 % moins vite.',
    },
    unlock: {
      en: 'Make 2 effective Structured Team Debate choices in timeouts.',
      fr: 'Fais 2 choix de Débat d’équipe structuré efficaces en temps mort.',
    },
    icon: 'table',
    color: 0xa58bff,
  },
  {
    id: 'benchOnFire',
    name: { en: 'Bench on Fire', fr: 'Banc en feu' },
    kind: 'passive',
    effect: {
      en: 'Your bench celebrates every point: momentum gains are 30% bigger.',
      fr: 'Ton banc fête chaque point : les gains d’élan sont 30 % plus grands.',
    },
    unlock: { en: 'Win a match.', fr: 'Gagne un match.' },
    icon: 'flame',
    color: 0xffa62b,
  },
  {
    id: 'secondWind',
    name: { en: 'Second Wind', fr: 'Second souffle' },
    kind: 'active',
    effect: {
      en: 'Once per match: your three most tired players on court get 25 stamina back.',
      fr: 'Une fois par match : tes trois joueuses les plus fatiguées sur le terrain récupèrent 25 d’endurance.',
    },
    unlock: {
      en: 'Give all 8 players at least one start this season.',
      fr: 'Titularise au moins une fois chacune des 8 joueuses cette saison.',
    },
    icon: 'battery',
    color: 0xb5e48c,
  },
  {
    id: 'balancedLeader',
    name: { en: 'Balanced Leader', fr: 'Leader équilibrée' },
    kind: 'passive',
    effect: {
      en: 'You know when to listen, when to decide and when to let the team talk: one extra timeout per match.',
      fr: 'Tu sais quand écouter, quand trancher et quand laisser l’équipe parler : un temps mort de plus par match.',
    },
    unlock: {
      en: 'Make an effective choice in each of the three leadership styles.',
      fr: 'Fais un choix efficace dans chacun des trois styles de leadership.',
    },
    icon: 'scale',
    color: 0xffffff,
  },
];

export const BADGE_BY_ID = Object.fromEntries(BADGES.map((b) => [b.id, b])) as Record<BadgeId, BadgeDef>;
export const STARTER_BADGES: BadgeId[] = BADGES.filter((b) => !b.unlock).map((b) => b.id);
