import type { L } from '../i18n';
import type { RoleId, TraitId } from './players';

/**
 * High-stakes timeouts: branching dialogue trees.
 *
 * A scenario opens with a few `intro` lines, then offers three `choices`, one per leadership style.
 * Each choice has a `reply` (what happens), `effects` on the team, a `rating`, and its own `next` choices.
 * The trees here are two turns deep, but `next` can nest further: the timeout scene follows it as far as it goes.
 *
 * In any text, {a} and {b} are replaced with the names of the players cast in the scene.
 */

export type StyleId = 'empathy' | 'assertive' | 'debate';

/** How well a choice fitted the moment. 'great' counts as an effective use of its style. */
export type Rating = 'great' | 'ok' | 'poor';

export type CastKey = 'a' | 'b';

/** What ended the rally just before the timeout, from the home team's point of view. */
export type CrisisTag = 'serviceError' | 'attackError' | 'stuffed' | 'aced' | 'oppKill';

export interface Effects {
  /** Team tension, 0 to 100. Negative is good. */
  tension?: number;
  /** Team spirit, 0 to 100. Lasts all season. */
  spirit?: number;
  /** Momentum, -100 to 100. */
  momentum?: number;
  /** Morale of everyone on court. */
  team?: number;
  /** Morale of the players cast as {a} and {b}. */
  a?: number;
  b?: number;
}

export interface Line {
  who: CastKey | 'narrator';
  text: L;
}

export interface Choice {
  style: StyleId;
  rating: Rating;
  /** What the coach says. */
  label: L;
  reply: Line[];
  effects: Effects;
  next?: Choice[];
}

export interface CastRule {
  key: CastKey;
  /** Where to look for her. */
  from: 'court' | 'bench';
  /** Take a specific player if she fits: the one whose error triggered the timeout, the captain, or the lowest morale. */
  pick?: 'lastError' | 'captain' | 'lowMorale';
  /** Otherwise the first of these that is available… */
  role?: RoleId;
  traits?: TraitId[];
  /** Only someone with that role or one of those traits will do: if nobody fits, the scene is not played. */
  strict?: boolean;
}

export interface Scenario {
  id: string;
  title: L;
  /** The scenario is more likely after a rally that ended this way. */
  tags: CrisisTag[];
  /** Resolved in order; a player is never cast twice. */
  cast: CastRule[];
  intro: Line[];
  choices: Choice[];
}

export const STYLES: Record<StyleId, { name: L; short: L; color: number; blurb: L }> = {
  empathy: {
    name: { en: 'Empathetic Listening', fr: 'Écoute empathique' },
    short: { en: 'Listen', fr: 'Écouter' },
    color: 0xff9ecb,
    blurb: {
      en: 'Name what someone feels and let her say it.',
      fr: 'Nommer ce que l’autre ressent et la laisser le dire.',
    },
  },
  assertive: {
    name: { en: 'Direct / Assertive', fr: 'Direct / Affirmé' },
    short: { en: 'Decide', fr: 'Trancher' },
    color: 0xff6b5e,
    blurb: {
      en: 'Say clearly what happens now, about the play and never the person.',
      fr: 'Dire clairement ce qu’on fait maintenant, sur le jeu et jamais sur la personne.',
    },
  },
  debate: {
    name: { en: 'Structured Team Debate', fr: 'Débat d’équipe structuré' },
    short: { en: 'Debate', fr: 'Débattre' },
    color: 0xa58bff,
    blurb: {
      en: 'Give each voice a turn and a time limit, then conclude.',
      fr: 'Donner à chacune un tour de parole et un temps limité, puis conclure.',
    },
  },
};

const tell = (en: string, fr: string): Line => ({ who: 'narrator', text: { en, fr } });
const a = (en: string, fr: string): Line => ({ who: 'a', text: { en, fr } });
const b = (en: string, fr: string): Line => ({ who: 'b', text: { en, fr } });

