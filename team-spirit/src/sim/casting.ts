import type { CastKey, CastRule, Scenario } from '../data/scenarios';
import type { Crisis, CourtPlayer } from './MatchEngine';

export type Cast = Record<CastKey, CourtPlayer>;

export interface CastingPool {
  court: CourtPlayer[];
  bench: CourtPlayer[];
  culpritId?: string;
}

/** Choose who plays each part of a scenario from the players actually there. Null if a part can't be filled. */
export function castScenario(scenario: Scenario, pool: CastingPool): Cast | null {
  const cast: Partial<Cast> = {};
  const taken = new Set<string>();
  for (const rule of scenario.cast) {
    const player = fillRole(rule, pool, taken);
    if (!player) return null;
    cast[rule.key] = player;
    taken.add(player.def.id);
  }
  return cast.a && cast.b ? (cast as Cast) : null;
}

function fillRole(rule: CastRule, pool: CastingPool, taken: Set<string>): CourtPlayer | undefined {
  const free = (rule.from === 'bench' ? pool.bench : pool.court).filter((p) => !taken.has(p.def.id));
  if (free.length === 0) return undefined;

  if (rule.pick === 'lastError') {
    const culprit = free.find((p) => p.def.id === pool.culpritId);
    if (culprit) return culprit;
  }
  if (rule.pick === 'captain') {
    const captain = free.find((p) => p.def.captain);
    if (captain) return captain;
  }
  if (rule.pick === 'lowMorale') {
    return [...free].sort((x, y) => x.morale - y.morale)[0];
  }
  if (rule.role) {
    const byRole = free.find((p) => p.def.role === rule.role);
    if (byRole) return byRole;
  }
  for (const trait of rule.traits ?? []) {
    const byTrait = free.find((p) => p.def.trait === trait);
    if (byTrait) return byTrait;
  }
  if (rule.strict) return undefined;
  // Nobody fits the part naturally: a stand-in captain is the most confident player, anyone else the least.
  const byMorale = [...free].sort((x, y) => x.morale - y.morale);
  return rule.pick === 'captain' ? byMorale[byMorale.length - 1] : byMorale[0];
}

/**
 * Pick the scene for a crisis: one that can be cast, preferably not seen yet this season,
 * and preferably one that matches how the last point was lost.
 */
export function pickScenario(
  scenarios: Scenario[],
  pool: CastingPool,
  crisis: Crisis,
  seen: readonly string[],
  rng: () => number = Math.random,
): { scenario: Scenario; cast: Cast } | null {
  const options: { scenario: Scenario; cast: Cast; weight: number }[] = [];
  for (const scenario of scenarios) {
    const cast = castScenario(scenario, { ...pool, culpritId: crisis.culpritId });
    if (!cast) continue;
    let weight = 1;
    if (!seen.includes(scenario.id)) weight *= 6;
    if (scenario.tags.includes(crisis.tag)) weight *= 3;
    options.push({ scenario, cast, weight });
  }
  if (options.length === 0) return null;
  let roll = rng() * options.reduce((sum, o) => sum + o.weight, 0);
  for (const option of options) {
    roll -= option.weight;
    if (roll <= 0) return option;
  }
  return options[options.length - 1];
}
