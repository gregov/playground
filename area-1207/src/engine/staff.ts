/* The scientists and engineers as people: a name each, and the project or job each one is on. The rules go by the
 * numbers (how many there are, in `staff`, and how many are on each project and job), and those stay the truth; the
 * people are kept in step with them whenever they are asked for. Someone new gets a name; someone let go, or taken
 * off a project, is the one who matters least to the rest: a free one, the last on the list; and the people who were
 * not touched keep what they were on. A person can also be moved by name, which moves the numbers with them. */

import type { Base, Person, World } from '../state/types.ts';
import { FIRST_NAMES, LAST_NAMES } from './mission.ts';
import { atWork, freeEngineers, freeScientists, setEngineers, setScientists } from './tech.ts';
import { here } from './here.ts';

export type StaffKind = 'scientist' | 'engineer';

const listOf = (kind: StaffKind): 'scientists' | 'engineers' => (kind === 'scientist' ? 'scientists' : 'engineers');

/** What there is to be on, with how many are on each: the projects in hand, or the jobs on the benches. A job is
 *  known by what it makes and which of the jobs making that it is: "alloyVest#0", "alloyVest#1". */
export function postsOf(base: Base, kind: StaffKind): { key: string; name: string; n: number }[] {
  if (kind === 'scientist') return base.research.map((p) => ({ key: p.id, name: p.id, n: p.scientists }));
  const seen: Record<string, number> = {};
  return base.jobs.map((j) => {
    const k = seen[j.id] ?? 0;
    seen[j.id] = k + 1;
    return { key: `${j.id}#${k}`, name: j.id, n: j.engineers };
  });
}

/** A name for someone new at a base, picked from the count of names given out there, so that the same campaign
 *  names the same people. None of the surnames in `taken`, as far as the list allows. */
function newName(base: Base, taken: Set<string>): string {
  for (let tries = 0; tries < LAST_NAMES.length; tries++) {
    const k = (base.named = (base.named ?? 0) + 1);
    const h = Math.imul(base.id * 7919 + k, 2654435761) >>> 0;
    const surname = LAST_NAMES[h % LAST_NAMES.length]!;
    if (taken.has(surname) && tries < LAST_NAMES.length - 1) continue;
    return `${FIRST_NAMES[(h >>> 8) % FIRST_NAMES.length]!} ${surname}`;
  }
  return 'Someone new';
}

/** The scientists or engineers at this base, by name, each with what they are on, brought into step with the numbers
 *  first. */
export function crew(world: World, kind: StaffKind): Person[] {
  const base = here(world);
  base.people ??= { scientists: [], engineers: [] };
  const list = base.people[listOf(kind)];
  const count = base.staff[listOf(kind)];
  const posts = postsOf(base, kind);
  const wanted = new Map(posts.map((p) => [p.key, p.n]));
  // off what is no longer there, and off what has fewer on it than they are, the last ones first
  for (const p of list) if (p.on !== null && !wanted.has(p.on)) p.on = null;
  for (const post of posts) {
    const on = list.filter((p) => p.on === post.key);
    for (const p of on.slice(post.n)) p.on = null;
  }
  // as many as there are: the free ones go first, from the end of the list
  while (list.length > count) {
    let at = list.map((p) => p.on).lastIndexOf(null);
    if (at < 0) at = list.length - 1;
    list.splice(at, 1);
  }
  // no surname twice among the people here and the operatives, as far as the names go round
  const surname = (name: string): string => name.split(' ').pop()!;
  const taken = new Set([
    ...base.people.scientists.map((p) => surname(p.name)), ...base.people.engineers.map((p) => surname(p.name)),
    ...world.soldiers.filter((s) => s.alive).map((s) => surname(s.name)),
  ]);
  while (list.length < count) {
    const name = newName(base, taken);
    taken.add(surname(name));
    list.push({ name, on: null });
  }
  // and onto what has more on it than there are people, the first free ones first
  for (const post of posts) {
    let short = post.n - list.filter((p) => p.on === post.key).length;
    for (const p of list) {
      if (short <= 0) break;
      if (p.on === null) {
        p.on = post.key;
        short--;
      }
    }
  }
  return list;
}

/** Whether each free person has a bench to work at: the scientists or engineers beyond the benches have none. Gives,
 *  for each person in the list, 'on' (at work on something), 'free' (at a bench with nothing to do) or 'none'. */
export function benches(world: World, kind: StaffKind): ('on' | 'free' | 'none')[] {
  const list = crew(world, kind);
  let spare = kind === 'scientist' ? freeScientists(world) : freeEngineers(world);
  return list.map((p) => (p.on !== null ? 'on' : spare-- > 0 ? 'free' : 'none'));
}

/** Moves someone, by their place in the list, onto a project or job (by its key), or off everything (null). */
export function moveStaff(world: World, kind: StaffKind, index: number, to: string | null): string | null {
  const list = crew(world, kind);
  const person = list[index];
  if (!person) return 'Nobody of that name';
  if (person.on === to) return null;
  const posts = postsOf(here(world), kind);
  const target = to === null ? null : posts.find((p) => p.key === to);
  if (to !== null && !target) return kind === 'scientist' ? 'No such project in hand' : 'No such job on the benches';
  const room = kind === 'scientist' ? freeScientists(world) : freeEngineers(world);
  if (person.on === null && target && room <= 0) {
    return `No bench for them: ${atWork(world)[listOf(kind)] < here(world).staff[listOf(kind)] ? `build another ${kind === 'scientist' ? 'laboratory' : 'workshop'}` : 'every bench is taken'}`;
  }
  const set = (key: string, by: number): void => {
    const at = posts.findIndex((p) => p.key === key);
    if (at < 0) return;
    if (kind === 'scientist') setScientists(world, key, posts[at]!.n + by);
    else setEngineers(world, at, posts[at]!.n + by);
  };
  if (person.on !== null) set(person.on, -1);
  if (target) set(target.key, 1);
  person.on = to;
  crew(world, kind);
  return null;
}

/** Takes one free person off the list, for someone sent to another base: their name, or null if the list does not
 *  know of one. The numbers are the caller's to change. */
export function sendOff(base: Base, kind: StaffKind): string | null {
  const list = base.people?.[listOf(kind)];
  if (!list) return null;
  const at = list.map((p) => p.on).lastIndexOf(null);
  if (at < 0) return null;
  return list.splice(at, 1)[0]!.name;
}
