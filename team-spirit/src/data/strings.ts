import type { L } from '../i18n';
import type { BadgeId } from './badges';
import type { StyleId } from './scenarios';

/**
 * Every word of the interface, in every language, in one place.
 * (Players, opponents, badges and timeout dialogues carry their own text in the files next to this one.)
 * {curly} names are filled in by the game.
 */

type PointReason = 'ace' | 'serviceError' | 'kill' | 'block' | 'attackError';
type Stance = 'attack' | 'balanced' | 'safe';
interface Titled {
  name: L;
  line: L;
}

export const STR = {
  title: { en: 'Esprit d’Équipe', fr: 'Esprit d’Équipe' } as L,
  subtitle: { en: 'Volleyball Tactics', fr: 'Tactique Volley' } as L,

  common: {
    matchOf: { en: 'Match {n} of {total}', fr: 'Match {n} sur {total}' } as L,
    vs: { en: 'vs', fr: 'contre' } as L,
    attack: { en: 'Attack', fr: 'Attaque' } as L,
    defense: { en: 'Defense', fr: 'Défense' } as L,
    atk: { en: 'ATK', fr: 'ATT' } as L,
    def: { en: 'DEF', fr: 'DÉF' } as L,
    morale: { en: 'Morale', fr: 'Moral' } as L,
    stamina: { en: 'Stamina', fr: 'Endurance' } as L,
    spirit: { en: 'Team spirit', fr: 'Esprit d’équipe' } as L,
    tension: { en: 'Tension', fr: 'Tension' } as L,
    momentum: { en: 'Momentum', fr: 'Élan' } as L,
    timeouts: { en: 'Timeouts', fr: 'Temps morts' } as L,
  },

  menu: {
    kicker: { en: 'LES COMÈTES · UNDER-15 GIRLS', fr: 'LES COMÈTES · M15 FÉMININES' } as L,
    tagline: {
      en: 'You coach a youth volleyball team through one season. Pick your six, read the opponent, and find the right words when the pressure rises.',
      fr: 'Tu entraînes une équipe de jeunes volleyeuses le temps d’une saison. Choisis ton six, lis l’adversaire, et trouve les bons mots quand la pression monte.',
    } as L,
    newSeason: { en: 'New season', fr: 'Nouvelle saison' } as L,
    continue: { en: 'Continue', fr: 'Continuer' } as L,
    continueHint: { en: 'Match {n} of {total} · vs {opp}', fr: 'Match {n} sur {total} · contre {opp}' } as L,
    howTo: { en: 'How to play', fr: 'Comment jouer' } as L,
    allGames: { en: 'All games', fr: 'Tous les jeux' } as L,
    footer: { en: 'Your season is saved on this device.', fr: 'Ta saison est enregistrée sur cet appareil.' } as L,
    best: { en: 'Best season: {n} wins out of {total}', fr: 'Meilleure saison : {n} victoires sur {total}' } as L,
    confirmTitle: { en: 'Start over?', fr: 'Tout recommencer ?' } as L,
    confirmBody: {
      en: 'A new season erases the one in progress. The badges you have earned stay with you.',
      fr: 'Une nouvelle saison efface celle en cours. Les badges déjà gagnés restent à toi.',
    } as L,
    confirmYes: { en: 'New season', fr: 'Nouvelle saison' } as L,
    confirmNo: { en: 'Keep playing', fr: 'Je continue' } as L,
  },

  how: {
    title: { en: 'How to play', fr: 'Comment jouer' } as L,
    close: { en: 'Got it', fr: 'Compris' } as L,
    items: [
      {
        en: 'You coach Les Comètes through a five-match season. Each match is one set: first to 15 points, two points clear.',
        fr: 'Tu entraînes Les Comètes pendant une saison de cinq matchs. Chaque match se joue en un set : 15 points, avec deux points d’écart.',
      },
      {
        en: 'Before each match, read the scouting report, choose six starters from your eight players and equip two coaching badges.',
        fr: 'Avant chaque match, lis le rapport sur l’adversaire, choisis six titulaires parmi tes huit joueuses et équipe deux badges de coach.',
      },
      {
        en: 'The front row attacks and blocks, the back row receives and digs. Your team rotates one position each time it wins the serve back.',
        fr: 'La ligne avant attaque et contre, la ligne arrière réceptionne et défend. Ton équipe tourne d’un poste chaque fois qu’elle récupère le service.',
      },
      {
        en: 'Watch the bars. Momentum strengthens your attacks, tension causes errors, and a tired or discouraged player plays below her level.',
        fr: 'Surveille les jauges. L’élan renforce tes attaques, la tension provoque des fautes, et une joueuse fatiguée ou découragée joue en dessous de son niveau.',
      },
      {
        en: 'When errors pile up or tension spikes, a high-stakes timeout begins. Choose what to say: listen, decide, or let the team debate. The right style depends on the moment.',
        fr: 'Quand les fautes s’enchaînent ou que la tension explose, un temps mort décisif commence. Choisis quoi dire : écouter, trancher, ou faire débattre l’équipe. Le bon style dépend du moment.',
      },
      {
        en: 'You have two changes of player per match. Tap a player in your team list, then the one who replaces her: the change happens at the next whistle.',
        fr: 'Tu as droit à deux changements par match. Touche une joueuse dans la liste de ton équipe, puis celle qui la remplace : le changement se fait au prochain coup de sifflet.',
      },
      {
        en: 'Good choices lift morale and team spirit, and earn new badges. Between matches, players on the bench recover faster: rest tired legs.',
        fr: 'Les bons choix font monter le moral et l’esprit d’équipe, et débloquent de nouveaux badges. Entre les matchs, le banc récupère plus vite : fais souffler les jambes fatiguées.',
      },
    ] as L[],
  },

  prep: {
    record: { en: '{w} won · {l} lost', fr: '{w} gagnés · {l} perdus' } as L,
    scouting: { en: 'Scouting report', fr: 'Rapport d’observation' } as L,
    serve: { en: 'Serve', fr: 'Service' } as L,
    block: { en: 'Block', fr: 'Contre' } as L,
    strengths: { en: 'Strengths', fr: 'Points forts' } as L,
    weakness: { en: 'Weakness', fr: 'Point faible' } as L,
    tip: { en: 'Scout’s tip', fr: 'Conseil de l’observatrice' } as L,
    lineup: { en: 'Starting six', fr: 'Six de départ' } as L,
    lineupHint: {
      en: 'Tap a player to add her, or tap a court spot first to place her.',
      fr: 'Touche une joueuse, ou d’abord un poste pour l’y placer.',
    } as L,
    frontRow: { en: 'Front row', fr: 'Avant' } as L,
    backRow: { en: 'Back row', fr: 'Arrière' } as L,
    server: { en: 'SERVES', fr: 'SERT' } as L,
    position: { en: 'POS {n}', fr: 'POSTE {n}' } as L,
    setterYes: { en: 'Setter on court', fr: 'Passeuse alignée' } as L,
    setterNo: { en: 'No setter!', fr: 'Pas de passeuse !' } as L,
    auto: { en: 'Suggest', fr: 'Proposer' } as L,
    clear: { en: 'Clear', fr: 'Vider' } as L,
    badges: { en: 'Coaching badges', fr: 'Badges de coach' } as L,
    badgesHint: { en: '{n} of {max} equipped', fr: '{n} sur {max} équipés' } as L,
    active: { en: 'Active: press it during the match', fr: 'Actif : à déclencher pendant le match' } as L,
    passive: { en: 'Passive: always on', fr: 'Passif : toujours en jeu' } as L,
    locked: { en: 'Locked', fr: 'Verrouillé' } as L,
    toUnlock: { en: 'To unlock:', fr: 'Pour le débloquer :' } as L,
    captain: { en: 'Captain', fr: 'Capitaine' } as L,
    focusTitle: { en: 'Your squad', fr: 'Ton effectif' } as L,
    focusHint: {
      en: 'Point at a player or a badge to see what she, or it, brings. The ring around a number shows stamina; the little face shows morale.',
      fr: 'Survole une joueuse ou un badge pour voir ce qu’il apporte. L’anneau autour du numéro montre l’endurance ; le petit visage montre le moral.',
    } as L,
    start: { en: 'Start the match', fr: 'Lancer le match' } as L,
    needMore: { en: 'Pick {n} more', fr: 'Encore {n} à choisir' } as L,
  },

  match: {
    keys: { en: 'Space: pause · 1 2: badges', fr: 'Espace : pause · 1 2 : badges' } as L,
    paused: { en: 'Paused', fr: 'Pause' } as L,
    bench: { en: 'Bench', fr: 'Banc' } as L,
    subsLeft: { en: 'Changes: {n} of {max}', fr: 'Changements : {n} sur {max}' } as L,
    subsNone: { en: 'No changes left', fr: 'Plus de changement' } as L,
    subHint: { en: 'Tap a player to change her', fr: 'Touche une joueuse pour la changer' } as L,
    subPickIn: { en: 'Now tap who comes on', fr: 'Touche celle qui entre' } as L,
    subPickOut: { en: 'Now tap who comes off', fr: 'Touche celle qui sort' } as L,
    subQueued: { en: 'At the next whistle', fr: 'Au prochain coup de sifflet' } as L,
    subOut: { en: 'OFF', fr: 'SORT' } as L,
    subIn: { en: 'ON', fr: 'ENTRE' } as L,
    subBanner: { en: 'Change of player', fr: 'Changement' } as L,
    subLine: { en: '{in} comes on for {out}.', fr: '{in} entre à la place de {out}.' } as L,
    front: { en: 'Front', fr: 'Avant' } as L,
    back: { en: 'Back', fr: 'Arrière' } as L,
    log: { en: 'Rally by rally', fr: 'Point par point' } as L,
    eye: { en: 'Coach’s eye', fr: 'Œil de coach' } as L,
    noBadge: { en: 'No badge equipped', fr: 'Aucun badge équipé' } as L,
    plan: { en: 'Game plan', fr: 'Plan de jeu' } as L,
    planName: {
      attack: { en: 'All-out attack', fr: 'Tout pour l’attaque' },
      balanced: { en: 'Balanced', fr: 'Équilibré' },
      safe: { en: 'Safe hands', fr: 'Sécurité' },
    } as Record<Stance, L>,
    planHint: {
      attack: {
        en: 'Harder hits and serves. More errors, weaker defense, and legs tire faster.',
        fr: 'Des frappes et des services plus appuyés. Plus de fautes, une défense plus fragile, et des jambes qui fatiguent plus vite.',
      },
      balanced: { en: 'No risks, no gifts: play your normal game.', fr: 'Ni risque ni cadeau : ton jeu habituel.' },
      safe: {
        en: 'Cleaner passes and digs, fewer errors. Softer attacks and serves.',
        fr: 'Des réceptions et des défenses plus propres, moins de fautes. Des attaques et des services plus doux.',
      },
    } as Record<Stance, L>,
    setPoint: { en: 'SET POINT', fr: 'BALLE DE SET' } as L,
    passiveOn: { en: 'Always on', fr: 'Toujours en jeu' } as L,
    ready: { en: 'Ready: tap to use', fr: 'Prêt : touche pour l’utiliser' } as L,
    readyTimeout: { en: 'Ready: costs one timeout', fr: 'Prêt : coûte un temps mort' } as L,
    queued: { en: 'Called: at the next whistle', fr: 'Demandé : au prochain coup de sifflet' } as L,
    running: { en: 'In effect: {n} more rallies', fr: 'En cours : encore {n} échanges' } as L,
    used: { en: 'Used', fr: 'Utilisé' } as L,
    noTimeoutLeft: { en: 'No timeout left', fr: 'Plus de temps mort' } as L,
    badgeShort: {
      tacticalTimeout: { en: 'Freeze their momentum, sharpen your defense.', fr: 'Gèle leur élan, renforce ta défense.' },
      inspiringSpeech: { en: 'Five rallies without fatigue, morale up.', fr: 'Cinq échanges sans fatigue, moral en hausse.' },
      espritDeCorps: { en: 'Digs and blocks build team spirit.', fr: 'Défenses et contres soudent l’équipe.' },
      activeListener: { en: 'Errors cost half as much morale.', fr: 'Les fautes coûtent deux fois moins de moral.' },
      straightTalk: { en: 'Tension drops, fewer errors for 3 rallies.', fr: 'La tension chute, moins de fautes sur 3 échanges.' },
      roundTable: { en: '+15 team spirit, tension builds slower.', fr: '+15 d’esprit d’équipe, tension plus lente.' },
      benchOnFire: { en: 'Momentum gains are 30% bigger.', fr: 'Gains d’élan 30 % plus grands.' },
      secondWind: { en: '+25 stamina for your three most tired.', fr: '+25 d’endurance pour les trois plus fatiguées.' },
      balancedLeader: { en: 'One extra timeout this match.', fr: 'Un temps mort de plus pour ce match.' },
    } as Record<BadgeId, L>,
    eyeTension: {
      en: 'Tension is close to the limit. One more error and it boils over.',
      fr: 'La tension frôle la limite. Encore une faute et ça déborde.',
    } as L,
    eyeTired: { en: '{name} is running on empty: her level is dropping.', fr: '{name} est à bout de souffle : son niveau baisse.' } as L,
    eyeTiredSub: {
      en: '{name} is running on empty. Tap her, then a bench player, to bring on fresh legs.',
      fr: '{name} est à bout de souffle. Touche-la, puis une remplaçante, pour faire entrer des jambes fraîches.',
    } as L,
    eyeDown: { en: '{name} has lost confidence. She needs a lift.', fr: '{name} a perdu confiance. Elle a besoin d’un coup de pouce.' } as L,
    eyeMomentumLost: {
      en: 'They have the momentum. Something has to break their run.',
      fr: 'L’élan est pour elles. Il faut casser leur série.',
    } as L,
    eyeMomentum: { en: 'The momentum is yours: keep the pressure on.', fr: 'L’élan est pour toi : garde la pression.' } as L,
    eyeCalm: { en: 'Steady. Keep an eye on tension and tired legs.', fr: 'C’est stable. Garde un œil sur la tension et les jambes fatiguées.' } as L,
    leaveTitle: { en: 'Leave the match?', fr: 'Quitter le match ?' } as L,
    leaveBody: {
      en: 'A match in progress is not saved: you will come back to the preparation screen.',
      fr: 'Un match en cours n’est pas enregistré : tu reviendras à l’écran de préparation.',
    } as L,
    stay: { en: 'Keep playing', fr: 'Je reste' } as L,
    leave: { en: 'Leave', fr: 'Quitter' } as L,
    weServe: { en: 'First to 15. You serve first.', fr: 'Premier à 15. Tu sers en premier.' } as L,
    theyServe: { en: 'First to 15. They serve first.', fr: 'Premier à 15. Elles servent en premier.' } as L,
    callWon: {
      kill: { en: 'KILL!', fr: 'POINT !' },
      ace: { en: 'ACE!', fr: 'ACE !' },
      block: { en: 'BLOCK!', fr: 'CONTRE !' },
      serviceError: { en: 'SERVICE FAULT', fr: 'FAUTE DE SERVICE' },
      attackError: { en: 'THEIR ERROR', fr: 'FAUTE ADVERSE' },
    } as Record<PointReason, L>,
    callLost: {
      kill: { en: 'THEY SCORE', fr: 'POINT ADVERSE' },
      ace: { en: 'ACED', fr: 'ACE SUBI' },
      block: { en: 'BLOCKED', fr: 'CONTRÉE' },
      serviceError: { en: 'SERVICE FAULT', fr: 'FAUTE DE SERVICE' },
      attackError: { en: 'ATTACK ERROR', fr: 'FAUTE D’ATTAQUE' },
    } as Record<PointReason, L>,
    logWon: {
      kill: { en: 'Kill · {name}', fr: 'Attaque · {name}' },
      ace: { en: 'Ace · {name}', fr: 'Ace · {name}' },
      block: { en: 'Block · {name}', fr: 'Contre · {name}' },
      serviceError: { en: 'Their service fault', fr: 'Service adverse raté' },
      attackError: { en: 'Their attack error', fr: 'Attaque adverse ratée' },
    } as Record<PointReason, L>,
    logLost: {
      kill: { en: 'Their attack lands', fr: 'Leur attaque passe' },
      ace: { en: 'Aced · {name}', fr: 'Ace subi · {name}' },
      block: { en: 'Blocked · {name}', fr: 'Contrée · {name}' },
      serviceError: { en: 'Serve fault · {name}', fr: 'Service raté · {name}' },
      attackError: { en: 'Attack error · {name}', fr: 'Attaque ratée · {name}' },
    } as Record<PointReason, L>,
    tacticalSub: {
      en: 'Their momentum is frozen and your team is focused for 3 rallies.',
      fr: 'Leur élan est gelé et ton équipe est concentrée pendant 3 échanges.',
    } as L,
    crisisBanner: { en: 'High-stakes timeout', fr: 'Temps mort décisif' } as L,
    quickBanner: { en: 'It’s boiling over', fr: 'Ça déborde' } as L,
    crisisQuick: {
      en: 'No timeout left: you have a few seconds between two points.',
      fr: 'Plus de temps mort : tu as quelques secondes entre deux points.',
    } as L,
    crisisWhy: {
      tension: { en: 'The tension has boiled over. The team needs you.', fr: 'La tension a débordé. L’équipe a besoin de toi.' },
      errors: { en: 'The errors are piling up. The team needs you.', fr: 'Les fautes s’enchaînent. L’équipe a besoin de toi.' },
      streak: { en: 'Three points lost in a row. The team needs you.', fr: 'Trois points perdus d’affilée. L’équipe a besoin de toi.' },
      wobble: { en: 'A sloppy point, and heads are dropping. The team needs you.', fr: 'Un point brouillon, et les têtes se baissent. L’équipe a besoin de toi.' },
    } as Record<'tension' | 'errors' | 'streak' | 'wobble', L>,
    won: { en: 'Set and match!', fr: 'Set et match !' } as L,
    lost: { en: 'The set slips away', fr: 'Le set s’échappe' } as L,
  },

  timeout: {
    header: { en: 'High-stakes timeout', fr: 'Temps mort décisif' } as L,
    quickHeader: { en: 'A quick word between points', fr: 'Un mot rapide entre deux points' } as L,
    inHuddle: { en: 'In the huddle', fr: 'Dans le cercle' } as L,
    note: {
      en: 'You have thirty seconds. Timeouts left after this one: {n}.',
      fr: 'Tu as trente secondes. Temps morts restants après celui-ci : {n}.',
    } as L,
    quickNote: {
      en: 'No timeout left: only one thing you can say, and it will carry half as far.',
      fr: 'Plus de temps mort : tu ne peux dire qu’une chose, et elle portera deux fois moins.',
    } as L,
    turn: { en: 'Exchange {n} of {total}', fr: 'Échange {n} sur {total}' } as L,
    prompt: { en: 'What do you say?', fr: 'Que dis-tu ?' } as L,
    promptNext: { en: 'And now?', fr: 'Et maintenant ?' } as L,
    you: { en: 'You', fr: 'Toi' } as L,
    rating: {
      great: { en: 'The right words at the right time', fr: 'Les bons mots au bon moment' },
      ok: { en: 'It helps a little', fr: 'Ça aide un peu' },
      poor: { en: 'That backfired', fr: 'Ça se retourne contre toi' },
    } as Record<'great' | 'ok' | 'poor', L>,
    teamMorale: { en: 'Team morale', fr: 'Moral de l’équipe' } as L,
    noChange: { en: 'Nothing changes', fr: 'Rien ne change' } as L,
    next: { en: 'Continue', fr: 'Continuer' } as L,
    back: { en: 'Back on court', fr: 'Retour au terrain' } as L,
  },

  post: {
    victory: { en: 'Victory', fr: 'Victoire' } as L,
    defeat: { en: 'Defeat', fr: 'Défaite' } as L,
    sheet: { en: 'Match sheet', fr: 'Feuille de match' } as L,
    mvp: { en: 'Player of the match', fr: 'Joueuse du match' } as L,
    mvpKills: { en: 'Kills', fr: 'Attaques' } as L,
    mvpAces: { en: 'Aces', fr: 'Aces' } as L,
    mvpBlocks: { en: 'Blocks', fr: 'Contres' } as L,
    kills: { en: 'Kills', fr: 'Attaques gagnantes' } as L,
    aces: { en: 'Aces', fr: 'Aces' } as L,
    blocks: { en: 'Blocks', fr: 'Contres gagnants' } as L,
    digs: { en: 'Digs', fr: 'Défenses réussies' } as L,
    gifts: { en: 'Points from their errors', fr: 'Points sur fautes adverses' } as L,
    errors: { en: 'Points lost on our own touch', fr: 'Points perdus sur nos touches' } as L,
    bestRun: { en: 'Best run of points', fr: 'Meilleure série de points' } as L,
    tensionPeak: { en: 'Highest tension', fr: 'Tension maximale' } as L,
    leadership: { en: 'Your leadership', fr: 'Ton leadership' } as L,
    unused: { en: 'Not used in this match.', fr: 'Pas utilisé pendant ce match.' } as L,
    feedback: {
      empathy: {
        good: {
          en: 'You listened before you fixed. A player who feels heard gets back into the match faster.',
          fr: 'Tu as écouté avant de corriger. Une joueuse qui se sent entendue revient plus vite dans le match.',
        },
        mixed: {
          en: 'Kind words calmed things down, but comfort alone did not tell anyone what to do next.',
          fr: 'Les mots gentils ont apaisé les choses, mais le réconfort seul n’a dit à personne quoi faire ensuite.',
        },
        poor: {
          en: 'Listening is a strength, but that moment needed a limit first. Empathy lands best once things are calm.',
          fr: 'Écouter est une force, mais ce moment demandait d’abord une limite. L’empathie porte mieux une fois le calme revenu.',
        },
      },
      assertive: {
        good: {
          en: 'Clear, about the play and never about the person. That is being direct at its best.',
          fr: 'Clair, sur le jeu et jamais sur la personne. C’est le franc-parler dans ce qu’il a de meilleur.',
        },
        mixed: {
          en: 'Your call was clear, but nobody got to answer. Directness works better with a question attached.',
          fr: 'Ta consigne était claire, mais personne n’a pu répondre. Le franc-parler marche mieux accompagné d’une question.',
        },
        poor: {
          en: 'Firm turned into harsh. An order can stop a behaviour; it rarely changes how someone feels.',
          fr: 'Ferme est devenu dur. Un ordre peut arrêter un comportement ; il change rarement ce que quelqu’un ressent.',
        },
      },
      debate: {
        good: {
          en: 'Each voice had its turn and its time limit, and then you concluded. That is a debate that builds a team.',
          fr: 'Chaque voix a eu son tour et son temps, puis tu as conclu. Voilà un débat qui construit une équipe.',
        },
        mixed: {
          en: 'It was good to hear the team, but a debate needs an ending: someone has to conclude.',
          fr: 'C’était bien d’écouter l’équipe, mais un débat a besoin d’une fin : il faut que quelqu’un conclue.',
        },
        poor: {
          en: 'An open question in a heated moment put a player on trial. Set the frame first: who speaks, how long, about what.',
          fr: 'Une question ouverte à chaud a mis une joueuse en accusation. Pose d’abord le cadre : qui parle, combien de temps, sur quoi.',
        },
      },
    } as Record<StyleId, Record<'good' | 'mixed' | 'poor', L>>,
    noTalk: {
      en: 'No crisis in this match: the group stayed calm. Keep watching tension all the same.',
      fr: 'Aucune crise pendant ce match : le groupe est resté serein. Continue de surveiller la tension.',
    } as L,
    balanced: {
      en: 'You used more than one style well. Knowing which one a moment calls for is the real skill.',
      fr: 'Tu as bien utilisé plusieurs styles. Savoir lequel le moment réclame, c’est ça le vrai talent.',
    } as L,
    oneNote: {
      en: 'You leaned on a single style. Different moments need different voices: try another next time.',
      fr: 'Tu t’es appuyée sur un seul style. Chaque moment demande une voix différente : essaie-en un autre la prochaine fois.',
    } as L,
    oneGood: {
      en: 'One style worked for you today. Next time, watch what the moment needs before you choose.',
      fr: 'Un style t’a réussi aujourd’hui. La prochaine fois, regarde ce que le moment demande avant de choisir.',
    } as L,
    keepTrying: {
      en: 'Hard moments, and not the easiest answers. Ask yourself first: does she need to be heard, or to know what to do?',
      fr: 'Des moments difficiles, et pas les réponses les plus simples. Demande-toi d’abord : a-t-elle besoin d’être écoutée, ou de savoir quoi faire ?',
    } as L,
    badges: { en: 'Badges', fr: 'Badges' } as L,
    newBadge: { en: 'New badge', fr: 'Nouveau badge' } as L,
    allBadges: { en: 'You have earned every badge. Respect.', fr: 'Tu as gagné tous les badges. Respect.' } as L,
    squad: { en: 'Before the next match', fr: 'Avant le prochain match' } as L,
    tired: { en: 'Tired legs: {names}', fr: 'Jambes lourdes : {names}' } as L,
    fresh: { en: 'Everyone is fresh.', fr: 'Tout le monde est en forme.' } as L,
    low: { en: 'Lowest morale: {name} ({n})', fr: 'Moral le plus bas : {name} ({n})' } as L,
    rest: {
      en: 'A match on the bench restores much more stamina than a match on court.',
      fr: 'Un match sur le banc rend bien plus d’endurance qu’un match sur le terrain.',
    } as L,
    next: { en: 'Next: {opp}', fr: 'Suivant : {opp}' } as L,
    toSummary: { en: 'Season review', fr: 'Bilan de la saison' } as L,
    toMenu: { en: 'Back to menu', fr: 'Retour au menu' } as L,
    season: {
      over: { en: 'End of season', fr: 'Fin de saison' } as L,
      record: { en: 'Won – lost', fr: 'Gagnés – perdus' } as L,
      badges: { en: 'Badges', fr: 'Badges' } as L,
      style: { en: 'Your leadership this season', fr: 'Ton leadership cette saison' } as L,
      champions: {
        name: { en: 'Champions!', fr: 'Championnes !' },
        line: {
          en: 'Les Comètes finish top of the league. They will remember this season, and who coached them through it.',
          fr: 'Les Comètes terminent en tête du championnat. Elles se souviendront de cette saison, et de celle qui les a guidées.',
        },
      } as Titled,
      podium: {
        name: { en: 'On the podium', fr: 'Sur le podium' },
        line: {
          en: 'More wins than losses, and a team that knows how to talk to itself. A fine season.',
          fr: 'Plus de victoires que de défaites, et une équipe qui sait se parler. Une belle saison.',
        },
      } as Titled,
      midTable: {
        name: { en: 'Heads held high', fr: 'La tête haute' },
        line: {
          en: 'Not every match went your way, but the group held together. There is something to build on.',
          fr: 'Tous les matchs n’ont pas tourné en ta faveur, mais le groupe a tenu. Il y a de quoi construire.',
        },
      } as Titled,
      building: {
        name: { en: 'A season to build on', fr: 'Une saison pour construire' },
        line: {
          en: 'The results were tough. The best coaches all had a first season like this one: start again with what you learned.',
          fr: 'Les résultats ont été durs. Les meilleures coachs ont toutes connu une première saison comme celle-ci : repars avec ce que tu as appris.',
        },
      } as Titled,
    },
    profile: {
      empathy: {
        name: { en: 'The Listener', fr: 'Celle qui écoute' },
        line: {
          en: 'Your players know you will hear them out. Your next step: follow the listening with one clear ask.',
          fr: 'Tes joueuses savent que tu les écouteras jusqu’au bout. Ta prochaine étape : faire suivre l’écoute d’une demande claire.',
        },
      },
      assertive: {
        name: { en: 'The Straight Talker', fr: 'Celle qui parle franc' },
        line: {
          en: 'With you, everyone knows where they stand. Your next step: leave room for an answer after the call.',
          fr: 'Avec toi, chacune sait où elle en est. Ta prochaine étape : laisser la place à une réponse après la consigne.',
        },
      },
      debate: {
        name: { en: 'The Mediator', fr: 'La médiatrice' },
        line: {
          en: 'You make the team think together. Your next step: dare to close the debate and decide.',
          fr: 'Tu fais réfléchir l’équipe ensemble. Ta prochaine étape : oser clore le débat et trancher.',
        },
      },
      balanced: {
        name: { en: 'The Balanced Leader', fr: 'La leader équilibrée' },
        line: {
          en: 'You listen, you decide and you let the team speak, each at the right moment. That is the whole job.',
          fr: 'Tu écoutes, tu tranches et tu laisses l’équipe s’exprimer, chaque chose au bon moment. C’est tout le métier.',
        },
      },
      searching: {
        name: { en: 'Still finding your voice', fr: 'Encore à la recherche de ta voix' },
        line: {
          en: 'The timeouts were hard this season. Before you speak, ask yourself what the player in front of you needs most.',
          fr: 'Les temps morts ont été difficiles cette saison. Avant de parler, demande-toi de quoi la joueuse en face de toi a le plus besoin.',
        },
      },
    } as Record<StyleId | 'balanced' | 'searching', Titled>,
  },
};
