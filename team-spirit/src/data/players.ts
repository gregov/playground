import type { L } from '../i18n';

export type TraitId =
  | 'perfectionist'
  | 'vocalLeader'
  | 'quietStrategist'
  | 'hotHeaded'
  | 'teamGlue'
  | 'clutch'
  | 'rookie'
  | 'freeSpirit';

export type RoleId = 'setter' | 'outside' | 'middle' | 'opposite' | 'defender';

export interface TraitDef {
  name: L;
  /** What the trait does on court, as shown on the player card. The numbers live in src/sim/tuning.ts. */
  effect: L;
  color: number;
}

export interface PlayerDef {
  id: string;
  name: string;
  number: number;
  role: RoleId;
  trait: TraitId;
  captain?: boolean;
  /** Skill, 1 to 10. Used at the net: attacking and blocking. */
  attack: number;
  /** Skill, 1 to 10. Used in the back row: receiving serves and digging attacks. */
  defense: number;
  /** Confidence at the start of a season, 0 to 100. Moves with every point and every timeout. */
  morale: number;
  /** Fitness, 0 to 100: where her stamina starts and what rest brings it back to. */
  stamina: number;
  bio: L;
}

export const TRAITS: Record<TraitId, TraitDef> = {
  perfectionist: {
    name: { en: 'Perfectionist', fr: 'Perfectionniste' },
    effect: {
      en: 'Makes 40% fewer unforced errors, but each of her own mistakes costs her twice the morale.',
      fr: 'Fait 40 % de fautes directes en moins, mais chacune de ses erreurs lui coûte deux fois plus de moral.',
    },
    color: 0x4cc9f0,
  },
  vocalLeader: {
    name: { en: 'Vocal Leader', fr: 'Meneuse vocale' },
    effect: {
      en: 'The whole team gains 50% more morale on points won. On a losing run, her voice adds tension.',
      fr: 'Toute l’équipe gagne 50 % de moral en plus sur les points gagnés. Quand ça enchaîne mal, sa voix fait monter la tension.',
    },
    color: 0xffd23f,
  },
  quietStrategist: {
    name: { en: 'Quiet Strategist', fr: 'Stratège discrète' },
    effect: {
      en: 'Reads the game: tension builds 15% slower while she is on court. Loses morale when tension is high.',
      fr: 'Lit le jeu : la tension monte 15 % moins vite quand elle est sur le terrain. Perd du moral quand la tension est haute.',
    },
    color: 0x3ddc97,
  },
  hotHeaded: {
    name: { en: 'Hot-headed', fr: 'Sanguine' },
    effect: {
      en: 'Attack +1.5 when momentum is on your side. Every team error adds extra tension.',
      fr: 'Attaque +1,5 quand l’élan est de votre côté. Chaque faute de l’équipe ajoute de la tension.',
    },
    color: 0xff6b5e,
  },
  teamGlue: {
    name: { en: 'Team Glue', fr: 'Ciment du groupe' },
    effect: {
      en: 'Calms the court: tension drops a little after every rally she plays.',
      fr: 'Apaise le terrain : la tension baisse un peu après chaque échange qu’elle joue.',
    },
    color: 0xff9ecb,
  },
  clutch: {
    name: { en: 'Clutch Player', fr: 'Joueuse des grands moments' },
    effect: {
      en: 'Attack +2 once either team reaches 10 points. She lives for the end of the set.',
      fr: 'Attaque +2 dès qu’une équipe atteint 10 points. Elle vit pour les fins de set.',
    },
    color: 0xffa62b,
  },
  rookie: {
    name: { en: 'Rookie', fr: 'Petite nouvelle' },
    effect: {
      en: 'Fresh legs: tires 30% slower. Her morale swings twice as far, up and down.',
      fr: 'Jambes fraîches : se fatigue 30 % moins vite. Son moral varie deux fois plus, dans les deux sens.',
    },
    color: 0xb5e48c,
  },
  freeSpirit: {
    name: { en: 'Free Spirit', fr: 'Électron libre' },
    effect: {
      en: 'Unpredictable: her plays swing wider, for better or worse. Every point she scores eases tension.',
      fr: 'Imprévisible : ses actions varient davantage, en bien comme en mal. Chaque point qu’elle marque détend l’équipe.',
    },
    color: 0xc77dff,
  },
};

export const ROLES: Record<RoleId, L> = {
  setter: { en: 'Setter', fr: 'Passeuse' },
  outside: { en: 'Outside hitter', fr: 'Réceptionneuse-attaquante' },
  middle: { en: 'Middle blocker', fr: 'Centrale' },
  opposite: { en: 'Opposite hitter', fr: 'Pointue' },
  defender: { en: 'Defensive specialist', fr: 'Spécialiste défense' },
};

