/** Every number the match simulation runs on, in one place. */
export const TUNING = {
  // ── how a player's condition scales her skills
  /** Stamina at or above this costs nothing. */
  staminaComfort: 50,
  /** Skill multiplier at zero stamina. */
  staminaFloor: 0.68,
  /** Skill multiplier at 0 and at 100 morale. */
  moraleLow: 0.86,
  moraleHigh: 1.1,

  // ── serve
  serveFault: 0.1,
  serveBase: 3.2,
  servePerAttack: 0.42,
  /** Added to the receiver's roll: receiving is easier than serving. */
  receiveBias: 1.6,
  /** The bigger this is, the rarer aces are. */
  aceOffset: 3.5,

  // ── set and attack
  setterBonus: 0.12,
  attackError: 0.08,
  attackErrorPoorSet: 0.1,
  /** How much a perfect set adds over a broken one. */
  setWeight: 0.42,
  setFloor: 0.64,

  // ── block and dig
  stuffBase: 0.065,
  stuffPerPoint: 0.035,
  stuffMax: 0.3,
  touchChance: 0.28,
  touchCost: 1.2,
  /** Logistic scale: attack minus dig, divided by this, gives the odds of a kill. */
  killScale: 2.3,
  /** Shifts every attack-versus-dig duel a little toward the attacker. */
  killBias: 0.5,

  // ── tension: how it hurts
  tensionErrors: 0.08,
  tensionSet: 0.14,
  tensionCoordination: 0.13,

  // ── tension: how it moves
  tensionOwnError: 12,
  tensionStuffed: 8,
  tensionAced: 10,
  tensionOppKill: 4,
  tensionStreakStep: 2,
  tensionWonPoint: -2.5,
  tensionLongRallyWon: -2,
  tensionStart: 24,

  // ── momentum
  momentum: { kill: 9, ace: 12, block: 13, oppError: 6, longRally: 5, streakStep: 2 },
  momentumDecay: 0.07,
  momentumOnAttack: 0.01,

  // ── morale
  moraleScorer: 2.5,
  moraleTeamWon: 0.35,
  moraleError: -5,
  moraleTeamLost: -0.6,

  /** Stamina a player on the bench gets back after each rally. */
  benchRecovery: 0.6,
  /** Morale a player gains when she is sent on. */
  subMorale: 3,

  // ── stamina drain per action
  drain: { rally: 0.42, serve: 0.7, receive: 0.8, set: 0.4, attack: 1.5, block: 0.35, dig: 0.9 },

  // ── game plan (stance)
  stance: {
    attack: { attack: 1.5, defense: -0.6, error: 0.022, serve: 0.8, drain: 1.2 },
    balanced: { attack: 0, defense: 0, error: 0, serve: 0, drain: 1 },
    safe: { attack: -1.2, defense: 0.75, error: -0.02, serve: -0.6, drain: 0.95 },
  },

  // ── crises (high-stakes timeouts)
  crisisTension: 58,
  crisisErrorStreak: 2,
  crisisLostStreak: 3,
  crisisCooldown: 5,
  /** If a set reaches this many rallies without a timeout, the next point lost on our own touch starts one. */
  crisisWobbleFrom: 12,
  crisisMax: 3,
  /** Stopping play calms things a little by itself, before anyone speaks. */
  timeoutRelief: -8,
  quickRelief: -3,
  /** Share of a choice's effects that land when there is no timeout left to talk properly. */
  quickHuddle: 0.5,

  // ── traits
  trait: {
    perfectionistErrors: 0.6,
    perfectionistMorale: 2,
    vocalLeaderMorale: 1.5,
    vocalLeaderStreakTension: 2,
    quietStrategistTension: 0.85,
    quietStrategistSulk: -0.8,
    hotHeadedAttack: 1.5,
    hotHeadedMomentum: 20,
    hotHeadedTension: 3,
    teamGlueTension: -0.6,
    clutchAttack: 2,
    clutchFrom: 10,
    rookieDrain: 0.7,
    rookieMorale: 2,
    freeSpiritSpread: 1.6,
    freeSpiritTension: -3,
  },

  // ── badges
  badge: {
    tacticalFreeze: 3,
    tacticalFocus: 3,
    tacticalTension: -8,
    focusDefense: 1.0,
    focusErrors: -0.03,
    speechRallies: 5,
    speechMorale: 4,
    espritSpirit: 0.5,
    espritMomentum: 4,
    espritTension: -2,
    listenerMorale: 0.5,
    listenerRecover: 1,
    straightTension: -22,
    straightRallies: 3,
    straightErrors: -0.045,
    roundTableSpirit: 15,
    roundTableTension: 0.8,
    benchMomentum: 1.3,
    secondWindStamina: 25,
  },

  // ── opponent quirks
  quirk: {
    scrappyDig: 1.4,
    fastServerFault: 0.17,
    wallTension: 5,
    intimidationTension: 1.3,
    championsMomentum: 0.7,
    championsNervesFrom: 12,
    championsNervesError: 0.05,
  },

  // ── between matches
  recoveryPlayed: 22,
  recoveryRested: 45,
  moraleWin: 4,
  moraleLoss: -4,
  moraleBenched: -4,
  spiritWin: 3,
} as const;
