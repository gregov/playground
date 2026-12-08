import type { L } from '../i18n';

/** A special rule an opponent plays by. The numbers behind each one live in src/sim/tuning.ts. */
export type QuirkId = 'scrappy' | 'fastServers' | 'wall' | 'intimidation' | 'champions';

export interface OpponentDef {
  id: string;
  /** Club nickname, e.g. "Les Hirondelles". */
  name: L;
  city: string;
  /** Scoreboard label. */
  short: string;
  color: number;
  trim: number;
  /** Team ratings, 1 to 10. */
  attack: number;
  defense: number;
  serve: number;
  block: number;
  quirk: QuirkId;
  quirkName: L;
  quirkEffect: L;
  /** Scouting report shown before the match. */
  strengths: L[];
  weakness: L;
  tip: L;
}

/** The season, in order. */
export const OPPONENTS: OpponentDef[] = [
  {
    id: 'nantes',
    name: { en: 'Les Hirondelles', fr: 'Les Hirondelles' },
    city: 'Nantes',
    short: 'NANTES',
    color: 0x1d3557,
    trim: 0xa8dadc,
    attack: 5.8,
    defense: 6.4,
    serve: 5.2,
    block: 5.0,
    quirk: 'scrappy',
    quirkName: { en: 'Never say die', fr: 'Jamais battues' },
    quirkEffect: {
      en: 'They defend better the longer a rally lasts.',
      fr: 'Elles défendent mieux à mesure que l’échange dure.',
    },
    strengths: [
      { en: 'Chase every ball: long rallies suit them.', fr: 'Courent sur tous les ballons : les longs échanges leur vont bien.' },
      { en: 'Few service faults.', fr: 'Peu de fautes au service.' },
    ],
    weakness: {
      en: 'Light hitters and a low block. A clean first attack usually scores.',
      fr: 'Des attaquantes légères et un contre bas. Une première attaque propre fait souvent le point.',
    },
    tip: {
      en: 'Put your best hitters in the front row and finish rallies early, before legs get heavy.',
      fr: 'Mets tes meilleures attaquantes à l’avant et conclus vite, avant que les jambes soient lourdes.',
    },
  },
  {
    id: 'lille',
    name: { en: 'Les Dragons du Nord', fr: 'Les Dragons du Nord' },
    city: 'Lille',
    short: 'LILLE',
    color: 0x14532d,
    trim: 0xd9f99d,
    attack: 6.9,
    defense: 6.4,
    serve: 8.4,
    block: 5.8,
    quirk: 'fastServers',
    quirkName: { en: 'Cannon serves', fr: 'Services canon' },
    quirkEffect: {
      en: 'Very hard serves, and more service faults than anyone.',
      fr: 'Des services très appuyés, et plus de fautes de service que n’importe qui.',
    },
    strengths: [
      { en: 'Fast jump serves that knock passes off target.', fr: 'Des services smashés rapides qui font dévier les réceptions.' },
      { en: 'Aces come in bunches: a bad pass shakes confidence.', fr: 'Les aces arrivent par séries : une réception ratée fragilise la confiance.' },
    ],
    weakness: {
      en: 'They serve at full power, so they miss a lot. Patience pays.',
      fr: 'Elles servent à pleine puissance, donc elles ratent beaucoup. La patience paie.',
    },
    tip: {
      en: 'Your back row takes the serves: start your steadiest defenders there, and keep an eye on morale after an ace.',
      fr: 'C’est ta ligne arrière qui réceptionne : places-y tes défenseuses les plus sûres, et surveille le moral après un ace.',
    },
  },
  {
    id: 'lyon',
    name: { en: 'La Muraille', fr: 'La Muraille' },
    city: 'Lyon',
    short: 'LYON',
    color: 0x2b2d42,
    trim: 0xedf2f4,
    attack: 6.8,
    defense: 6.5,
    serve: 6.2,
    block: 9.0,
    quirk: 'wall',
    quirkName: { en: 'The Wall', fr: 'Le mur' },
    quirkEffect: {
      en: 'Each time they stuff one of your attacks, your tension jumps.',
      fr: 'Chaque fois qu’elles contrent une de tes attaques, ta tension grimpe.',
    },
    strengths: [
      { en: 'The tallest block in the league.', fr: 'Le contre le plus haut du championnat.' },
      { en: 'Getting blocked again and again wears on nerves.', fr: 'Se faire contrer encore et encore use les nerfs.' },
    ],
    weakness: {
      en: 'Slow behind the block: what gets past it tends to land.',
      fr: 'Lentes derrière le contre : ce qui passe a de bonnes chances de tomber.',
    },
    tip: {
      en: 'Clean sets beat a big block. A real setter on court and a calm team matter more than raw power here.',
      fr: 'Une passe propre bat un gros contre. Une vraie passeuse sur le terrain et une équipe sereine comptent plus que la puissance.',
    },
  },
  {
    id: 'marseille',
    name: { en: 'Le Mistral', fr: 'Le Mistral' },
    city: 'Marseille',
    short: 'MARSEILLE',
    color: 0x0b6e8f,
    trim: 0xfff3b0,
    attack: 8.4,
    defense: 6.2,
    serve: 6.8,
    block: 6.6,
    quirk: 'intimidation',
    quirkName: { en: 'Loud house', fr: 'Ambiance électrique' },
    quirkEffect: {
      en: 'They celebrate everything, loudly. Your tension builds 30% faster.',
      fr: 'Elles fêtent tout, très fort. Ta tension monte 30 % plus vite.',
    },
    strengths: [
      { en: 'Heavy hitters on every rotation.', fr: 'De grosses attaquantes sur toutes les rotations.' },
      { en: 'They get in your head: stares, shouts, and a noisy bench.', fr: 'Elles entrent dans les têtes : regards, cris, et un banc bruyant.' },
    ],
    weakness: {
      en: 'They defend in a hurry. Keep the ball in play and they give points away.',
      fr: 'Elles défendent dans la précipitation. Garde le ballon en jeu et elles donnent des points.',
    },
    tip: {
      en: 'This one is won in the head. Pick players who keep the group calm, and save a timeout for when it boils.',
      fr: 'Ce match se gagne dans la tête. Choisis des joueuses qui apaisent le groupe, et garde un temps mort pour quand ça chauffe.',
    },
  },
  {
    id: 'paris',
    name: { en: 'Les Étoiles', fr: 'Les Étoiles' },
    city: 'Paris',
    short: 'PARIS',
    color: 0x0f1c5a,
    trim: 0xffd23f,
    attack: 7.6,
    defense: 7.3,
    serve: 7.0,
    block: 7.2,
    quirk: 'champions',
    quirkName: { en: 'Title holders', fr: 'Tenantes du titre' },
    quirkEffect: {
      en: 'Momentum is hard to take from them: you gain 30% less. They get nervous if you reach 12.',
      fr: 'Difficile de leur prendre l’élan : tu en gagnes 30 % de moins. Elles se crispent si tu atteins 12.',
    },
    strengths: [
      { en: 'No weak rotation: serve, block, attack, defense.', fr: 'Aucune rotation faible : service, contre, attaque, défense.' },
      { en: 'Unbeaten this season. They expect to win.', fr: 'Invaincues cette saison. Elles s’attendent à gagner.' },
    ],
    weakness: {
      en: 'Nobody has pushed them to a tight finish. Stay close and the pressure changes sides.',
      fr: 'Personne ne les a poussées dans une fin de set serrée. Reste au contact et la pression change de camp.',
    },
    tip: {
      en: 'The final. Bring your freshest legs and your best team spirit: you will need everything you built this season.',
      fr: 'La finale. Aligne tes jambes les plus fraîches et ton meilleur esprit d’équipe : il faudra tout ce que tu as construit cette saison.',
    },
  },
];