export const ROLE_SHORT: Record<RoleId, L> = {
  setter: { en: 'Setter', fr: 'Passeuse' },
  outside: { en: 'Outside', fr: 'Récep-att.' },
  middle: { en: 'Middle', fr: 'Centrale' },
  opposite: { en: 'Opposite', fr: 'Pointue' },
  defender: { en: 'Defender', fr: 'Défense' },
};

/** The home club. */
export const HOME_TEAM = {
  name: { en: 'Les Comètes', fr: 'Les Comètes' } as L,
  short: 'COMÈTES',
};

export const PLAYERS: PlayerDef[] = [
  {
    id: 'manon',
    name: 'Manon',
    number: 1,
    role: 'outside',
    trait: 'vocalLeader',
    captain: true,
    attack: 7,
    defense: 6,
    morale: 85,
    stamina: 80,
    bio: {
      en: 'Captain. Talks from the first whistle to the last. The team follows her voice, for better and for worse.',
      fr: 'Capitaine. Parle du premier au dernier coup de sifflet. L’équipe suit sa voix, pour le meilleur et pour le pire.',
    },
  },
  {
    id: 'lea',
    name: 'Léa',
    number: 4,
    role: 'setter',
    trait: 'quietStrategist',
    attack: 4,
    defense: 7,
    morale: 70,
    stamina: 85,
    bio: {
      en: 'Sees three touches ahead and says one word per set. Her sets are cleaner than anyone’s: with her on court, every attack starts better.',
      fr: 'Voit trois touches à l’avance et dit un mot par set. Ses passes sont les plus propres : avec elle sur le terrain, chaque attaque part mieux.',
    },
  },
  {
    id: 'ines',
    name: 'Inès',
    number: 7,
    role: 'outside',
    trait: 'hotHeaded',
    attack: 9,
    defense: 5,
    morale: 75,
    stamina: 72,
    bio: {
      en: 'The biggest arm in the league and the shortest fuse. Unstoppable when things go her way.',
      fr: 'Le plus gros bras du championnat, et la mèche la plus courte. Inarrêtable quand tout lui réussit.',
    },
  },
  {
    id: 'chloe',
    name: 'Chloé',
    number: 10,
    role: 'middle',
    trait: 'perfectionist',
    attack: 7,
    defense: 7,
    morale: 60,
    stamina: 80,
    bio: {
      en: 'Trains longer than anyone and forgives herself less than anyone. One mistake can follow her for five points.',
      fr: 'S’entraîne plus que tout le monde et se pardonne moins que tout le monde. Une erreur peut la suivre pendant cinq points.',
    },
  },
  {
    id: 'jade',
    name: 'Jade',
    number: 12,
    role: 'defender',
    trait: 'teamGlue',
    attack: 3,
    defense: 9,
    morale: 80,
    stamina: 90,
    bio: {
      en: 'Digs everything and remembers everyone’s birthday. Small at the net, huge for the group.',
      fr: 'Défend tout et se souvient de tous les anniversaires. Petite au filet, immense pour le groupe.',
    },
  },
  {
    id: 'camille',
    name: 'Camille',
    number: 9,
    role: 'opposite',
    trait: 'clutch',
    attack: 8,
    defense: 4,
    morale: 70,
    stamina: 70,
    bio: {
      en: 'Half asleep at 3–3, wide awake at 13–13. Wants the last ball, every time.',
      fr: 'À moitié endormie à 3–3, parfaitement réveillée à 13–13. Veut le dernier ballon, à chaque fois.',
    },
  },
  {
    id: 'sarah',
    name: 'Sarah',
    number: 14,
    role: 'middle',
    trait: 'rookie',
    attack: 6,
    defense: 6,
    morale: 50,
    stamina: 95,
    bio: {
      en: 'Joined in September. Endless energy, fragile confidence: a good word lifts her as much as a bad one sinks her.',
      fr: 'Arrivée en septembre. Une énergie sans fin, une confiance fragile : un mot gentil la porte autant qu’un mot dur la coule.',
    },
  },
  {
    id: 'zoe',
    name: 'Zoé',
    number: 5,
    role: 'outside',
    trait: 'freeSpirit',
    attack: 6,
    defense: 7,
    morale: 90,
    stamina: 85,
    bio: {
      en: 'Tries shots nobody taught her and laughs when they miss. Impossible to stay tense around.',
      fr: 'Tente des coups que personne ne lui a appris et rit quand ils ratent. Impossible de rester crispée à côté d’elle.',
    },
  },
];

export const PLAYER_BY_ID: Record<string, PlayerDef> = Object.fromEntries(PLAYERS.map((p) => [p.id, p]));
