'use strict';
/* Signal Decay: plays whole campaigns with the JS rules, to shake out crashes and broken rules (a port of
 * playground-native/decay/test/sim.c, with its bots and its own random numbers).
 *   node tests/signal-decay/sim.js [runs] [bot] [dump]
 * Without "bot" the choices are random; with it, a greedy player: shoot what is in line, crack the vault, go home.
 * With "dump" it also prints the state as the C harness of parity.sh does, line for line. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* the game files in one context, as the page's <script> tags share one global scope */
const store = new Map();
const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
};
const context = vm.createContext({ console, localStorage });
for (const f of ['decay.js', 'rules.js', 'mapgen.js', 'ship.js', 'save.js']) {
    const file = path.join(__dirname, '..', '..', 'signal-decay', 'js', f);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
}

/* Compiled inside the context, so it sees the game's globals (its consts too). */
function sim(runs, bot, dump, write) {
    'use strict';
    const r = { rng: 12345 };

    function check(b) {
        for (let i = 0; i < b.nunits; i++) {
            const t = b.units[i];
            if (!t.alive || t.escaped) continue;
            if (!in_map(b, t.x, t.y)) throw new Error(`unit ${i} off the map`);
            if (t.hp <= 0 || t.hp > t.maxhp) throw new Error(`unit ${i} hp ${t.hp}/${t.maxhp}`);
            for (let j = i + 1; j < b.nunits; j++) {
                const o = b.units[j];
                if (o.alive && !o.escaped && o.x === t.x && o.y === t.y) throw new Error(`units ${i} and ${j} share a cell`);
            }
        }
        if (b.nhand > HAND_MAX || b.ndraw > MAX_PILE || b.ndiscard > MAX_PILE) throw new Error('piles');
    }

    function crew(b, u) { return b.units[u].alive && !b.units[u].escaped && UNITS[b.units[u].kind].crew; }

    function random_turn(b) {
        for (let step = 0; step < 30 && !b.end; step++) {
            const u = rnd_to(r, b.nunits);
            if (!crew(b, u)) continue;
            const what = rnd_to(r, 4), dir = rnd_to(r, 4);
            if (what === 0) {
                const dist = new_grid(0);
                reach(b, u, dist);
                const x = rnd_to(r, b.w), y = rnd_to(r, b.h);
                if (dist[y][x] > 0) do_move(b, u, x, y);
            } else if (what === 1 && b.nhand) {
                const h = rnd_to(r, b.nhand);
                if (can_play(b, u, h, dir, null)) play_card(b, u, h, dir);
            } else if (what === 2) {
                if (can_act(b, u, ACT_ROLE, dir, null)) do_act(b, u, ACT_ROLE, dir);
            } else if (can_act(b, u, ACT_INTERACT, dir, null)) do_act(b, u, ACT_INTERACT, dir);
            check(b);
        }
    }

    /* ------------------------------------------------------------------ the greedy bot */
    function danger(b, d) {
        for (let y = 0; y < MAP_MAX; y++)
            for (let x = 0; x < MAP_MAX; x++) d[y][x] = false;
        for (let i = 0; i < b.nunits; i++) {
            const t = b.units[i];
            if (!t.alive || UNITS[t.kind].crew || t.attack === DIR_NONE || t.off) continue;
            let x = t.x, y = t.y;
            for (let k = 0; k < MAP_MAX * 2; k++) {
                if (edge_blocks(b, x, y, t.attack) && edge_kind(b, x, y, t.attack) !== W_DOOR) break;
                x += DX[t.attack], y += DY[t.attack];
                if (!in_map(b, x, y)) break;
                d[y][x] = true;
                if (PROPS[b.prop[y][x]].cover === 2) break;
            }
        }
        for (let i = 0; i < b.nmeteor; i++) d[b.meteor[i][1]][b.meteor[i][0]] = true;
        for (let y = 0; y < b.h; y++)
            for (let x = 0; x < b.w; x++)
                if (b.fire[y][x] || b.floor[y][x] === F_ELECTRIC || vent_pull(b, x, y) !== DIR_NONE) d[y][x] = true;
    }

    /* walking distance to the nearest cell next to a target prop (or to the dock) */
    function goal_map(b, home, g) {
        const qx = [], qy = [];
        let head = 0, tail = 0;
        for (let y = 0; y < MAP_MAX; y++)
            for (let x = 0; x < MAP_MAX; x++) g[y][x] = 99;
        for (let y = 0; y < b.h; y++)
            for (let x = 0; x < b.w; x++) {
                let goal = home ? b.floor[y][x] === F_DOCK : false;
                if (!home) {
                    for (let d = 0; d < 4; d++) {
                        const nx = x + DX[d], ny = y + DY[d];
                        if (!in_map(b, nx, ny) || edge_blocks(b, x, y, d)) continue;
                        const p = b.prop[ny][nx];
                        goal = goal || p === P_VAULT || p === P_POD || p === P_FUEL || (p === P_VAULT_OPEN && b.gauge <= 3);
                    }
                }
                if (goal && !PROPS[b.prop[y][x]].blocks) { g[y][x] = 0; qx[tail] = x, qy[tail++] = y; }
            }
        while (head < tail) {
            const x = qx[head], y = qy[head++];
            for (let d = 0; d < 4; d++) {
                const nx = x + DX[d], ny = y + DY[d];
                if (!in_map(b, nx, ny) || g[ny][nx] <= g[y][x] + 1 || edge_blocks(b, x, y, d)) continue;
                if (b.floor[ny][nx] === F_BREACH || PROPS[b.prop[ny][nx]].blocks) continue;
                g[ny][nx] = g[y][x] + 1;
                qx[tail] = nx, qy[tail++] = ny;
            }
        }
    }

    function bot_shoot(b, u) {
        for (let h = 0; h < b.nhand; h++) {
            if (CARDS[b.hand[h]].aim !== AIM_LINE || b.hand[h] === C_COOLANT) continue;
            for (let d = 0; d < 4; d++) {
                const hit = {};
                trace(b, b.units[u].x, b.units[u].y, d, b.hand[h] === C_CUTTER ? 3 : MAP_MAX * 2, hit);
                const hu = hit.hit_unit;
                if (hu < 0 || crew(b, hu) || !b.units[hu].alive) continue;
                if (can_play(b, u, h, d, null)) { play_card(b, u, h, d); return true; }
            }
        }
        return false;
    }

    function bot_use(b, u) {
        for (let d = 0; d < 4; d++) {
            const n = interact_name(b, u, d);
            if (!n || n.includes('door') || n.includes('airlock') || n.includes('power')) continue;
            if (n === 'Push deeper' && b.gauge > 3) continue;
            if (can_act(b, u, ACT_INTERACT, d, null)) { do_act(b, u, ACT_INTERACT, d); return true; }
        }
        return false;
    }

    function bot_move(b, u, home) {
        const dist = new_grid(0), g = new_grid(0), d = new_grid(false);
        if (b.units[u].ap < 1) return false;
        reach(b, u, dist);
        goal_map(b, home, g);
        danger(b, d);
        const ux = b.units[u].x, uy = b.units[u].y;
        let best = g[uy][ux] * 10 + (d[uy][ux] ? 25 : 0), bx = -1, by = -1;
        for (let y = 0; y < b.h; y++)
            for (let x = 0; x < b.w; x++) {
                if (dist[y][x] <= 0) continue;
                const s = g[y][x] * 10 + (d[y][x] ? 25 : 0) + (b.floor[y][x] === F_ICE ? 5 : 0);
                if (s < best) best = s, bx = x, by = y;
            }
        return bx >= 0 && do_move(b, u, bx, by);
    }

    function bot_turn(b) {
        const home = b.gauge >= 4 || b.air <= 4 || (b.gauge < 0 && b.round > 12);
        for (let u = 0; u < b.nunits && !b.end; u++) {
            if (!crew(b, u)) continue;
            for (let k = 0; k < 6 && b.units[u].ap > 0 && !b.end; k++) {
                if (bot_shoot(b, u) || bot_use(b, u)) continue;
                if (b.units[u].kind === U_MEDIC && b.units[u].hp < b.units[u].maxhp && do_act(b, u, ACT_ROLE, DIR_NONE)) continue;
                if (!bot_move(b, u, home)) break;
            }
            check(b);
        }
        /* everyone home: leave */
        let out = 0, docked = 0;
        for (let u = 0; u < b.nunits; u++)
            if (crew(b, u)) { out++; if (on_dock(b, u)) docked++; }
        if (home && out && docked === out) extract(b);
    }

    function bot_ship(c) {
        const order = [M_HYDRO, M_SOLAR, M_REACTOR, M_COMMS, M_SMELTER, M_WORKSHOP, M_MEDBAY, M_PATCHING];
        for (let i = 0; i < NUM_MODULES; i++)
            if (can_repair(c, order[i], null)) repair(c, order[i]);
        for (let i = 0; i < NUM_MODULES; i++)
            if (c.online[order[i]] && !c.powered[order[i]]) toggle_power(c, order[i]);
        /* three crew at least, one of each kind when it can */
        for (let kind = U_ENGINEER; kind <= U_MEDIC && c.ncrew < MAX_SQUAD; kind++) {
            let have = false;
            for (let i = 0; i < c.ncrew; i++) have = have || c.crew[i].kind === kind;
            if (!have && can_recruit(c, null)) recruit(c, kind);
        }
        /* the fittest three go */
        for (let i = 0; i < c.ncrew; i++) c.crew[i].squad = false;
        for (let i = 0; i < c.ncrew; i++) toggle_squad(c, i, null);
        set_lab(c, 0);
        for (let s = 0; s < NUM_STATIONS; s++) c.station[s] = 0;
        if (working(c, M_COMMS)) toggle_station(c, S_COMMS);
        set_lab(c, 1);
        toggle_station(c, S_PATCHING);
        toggle_station(c, S_MEDBAY);
        toggle_station(c, S_REACTOR);
        if (c.project < 0)
            for (let rr = 0; rr < R_COUNT; rr++)
                if (can_research(c, rr, null)) { start_research(c, rr); break; }
        for (let i = 0; i < 3; i++) buy_card(c, i);
        for (let i = 0; i < c.ndeck; i++)
            if (c.deck[i] === C_SHORT || c.deck[i] === C_TRAUMA) { purge_card(c, i); break; }
    }

    /* printf's %.1f: a tie rounds to even, where toFixed rounds it up (at one decimal only quarters can tie) */
    function fmt1(v) {
        if (Number.isInteger(v * 4) && !Number.isInteger(v * 2) && (v * 4) % 4 === 1) return (Math.floor(v) + 0.2).toFixed(1);
        return v.toFixed(1);
    }

    function round_line(b) {
        return `R ${b.round} ${b.rng} ${b.end} ${b.nunits} ${b.nhand} ${b.ndraw} ${b.ndiscard} ${b.nlog} ${b.air} ${b.gauge}`;
    }

    let won = 0, won_cycles = 0, drifts = 0, battles = 0, rounds = 0, extracted = 0, cycles = 0;
    const b = new_battle();
    for (let run = 0; run < runs; run++) {
        const c = new_campaign();
        campaign_new(c, (run * 977 + 3) >>> 0);
        while (!c.over) {
            if (bot) bot_ship(c);
            else
                for (let k = 0; k < 6; k++) {
                    const m = rnd_to(r, NUM_MODULES);
                    if (can_repair(c, m, null)) repair(c, m);
                    toggle_power(c, rnd_to(r, NUM_MODULES));
                    toggle_station(c, rnd_to(r, NUM_STATIONS));
                    buy_card(c, rnd_to(r, 3));
                    toggle_squad(c, rnd_to(r, MAX_ROSTER + 1) - 1, null);
                    if (rnd_to(r, 4) === 0) recruit(c, U_ENGINEER + rnd_to(r, 3));
                    set_lab(c, rnd_to(r, 3));
                    start_research(c, rnd_to(r, R_COUNT));
                }
            if (can_signal(c, null)) { send_signal(c); break; }
            let sector = -1;
            for (let s = 0; s < NUM_SECTORS; s++)
                if (can_launch(c, (s + run + c.cycle) % NUM_SECTORS, null)) { sector = (s + run + c.cycle) % NUM_SECTORS; break; }
            if (sector < 0 && !crew_alive(c)) {
                /* nobody aboard to go: free a tech and give them the gear, as the Crew screen offers */
                if (!c.techs) throw new Error('stuck: no crew, no techs, and not over');
                set_lab(c, 0);
                for (let s = 0; s < NUM_STATIONS; s++) c.station[s] = 0;
                recruit(c, U_ENGINEER + rnd_to(r, 3));
                continue;
            }
            if (sector < 0) {
                /* no sector can be boarded: wait a cycle, as the ship screen offers */
                if (!must_drift(c)) throw new Error('stuck: no sector, and no drift');
                drift_cycle(c);
                if (dump) write('C ' + JSON.stringify(c));
                drifts++;
                continue;
            }
            battle_make(b, c, sector);
            if (dump) write('B ' + JSON.stringify(b));
            check(b);
            battles++;
            while (!b.end && b.round < 40) {
                if (bot) bot_turn(b);
                else {
                    random_turn(b);
                    for (let i = 0; i < b.nunits; i++)
                        if (!b.end && b.units[i].alive && on_dock(b, i) && (b.gauge >= 5 || b.round > 14)) extract(b);
                }
                if (!b.end) battle_end_turn(b);
                b.nflash = 0;
                check(b);
                rounds++;
                if (dump) write(round_line(b));
            }
            if (!b.end) extract(b);
            if (b.end === END_EXTRACTED && crew_left(b) === 0) extracted++;
            after_mission(c, b);
            if (dump) { write('B ' + JSON.stringify(b)); write('C ' + JSON.stringify(c)); }
            /* a save comes back exactly as it went */
            const back = new_campaign();
            if (!campaign_valid(c) || !save_campaign(c) || !load_campaign(back) || JSON.stringify(back) !== JSON.stringify(c))
                throw new Error('save and load do not round-trip');
        }
        if (c.won) won++;
        won_cycles += c.won ? c.cycle : 0;
        cycles += c.cycle;
        if (dump) write('C ' + JSON.stringify(c));
    }
    write(`${runs} campaigns, ${battles} battles (${extracted} extracted), ${rounds} rounds, ${drifts} cycles drifted, ` +
          `${won} won (on cycle ${fmt1(won ? won_cycles / won : 0)}), ${fmt1(cycles / runs)} cycles on average`);
}

const args = process.argv.slice(2);
const runs = args.length > 0 ? parseInt(args[0], 10) || 0 : 50;
let pending = [];
function write(line) {
    pending.push(line);
    if (pending.length >= 256) { fs.writeSync(1, pending.join('\n') + '\n'); pending = []; }
}
vm.runInContext('(' + sim.toString() + ')', context)(runs, args[1] === 'bot', args.includes('dump'), write);
if (pending.length) fs.writeSync(1, pending.join('\n') + '\n');