export const SCENARIOS: Scenario[] = [
  // ───────────────────────────────────────────────────────────── 1. The missed block
  {
    id: 'missedBlock',
    title: { en: 'The Missed Block', fr: 'Le contre manqué' },
    tags: ['oppKill', 'stuffed'],
    cast: [
      { key: 'a', from: 'court', traits: ['hotHeaded', 'vocalLeader', 'clutch'] },
      { key: 'b', from: 'court', traits: ['rookie', 'perfectionist', 'quietStrategist', 'freeSpirit'] },
    ],
    intro: [
      tell(
        'Their hitter has just scored down the line for the third time. {a} turns on {b} before the ball has stopped bouncing.',
        'Leur attaquante vient de marquer le long de la ligne pour la troisième fois. {a} se retourne vers {b} avant même que le ballon ait fini de rebondir.',
      ),
      a(
        'That’s your side! You jump late every single time. Do I have to block for two?',
        'C’est ton côté ! Tu sautes en retard à chaque fois. Il faut que je contre pour deux ?',
      ),
      b(
        'I’m on the hitter you told me to watch! You’re the one who keeps leaving the line open!',
        'Je suis sur l’attaquante que tu m’as dit de surveiller ! C’est toi qui laisses la ligne ouverte !',
      ),
    ],
    choices: [
      {
        style: 'assertive',
        rating: 'great',
        label: {
          en: '“Stop. We talk about the play, not about each other. Both of you, eyes on me.”',
          fr: '« Stop. On parle de l’action, pas de la personne. Toutes les deux, regardez-moi. »',
        },
        reply: [
          tell(
            'The huddle goes quiet. {a} crosses her arms but stops talking; {b} breathes out.',
            'Le cercle se tait. {a} croise les bras mais arrête de parler ; {b} souffle.',
          ),
        ],
        effects: { tension: -12, b: 3 },
        next: [
          {
            style: 'debate',
            rating: 'great',
            label: {
              en: '“Ten seconds each: what did you see on that ball? {b} first, then {a}. Then we fix it.”',
              fr: '« Dix secondes chacune : qu’est-ce que tu as vu sur ce ballon ? {b} d’abord, puis {a}. Ensuite on règle ça. »',
            },
            reply: [
              tell(
                '{b} saw the set go outside late; {a} admits she drifted inside. They agree: {a} holds the line, {b} closes on her. A real plan.',
                '{b} a vu la passe partir tard vers l’aile ; {a} reconnaît qu’elle s’est décalée à l’intérieur. Elles se mettent d’accord : {a} tient la ligne, {b} vient fermer. Un vrai plan.',
              ),
            ],
            effects: { tension: -16, spirit: 7, a: 5, b: 8, momentum: 8 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“{a}, I know you hate giving up that point. {b}, that was hard to hear in front of everyone.”',
              fr: '« {a}, je sais que tu détestes lâcher ce point. {b}, c’était dur à entendre devant tout le monde. »',
            },
            reply: [
              tell(
                'Both nod. The anger drops, but nobody has said who takes the line on the next ball.',
                'Elles hochent la tête. La colère retombe, mais personne n’a dit qui prend la ligne sur le prochain ballon.',
              ),
            ],
            effects: { tension: -8, spirit: 3, a: 3, b: 5 },
          },
          {
            style: 'assertive',
            rating: 'ok',
            label: {
              en: '“New rule: {a} takes the line, {b} takes the cross. No discussion.”',
              fr: '« Nouvelle règle : {a} prend la ligne, {b} prend la diagonale. On ne discute pas. »',
            },
            reply: [
              tell(
                'Clear and fast. {b} wanted to say that their hitter changes her shot when she sees the block early; now she keeps it to herself.',
                'Clair et rapide. {b} voulait dire que leur attaquante change son coup quand elle voit le contre trop tôt ; du coup elle le garde pour elle.',
              ),
            ],
            effects: { tension: -6, spirit: -1, b: -3 },
          },
        ],
      },
      {
        style: 'empathy',
        rating: 'ok',
        label: {
          en: '“{b}, that was hard to hear. Tell me what happened on that ball, from your side.”',
          fr: '« {b}, c’était dur à entendre. Raconte-moi ce ballon, vu de ta place. »',
        },
        reply: [
          b('I… I thought I was supposed to stay on their number 9.', 'Je… je croyais que je devais rester sur leur numéro 9.'),
          a(
            'And I’m supposed to guess that? Great. So nobody’s going to say it’s her fault.',
            'Et je suis censée le deviner ? Super. Donc personne ne va dire que c’est sa faute.',
          ),
        ],
        effects: { tension: -2, b: 5, a: -4 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“{a}, you’ll get your turn and I want to hear it. But you’ll say it about the block, not about {b}.”',
              fr: '« {a}, tu auras ton tour et je veux t’entendre. Mais tu parleras du contre, pas de {b}. »',
            },
            reply: [
              tell(
                '{a} takes a second, then: “Fine. The line is open when we both step inside.” {b} looks up: that, she can work with.',
                '{a} prend une seconde, puis : « D’accord. La ligne est ouverte quand on rentre toutes les deux à l’intérieur. » {b} relève la tête : ça, elle peut en faire quelque chose.',
              ),
            ],
            effects: { tension: -14, spirit: 5, a: 6, b: 5 },
          },
          {
            style: 'empathy',
            rating: 'poor',
            label: {
              en: '“{a}, I can see you’re upset too. Do you want to talk about how you feel?”',
              fr: '« {a}, je vois que toi aussi tu es touchée. Tu veux me dire ce que tu ressens ? »',
            },
            reply: [
              tell(
                '{a} rolls her eyes. “I feel like we’re losing.” The referee is already whistling: thirty seconds gone, nothing decided.',
                '{a} lève les yeux au ciel. « Je ressens qu’on est en train de perdre. » L’arbitre siffle déjà : trente secondes passées, rien de décidé.',
              ),
            ],
            effects: { tension: 4, a: -3, spirit: -2 },
          },
          {
            style: 'debate',
            rating: 'ok',
            label: {
              en: '“Let’s hear everyone. Who else saw something on those three points?”',
              fr: '« On écoute tout le monde. Qui d’autre a vu quelque chose sur ces trois points ? »',
            },
            reply: [
              tell(
                'Three voices at once, then the whistle. One good idea came out of it: block the line first. It took the whole timeout to get there.',
                'Trois voix en même temps, puis le coup de sifflet. Une bonne idée en est sortie : contrer la ligne d’abord. Il a fallu tout le temps mort pour y arriver.',
              ),
            ],
            effects: { tension: -6, spirit: 3 },
          },
        ],
      },
      {
        style: 'debate',
        rating: 'poor',
        label: {
          en: '“OK, team meeting. Everybody: what do we think is going wrong at the net?”',
          fr: '« OK, réunion d’équipe. Tout le monde : qu’est-ce qui ne va pas au filet, d’après vous ? »',
        },
        reply: [
          tell(
            'With {a} still fuming, the open question turns into an open trial. Two players look at {b}. She stares at her shoes.',
            'Avec {a} encore furieuse, la question ouverte tourne au procès. Deux joueuses regardent {b}. Elle fixe ses chaussures.',
          ),
        ],
        effects: { tension: 8, b: -6 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“My mistake, wrong question. Nobody is on trial. You two: one thing each you’ll do differently on the next block. Go.”',
              fr: '« Mon erreur, mauvaise question. Personne n’est jugée ici. Vous deux : une chose que chacune change au prochain contre. Allez. »',
            },
            reply: [
              tell(
                'Owning the bad start changes the air. {a}: “I hold the line.” {b}, quietly: “I call the hitter out loud.” It’s short, and it’s enough.',
                'Reconnaître le mauvais départ change l’ambiance. {a} : « Je tiens la ligne. » {b}, tout bas : « J’annonce l’attaquante à voix haute. » C’est court, et ça suffit.',
              ),
            ],
            effects: { tension: -14, spirit: 5, b: 8, a: 3 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“{b}, look at me. One point doesn’t say who you are. We need you at that net.”',
              fr: '« {b}, regarde-moi. Un point ne dit pas qui tu es. On a besoin de toi à ce filet. »',
            },
            reply: [
              tell(
                '{b} nods and wipes her eyes with her wrist. She’s back with you. The block itself is still unsolved.',
                '{b} hoche la tête et s’essuie les yeux du poignet. Elle est de nouveau avec vous. Le contre, lui, n’est toujours pas réglé.',
              ),
            ],
            effects: { tension: -8, b: 9, spirit: 2 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“Let’s vote: who thinks the problem is the line, who thinks it’s the timing?”',
              fr: '« On vote : qui pense que le problème c’est la ligne, qui pense que c’est le timing ? »',
            },
            reply: [
              tell(
                'Hands go up. {a} wins the vote; {b} loses it in front of everyone. A majority is not an agreement.',
                'Les mains se lèvent. {a} gagne le vote ; {b} le perd devant tout le monde. Une majorité, ce n’est pas un accord.',
              ),
            ],
            effects: { tension: 5, b: -6, spirit: -4 },
          },
        ],
      },
    ],
  },

  // ───────────────────────────────────────────────────────────── 2. The serve that won't go over
  {
    id: 'lostServe',
    title: { en: 'The Serve That Won’t Go Over', fr: 'Le service qui ne passe plus' },
    tags: ['serviceError', 'aced'],
    cast: [
      { key: 'a', from: 'court', pick: 'lastError', traits: ['perfectionist', 'rookie', 'quietStrategist'] },
      { key: 'b', from: 'court', traits: ['vocalLeader', 'hotHeaded', 'clutch'] },
    ],
    intro: [
      tell(
        'Another ball that should have been easy, and another point gone. {a} walks back with her eyes on the floor.',
        'Encore un ballon qui aurait dû être facile, et encore un point de perdu. {a} revient les yeux rivés au sol.',
      ),
      a(
        'Take me off the serve. Or take me off, full stop. I’m ruining everything.',
        'Enlève-moi du service. Ou sors-moi tout court. Je gâche tout.',
      ),
      b('Come on, just put it IN! It’s not complicated!', 'Allez, mets-la juste DEDANS ! C’est pas compliqué !'),
    ],
    choices: [
      {
        style: 'empathy',
        rating: 'great',
        label: {
          en: '“{a}, hey. A few balls, that’s all it is. What goes through your head when you toss the ball?”',
          fr: '« {a}, hé. Quelques ballons, c’est tout. Il se passe quoi dans ta tête quand tu lances la balle ? »',
        },
        reply: [
          a(
            'That everyone’s watching. That if I miss again, it’s my fault we lose.',
            'Que tout le monde regarde. Que si je rate encore, c’est ma faute si on perd.',
          ),
          tell('She has said it. Her shoulders drop a centimetre.', 'C’est dit. Ses épaules descendent d’un centimètre.'),
        ],
        effects: { tension: -8, a: 6 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“Then here’s your only job: bounce twice, breathe out, aim for the middle. The score is my problem, not yours.”',
              fr: '« Alors voilà ton seul travail : deux rebonds, tu souffles, tu vises le milieu. Le score, c’est mon problème, pas le tien. »',
            },
            reply: [
              tell(
                'A routine instead of a fear. {a} repeats it under her breath: “Twice, breathe, middle.” {b} taps her shoulder: “We’ve got the next ball anyway.”',
                'Une routine à la place d’une peur. {a} répète tout bas : « Deux, souffle, milieu. » {b} lui tape l’épaule : « De toute façon on est là sur le ballon d’après. »',
              ),
            ],
            effects: { tension: -14, a: 10, spirit: 5, momentum: 6 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“Everybody misses serves. Even the pros. Don’t worry about it, really.”',
              fr: '« Tout le monde rate des services. Même les pros. Ne t’en fais pas, vraiment. »',
            },
            reply: [
              tell(
                'It’s kind and it’s true. But “don’t worry” doesn’t tell her what to do with her hands at the service line.',
                'C’est gentil et c’est vrai. Mais « ne t’en fais pas » ne lui dit pas quoi faire de ses mains derrière la ligne.',
              ),
            ],
            effects: { tension: -5, a: 4, spirit: 1 },
          },
          {
            style: 'debate',
            rating: 'ok',
            label: {
              en: '“Team: what does each of you do when your serve goes wrong? Quick, one tip each.”',
              fr: '« L’équipe : vous faites quoi, chacune, quand votre service déraille ? Vite, une astuce par personne. »',
            },
            reply: [
              tell(
                '{b}: “I look at the far line.” Someone else: “I sing in my head.” {a} smiles for the first time. Five tips is a lot to remember, though.',
                '{b} : « Je regarde la ligne du fond. » Une autre : « Je chante dans ma tête. » {a} sourit pour la première fois. Cinq astuces, ça fait quand même beaucoup à retenir.',
              ),
            ],
            effects: { tension: -9, a: 5, spirit: 4 },
          },
        ],
      },
      {
        style: 'assertive',
        rating: 'ok',
        label: {
          en: '“Nobody comes off. {a}, you serve safe: just get it over. {b}, that’s enough.”',
          fr: '« Personne ne sort. {a}, tu sers en sécurité : fais-la juste passer. {b}, ça suffit. »',
        },
        reply: [
          a('…OK.', '… D’accord.'),
          tell(
            'The order is clear. But “just get it over” is exactly what {b} said, and {a}’s hands are still shaking.',
            'La consigne est claire. Mais « fais-la juste passer », c’est exactement ce qu’a dit {b}, et les mains de {a} tremblent toujours.',
          ),
        ],
        effects: { tension: -2, a: -4, b: -2 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“{a}, I said that too fast. I’m not worried about the serve, I’m checking on you. What do you need right now?”',
              fr: '« {a}, j’ai dit ça trop vite. Ce n’est pas le service qui m’inquiète, c’est toi. De quoi tu as besoin, là, tout de suite ? »',
            },
            reply: [
              tell(
                '“…Not to be stared at.” So the team turns to face the court, {b} included. {a} breathes. It’s a small thing, and it’s everything.',
                '« … Qu’on arrête de me fixer. » Alors l’équipe se tourne vers le terrain, {b} comprise. {a} respire. C’est tout petit, et ça change tout.',
              ),
            ],
            effects: { tension: -13, a: 10, spirit: 5 },
          },
          {
            style: 'assertive',
            rating: 'poor',
            label: {
              en: '“And I want to see some energy! Heads up, everyone. This isn’t a funeral!”',
              fr: '« Et je veux voir de l’énergie ! La tête haute, tout le monde. On n’est pas à un enterrement ! »',
            },
            reply: [
              tell(
                'Heads come up because they were told to. {a} lifts hers last, jaw tight, feeling like the funeral is hers.',
                'Les têtes se relèvent parce qu’on le leur a demandé. {a} relève la sienne en dernier, mâchoire serrée, avec l’impression que l’enterrement, c’est le sien.',
              ),
            ],
            effects: { tension: 5, a: -6, team: -2 },
          },
          {
            style: 'debate',
            rating: 'great',
            label: {
              en: '“{b}, you’ve had bad serving nights. Twenty seconds: tell {a} how you got out of yours.”',
              fr: '« {b}, toi aussi tu as connu des soirs sans service. Vingt secondes : raconte à {a} comment tu t’en es sortie. »',
            },
            reply: [
              tell(
                '{b} hesitates, then: “I missed six in one set last year. I picked a spot on the wall behind the court and served at that.” Coming from {b}, it counts.',
                '{b} hésite, puis : « L’an dernier j’en ai raté six dans un set. J’ai choisi un point sur le mur derrière le terrain et j’ai servi dessus. » Venant de {b}, ça compte.',
              ),
            ],
            effects: { tension: -11, a: 7, b: 4, spirit: 5 },
          },
        ],
      },
      {
        style: 'debate',
        rating: 'poor',
        label: {
          en: '“Let’s settle it together: who thinks {a} should keep serving, who thinks we change the order?”',
          fr: '« On tranche ensemble : qui pense que {a} doit continuer à servir, qui pense qu’on change l’ordre ? »',
        },
        reply: [
          tell(
            'A vote on one player, in front of that player. Nobody dares raise a hand. {a} has gone white.',
            'Un vote sur une joueuse, devant cette joueuse. Personne n’ose lever la main. {a} est devenue toute pâle.',
          ),
        ],
        effects: { tension: 6, a: -8 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“Forget that question, it wasn’t fair to you. {a}, I trust your serve. What would make the next one easier?”',
              fr: '« Oublie cette question, elle n’était pas juste pour toi. {a}, j’ai confiance en ton service. Qu’est-ce qui rendrait le prochain plus facile ? »',
            },
            reply: [
              tell(
                '“…If someone talks to me before I go. So I’m not alone back there.” {b} raises a hand: “I’ll do it.” The huddle closes around her.',
                '« … Que quelqu’un me parle avant que j’y aille. Pour ne pas être seule là-bas. » {b} lève la main : « Je m’en occupe. » Le cercle se referme autour d’elle.',
              ),
            ],
            effects: { tension: -14, a: 11, spirit: 5 },
          },
          {
            style: 'assertive',
            rating: 'ok',
            label: {
              en: '“No vote. {a} serves: that’s my decision, and I’m the one responsible if it misses.”',
              fr: '« Pas de vote. {a} sert : c’est ma décision, et c’est moi la responsable si ça rate. »',
            },
            reply: [
              tell(
                'Taking the weight off her back helps more than any tip. She still doesn’t know how she’ll get the ball over, but she’s no longer on trial.',
                'Lui enlever ce poids des épaules aide plus que n’importe quel conseil. Elle ne sait toujours pas comment faire passer le ballon, mais elle n’est plus jugée.',
              ),
            ],
            effects: { tension: -8, a: 6, spirit: 1 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“Fine, no vote. But let’s each say honestly what we think of the serving tonight.”',
              fr: '« Bon, pas de vote. Mais chacune dit franchement ce qu’elle pense du service ce soir. »',
            },
            reply: [
              tell(
                '“Honestly” turns out to mean “out loud what {b} already said”. {a} hears the word “nerves” four times in twenty seconds.',
                '« Franchement » veut surtout dire « tout haut ce que {b} a déjà dit ». {a} entend le mot « nerfs » quatre fois en vingt secondes.',
              ),
            ],
            effects: { tension: 5, a: -5, spirit: -3 },
          },
        ],
      },
    ],
  },

  // ───────────────────────────────────────────────────────────── 3. Who calls the play?
  {
    id: 'whoDecides',
    title: { en: 'Who Calls the Play?', fr: 'Qui annonce le jeu ?' },
    tags: ['stuffed', 'attackError'],
    cast: [
      { key: 'b', from: 'court', role: 'setter', traits: ['quietStrategist', 'perfectionist', 'teamGlue'] },
      { key: 'a', from: 'court', traits: ['hotHeaded', 'vocalLeader', 'clutch'] },
    ],
    intro: [
      tell(
        'Three attacks into the block in five points. In the huddle, {a} goes straight for {b}.',
        'Trois attaques dans le contre en cinq points. Dans le cercle, {a} s’en prend directement à {b}.',
      ),
      a(
        'Give me the ball higher and outside, I’ll get through. Stop trying clever stuff!',
        'Donne-moi le ballon plus haut à l’aile, je passerai. Arrête avec tes trucs compliqués !',
      ),
      b(
        'They’ve got two blockers waiting for you every time. If we don’t change something, we’re just feeding them.',
        'Elles ont deux contreuses qui t’attendent à chaque fois. Si on ne change rien, on les nourrit.',
      ),
      tell('Both of them turn to you.', 'Toutes les deux se tournent vers toi.'),
    ],
    choices: [
      {
        style: 'debate',
        rating: 'great',
        label: {
          en: '“You’re both seeing something real. {b}, twenty seconds: your plan. Then {a}: yours. No interrupting.”',
          fr: '« Vous voyez toutes les deux quelque chose de vrai. {b}, vingt secondes : ton plan. Puis {a} : le tien. On ne se coupe pas. »',
        },
        reply: [
          b(
            'Quick ball through the middle, twice. Their block has to respect it.',
            'Une balle rapide au centre, deux fois. Leur contre sera obligé de la respecter.',
          ),
          a(
            '…And then the outside opens up for me. OK. I hadn’t seen it like that.',
            '… Et après, l’aile s’ouvre pour moi. OK. Je ne l’avais pas vu comme ça.',
          ),
        ],
        effects: { tension: -10, a: 3, b: 6, spirit: 3 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“Good. Here’s the call: middle first, twice, then {a} gets the outside ball. {b} runs it. Go.”',
              fr: '« Bien. Voilà la consigne : le centre d’abord, deux fois, puis {a} a son ballon à l’aile. {b} dirige. On y va. »',
            },
            reply: [
              tell(
                'A debate needs an ending, and you gave it one. {b} has a plan, {a} has a promise, and the team has one voice.',
                'Un débat a besoin d’une conclusion, et tu la lui as donnée. {b} a un plan, {a} a une promesse, et l’équipe n’a qu’une seule voix.',
              ),
            ],
            effects: { tension: -15, spirit: 7, a: 6, b: 6, momentum: 8 },
          },
          {
            style: 'debate',
            rating: 'ok',
            label: {
              en: '“Anyone else? Let’s hear every idea before we choose.”',
              fr: '« Quelqu’un d’autre ? On écoute toutes les idées avant de choisir. »',
            },
            reply: [
              tell(
                'Two more ideas arrive, both decent. The whistle arrives too. The team walks back with four plans, which is the same as none.',
                'Deux autres idées arrivent, plutôt bonnes. Le coup de sifflet aussi. L’équipe repart avec quatre plans, autant dire aucun.',
              ),
            ],
            effects: { tension: -3, spirit: 1, momentum: -4 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“I’m glad you said it to each other’s faces. How does everyone feel about that plan?”',
              fr: '« Je suis contente que vous vous le soyez dit en face. Tout le monde se sent comment avec ce plan ? »',
            },
            reply: [
              tell(
                'Nods all round, and a real smile from {b}. Good feeling, fuzzy plan: who sets what on the first ball?',
                'Tout le monde acquiesce, et {b} a un vrai sourire. Bonne ambiance, plan flou : qui passe quoi sur le premier ballon ?',
              ),
            ],
            effects: { tension: -8, spirit: 4, b: 3 },
          },
        ],
      },
      {
        style: 'assertive',
        rating: 'ok',
        label: {
          en: '“{b} runs the offence. That’s her job. {a}, you hit what you’re given.”',
          fr: '« C’est {b} qui dirige l’attaque. C’est son rôle. {a}, tu frappes ce qu’on te donne. »',
        },
        reply: [
          a('Great. So I just shut up, then.', 'Super. Donc je me tais, quoi.'),
          tell('The roles are clear. So is the set of {a}’s jaw.', 'Les rôles sont clairs. La mâchoire serrée de {a} aussi.'),
        ],
        effects: { tension: -1, a: -6, b: 4 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“{a}, I’m not asking you to shut up. You want the ball because you want to win. Tell {b} what you see from out there.”',
              fr: '« {a}, je ne te demande pas de te taire. Tu veux le ballon parce que tu veux gagner. Dis à {b} ce que tu vois depuis ton poste. »',
            },
            reply: [
              tell(
                '“Their number 4 jumps early. If the set is fast, I’m past her.” {b} blinks: “I can do fast.” Hitter and setter are finally talking about the same ball.',
                '« Leur numéro 4 saute trop tôt. Si la passe est rapide, je suis passée. » {b} cligne des yeux : « Rapide, je sais faire. » L’attaquante et la passeuse parlent enfin du même ballon.',
              ),
            ],
            effects: { tension: -14, a: 10, b: 4, spirit: 6 },
          },
          {
            style: 'assertive',
            rating: 'poor',
            label: {
              en: '“And I don’t want to hear another word about it until the end of the set.”',
              fr: '« Et je ne veux plus entendre un mot là-dessus jusqu’à la fin du set. »',
            },
            reply: [
              tell(
                'You don’t. You don’t hear much of anything: the calls at the net get quieter, and a silent team passes worse.',
                'Tu n’entends plus rien, en effet. Plus grand-chose du tout : les annonces au filet s’éteignent, et une équipe muette réceptionne moins bien.',
              ),
            ],
            effects: { tension: 7, a: -5, spirit: -5 },
          },
          {
            style: 'debate',
            rating: 'great',
            label: {
              en: '“{b} decides during rallies. But at every timeout, hitters get ten seconds to tell her what they see. Deal?”',
              fr: '« {b} décide pendant les échanges. Mais à chaque temps mort, les attaquantes ont dix secondes pour lui dire ce qu’elles voient. Ça marche ? »',
            },
            reply: [
              tell(
                'A rule everyone can live with. {a} still wants her ball right now, but she has a place to say so, and {b} knows she will be listened to.',
                'Une règle qui convient à tout le monde. {a} veut toujours son ballon tout de suite, mais elle a un endroit pour le dire, et {b} sait qu’elle sera écoutée.',
              ),
            ],
            effects: { tension: -11, a: 5, b: 3, spirit: 6 },
          },
        ],
      },
      {
        style: 'empathy',
        rating: 'ok',
        label: {
          en: '“{a}, getting blocked three times is horrible. I get why you want to hit your way out of it.”',
          fr: '« {a}, se faire contrer trois fois, c’est horrible. Je comprends que tu veuilles t’en sortir en frappant. »',
        },
        reply: [
          a('Thank you! Finally someone gets it.', 'Merci ! Enfin quelqu’un qui comprend.'),
          tell(
            '{b} looks away. She was right about the two blockers, and nobody has said so.',
            '{b} détourne le regard. Elle avait raison pour les deux contreuses, et personne ne l’a dit.',
          ),
        ],
        effects: { tension: -4, a: 6, b: -5 },
        next: [
          {
            style: 'debate',
            rating: 'great',
            label: {
              en: '“And {b} has seen something we need. {b}: your read, twenty seconds. {a}, you answer after, not during.”',
              fr: '« Et {b} a vu quelque chose dont on a besoin. {b} : ta lecture, vingt secondes. {a}, tu réponds après, pas pendant. »',
            },
            reply: [
              tell(
                'Now both have been heard. {b} lays out the quick middle ball; {a}, calmer, adds: “Then fake it to me first.” It’s better than either plan alone.',
                'Maintenant les deux ont été entendues. {b} explique la balle rapide au centre ; {a}, plus calme, ajoute : « Alors fais d’abord semblant de me la donner. » C’est mieux que chacun des deux plans.',
              ),
            ],
            effects: { tension: -13, spirit: 7, a: 3, b: 9, momentum: 6 },
          },
          {
            style: 'empathy',
            rating: 'poor',
            label: {
              en: '“{b}, give her the high ball for a few points. She needs to feel good again.”',
              fr: '« {b}, donne-lui le ballon haut pendant quelques points. Elle a besoin de retrouver des sensations. »',
            },
            reply: [
              tell(
                '{b} does as she’s told. The block does as it has done all night. {a} doesn’t feel better, and {b} has stopped offering ideas.',
                '{b} fait ce qu’on lui dit. Le contre fait ce qu’il fait depuis le début. {a} ne se sent pas mieux, et {b} a arrêté de proposer des idées.',
              ),
            ],
            effects: { tension: 5, b: -7, spirit: -4, momentum: -6 },
          },
          {
            style: 'assertive',
            rating: 'ok',
            label: {
              en: '“But a feeling isn’t a plan. We go through the middle for two balls. Then we see.”',
              fr: '« Mais une envie, ce n’est pas un plan. On passe par le centre pendant deux ballons. Ensuite on voit. »',
            },
            reply: [
              tell(
                'Fair, and firm. {b} gets her play without having had to argue for it, and without the credit for it either.',
                'Juste, et ferme. {b} obtient son schéma sans avoir eu à le défendre, et sans qu’on lui en attribue l’idée non plus.',
              ),
            ],
            effects: { tension: -6, b: 2, a: -2, spirit: 1 },
          },
        ],
      },
    ],
  },

  // ───────────────────────────────────────────────────────────── 4. The joke too far
  {
    id: 'jokeTooFar',
    title: { en: 'One Joke Too Many', fr: 'La blague de trop' },
    tags: ['aced', 'oppKill'],
    cast: [
      { key: 'a', from: 'court', traits: ['freeSpirit', 'teamGlue', 'rookie'] },
      { key: 'b', from: 'court', traits: ['clutch', 'perfectionist', 'hotHeaded', 'vocalLeader'] },
    ],
    intro: [
      tell(
        'The ball lands between two players who each thought the other had it. {a} bursts out laughing.',
        'Le ballon tombe entre deux joueuses qui pensaient chacune que l’autre l’avait. {a} éclate de rire.',
      ),
      a('Did you see us? Two statues! We should sell tickets.', 'Vous nous avez vues ? Deux statues ! On devrait vendre des billets.'),
      b(
        'You think that’s funny? We’re losing and you’re doing stand-up. Some of us actually care!',
        'Tu trouves ça drôle ? On perd et toi tu fais ton sketch. Il y en a qui prennent ça au sérieux !',
      ),
      a('I care! I just don’t think crying about it helps.', 'Je prends ça au sérieux ! Je pense juste que pleurer ne sert à rien.'),
    ],
    choices: [
      {
        style: 'empathy',
        rating: 'great',
        label: {
          en: '“You both care; you show it in opposite ways. {b}, this matters to you. {a}, laughing keeps you loose. Right?”',
          fr: '« Vous y tenez toutes les deux ; vous le montrez à l’opposé. {b}, ça compte pour toi. {a}, rire te garde détendue. C’est ça ? »',
        },
        reply: [
          b('…Yeah. I just can’t laugh when we’re behind.', '… Ouais. Je n’arrive pas à rire quand on est menées.'),
          a('And I can’t play if I’m stiff as a board.', 'Et moi je ne peux pas jouer si je suis raide comme un piquet.'),
          tell(
            'Said out loud, it sounds less like a fight and more like two ways of coping.',
            'Dit à voix haute, ça ressemble moins à une dispute et plus à deux façons de tenir le coup.',
          ),
        ],
        effects: { tension: -11, a: 4, b: 4, spirit: 3 },
        next: [
          {
            style: 'debate',
            rating: 'great',
            label: {
              en: '“So let’s agree as a team: when is a joke welcome, and when do we need quiet? Ten seconds each.”',
              fr: '« Alors on se met d’accord en équipe : quand est-ce qu’une blague fait du bien, et quand est-ce qu’on a besoin de calme ? Dix secondes chacune. »',
            },
            reply: [
              tell(
                'The team lands on its own rule: jokes once the point is over, never about someone’s mistake, and “not now” is always allowed. {a} and {b} shake on it.',
                'L’équipe trouve sa propre règle : les blagues une fois le point fini, jamais sur l’erreur de quelqu’un, et « pas maintenant » est toujours permis. {a} et {b} se serrent la main.',
              ),
            ],
            effects: { tension: -15, spirit: 8, a: 5, b: 5 },
          },
          {
            style: 'assertive',
            rating: 'ok',
            label: {
              en: '“Good. Then here’s how it works: {a}, save it for after the set. {b}, let it go.”',
              fr: '« Bien. Alors voilà comment on fait : {a}, tu gardes ça pour après le set. {b}, tu laisses couler. »',
            },
            reply: [
              tell(
                'Clear enough. {a} zips her mouth shut with a big gesture, which is almost a joke. {b} almost smiles.',
                'C’est clair. {a} ferme sa bouche d’un grand geste de fermeture éclair, ce qui est presque une blague. {b} sourit presque.',
              ),
            ],
            effects: { tension: -7, spirit: 2, a: -2 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“I love that you’re so different. That’s what makes a team.”',
              fr: '« J’adore que vous soyez si différentes. C’est ça, une équipe. »',
            },
            reply: [
              tell(
                'True, and nicely put. Nobody disagrees. Nobody knows either what to do the next time a ball drops between two players.',
                'C’est vrai, et c’est joliment dit. Personne ne dit le contraire. Personne ne sait non plus quoi faire la prochaine fois qu’un ballon tombe entre deux joueuses.',
              ),
            ],
            effects: { tension: -5, spirit: 2 },
          },
        ],
      },
      {
        style: 'assertive',
        rating: 'ok',
        label: {
          en: '“{a}, wrong moment. {b}, she’s not your enemy. Both of you: the next ball.”',
          fr: '« {a}, mauvais moment. {b}, ce n’est pas ton ennemie. Toutes les deux : le prochain ballon. »',
        },
        reply: [
          a('Sorry. Zipping it.', 'Pardon. Je me tais.'),
          tell(
            'It stops the argument. {a} goes quiet, really quiet, and half the team’s good mood goes with her.',
            'La dispute s’arrête. {a} se tait, vraiment, et la moitié de la bonne humeur de l’équipe se tait avec elle.',
          ),
        ],
        effects: { tension: -5, a: -5, team: -1 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“{a}, I cut you off, and we need your lightness. {b}, what would help you hear it without feeling mocked?”',
              fr: '« {a}, je t’ai coupée, et on a besoin de ta légèreté. {b}, qu’est-ce qui t’aiderait à l’entendre sans te sentir moquée ? »',
            },
            reply: [
              tell(
                '“If she doesn’t joke about a point we’ve just lost.” {a} nods: “Deal. I joke about me, not about us.” You get the calm and you keep the smile.',
                '« Qu’elle ne blague pas sur un point qu’on vient de perdre. » {a} hoche la tête : « Ça marche. Je blague sur moi, pas sur nous. » Tu as le calme et tu gardes le sourire.',
              ),
            ],
            effects: { tension: -13, a: 9, b: 5, spirit: 6 },
          },
          {
            style: 'assertive',
            rating: 'poor',
            label: {
              en: '“And that goes for everyone: we’re here to win, not to have fun.”',
              fr: '« Et ça vaut pour tout le monde : on est là pour gagner, pas pour s’amuser. »',
            },
            reply: [
              tell(
                'Players who aren’t allowed to enjoy it play exactly as you’d expect: stiff, silent, afraid of the ball.',
                'Des joueuses qui n’ont plus le droit de prendre du plaisir jouent exactement comme on l’imagine : raides, muettes, avec la peur du ballon.',
              ),
            ],
            effects: { tension: 8, team: -4, spirit: -5 },
          },
          {
            style: 'debate',
            rating: 'ok',
            label: {
              en: '“Quick one for everybody: who calls ‘mine’ on a ball in the middle? Decide it now.”',
              fr: '« Question rapide pour tout le monde : qui annonce “j’ai” sur un ballon au milieu ? Décidez-le maintenant. »',
            },
            reply: [
              tell(
                'Back row takes it, and she shouts it. The ball on the floor is fixed. The other problem, between {a} and {b}, is only parked.',
                'C’est l’arrière qui prend, et elle le crie. Le ballon par terre, c’est réglé. L’autre problème, entre {a} et {b}, est juste mis de côté.',
              ),
            ],
            effects: { tension: -7, spirit: 3, momentum: 5 },
          },
        ],
      },
      {
        style: 'debate',
        rating: 'poor',
        label: {
          en: '“Let’s ask the group. Who thinks we joke too much? Who thinks we’re too serious?”',
          fr: '« On demande au groupe. Qui trouve qu’on blague trop ? Qui trouve qu’on est trop sérieuses ? »',
        },
        reply: [
          tell(
            'Hands go up on both sides. The team has just split into two camps, with {a} leading one and {b} the other.',
            'Des mains se lèvent des deux côtés. L’équipe vient de se couper en deux camps, {a} à la tête de l’un et {b} de l’autre.',
          ),
        ],
        effects: { tension: 6, spirit: -3 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“Stop: I’ve just made teams inside the team. {a}, {b}: tell each other one thing you like about how she plays.”',
              fr: '« Stop : je viens de créer des équipes dans l’équipe. {a}, {b} : dites-vous une chose que vous aimez dans le jeu de l’autre. »',
            },
            reply: [
              tell(
                'Awkward silence. Then {b}: “You never give up on a ball.” {a}: “You make me want to be better.” The two camps melt into one slightly embarrassed huddle.',
                'Silence gêné. Puis {b} : « Tu ne lâches jamais un ballon. » {a} : « Tu me donnes envie d’être meilleure. » Les deux camps se fondent en un seul cercle un peu gêné.',
              ),
            ],
            effects: { tension: -15, a: 7, b: 7, spirit: 7 },
          },
          {
            style: 'assertive',
            rating: 'ok',
            label: {
              en: '“Enough. There are no sides here. One team, one ball, one call: ‘mine’. Let’s go.”',
              fr: '« Ça suffit. Il n’y a pas de camps ici. Une équipe, un ballon, une annonce : “j’ai”. On y va. »',
            },
            reply: [
              tell(
                'It ends the split before it sets. Nobody has been heard, but nobody is against anybody any more either.',
                'La fracture s’arrête avant de durcir. Personne n’a été écoutée, mais plus personne n’est contre personne.',
              ),
            ],
            effects: { tension: -8, spirit: 2 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“Each camp picks a spokesperson and we hear both arguments.”',
              fr: '« Chaque camp choisit une porte-parole et on écoute les deux argumentaires. »',
            },
            reply: [
              tell(
                'A fine way to run a class debate. With twenty seconds left in a timeout, it gives you two speeches and a deeper ditch.',
                'Parfait pour un débat en classe. Avec vingt secondes de temps mort, ça donne deux discours et un fossé plus profond.',
              ),
            ],
            effects: { tension: 5, spirit: -4, momentum: -5 },
          },
        ],
      },
    ],
  },

  // ───────────────────────────────────────────────────────────── 5. The referee's call
  {
    id: 'theCall',
    title: { en: 'The Referee’s Call', fr: 'La décision de l’arbitre' },
    tags: ['attackError', 'oppKill'],
    cast: [
      { key: 'b', from: 'court', pick: 'captain', traits: ['teamGlue', 'quietStrategist', 'vocalLeader'] },
      { key: 'a', from: 'court', traits: ['hotHeaded', 'clutch', 'perfectionist', 'freeSpirit'] },
    ],
    intro: [
      tell(
        'The ball catches the line: you saw the mark. The referee signals out. Point to the other side.',
        'Le ballon touche la ligne : tu as vu la trace. L’arbitre annonce dehors. Point pour l’adversaire.',
      ),
      a('It was IN! Are you blind? That was a metre in!', 'Elle était BONNE ! Vous êtes aveugle ? Elle était bonne d’un mètre !'),
      tell(
        'The referee’s hand moves toward her pocket. {b}, who wears the captain’s armband tonight, looks at you: one more word from {a} and it’s a card.',
        'La main de l’arbitre descend vers sa poche. {b}, qui porte le brassard de capitaine ce soir, te regarde : un mot de plus de {a} et c’est le carton.',
      ),
    ],
    choices: [
      {
        style: 'assertive',
        rating: 'great',
        label: {
          en: '“{a}, stop. Now. Come here. Only the captain speaks to the referee: {b}, go and ask, politely.”',
          fr: '« {a}, stop. Maintenant. Viens ici. Seule la capitaine parle à l’arbitre : {b}, va lui demander, poliment. »',
        },
        reply: [
          tell(
            '{a} spins round, furious, but she comes. {b} walks to the chair, hands behind her back, and asks for an explanation. The card stays in the pocket.',
            '{a} se retourne, furieuse, mais elle vient. {b} va jusqu’à la chaise, les mains dans le dos, et demande une explication. Le carton reste dans la poche.',
          ),
        ],
        effects: { tension: -8, b: 4, a: -2 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“{a}, it was in. I saw it too. It’s unfair and you’re allowed to be angry. Now put that anger into the next ball.”',
              fr: '« {a}, elle était bonne. Je l’ai vue aussi. C’est injuste et tu as le droit d’être en colère. Maintenant, mets cette colère dans le prochain ballon. »',
            },
            reply: [
              tell(
                'Being believed is all she needed. {a}, through her teeth: “Next one, I hit it so far inside nobody can call it out.” The team laughs. You have her back.',
                'Être crue, c’est tout ce qu’il lui fallait. {a}, entre ses dents : « Le prochain, je le mets tellement dedans que personne ne pourra l’annoncer dehors. » L’équipe rit. Tu l’as récupérée.',
              ),
            ],
            effects: { tension: -15, a: 10, spirit: 5, momentum: 8 },
          },
          {
            style: 'assertive',
            rating: 'ok',
            label: {
              en: '“And we never shout at a referee. Ever. Is that clear?”',
              fr: '« Et on ne crie jamais sur un arbitre. Jamais. C’est clair ? »',
            },
            reply: [
              tell(
                'It’s clear, and it’s right. It’s also the second telling-off in ten seconds for a player who was, in fact, robbed.',
                'C’est clair, et c’est juste. C’est aussi le deuxième rappel à l’ordre en dix secondes pour une joueuse qui, en réalité, s’est fait voler un point.',
              ),
            ],
            effects: { tension: -5, a: -4, spirit: 1 },
          },
          {
            style: 'debate',
            rating: 'ok',
            label: {
              en: '“Team, quick: how do we want to react when a call goes against us? What’s our rule?”',
              fr: '« L’équipe, vite : on veut réagir comment quand une décision est contre nous ? C’est quoi, notre règle ? »',
            },
            reply: [
              tell(
                '“The captain asks; the rest of us turn our backs and get ready.” A good rule, and they’ll remember it. {a} is still chewing on this particular call.',
                '« La capitaine demande ; les autres tournent le dos et se replacent. » Une bonne règle, dont elles se souviendront. {a} rumine quand même encore cette décision-là.',
              ),
            ],
            effects: { tension: -9, spirit: 5, a: 1 },
          },
        ],
      },
      {
        style: 'empathy',
        rating: 'poor',
        label: {
          en: '“{a}, I know. I saw it in as well. That’s a terrible call.”',
          fr: '« {a}, je sais. Moi aussi je l’ai vue bonne. C’est une très mauvaise décision. »',
        },
        reply: [
          a('You see?! Even the coach says so! HEY, REF—', 'Vous voyez ?! Même la coach le dit ! HÉ, L’ARBITRE…'),
          tell('Yellow card. You agreed with her before you stopped her.', 'Carton jaune. Tu lui as donné raison avant de l’arrêter.'),
        ],
        effects: { tension: 9, a: -3, momentum: -8 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“That one’s on me, not you. But it ends here: {a}, with me. {b} alone talks to the chair. Everyone else, backs to the net.”',
              fr: '« Celle-là, c’est pour moi, pas pour toi. Mais ça s’arrête là : {a}, avec moi. Seule {b} parle à la chaise. Les autres, dos au filet. »',
            },
            reply: [
              tell(
                'You take your share and you draw the line. {a}, shaken by the card, stays close to you. {b} calms things down at the chair. It could have been much worse.',
                'Tu prends ta part et tu poses la limite. {a}, secouée par le carton, reste près de toi. {b} apaise les choses auprès de l’arbitre. Ça aurait pu être bien pire.',
              ),
            ],
            effects: { tension: -14, a: 5, b: 4, spirit: 4 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“{a}, breathe with me. In… out. The card is done. You’re still on court, and we still need you.”',
              fr: '« {a}, respire avec moi. Inspire… souffle. Le carton, c’est fait. Tu es toujours sur le terrain, et on a toujours besoin de toi. »',
            },
            reply: [
              tell(
                'It takes ten precious seconds, and it works: her hands stop shaking. The rest of the team has spent those ten seconds glaring at the referee.',
                'Ça prend dix précieuses secondes, et ça marche : ses mains arrêtent de trembler. Le reste de l’équipe a passé ces dix secondes à fusiller l’arbitre du regard.',
              ),
            ],
            effects: { tension: -7, a: 7 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“Let’s all discuss whether that ball was really in.”',
              fr: '« On discute toutes ensemble pour savoir si ce ballon était vraiment bon. »',
            },
            reply: [
              tell(
                'It was in. Everyone agrees, loudly. The referee hears every word, and the team walks back on court replaying a point it can’t have back.',
                'Il était bon. Tout le monde est d’accord, bruyamment. L’arbitre entend chaque mot, et l’équipe retourne sur le terrain en rejouant un point qu’elle ne récupérera pas.',
              ),
            ],
            effects: { tension: 6, momentum: -6, spirit: -2 },
          },
        ],
      },
      {
        style: 'debate',
        rating: 'ok',
        label: {
          en: '“Everyone here. {b}, you’re the captain: what do you think we should do about that call?”',
          fr: '« Tout le monde ici. {b}, c’est toi la capitaine : d’après toi, on fait quoi de cette décision ? »',
        },
        reply: [
          b(
            'I can go and ask her what she saw. Calmly. But {a} has to stop first.',
            'Je peux aller lui demander ce qu’elle a vu. Calmement. Mais il faut d’abord que {a} arrête.',
          ),
          a('…Fine. But it was in.', '… Bon. Mais elle était bonne.'),
        ],
        effects: { tension: -5, b: 6, a: -1 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“That’s the plan. {b} goes to the chair. {a}, you stay with me. Everyone else: the call is over, the next serve isn’t.”',
              fr: '« C’est le plan. {b} va voir l’arbitre. {a}, tu restes avec moi. Les autres : la décision est derrière nous, le prochain service non. »',
            },
            reply: [
              tell(
                'Your captain handles it like a captain, because you let her. The referee even nods at {b}. {a} is still angry, at the right distance from the chair.',
                'Ta capitaine gère ça en capitaine, parce que tu l’as laissée faire. L’arbitre adresse même un signe de tête à {b}. {a} est toujours en colère, à bonne distance de la chaise.',
              ),
            ],
            effects: { tension: -13, b: 7, spirit: 6, a: 2 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“{a}, how are you feeling? Do you need a second?”',
              fr: '« {a}, tu te sens comment ? Tu as besoin d’une seconde ? »',
            },
            reply: [
              tell(
                '“I need that point back.” Fair. She gets a second instead, and a hand on the shoulder from {b}. It helps a little.',
                '« J’ai besoin qu’on me rende ce point. » Normal. Elle a droit à une seconde à la place, et à la main de {b} sur l’épaule. Ça aide un peu.',
              ),
            ],
            effects: { tension: -6, a: 5, spirit: 2 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“Should we lodge a protest? Who’s for it?”',
              fr: '« Est-ce qu’on dépose une réclamation ? Qui est pour ? »',
            },
            reply: [
              tell(
                'At this level there is nothing to lodge, and now six players are thinking about paperwork instead of the serve coming at them.',
                'À ce niveau il n’y a rien à déposer, et voilà six joueuses qui pensent à des formulaires au lieu du service qui arrive.',
              ),
            ],
            effects: { tension: 4, momentum: -7 },
          },
        ],
      },
    ],
  },

  // ───────────────────────────────────────────────────────────── 6. The bench
  {
    id: 'theBench',
    title: { en: 'On the Bench', fr: 'Sur le banc' },
    tags: ['oppKill', 'attackError', 'aced'],
    cast: [
      { key: 'a', from: 'bench', pick: 'lowMorale' },
      { key: 'b', from: 'court', traits: ['vocalLeader', 'hotHeaded', 'clutch', 'perfectionist'] },
    ],
    intro: [
      tell(
        'The team jogs in for the timeout. On the bench, {a} hasn’t moved: arms crossed, towel over her head.',
        'L’équipe revient en trottinant pour le temps mort. Sur le banc, {a} n’a pas bougé : bras croisés, serviette sur la tête.',
      ),
      b(
        'Thanks for the support, {a}. We can really hear you from out there.',
        'Merci pour le soutien, {a}. On t’entend vraiment bien depuis le terrain.',
      ),
      a(
        'Why would I cheer? I’m not even part of this team tonight. I’m furniture.',
        'Pourquoi j’encouragerais ? Je ne fais même pas partie de l’équipe ce soir. Je fais partie des meubles.',
      ),
    ],
    choices: [
      {
        style: 'empathy',
        rating: 'great',
        label: {
          en: '“{a}, come into the huddle. Sitting out hurts when you want to play. Is that what’s going on?”',
          fr: '« {a}, viens dans le cercle. Rester sur le banc fait mal quand on veut jouer. C’est ça qui se passe ? »',
        },
        reply: [
          a(
            '…I trained all week. And I don’t even know why I’m not starting.',
            '… Je me suis entraînée toute la semaine. Et je ne sais même pas pourquoi je ne suis pas titulaire.',
          ),
          tell(
            'It’s the first thing she has said all set. {b} looks a bit less sure of herself.',
            'C’est la première chose qu’elle dit de tout le set. {b} a l’air un peu moins sûre d’elle.',
          ),
        ],
        effects: { tension: -8, a: 7 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“You’re owed a reason: tonight’s matchup, not your level. And I have a job for you: watch their setter, tell me where she goes under pressure.”',
              fr: '« Je te dois une raison : c’est l’adversaire de ce soir, pas ton niveau. Et j’ai une mission pour toi : observe leur passeuse, dis-moi où elle joue sous pression. »',
            },
            reply: [
              tell(
                'A reason and a role. {a} pulls the towel off and moves to the end of the bench with the best view. Two rallies later she’s shouting: “Short! She goes short!”',
                'Une raison et un rôle. {a} retire sa serviette et s’installe au bout du banc, là où on voit le mieux. Deux échanges plus tard elle crie : « Courte ! Elle joue courte ! »',
              ),
            ],
            effects: { tension: -13, a: 12, spirit: 6, momentum: 6 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“I understand. It’s hard. Your turn will come, I promise.”',
              fr: '« Je comprends. C’est dur. Ton tour viendra, je te le promets. »',
            },
            reply: [
              tell(
                'She nods. It’s kind, and she has heard “your turn will come” before. She sits a little straighter and stays just as silent.',
                'Elle hoche la tête. C’est gentil, et « ton tour viendra », elle l’a déjà entendu. Elle se redresse un peu et reste tout aussi silencieuse.',
              ),
            ],
            effects: { tension: -5, a: 4, spirit: 1 },
          },
          {
            style: 'debate',
            rating: 'great',
            label: {
              en: '“{b}, tell her what the six on court actually need from the bench. {a}, tell them what you need from them.”',
              fr: '« {b}, dis-lui ce que les six sur le terrain attendent vraiment du banc. {a}, dis-leur ce que toi tu attends d’elles. »',
            },
            reply: [
              tell(
                '{b}: “When you shout, it feels like there are seven of us.” {a}: “Then look at the bench when you score. Just once.” A deal is struck across the sideline.',
                '{b} : « Quand tu cries, j’ai l’impression qu’on est sept. » {a} : « Alors regardez le banc quand vous marquez. Juste une fois. » Un accord est passé par-dessus la ligne de touche.',
              ),
            ],
            effects: { tension: -14, a: 9, b: 4, spirit: 8 },
          },
        ],
      },
      {
        style: 'assertive',
        rating: 'ok',
        label: {
          en: '“{a}, on your feet. The bench is part of the team: I want to hear you on every point.”',
          fr: '« {a}, debout. Le banc fait partie de l’équipe : je veux t’entendre sur chaque point. »',
        },
        reply: [
          tell(
            '{a} stands up and claps, twice, looking at nobody. She’s doing what she was told. Exactly what she was told.',
            '{a} se lève et applaudit, deux fois, sans regarder personne. Elle fait ce qu’on lui a dit. Exactement ce qu’on lui a dit.',
          ),
        ],
        effects: { tension: -3, a: -5 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“That came out as an order. Let me ask instead: what’s it like, watching from there tonight?”',
              fr: '« C’est sorti comme un ordre. Je te pose plutôt la question : ça fait quoi, de regarder depuis là ce soir ? »',
            },
            reply: [
              tell(
                '“Like I don’t count.” You tell her why she isn’t starting and what you saw in her at training. She doesn’t smile, but the next “Allez !” from the bench is hers, and it’s real.',
                '« Comme si je ne comptais pas. » Tu lui expliques pourquoi elle n’est pas titulaire et ce que tu as vu d’elle à l’entraînement. Elle ne sourit pas, mais le « Allez ! » suivant vient d’elle, et il est sincère.',
              ),
            ],
            effects: { tension: -12, a: 11, spirit: 5 },
          },
          {
            style: 'assertive',
            rating: 'poor',
            label: {
              en: '“And lose the attitude, or you’ll watch the next match from the stands.”',
              fr: '« Et tu changes d’attitude, ou tu regardes le prochain match depuis les tribunes. »',
            },
            reply: [
              tell(
                'The towel comes off. The arms stay crossed. The other substitute moves one seat away from the storm. You have her obedience and nothing else.',
                'La serviette tombe. Les bras restent croisés. L’autre remplaçante se décale d’un siège, loin de l’orage. Tu as son obéissance et rien d’autre.',
              ),
            ],
            effects: { tension: 7, a: -9, spirit: -5 },
          },
          {
            style: 'debate',
            rating: 'ok',
            label: {
              en: '“Team, ten seconds: what is the bench’s job in this team? Let’s define it together.”',
              fr: '« L’équipe, dix secondes : c’est quoi, le rôle du banc dans cette équipe ? On le définit ensemble. »',
            },
            reply: [
              tell(
                '“Call the ball in or out.” “Scream on blocks.” “Water.” Laughter. {a} hears that the bench has a job; she’d still rather be told why she’s on it.',
                '« Annoncer bonne ou dehors. » « Hurler sur les contres. » « L’eau. » Des rires. {a} entend que le banc a un rôle ; elle aimerait quand même qu’on lui dise pourquoi elle y est.',
              ),
            ],
            effects: { tension: -8, spirit: 5, a: 3 },
          },
        ],
      },
      {
        style: 'debate',
        rating: 'poor',
        label: {
          en: '“Let’s talk about this as a group. Is it OK for the bench to switch off? What does everyone think?”',
          fr: '« On en parle en groupe. C’est acceptable, un banc qui décroche ? Vous en pensez quoi ? »',
        },
        reply: [
          tell(
            'Six players who are on court give their opinion of the one who isn’t. {a} pulls the towel lower.',
            'Six joueuses qui sont sur le terrain donnent leur avis sur celle qui n’y est pas. {a} tire sa serviette plus bas.',
          ),
          b('I mean… I’ve said what I think.', 'Enfin… moi j’ai dit ce que j’en pensais.'),
        ],
        effects: { tension: 6, a: -8, spirit: -2 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“That wasn’t fair: I put you on trial instead of asking you. {a}, I’d like to hear your side. Just you.”',
              fr: '« Ce n’était pas juste : je t’ai mise en accusation au lieu de te poser la question. {a}, j’aimerais entendre ta version. Juste toi. »',
            },
            reply: [
              tell(
                'She talks for fifteen seconds: the week of training, the lineup she found out from the board. You listen to all of it. When she stands up, {b} holds out a fist. She bumps it.',
                'Elle parle quinze secondes : la semaine d’entraînement, la composition découverte sur le tableau. Tu écoutes tout. Quand elle se relève, {b} lui tend le poing. Elle tape dedans.',
              ),
            ],
            effects: { tension: -14, a: 12, b: 2, spirit: 6 },
          },
          {
            style: 'assertive',
            rating: 'ok',
            label: {
              en: '“Stop. {a} isn’t the subject; the next rally is. {a}, I’ll come and talk to you after the set. That’s a promise.”',
              fr: '« Stop. Le sujet, ce n’est pas {a}, c’est le prochain échange. {a}, je viens te parler après le set. C’est promis. »',
            },
            reply: [
              tell(
                'You close the trial and you owe her a conversation. If you keep the promise, this was the right call.',
                'Tu mets fin au procès et tu lui dois une conversation. Si tu tiens ta promesse, c’était la bonne décision.',
              ),
            ],
            effects: { tension: -7, a: 4, spirit: 1 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“So we agree: everyone commits to cheering, on court or off. Hands in.”',
              fr: '« Donc on est d’accord : tout le monde s’engage à encourager, sur le terrain ou en dehors. Les mains au centre. »',
            },
            reply: [
              tell(
                'Seven hands go in. One arrives late and limp. A commitment someone was pushed into is only a gesture.',
                'Sept mains se rejoignent. Une arrive en retard, toute molle. Un engagement arraché, ce n’est qu’un geste.',
              ),
            ],
            effects: { tension: 3, a: -5, spirit: -3 },
          },
        ],
      },
    ],
  },

  // ───────────────────────────────────────────────────────────── 7. The voice from the stands
  {
    id: 'theStands',
    title: { en: 'The Voice from the Stands', fr: 'La voix des tribunes' },
    tags: ['serviceError', 'aced', 'attackError'],
    cast: [
      { key: 'a', from: 'court', pick: 'lastError', traits: ['rookie', 'perfectionist', 'quietStrategist'] },
      { key: 'b', from: 'court', pick: 'captain', traits: ['vocalLeader', 'teamGlue'] },
    ],
    intro: [
      tell(
        'A voice cuts through the gym, louder than the referee: “{a}! Bend your knees! What are you DOING?” It’s her father, on his feet in the second row.',
        'Une voix traverse le gymnase, plus forte que celle de l’arbitre : « {a} ! Plie les genoux ! Mais qu’est-ce que tu FAIS ? » C’est son père, debout au deuxième rang.',
      ),
      a(
        'He’s been doing that since the warm-up. He tells me one thing, you tell me another. I don’t know who to listen to any more.',
        'Il fait ça depuis l’échauffement. Il me dit un truc, toi un autre. Je ne sais plus qui écouter.',
      ),
      b(
        'Honestly, it’s putting all of us off. Can somebody tell him to stop?',
        'Franchement, ça nous déconcentre toutes. Quelqu’un peut lui dire d’arrêter ?',
      ),
    ],
    choices: [
      {
        style: 'empathy',
        rating: 'great',
        label: {
          en: '“{a}, that’s a lot to carry: two coaches and only one of you. What happens inside when you hear him?”',
          fr: '« {a}, ça fait beaucoup à porter : deux coachs pour une seule joueuse. Qu’est-ce qui se passe en toi quand tu l’entends ? »',
        },
        reply: [
          a(
            'It’s like everyone’s looking at me. Like I’m playing for him, not for us.',
            'C’est comme si tout le monde me regardait. Comme si je jouais pour lui, pas pour nous.',
          ),
          tell('{b} puts a hand on her back. The huddle closes in a little.', '{b} lui pose une main dans le dos. Le cercle se resserre un peu.'),
        ],
        effects: { tension: -8, a: 6, b: 2 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“Then here’s the deal: on court, you listen to me and to your teammates, nobody else. I’ll talk to your dad at the break. That’s my job, not yours.”',
              fr: '« Alors voilà le contrat : sur le terrain, tu n’écoutes que moi et tes coéquipières, personne d’autre. Je parlerai à ton père à la pause. C’est mon rôle, pas le tien. »',
            },
            reply: [
              tell(
                '{a} nods, and something in her shoulders lets go. The problem hasn’t gone away, but it’s no longer hers to solve in the middle of a set.',
                '{a} hoche la tête, et quelque chose se relâche dans ses épaules. Le problème n’a pas disparu, mais ce n’est plus à elle de le régler en plein set.',
              ),
            ],
            effects: { tension: -14, a: 10, spirit: 5, momentum: 5 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“OK, then let’s vote: should someone ask him to stop?”',
              fr: '« Bon, alors on vote : est-ce que quelqu’un doit lui demander d’arrêter ? »',
            },
            reply: [
              tell(
                'Seven hands go up. {a}’s doesn’t. Now her father is the whole team’s problem, and she is the one who brought him.',
                'Sept mains se lèvent. Pas celle de {a}. Maintenant, son père est le problème de toute l’équipe, et c’est elle qui l’a amené.',
              ),
            ],
            effects: { tension: 6, a: -6, spirit: -3 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“It’s normal to feel that way. Your dad loves you; he just shows it loudly.”',
              fr: '« C’est normal de ressentir ça. Ton père t’aime ; il le montre juste très fort. »',
            },
            reply: [
              tell(
                'True, and kindly said. But it asks {a} to understand him in the middle of a set, when what she needs is permission to stop listening.',
                'C’est vrai, et dit gentiment. Mais ça demande à {a} de le comprendre en plein set, alors qu’elle a surtout besoin qu’on l’autorise à ne plus l’écouter.',
              ),
            ],
            effects: { tension: -4, a: 3 },
          },
        ],
      },
      {
        style: 'assertive',
        rating: 'ok',
        label: {
          en: '“I’ll handle the stands. {a}, you look at me and at nobody else. Let’s go.”',
          fr: '« Les tribunes, je m’en occupe. {a}, tu ne regardes que moi, personne d’autre. On y va. »',
        },
        reply: [
          tell(
            'Clear. {a} nods quickly, but her eyes are already drifting back to the second row.',
            'C’est clair. {a} hoche vite la tête, mais ses yeux repartent déjà vers le deuxième rang.',
          ),
        ],
        effects: { tension: -5, a: 2 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“Wait. {a}, before you go back: what do you need from me so you can play your own game?”',
              fr: '« Attends. {a}, avant d’y retourner : de quoi tu as besoin de ma part pour jouer ton propre jeu ? »',
            },
            reply: [
              a(
                '…Just tell me one thing at a time. And tell me when I do something right.',
                '… Juste me dire une chose à la fois. Et me dire quand je fais quelque chose de bien.',
              ),
              tell('Simple, and you can do it from the bench.', 'C’est simple, et tu peux le faire depuis le banc.'),
            ],
            effects: { tension: -12, a: 9, spirit: 4 },
          },
          {
            style: 'assertive',
            rating: 'poor',
            label: {
              en: '“Actually, I’m going over there right now. Excuse me! Sit down, or leave the gym!”',
              fr: '« En fait, j’y vais tout de suite. Monsieur ! Asseyez-vous, ou sortez du gymnase ! »',
            },
            reply: [
              tell(
                'The whole gym turns to watch. {a} wants the floor to swallow her. Her father sits down, red in the face, and so does she, on the inside.',
                'Tout le gymnase se retourne. {a} voudrait disparaître sous le parquet. Son père se rassoit, rouge comme une tomate, et elle aussi, à l’intérieur.',
              ),
            ],
            effects: { tension: 6, a: -8, spirit: -2 },
          },
          {
            style: 'debate',
            rating: 'ok',
            label: {
              en: '“{b}, you’re captain. With {a}, agree on a signal you can give her when she needs to tune him out.”',
              fr: '« {b}, tu es capitaine. Avec {a}, mettez-vous d’accord sur un signe que tu lui feras quand elle a besoin de ne plus l’entendre. »',
            },
            reply: [
              tell(
                '{b} taps her own ear twice: “That means: only us.” {a} manages a small smile. Not perfect, but it’s theirs.',
                '{b} se tapote deux fois l’oreille : « Ça veut dire : seulement nous. » {a} esquisse un sourire. Pas parfait, mais c’est le leur.',
              ),
            ],
            effects: { tension: -8, a: 5, b: 3, spirit: 3 },
          },
        ],
      },
      {
        style: 'debate',
        rating: 'ok',
        label: {
          en: '“Team, what do you do when someone in the stands gets to you? One idea each, quickly.”',
          fr: '« L’équipe, vous faites quoi quand quelqu’un dans les tribunes vous déstabilise ? Une idée chacune, vite. »',
        },
        reply: [
          tell(
            'Ideas fly: sing in your head, look only at the ball, pretend he’s a seagull. {a} laughs, and hears that she’s not the only one with a loud parent.',
            'Les idées fusent : chanter dans sa tête, ne regarder que le ballon, faire comme si c’était une mouette. {a} rit, et découvre qu’elle n’est pas la seule à avoir un parent bruyant.',
          ),
        ],
        effects: { tension: -6, a: 3, spirit: 4 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“Good ideas. And here’s mine: your dad is my job, at the break. {a}, on court you only listen to us.”',
              fr: '« Bonnes idées. Et voilà la mienne : ton père, c’est mon rôle, à la pause. {a}, sur le terrain, tu n’écoutes que nous. »',
            },
            reply: [
              tell(
                '{a} nods, and something in her shoulders lets go. The problem hasn’t gone away, but it’s no longer hers to solve in the middle of a set.',
                '{a} hoche la tête, et quelque chose se relâche dans ses épaules. Le problème n’a pas disparu, mais ce n’est plus à elle de le régler en plein set.',
              ),
            ],
            effects: { tension: -13, a: 9, spirit: 4, momentum: 4 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“{a}, you laughed, but you’re still pale. How are you really?”',
              fr: '« {a}, tu as ri, mais tu es encore toute pâle. Comment tu vas, vraiment ? »',
            },
            reply: [
              a('Better. A bit.', 'Mieux. Un peu.'),
              tell(
                'It’s kind to check, and she’s glad you did. The voice from the second row hasn’t stopped, though.',
                'C’est gentil de demander, et ça lui fait du bien. Mais la voix du deuxième rang, elle, ne s’est pas arrêtée.',
              ),
            ],
            effects: { tension: -5, a: 4 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“And while we’re at it: is it OK for parents to shout during matches? What do you all think?”',
              fr: '« Et tant qu’on y est : est-ce que c’est normal que des parents crient pendant les matchs ? Vous en pensez quoi ? »',
            },
            reply: [
              tell(
                'A debate about {a}’s father, in front of {a}. Two players say what they think of him. {a} stares at her shoes.',
                'Un débat sur le père de {a}, devant {a}. Deux joueuses disent ce qu’elles pensent de lui. {a} fixe ses chaussures.',
              ),
            ],
            effects: { tension: 5, a: -7, spirit: -2 },
          },
        ],
      },
    ],
  },

  // ───────────────────────────────────────────────────────────── 8. What was said last night
  {
    id: 'groupChat',
    title: { en: 'What Was Said Last Night', fr: 'Ce qui s’est dit hier soir' },
    tags: ['attackError', 'oppKill', 'aced'],
    cast: [
      { key: 'a', from: 'court', traits: ['hotHeaded', 'freeSpirit', 'clutch'] },
      { key: 'b', from: 'court', traits: ['perfectionist', 'rookie', 'quietStrategist'] },
    ],
    intro: [
      tell(
        '{a} and {b} haven’t passed each other a single ball all set. When one drops between them again, {b} finally snaps.',
        '{a} et {b} ne se sont pas fait une seule passe de tout le set. Quand un ballon tombe encore entre elles, {b} finit par craquer.',
      ),
      b(
        'Don’t act like you don’t know. Everyone saw what you posted in the group chat last night.',
        'Fais pas comme si tu savais pas. Tout le monde a vu ce que t’as posté dans le groupe hier soir.',
      ),
      a('It was a JOKE. It was one sticker. You’re so dramatic.', 'C’était une BLAGUE. Un sticker. T’es trop dramatique.'),
      tell(
        'The others suddenly find their water bottles fascinating. They all saw it.',
        'Les autres trouvent soudain leur gourde passionnante. Elles l’ont toutes vu.',
      ),
    ],
    choices: [
      {
        style: 'assertive',
        rating: 'great',
        label: {
          en: '“This stays off the court for now, and it will be dealt with: tonight, after the match, the three of us talk. Right now, you two cover each other.”',
          fr: '« Ça reste hors du terrain pour l’instant, et ce sera réglé : ce soir, après le match, on en parle toutes les trois. Là, tout de suite, vous vous couvrez l’une l’autre. »',
        },
        reply: [
          tell(
            'Naming a time to talk changes everything: {b} isn’t being asked to swallow it, only to wait. {a} mutters “fine”.',
            'Fixer un moment pour en parler change tout : on ne demande pas à {b} d’avaler la pilule, seulement d’attendre. {a} marmonne « d’accord ».',
          ),
        ],
        effects: { tension: -10, b: 5, a: -1 },
        next: [
          {
            style: 'debate',
            rating: 'great',
            label: {
              en: '“Before you go back: one sentence each, about the court only. What do you need from the other one on the next ball?”',
              fr: '« Avant d’y retourner : une phrase chacune, uniquement sur le terrain. De quoi as-tu besoin de l’autre sur le prochain ballon ? »',
            },
            reply: [
              b('Call it when it’s yours. Loud.', 'Annonce-le quand il est pour toi. Fort.'),
              a('…And you, don’t stop playing when I go for it.', '… Et toi, n’arrête pas de jouer quand j’y vais.'),
              tell(
                'Two real requests, about volleyball. They bump fists, barely, but they do.',
                'Deux vraies demandes, sur le volley. Elles se tapent dans le poing, du bout des doigts, mais elles le font.',
              ),
            ],
            effects: { tension: -15, a: 6, b: 7, spirit: 6, momentum: 6 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“{b}, I can see that really hurt. You’ll be heard tonight, I promise.”',
              fr: '« {b}, je vois que ça t’a vraiment blessée. Tu seras écoutée ce soir, c’est promis. »',
            },
            reply: [
              tell(
                '{b} nods, eyes shining. It’s the right thing to say, and it says nothing to {a}, who is staring at the ceiling.',
                '{b} hoche la tête, les yeux brillants. C’est ce qu’il fallait dire, et ça ne dit rien à {a}, qui fixe le plafond.',
              ),
            ],
            effects: { tension: -6, b: 6, a: -2, spirit: 1 },
          },
          {
            style: 'assertive',
            rating: 'ok',
            label: {
              en: '“And {a}: no phones in the changing room until we’ve talked. That’s not a punishment, it’s a pause.”',
              fr: '« Et {a} : pas de téléphone au vestiaire tant qu’on n’a pas parlé. Ce n’est pas une punition, c’est une pause. »',
            },
            reply: [
              tell(
                'Reasonable, and firm. {a} hears “punishment” anyway. At least everyone knows the rule.',
                'Raisonnable, et ferme. {a} entend quand même « punition ». Au moins, tout le monde connaît la règle.',
              ),
            ],
            effects: { tension: -5, a: -3, spirit: 2 },
          },
        ],
      },
      {
        style: 'empathy',
        rating: 'ok',
        label: {
          en: '“{b}, that message hurt you. Tell me what it was like to see it.”',
          fr: '« {b}, ce message t’a blessée. Raconte-moi ce que ça t’a fait de le voir. »',
        },
        reply: [
          b(
            'Like everyone was laughing at me. Including people I thought were my friends.',
            'Comme si tout le monde se moquait de moi. Même celles que je croyais être mes amies.',
          ),
          a('Oh, here we go.', 'Ah, c’est reparti.'),
        ],
        effects: { tension: 2, b: 5, a: -3 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“{a}, you’ll get your turn tonight, I promise. Right now your job is to listen, not to score points.”',
              fr: '« {a}, tu auras ton tour ce soir, c’est promis. Là, ton rôle c’est d’écouter, pas de marquer des points. »',
            },
            reply: [
              tell(
                '{a} closes her mouth. When {b} has finished, {a} says, very quietly: “I didn’t think it would go that far.” It’s a beginning.',
                '{a} se tait. Quand {b} a fini, {a} dit, tout bas : « Je pensais pas que ça irait si loin. » C’est un début.',
              ),
            ],
            effects: { tension: -12, a: 3, b: 6, spirit: 5 },
          },
          {
            style: 'empathy',
            rating: 'poor',
            label: {
              en: '“{a}, how would you feel if someone posted that about you?”',
              fr: '« {a}, qu’est-ce que tu ressentirais si quelqu’un postait ça sur toi ? »',
            },
            reply: [
              tell(
                'A good question, asked at the worst moment: in front of everyone, with the referee waiting. {a} goes red, then hard. “I’d laugh. Like a normal person.”',
                'Une bonne question, posée au pire moment : devant tout le monde, avec l’arbitre qui attend. {a} rougit, puis se ferme. « Je rigolerais. Comme une personne normale. »',
              ),
            ],
            effects: { tension: 5, a: -6, b: -2 },
          },
          {
            style: 'debate',
            rating: 'ok',
            label: {
              en: '“Everyone saw it, so everyone helps: until tonight, on court, we play for each other. Agreed?”',
              fr: '« Tout le monde l’a vu, donc tout le monde aide : jusqu’à ce soir, sur le terrain, on joue les unes pour les autres. D’accord ? »',
            },
            reply: [
              tell(
                'Nods all round. A truce, decided together. Not peace yet, but enough for one set.',
                'Tout le monde hoche la tête. Une trêve, décidée ensemble. Pas encore la paix, mais assez pour un set.',
              ),
            ],
            effects: { tension: -7, spirit: 4, b: 2 },
          },
        ],
      },
      {
        style: 'debate',
        rating: 'ok',
        label: {
          en: '“This concerns the whole team. Thirty seconds: what rule do we want for the group chat? Proposals.”',
          fr: '« Ça concerne toute l’équipe. Trente secondes : quelle règle on veut pour le groupe ? Des propositions. »',
        },
        reply: [
          tell(
            '“Nothing about someone who isn’t there to answer.” Everyone agrees, fast. It’s a good rule. {b} notices that nobody has said sorry.',
            '« Rien sur quelqu’un qui n’est pas là pour répondre. » Tout le monde est d’accord, très vite. C’est une bonne règle. {b} remarque que personne ne s’est excusé.',
          ),
        ],
        effects: { tension: -5, spirit: 4, b: -1 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“Good rule. And what happened last night gets sorted tonight, the three of us. Now: cover each other.”',
              fr: '« Bonne règle. Et ce qui s’est passé hier soir, on le règle ce soir, toutes les trois. Maintenant : couvrez-vous. »',
            },
            reply: [
              tell(
                'A time and a place: {b} isn’t being asked to forget, just to wait. {a} mutters “fine”, and almost means it.',
                'Un moment et un lieu : on ne demande pas à {b} d’oublier, seulement d’attendre. {a} marmonne « d’accord », et le pense presque.',
              ),
            ],
            effects: { tension: -12, b: 6, a: 2, spirit: 4, momentum: 4 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“{b}, you’ve gone quiet. Are you OK?”',
              fr: '« {b}, tu ne dis plus rien. Ça va ? »',
            },
            reply: [
              b('Not really.', 'Pas vraiment.'),
              tell(
                'Honest. A question like that deserves more than ten seconds; it will need a proper conversation.',
                'C’est honnête. Une question comme ça mérite plus que dix secondes ; il faudra une vraie discussion.',
              ),
            ],
            effects: { tension: -4, b: 4 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“So, to apply it: who else saw the message? What did you all think?”',
              fr: '« Alors, pour l’appliquer : qui d’autre a vu le message ? Vous en avez pensé quoi ? »',
            },
            reply: [
              tell(
                'Five players start talking at once. Within ten seconds there are two camps, and the match is the last thing on anyone’s mind.',
                'Cinq joueuses parlent en même temps. En dix secondes, il y a deux camps, et le match est le dernier de leurs soucis.',
              ),
            ],
            effects: { tension: 7, spirit: -3, b: -4 },
          },
        ],
      },
    ],
  },

  // ───────────────────────────────────────────────────────────── 9. Nobody told me
  {
    id: 'newGirl',
    title: { en: 'Nobody Told Me', fr: 'Personne ne me l’a dit' },
    tags: ['aced', 'oppKill'],
    cast: [
      { key: 'a', from: 'court', traits: ['rookie'], strict: true },
      { key: 'b', from: 'court', traits: ['vocalLeader', 'clutch', 'hotHeaded', 'freeSpirit'] },
    ],
    intro: [
      tell(
        '{b} yells “Banana!” before their serve, and everyone shifts left. Everyone except {a}, who is still standing exactly where the ball lands.',
        '{b} crie « Banane ! » avant leur service, et tout le monde se décale à gauche. Tout le monde sauf {a}, qui est encore pile là où le ballon tombe.',
      ),
      b(
        'Banana! BANANA! It means we shift! How can you not know that?',
        'Banane ! BANANE ! Ça veut dire qu’on se décale ! Comment tu peux ne pas savoir ça ?',
      ),
      a(
        'Because nobody ever told me! You all have your codes from last year and I’m supposed to guess.',
        'Parce que personne ne me l’a jamais dit ! Vous avez toutes vos codes de l’an dernier et moi je dois deviner.',
      ),
    ],
    choices: [
      {
        style: 'debate',
        rating: 'great',
        label: {
          en: '“Quick show of hands: who didn’t know all the calls in her first season?”',
          fr: '« Vite, à main levée : qui ne connaissait pas tous les codes pendant sa première saison ? »',
        },
        reply: [
          tell(
            'Three hands go up, then a fourth: {b}’s. “I thought ‘Pizza’ meant snack break,” she admits. Everyone laughs, {a} included.',
            'Trois mains se lèvent, puis une quatrième : celle de {b}. « Je croyais que “Pizza” voulait dire pause goûter », avoue-t-elle. Tout le monde rit, {a} comprise.',
          ),
        ],
        effects: { tension: -9, a: 6, spirit: 4 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“{b}, thirty seconds: teach her the three calls that matter tonight. Go.”',
              fr: '« {b}, trente secondes : apprends-lui les trois codes qui comptent ce soir. Vas-y. »',
            },
            reply: [
              tell(
                '{b} counts them on her fingers: “Banana, we shift left. Lemon, short ball. Pizza, everybody back.” {a} repeats them, grinning. The codes are ridiculous, and now they’re hers too.',
                '{b} les compte sur ses doigts : « Banane, on se décale à gauche. Citron, ballon court. Pizza, tout le monde recule. » {a} les répète en souriant. Les codes sont ridicules, et maintenant ce sont aussi les siens.',
              ),
            ],
            effects: { tension: -14, a: 9, b: 5, spirit: 6, momentum: 5 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“{a}, it must have felt lonely, being the only one outside the code.”',
              fr: '« {a}, ça a dû être dur, d’être la seule à ne pas avoir les codes. »',
            },
            reply: [
              a('A bit. Since September.', 'Un peu. Depuis septembre.'),
              tell(
                'Good to have said it. But the next serve is coming, and she still doesn’t know what “Lemon” means.',
                'Ça fait du bien de l’avoir dit. Mais le prochain service arrive, et elle ne sait toujours pas ce que veut dire « Citron ».',
              ),
            ],
            effects: { tension: -6, a: 6 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“So should we drop the codes altogether? Let’s vote.”',
              fr: '« Alors, on abandonne les codes ? On vote. »',
            },
            reply: [
              tell(
                'Six hands want to keep them. {a}, who was laughing a second ago, is now the reason for a vote she has just lost.',
                'Six mains veulent les garder. {a}, qui riait il y a une seconde, est maintenant la raison d’un vote qu’elle vient de perdre.',
              ),
            ],
            effects: { tension: 4, a: -5, spirit: -2 },
          },
        ],
      },
      {
        style: 'empathy',
        rating: 'ok',
        label: {
          en: '“{a}, that sounds lonely, being the only one outside the code. How long has it been like this?”',
          fr: '« {a}, ça doit être dur d’être la seule à ne pas avoir les codes. Ça dure depuis combien de temps ? »',
        },
        reply: [
          a('Since September. I didn’t want to ask.', 'Depuis septembre. Je n’osais pas demander.'),
          b('Well, you never said anything!', 'Ben, t’as jamais rien dit !'),
        ],
        effects: { tension: -3, a: 5, b: -2 },
        next: [
          {
            style: 'debate',
            rating: 'great',
            label: {
              en: '“Ten seconds each. {a}: what do you need? {b}: what can you give her?”',
              fr: '« Dix secondes chacune. {a} : de quoi as-tu besoin ? {b} : qu’est-ce que tu peux lui donner ? »',
            },
            reply: [
              a('Just the calls. Before the serve, not after.', 'Juste les codes. Avant le service, pas après.'),
              b(
                '…OK. Banana, we shift. Lemon, short ball. Pizza, everybody back.',
                '… OK. Banane, on se décale. Citron, ballon court. Pizza, tout le monde recule.',
              ),
              tell(
                '{a} repeats them, grinning. The codes are ridiculous, and now they’re hers too.',
                '{a} les répète en souriant. Les codes sont ridicules, et maintenant ce sont aussi les siens.',
              ),
            ],
            effects: { tension: -13, a: 8, b: 4, spirit: 6 },
          },
          {
            style: 'assertive',
            rating: 'ok',
            label: {
              en: '“From now on, no codes during matches. Plain words only, so everyone understands.”',
              fr: '« À partir de maintenant, plus de codes en match. Des mots simples, pour que tout le monde comprenne. »',
            },
            reply: [
              tell(
                'Fair and clear. It also takes away something the team loved, and {b} sulks.',
                'Juste et clair. Mais ça enlève aussi quelque chose que l’équipe adorait, et {b} boude.',
              ),
            ],
            effects: { tension: -6, a: 4, b: -3, spirit: 1 },
          },
          {
            style: 'empathy',
            rating: 'poor',
            label: {
              en: '“{b}, how would you feel if you were the new one?”',
              fr: '« {b}, qu’est-ce que tu ressentirais si c’était toi, la nouvelle ? »',
            },
            reply: [
              tell(
                'A fair question, asked like an accusation, in front of everyone. {b} goes red: “I was new once. Nobody held my hand.”',
                'Une question juste, posée comme une accusation, devant tout le monde. {b} rougit : « J’ai été nouvelle aussi. Personne ne m’a tenu la main. »',
              ),
            ],
            effects: { tension: 4, b: -5, spirit: -2 },
          },
        ],
      },
      {
        style: 'assertive',
        rating: 'poor',
        label: {
          en: '“{b}, stop shouting codes she doesn’t know. {a}, if you don’t understand something, you ask. Simple.”',
          fr: '« {b}, arrête de crier des codes qu’elle ne connaît pas. {a}, si tu ne comprends pas, tu demandes. C’est simple. »',
        },
        reply: [
          tell(
            'Both get told off. {b} rolls her eyes; {a} hears that it was half her fault for not asking.',
            'Les deux se font reprendre. {b} lève les yeux au ciel ; {a} comprend que c’était à moitié sa faute, parce qu’elle n’a pas demandé.',
          ),
        ],
        effects: { tension: 3, a: -4, b: -2 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“{a}, asking in front of everyone isn’t easy when you’re new. Is that what made it hard?”',
              fr: '« {a}, demander devant tout le monde, ce n’est pas facile quand on est nouvelle. C’est ça qui a été dur ? »',
            },
            reply: [
              a(
                '…Yeah. I didn’t want to be the one slowing everybody down.',
                '… Ouais. Je ne voulais pas être celle qui ralentit tout le monde.',
              ),
              tell('{b}, quietly: “You wouldn’t have been.” It means more coming from her.', '{b}, doucement : « Tu l’aurais pas été. » Venant d’elle, ça compte double.'),
            ],
            effects: { tension: -11, a: 8, b: 3, spirit: 4 },
          },
          {
            style: 'debate',
            rating: 'ok',
            label: {
              en: '“Let’s each give {a} one call she needs to know. Go round.”',
              fr: '« Chacune donne à {a} un code qu’elle doit connaître. On fait le tour. »',
            },
            reply: [
              tell(
                'Seven calls in twenty seconds. {a} nods at every one and will remember two. It’s a start.',
                'Sept codes en vingt secondes. {a} hoche la tête à chaque fois et en retiendra deux. C’est un début.',
              ),
            ],
            effects: { tension: -6, a: 4, spirit: 3 },
          },
          {
            style: 'assertive',
            rating: 'poor',
            label: {
              en: '“And I want this fixed by the next point. No more excuses.”',
              fr: '« Et je veux que ce soit réglé au prochain point. Plus d’excuses. »',
            },
            reply: [
              tell(
                'Fixed how, in thirty seconds? {a} hears “excuses” and decides never to ask anything again.',
                'Réglé comment, en trente secondes ? {a} entend « excuses » et décide de ne plus jamais rien demander.',
              ),
            ],
            effects: { tension: 5, a: -6, spirit: -2 },
          },
        ],
      },
    ],
  },

  // ───────────────────────────────────────────────────────────── 10. It's over anyway
  {
    id: 'alreadyLost',
    title: { en: '“It’s Over Anyway”', fr: '« De toute façon, c’est fini »' },
    tags: ['oppKill', 'aced', 'stuffed'],
    cast: [
      { key: 'a', from: 'court', pick: 'lowMorale' },
      { key: 'b', from: 'court', traits: ['freeSpirit', 'teamGlue', 'clutch'] },
    ],
    intro: [
      tell(
        'Another point for them. On the way to the bench, {a} says it out loud, to nobody in particular.',
        'Encore un point pour elles. En revenant vers le banc, {a} le dit à voix haute, à personne en particulier.',
      ),
      a(
        'It’s over. They’re better than us, everybody can see it. Let’s just get it done.',
        'C’est fini. Elles sont meilleures que nous, tout le monde le voit. Qu’on en finisse.',
      ),
      tell(
        'Nobody answers. But two or three heads drop a little lower, as if she has said what they were all thinking.',
        'Personne ne répond. Mais deux ou trois têtes baissent encore un peu, comme si elle avait dit tout haut ce que toutes pensaient.',
      ),
      b('Speak for yourself. I’m not done.', 'Parle pour toi. Moi j’ai pas fini.'),
    ],
    choices: [
      {
        style: 'assertive',
        rating: 'great',
        label: {
          en: '“Stop. ‘It’s over’ is a decision, not a fact, and I don’t accept it. The next three points: that’s all we play for.”',
          fr: '« Stop. “C’est fini”, c’est une décision, pas un fait, et je ne l’accepte pas. Les trois prochains points : on ne joue que pour ça. »',
        },
        reply: [
          tell(
            'Short and firm. {a} looks surprised to be contradicted; {b} is already nodding.',
            'Court et ferme. {a} a l’air surprise d’être contredite ; {b} hoche déjà la tête.',
          ),
        ],
        effects: { tension: -9, a: 2, team: 2, spirit: 2 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“{a}, I heard fear in what you said. Being scared of losing means you care. Bring that to the next ball.”',
              fr: '« {a}, j’ai entendu de la peur dans ce que tu as dit. Avoir peur de perdre, ça veut dire que ça compte pour toi. Emmène ça sur le prochain ballon. »',
            },
            reply: [
              a('…I do care. That’s the problem.', '… Bien sûr que ça compte. C’est bien ça le problème.'),
              tell(
                'And now she has said it differently: not “it’s over”, but “I care”. That, you can work with.',
                'Et maintenant, elle l’a dit autrement : pas « c’est fini », mais « ça compte ». Ça, on peut en faire quelque chose.',
              ),
            ],
            effects: { tension: -12, a: 9, team: 2, spirit: 4 },
          },
          {
            style: 'debate',
            rating: 'great',
            label: {
              en: '“{b}, give us one thing that’s working tonight. Just one. Then {a}.”',
              fr: '« {b}, donne-nous une chose qui marche ce soir. Une seule. Puis {a}. »',
            },
            reply: [
              b('Our float serves are giving them trouble.', 'Nos services flottants les mettent en difficulté.'),
              a('…And they hate the short ball. They never move forward.', '… Et elles détestent les ballons courts. Elles n’avancent jamais.'),
              tell(
                'Two real things. The scoreboard hasn’t changed, but the huddle has.',
                'Deux vraies choses. Le tableau d’affichage n’a pas bougé, mais le cercle, si.',
              ),
            ],
            effects: { tension: -13, a: 6, b: 4, spirit: 6, momentum: 6 },
          },
          {
            style: 'assertive',
            rating: 'poor',
            label: {
              en: '“And anyone who says it’s over again goes to the bench.”',
              fr: '« Et la prochaine qui dit que c’est fini va sur le banc. »',
            },
            reply: [
              tell(
                'Nobody will say it again. Nobody will believe anything else, either: they will just stop saying it out loud.',
                'Plus personne ne le dira. Mais personne ne pensera autre chose non plus : elles arrêteront juste de le dire à voix haute.',
              ),
            ],
            effects: { tension: 4, a: -6, team: -2 },
          },
        ],
      },
      {
        style: 'debate',
        rating: 'ok',
        label: {
          en: '“Everyone: one thing that’s working tonight. Ten seconds each, go.”',
          fr: '« Tout le monde : une chose qui marche ce soir. Dix secondes chacune, c’est parti. »',
        },
        reply: [
          tell(
            'It starts slowly. “The serves.” “{b}’s digs.” Then the whistle cuts it off at four voices. A good start, with no finish.',
            'Ça démarre doucement. « Les services. » « Les défenses de {b}. » Puis le sifflet coupe tout au bout de quatre voix. Un bon début, sans conclusion.',
          ),
        ],
        effects: { tension: -6, spirit: 4, a: 1 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“So: we keep serving at their number 6, and {b} stays deep. The next three points, that’s the plan.”',
              fr: '« Donc : on continue de servir sur leur numéro 6, et {b} reste au fond. Les trois prochains points, voilà le plan. »',
            },
            reply: [
              tell(
                'From good ideas to a plan, in one sentence. {b} claps once: “Three points. Let’s go.” {a} looks at the scoreboard differently.',
                'De bonnes idées à un plan, en une phrase. {b} frappe dans ses mains : « Trois points. On y va. » {a} regarde le tableau d’affichage autrement.',
              ),
            ],
            effects: { tension: -13, a: 6, team: 3, spirit: 4, momentum: 8 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“{a}, you haven’t said anything. How are you doing?”',
              fr: '« {a}, tu n’as rien dit. Comment ça va ? »',
            },
            reply: [
              a('Still scared we’ll lose.', 'J’ai toujours peur qu’on perde.'),
              tell(
                'Honest, and now the fear is out in the open instead of spreading quietly. There’s no plan yet, though.',
                'C’est honnête, et maintenant la peur est dite au lieu de se répandre en silence. Mais il n’y a toujours pas de plan.',
              ),
            ],
            effects: { tension: -6, a: 5 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“And now everything that isn’t working. Same rules.”',
              fr: '« Et maintenant, tout ce qui ne marche pas. Même règle. »',
            },
            reply: [
              tell(
                'The second list is longer than the first, and it’s the one they will remember.',
                'La deuxième liste est plus longue que la première, et c’est celle-là qu’elles retiendront.',
              ),
            ],
            effects: { tension: 5, team: -3, spirit: -2 },
          },
        ],
      },
      {
        style: 'empathy',
        rating: 'poor',
        label: {
          en: '“It’s OK if we lose. What matters is that we had fun.”',
          fr: '« Ce n’est pas grave si on perd. Ce qui compte, c’est qu’on se soit amusées. »',
        },
        reply: [
          tell(
            'Kind, and exactly what a team that has stopped believing wants to hear. Shoulders relax. So does the defense.',
            'Gentil, et exactement ce qu’une équipe qui n’y croit plus a envie d’entendre. Les épaules se détendent. La défense aussi.',
          ),
        ],
        effects: { tension: -3, team: -2, momentum: -8, spirit: -1 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“But I didn’t say we’ll lose. The next three points: that’s all we’re playing for. Three.”',
              fr: '« Mais je n’ai pas dit qu’on allait perdre. Les trois prochains points : on ne joue que pour ça. Trois. »',
            },
            reply: [
              tell(
                'Fifteen felt impossible; three is a plan. {b} is the first to answer: “Three!”',
                'Quinze, ça semblait impossible ; trois, c’est un plan. {b} est la première à répondre : « Trois ! »',
              ),
            ],
            effects: { tension: -12, team: 3, spirit: 4, momentum: 9 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“{a}, you said it’s over. What makes you feel that?”',
              fr: '« {a}, tu as dit que c’était fini. Qu’est-ce qui te fait penser ça ? »',
            },
            reply: [
              a('They’re just… bigger. Stronger.', 'Elles sont juste… plus grandes. Plus fortes.'),
              tell(
                'Fair enough. At least everyone now knows what scares her. The whistle goes before anyone can answer it.',
                'C’est vrai. Au moins, tout le monde sait maintenant ce qui lui fait peur. Le coup de sifflet tombe avant qu’on puisse y répondre.',
              ),
            ],
            effects: { tension: -5, a: 4 },
          },
          {
            style: 'debate',
            rating: 'ok',
            label: {
              en: '“Who agrees with {a} that it’s over? Who doesn’t?”',
              fr: '« Qui est d’accord avec {a} pour dire que c’est fini ? Qui ne l’est pas ? »',
            },
            reply: [
              tell(
                '“Not me,” says {b}, then four more. {a} is outvoted, which lifts the team and leaves her on her own.',
                '« Pas moi », dit {b}, puis quatre autres. {a} est mise en minorité : ça remonte l’équipe, et ça la laisse toute seule.',
              ),
            ],
            effects: { tension: -4, a: -3, team: 2, spirit: 2 },
          },
        ],
      },
    ],
  },

  // ───────────────────────────────────────────────────────────── 11. Words at the net
  {
    id: 'trashTalk',
    title: { en: 'Words at the Net', fr: 'Des mots sous le filet' },
    tags: ['stuffed', 'oppKill'],
    cast: [
      { key: 'a', from: 'court', traits: ['hotHeaded', 'clutch', 'vocalLeader'] },
      { key: 'b', from: 'court', traits: ['quietStrategist', 'teamGlue', 'perfectionist'] },
    ],
    intro: [
      tell(
        'After the block, their middle leans under the net and says something to {a}, too quietly for the referee to hear. {a} comes to the huddle shaking.',
        'Après le contre, leur centrale se penche sous le filet et glisse quelque chose à {a}, trop bas pour que l’arbitre l’entende. {a} arrive dans le cercle en tremblant.',
      ),
      a(
        'She said I hit like a little kid. Next ball, I’m smashing it straight at her.',
        'Elle a dit que je tapais comme une gamine de CM2. Le prochain ballon, je le lui envoie dessus.',
      ),
      b('Then she wins. That’s exactly what she wants.', 'Alors elle a gagné. C’est exactement ce qu’elle veut.'),
    ],
    choices: [
      {
        style: 'empathy',
        rating: 'great',
        label: {
          en: '“{a}, being mocked at the net is infuriating. Your anger makes sense. What did it feel like?”',
          fr: '« {a}, se faire moquer au filet, c’est rageant. Ta colère, je la comprends. Qu’est-ce que ça t’a fait ? »',
        },
        reply: [
          a('Like she was laughing at me in front of everyone.', 'Comme si elle se moquait de moi devant tout le monde.'),
          tell(
            'Said out loud, it already sounds smaller. Her fists unclench a little.',
            'Dit à voix haute, ça paraît déjà plus petit. Ses poings se desserrent un peu.',
          ),
        ],
        effects: { tension: -8, a: 5 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“Then answer her with the scoreboard, not with your arm. Hit the line she isn’t covering, and smile.”',
              fr: '« Alors réponds-lui avec le tableau d’affichage, pas avec ton bras. Tape la ligne qu’elle ne couvre pas, et souris. »',
            },
            reply: [
              tell(
                '{a} likes that. A lot. “The line. And smile.” {b} grins: “She’ll hate the smile more than the point.”',
                '{a} aime ça. Beaucoup. « La ligne. Et sourire. » {b} sourit : « Elle va détester le sourire encore plus que le point. »',
              ),
            ],
            effects: { tension: -14, a: 9, spirit: 5, momentum: 7 },
          },
          {
            style: 'debate',
            rating: 'ok',
            label: {
              en: '“{b}, you read their block better than anyone. Tell {a} where the gap is.”',
              fr: '« {b}, tu lis leur contre mieux que personne. Dis à {a} où est le trou. »',
            },
            reply: [
              b('Their middle is late on the line. Every time.', 'Leur centrale est en retard sur la ligne. À chaque fois.'),
              tell(
                'Good information, calmly given. {a} still glances across the net, but now with a plan.',
                'Une bonne information, donnée calmement. {a} jette encore un regard de l’autre côté du filet, mais maintenant avec un plan.',
              ),
            ],
            effects: { tension: -9, a: 4, b: 4, spirit: 3 },
          },
          {
            style: 'empathy',
            rating: 'poor',
            label: {
              en: '“Do you want to sit out a few points until you calm down?”',
              fr: '« Tu veux sortir quelques points, le temps de te calmer ? »',
            },
            reply: [
              tell(
                'To {a}, it sounds like a punishment for being insulted. “So she gets me off the court too? Great.”',
                'Pour {a}, ça sonne comme une punition pour s’être fait insulter. « Donc en plus elle me fait sortir du terrain ? Génial. »',
              ),
            ],
            effects: { tension: 4, a: -6 },
          },
        ],
      },
      {
        style: 'assertive',
        rating: 'poor',
        label: {
          en: '“Enough. You don’t answer her, you don’t look at her. And if you get a card, you come off.”',
          fr: '« Ça suffit. Tu ne lui réponds pas, tu ne la regardes pas. Et si tu prends un carton, tu sors. »',
        },
        reply: [
          tell(
            '{a} goes quiet, jaw set. She will obey, and she has just heard that her coach expects her to lose it. The anger has nowhere to go.',
            '{a} se tait, la mâchoire serrée. Elle obéira, et elle vient d’entendre que sa coach s’attend à ce qu’elle craque. La colère n’a nulle part où aller.',
          ),
        ],
        effects: { tension: 3, a: -5 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“Sorry, that was harsh. Being angry is fair. Let’s turn it into something she can’t answer.”',
              fr: '« Pardon, c’était dur. Être en colère, c’est normal. Transformons-la en quelque chose à quoi elle ne pourra pas répondre. »',
            },
            reply: [
              a('…Like what?', '… Comme quoi ?'),
              b('Like a perfect point.', 'Comme un point parfait.'),
              tell('{a} breathes out. Now the anger has somewhere to go.', '{a} souffle. Maintenant, la colère a un endroit où aller.'),
            ],
            effects: { tension: -12, a: 8, b: 3, spirit: 4 },
          },
          {
            style: 'debate',
            rating: 'great',
            label: {
              en: '“Quick: what do we do as a team when someone tries to wind us up? Ten seconds.”',
              fr: '« Vite : on fait quoi, en équipe, quand quelqu’un essaie de nous provoquer ? Dix secondes. »',
            },
            reply: [
              tell(
                '“We look at each other, not at them.” “We celebrate louder.” The team decides on a high five after every point, whatever happens. {a} is in the middle of it.',
                '« On se regarde entre nous, pas elles. » « On fête plus fort. » L’équipe décide de se taper dans la main après chaque point, quoi qu’il arrive. {a} est au milieu.',
              ),
            ],
            effects: { tension: -11, spirit: 6, a: 5 },
          },
          {
            style: 'assertive',
            rating: 'poor',
            label: {
              en: '“I mean it. One word to her and you sit down.”',
              fr: '« Je ne plaisante pas. Un mot à elle et tu t’assois. »',
            },
            reply: [
              tell(
                'Message received, twice. {a} spends the next three points trying so hard not to react that she stops playing.',
                'Message reçu, deux fois. {a} passe les trois points suivants à tellement se retenir de réagir qu’elle en oublie de jouer.',
              ),
            ],
            effects: { tension: 4, a: -6 },
          },
        ],
      },
      {
        style: 'debate',
        rating: 'ok',
        label: {
          en: '“{b}, you’ve watched their middle all set. What have you noticed about her?”',
          fr: '« {b}, tu observes leur centrale depuis le début du set. Qu’est-ce que tu as remarqué ? »',
        },
        reply: [
          b('She’s late on the line. And she talks when she’s worried.', 'Elle est en retard sur la ligne. Et elle parle quand elle s’inquiète.'),
          tell(
            '{a} blinks. Worried? Suddenly the insult looks like what it is: a tactic.',
            '{a} cligne des yeux. Inquiète ? D’un coup, l’insulte ressemble à ce qu’elle est : une tactique.',
          ),
        ],
        effects: { tension: -6, a: 3, b: 3, spirit: 2 },
        next: [
          {
            style: 'assertive',
            rating: 'great',
            label: {
              en: '“So answer with the scoreboard. Hit the line she can’t reach, and smile.”',
              fr: '« Alors réponds avec le tableau d’affichage. Tape la ligne qu’elle n’atteint pas, et souris. »',
            },
            reply: [
              tell(
                '{a} likes that. A lot. {b} grins: “She’ll hate the smile more than the point.”',
                '{a} aime ça. Beaucoup. {b} sourit : « Elle va détester le sourire encore plus que le point. »',
              ),
            ],
            effects: { tension: -13, a: 8, spirit: 5, momentum: 7 },
          },
          {
            style: 'empathy',
            rating: 'ok',
            label: {
              en: '“{a}, whatever she said, it says more about her than about you.”',
              fr: '« {a}, quoi qu’elle ait dit, ça en dit plus sur elle que sur toi. »',
            },
            reply: [
              tell(
                'A good line. {a} has heard it before, from her mother, and it helps a little.',
                'Une bonne phrase. {a} l’a déjà entendue, de la bouche de sa mère, et ça aide un peu.',
              ),
            ],
            effects: { tension: -5, a: 3 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“OK, and what do we say back to her next time?”',
              fr: '« OK, et qu’est-ce qu’on lui répond la prochaine fois ? »',
            },
            reply: [
              tell(
                'Within ten seconds the comebacks are nastier than the insult. The referee sees the huddle laughing and frowns. That’s how you get a card.',
                'En dix secondes, les répliques deviennent plus méchantes que l’insulte. L’arbitre voit le cercle rire et fronce les sourcils. C’est comme ça qu’on prend un carton.',
              ),
            ],
            effects: { tension: 6, spirit: -3, momentum: -6 },
          },
        ],
      },
    ],
  },

  // ───────────────────────────────────────────────────────────── 12. The weight of the armband
  {
    id: 'captainCracks',
    title: { en: 'The Weight of the Armband', fr: 'Le poids du brassard' },
    tags: ['oppKill', 'stuffed', 'attackError'],
    cast: [
      { key: 'a', from: 'court', pick: 'captain', traits: ['vocalLeader'] },
      { key: 'b', from: 'court', traits: ['teamGlue', 'quietStrategist', 'freeSpirit'] },
    ],
    intro: [
      tell(
        '{a}, who wears the armband tonight, has been shouting encouragement since the first point. Now, in the huddle, her voice cracks.',
        '{a}, qui porte le brassard ce soir, encourage tout le monde depuis le premier point. Là, dans le cercle, sa voix se brise.',
      ),
      a(
        'I can’t do everything! I call the serves, I talk to the referee, I cheer everyone up, and nobody else says a word!',
        'Je peux pas tout faire ! J’annonce les services, je parle à l’arbitre, je remonte le moral de tout le monde, et personne d’autre ne dit un mot !',
      ),
      tell(
        'She wipes her eyes with her wrist, furious with herself. Everyone stares at her. {b} is the first to look away.',
        'Elle s’essuie les yeux avec le poignet, furieuse contre elle-même. Tout le monde la regarde. {b} est la première à détourner les yeux.',
      ),
    ],
    choices: [
      {
        style: 'debate',
        rating: 'great',
        label: {
          en: '“She’s right: leading isn’t one person’s job. Who takes one of {a}’s jobs for the rest of the set? Hands up.”',
          fr: '« Elle a raison : mener l’équipe, ce n’est pas le travail d’une seule personne. Qui prend une des tâches de {a} jusqu’à la fin du set ? Levez la main. »',
        },
        reply: [
          tell(
            'A pause, then {b}’s hand goes up: “I’ll call the serve receive.” Then another: “I’ll do the cheering on the bench side.” {a} stares at the hands.',
            'Un silence, puis la main de {b} se lève : « J’annonce les réceptions. » Puis une autre : « Moi, j’encourage côté banc. » {a} regarde toutes ces mains.',
          ),
        ],
        effects: { tension: -9, a: 6, b: 3, spirit: 4 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“{a}, thank you for saying it. That took more courage than all the shouting. How do you feel now?”',
              fr: '« {a}, merci de l’avoir dit. Ça demandait plus de courage que tous les cris. Comment tu te sens, maintenant ? »',
            },
            reply: [
              a('…Lighter. A bit embarrassed.', '… Plus légère. Un peu gênée.'),
              b('Don’t be. We should have helped before.', 'Faut pas. On aurait dû t’aider avant.'),
              tell('The armband looks a little less heavy.', 'Le brassard a l’air un peu moins lourd.'),
            ],
            effects: { tension: -14, a: 10, b: 4, spirit: 6, momentum: 5 },
          },
          {
            style: 'assertive',
            rating: 'ok',
            label: {
              en: '“Good. So: {b} on reception calls, {a} on serves only. Everybody else, talk to each other.”',
              fr: '« Bien. Donc : {b} aux annonces en réception, {a} seulement aux services. Toutes les autres, vous vous parlez. »',
            },
            reply: [
              tell(
                'Clear and efficient. {a} nods, eyes still red. Nobody mentions the tears, which is a relief and also a little lonely.',
                'Clair et efficace. {a} hoche la tête, les yeux encore rouges. Personne ne parle des larmes, ce qui la soulage, et la laisse aussi un peu seule.',
              ),
            ],
            effects: { tension: -9, a: 4, spirit: 4 },
          },
          {
            style: 'debate',
            rating: 'poor',
            label: {
              en: '“And let’s each say one thing {a} could do better as captain.”',
              fr: '« Et chacune dit une chose que {a} pourrait mieux faire en tant que capitaine. »',
            },
            reply: [
              tell(
                'She has just admitted she’s overwhelmed, and now she gets a performance review. {a} folds her arms and stops talking altogether.',
                'Elle vient d’avouer qu’elle est débordée, et voilà qu’on lui fait son bilan. {a} croise les bras et ne dit plus un mot.',
              ),
            ],
            effects: { tension: 5, a: -8, spirit: -3 },
          },
        ],
      },
      {
        style: 'empathy',
        rating: 'ok',
        label: {
          en: '“{a}, come here. It’s OK to cry. You’ve been carrying a lot tonight.”',
          fr: '« {a}, viens là. Tu as le droit de pleurer. Tu portes beaucoup de choses ce soir. »',
        },
        reply: [
          tell(
            '{a} lets you put a hand on her shoulder, but she hates being comforted in front of everyone. “I’m fine. I’m FINE.”',
            '{a} te laisse poser une main sur son épaule, mais elle déteste être consolée devant tout le monde. « Ça va. Ça VA. »',
          ),
        ],
        effects: { tension: -3, a: 2 },
        next: [
          {
            style: 'debate',
            rating: 'great',
            label: {
              en: '“Then let’s make it lighter. Everybody: which of {a}’s jobs can you take?”',
              fr: '« Alors allégeons-la. Tout le monde : quelle tâche de {a} pouvez-vous prendre ? »',
            },
            reply: [
              tell(
                'Hands go up faster than you expected. In twenty seconds the jobs are shared out, and {a} has stopped saying she’s fine, because she actually is.',
                'Les mains se lèvent plus vite que tu ne l’espérais. En vingt secondes, les tâches sont partagées, et {a} a arrêté de dire que ça va, parce que ça va vraiment.',
              ),
            ],
            effects: { tension: -13, a: 8, spirit: 7 },
          },
          {
            style: 'empathy',
            rating: 'poor',
            label: {
              en: '“Do you want a break from it? We could give the armband to someone else.”',
              fr: '« Tu veux souffler ? On pourrait donner le brassard à quelqu’un d’autre. »',
            },
            reply: [
              tell(
                '{a} hears: “you failed”. She tightens the armband. “No.” The huddle goes silent.',
                '{a} entend : « tu as échoué ». Elle resserre son brassard. « Non. » Le cercle se tait.',
              ),
            ],
            effects: { tension: 5, a: -8, spirit: -2 },
          },
          {
            style: 'assertive',
            rating: 'ok',
            label: {
              en: '“{b}, you’re in charge of reception calls from now on. {a}, you keep the rest.”',
              fr: '« {b}, tu t’occupes des annonces en réception à partir de maintenant. {a}, tu gardes le reste. »',
            },
            reply: [
              tell(
                'One job fewer for {a}. It helps, though she is still carrying all the rest.',
                'Une tâche de moins pour {a}. Ça aide, même si elle porte encore tout le reste.',
              ),
            ],
            effects: { tension: -7, a: 4, b: 2, spirit: 2 },
          },
        ],
      },
      {
        style: 'assertive',
        rating: 'poor',
        label: {
          en: '“Pull yourself together, {a}. You’re the captain: they need you strong right now.”',
          fr: '« Ressaisis-toi, {a}. Tu es la capitaine : elles ont besoin que tu sois forte, là. »',
        },
        reply: [
          tell(
            '{a} swallows hard and nods. She will be strong. She will also never tell you again when it’s too much.',
            '{a} ravale ses larmes et hoche la tête. Elle sera forte. Et elle ne te dira plus jamais quand c’est trop.',
          ),
        ],
        effects: { tension: 3, a: -7, spirit: -2 },
        next: [
          {
            style: 'empathy',
            rating: 'great',
            label: {
              en: '“Sorry, that came out wrong. Being strong doesn’t mean doing it alone. What do you need from us?”',
              fr: '« Pardon, c’est mal sorti. Être forte, ça ne veut pas dire tout faire seule. De quoi as-tu besoin de notre part ? »',
            },
            reply: [
              a('…For someone else to talk sometimes.', '… Que quelqu’un d’autre parle, de temps en temps.'),
              b('I can do that.', 'Je peux faire ça.'),
              tell('Taking it back costs you a second and wins back your captain.', 'Te reprendre t’a coûté une seconde, et t’a rendu ta capitaine.'),
            ],
            effects: { tension: -11, a: 8, b: 3, spirit: 4 },
          },
          {
            style: 'debate',
            rating: 'great',
            label: {
              en: '“And everyone else: your captain just told us she’s alone out there. Who’s going to help?”',
              fr: '« Et vous toutes : votre capitaine vient de nous dire qu’elle est seule sur le terrain. Qui va l’aider ? »',
            },
            reply: [
              tell(
                '{b} steps forward first. Then the others. {a} looks at them, and for the first time tonight she doesn’t have to say anything.',
                '{b} s’avance la première. Puis les autres. {a} les regarde et, pour la première fois ce soir, elle n’a rien besoin de dire.',
              ),
            ],
            effects: { tension: -11, a: 6, b: 3, spirit: 6 },
          },
          {
            style: 'assertive',
            rating: 'poor',
            label: {
              en: '“Good. Now everybody: listen to your captain and do what she says.”',
              fr: '« Bien. Maintenant, tout le monde : vous écoutez votre capitaine et vous faites ce qu’elle dit. »',
            },
            reply: [
              tell(
                'More weight on the same shoulders. {a} nods, and goes back on court as alone as she came off it.',
                'Encore plus de poids sur les mêmes épaules. {a} hoche la tête et retourne sur le terrain aussi seule qu’elle en est sortie.',
              ),
            ],
            effects: { tension: 4, a: -5, spirit: -2 },
          },
        ],
      },
    ],
  },
];
