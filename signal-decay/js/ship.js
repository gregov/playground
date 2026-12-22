'use strict';
/* Signal Decay: the campaign (a port of ship.c). The ship's modules, the power they share, the techs at their stations
 * and in the lab, the crew roster, the deck, and what each cycle brings: a mission, a debris wave, the wounds healing,
 * the research going on, the signal growing.
 *
 * Out-parameters of the C: can_repair, can_research, can_recruit, toggle_squad, can_launch and can_signal take an
 * optional why object last; on a refusal why.text says why. fail() is in rules.js. */

function news(c, text) {
    if (c.nnews === 6) return;
    c.news[c.nnews++] = cut_to(text, 96);
}

function for_sale(card) { return CARDS[card].price > 0; }

function restock(c) {
    for (let i = 0; i < 3; i++) {
        let card;
        do card = rnd_to(c, C_COUNT);
        while (!for_sale(card) || card === C_ROUNDS);
        c.shop[i] = card;
    }
}

function max_techs(c) { return 4 + ((c.blueprints & BP_TECH) !== 0 ? 1 : 0); }

function has_research(c, r) { return ((c.researched >> r) & 1) !== 0; }

/* a new crew member, fit and green, with a name no one else aboard has */
function add_crew(c, kind) {
    if (c.ncrew >= MAX_ROSTER) return;
    const cr = new_crew();
    c.crew[c.ncrew] = cr;
    cr.kind = kind;
    cr.hp = cr.maxhp = UNITS[kind].hp;
    cr.move = UNITS[kind].move;
    cr.alive = true;
    cr.squad = squad_size(c) < MAX_SQUAD;
    for (let tries = 0; tries < 40; tries++) {
        /* the first name drawn first, then the last, as ship.c does */
        const first_name = FIRST[rnd_to(c, FIRST.length)];
        const last_name = LAST[rnd_to(c, LAST.length)];
        cr.name = cut_to(`${first_name} ${last_name}`, 20);
        let taken = false;
        const space = cr.name.indexOf(' ');
        const first = (space < 0 ? cr.name.length : space) + 1;   /* no two aboard share a first name */
        for (let i = 0; i < c.ncrew; i++) taken = taken || c.crew[i].name.slice(0, first) === cr.name.slice(0, first);
        for (let i = 0; i < c.nfallen; i++) taken = taken || c.fallen[i].name === cr.name;
        if (!taken) break;
    }
    c.ncrew++;
}

function crew_rank(cr) {
    return cr.missions >= 8 ? RANK_CHIEF : cr.missions >= 5 ? RANK_VETERAN : cr.missions >= 3 ? RANK_SPECIALIST :
           cr.missions >= 1 ? RANK_SPACER : RANK_RECRUIT;
}

/* alive and at least half well: fit for a mission */
function crew_ready(cr) { return cr.alive && cr.hp * 2 >= cr.maxhp; }

/* picked and fit */
function squad_size(c) {
    let n = 0;
    for (let i = 0; i < c.ncrew; i++)
        if (c.crew[i].squad && crew_ready(c.crew[i])) n++;
    return n;
}

/* fills c (made with new_campaign()) with a new campaign; seed is taken as a uint32 (0 counts as 1) */
function campaign_new(c, seed) {
    Object.assign(c, new_campaign());
    seed = seed >>> 0;
    c.version = CAMPAIGN_VERSION;
    c.seed = c.rng = seed ? seed : 1;
    c.cycle = 1;
    c.cycles_max = 12;
    c.scrap = 6;
    c.fuel = 1;
    c.techs = 2;
    c.project = -1;
    const kinds = [U_ENGINEER, U_BREAKER, U_MEDIC];
    for (let i = 0; i < MAX_SQUAD; i++) add_crew(c, kinds[i]);
    const deck = [C_ROUNDS, C_ROUNDS, C_ROUNDS, C_ROUNDS, C_CUTTER, C_OVERLOAD, C_GAUNTLET, C_COVER, C_SEAL, C_STIM];
    c.ndeck = deck.length;
    for (let i = 0; i < deck.length; i++) c.deck[i] = deck[i];
    c.debris_target = -1;
    restock(c);
    news(c, 'The shuttle docks with the dead colony ship. Comms will hold for 12 cycles.');
}

/* online and powered */
function working(c, m) { return c.online[m] && (m === M_SOLAR || m === M_REACTOR || c.powered[m]); }
/* both modules working */
function linked(c, a, b) { return working(c, a) && working(c, b); }

function power_made(c) {
    let p = 1;   /* the shuttle's own cell */
    if (c.online[M_SOLAR]) p += 1;
    if (c.online[M_REACTOR]) p += c.fuel > 0 ? 3 : 1;
    if (c.online[M_REACTOR] && c.station[S_REACTOR]) p += 1;
    if (c.blueprints & BP_CELL) p += 1;
    return p;
}

function power_used(c) {
    let n = 0;
    for (let m = 0; m < NUM_MODULES; m++)
        if (m !== M_SOLAR && m !== M_REACTOR && c.online[m] && c.powered[m]) n++;
    return n;
}

/* not enough power any more: the last modules go dark */
function settle_power(c) {
    for (let m = NUM_MODULES - 1; m >= 0 && power_used(c) > power_made(c); m--)
        if (c.powered[m] && m !== M_SOLAR && m !== M_REACTOR) c.powered[m] = false;
}

function repair_cost(c, m) {
    const cost = MODULES[m].scrap - (has_research(c, R_COMPOSITES) ? 1 : 0);
    return cost < 1 ? 1 : cost;
}

function can_repair(c, m, why) {
    if (c.online[m]) return fail(why, 'Already online.');
    if (c.scrap < repair_cost(c, m)) return fail(why, 'Not enough scrap.');
    if (c.fuel < MODULES[m].fuel) return fail(why, 'Not enough fuel cells.');
    return true;
}

function repair(c, m) {
    if (!can_repair(c, m, null)) return;
    c.scrap -= repair_cost(c, m);
    c.fuel -= MODULES[m].fuel;
    c.online[m] = true;
    if (m !== M_SOLAR && m !== M_REACTOR && power_used(c) < power_made(c)) c.powered[m] = true;
    if (c.debris_target < 0) c.debris_target = m;
}

function toggle_power(c, m) {
    if (m === M_SOLAR || m === M_REACTOR || !c.online[m]) return;
    if (c.powered[m]) c.powered[m] = false;
    else if (power_used(c) < power_made(c)) c.powered[m] = true;
}

function techs_free(c) {
    let n = c.techs - c.lab;
    for (let s = 0; s < NUM_STATIONS; s++) n -= c.station[s];
    return n;
}

function set_lab(c, techs) {
    if (techs < 0 || techs - c.lab > techs_free(c)) return false;
    c.lab = techs;
    return true;
}

function research_rate(c) { return c.lab ? c.lab + (working(c, M_WORKSHOP) ? 1 : 0) : 0; }

function can_research(c, r, why) {
    if (has_research(c, r)) return fail(why, 'Already worked out.');
    if (RESEARCH[r].needs >= 0 && !has_research(c, RESEARCH[r].needs)) return fail(why, 'Another project has to come first.');
    if (!((c.funded >> r) & 1) && c.data < RESEARCH[r].data) return fail(why, 'Not enough data cores.');
    return true;
}

/* spends its data cores the first time */
function start_research(c, r) {
    if (!can_research(c, r, null)) return;
    if (!((c.funded >> r) & 1)) {
        c.data -= RESEARCH[r].data;
        c.funded |= 1 << r;
    }
    c.project = r;
}

function can_recruit(c, why) {
    if (c.ncrew >= MAX_ROSTER) return fail(why, 'The bunks are full: six crew at most.');
    if (techs_free(c) <= 0) return fail(why, 'No free tech to take up the gear.');
    return true;
}

/* a free tech joins the crew */
function recruit(c, kind) {
    if (!can_recruit(c, null) || kind < U_ENGINEER || kind > U_MEDIC) return;
    c.techs--;
    add_crew(c, kind);
}

function toggle_squad(c, i, why) {
    if (i < 0 || i >= c.ncrew) return fail(why, 'No one there.');
    const cr = c.crew[i];
    if (cr.squad) { cr.squad = false; return true; }
    if (!crew_ready(cr)) return fail(why, 'Still recovering: below half health.');
    if (squad_size(c) >= MAX_SQUAD) return fail(why, 'The squad is full: three at most.');
    cr.squad = true;
    return true;
}

function toggle_station(c, s) {
    if (c.station[s]) { c.station[s] = 0; settle_power(c); return true; }
    if (techs_free(c) <= 0) return false;
    c.station[s] = 1;
    return true;
}

function crew_alive(c) {
    let n = 0;
    for (let i = 0; i < c.ncrew; i++)
        if (c.crew[i].alive) n++;
    return n;
}

function has_card(c, card) {
    for (let i = 0; i < c.ndeck; i++)
        if (c.deck[i] === card) return true;
    return false;
}

function can_launch(c, sector, why) {
    if (c.over) return fail(why, 'The campaign is over.');
    if (!crew_alive(c)) return fail(why, 'No crew aboard: recruit a free tech on the Crew screen.');
    if (!squad_size(c)) return fail(why, 'No one fit in the squad: pick crew on the Crew screen.');
    if (c.sector[sector] & SEC_SEALED) return fail(why, 'Sealed for good.');
    if ((c.sector[sector] & SEC_FROZEN) && !has_card(c, C_THERMAL) && !has_research(c, R_THERMAL))
        return fail(why, 'Frozen solid: needs Thermal Gear in the deck.');
    return true;
}

function mission_air(c) {
    let air = 8;
    if (working(c, M_HYDRO)) air += 3;
    if (linked(c, M_SOLAR, M_HYDRO)) air += 2;
    if (c.blueprints & BP_AIR) air += 2;
    if (has_research(c, R_AIR)) air += 2;
    return air;
}

function add_card(c, card) {
    if (c.ndeck < MAX_PILE) c.deck[c.ndeck++] = card;
}

function remove_card(c, index) {
    for (let i = index; i < c.ndeck - 1; i++) c.deck[i] = c.deck[i + 1];
    c.ndeck--;
}

function end_cycle(c) {
    /* the debris wave shown last cycle */
    const m = c.debris_target;
    if (m >= 0 && c.online[m]) {
        if (c.station[S_PATCHING]) news(c, `The patch team holds off the debris wave over the ${MODULES[m].name}.`);
        else if (working(c, M_PATCHING) && c.cycle % 2) news(c, 'The hull plating turns the debris wave aside.');
        else {
            c.online[m] = c.powered[m] = false;
            news(c, `A debris wave knocks the ${MODULES[m].name} offline.`);
        }
    }
    /* wounds */
    let worst = -1;
    for (let i = 0; i < c.ncrew; i++) {
        const cr = c.crew[i];
        if (cr.alive && (worst < 0 || cr.maxhp - cr.hp > c.crew[worst].maxhp - c.crew[worst].hp)) worst = i;
    }
    for (let i = 0; i < c.ncrew; i++) {
        const cr = c.crew[i];
        if (!cr.alive) continue;
        cr.hp += working(c, M_MEDBAY) ? 2 : 1;
        if (cr.hp > cr.maxhp) cr.hp = cr.maxhp;
    }
    if (c.station[S_MEDBAY] && worst >= 0) {
        c.crew[worst].hp = c.crew[worst].maxhp;
        for (let i = 0; i < c.ndeck; i++)
            if (c.deck[i] === C_TRAUMA) { remove_card(c, i); news(c, 'The medbay talks someone through a bad memory: one Trauma gone.'); break; }
    }
    /* the signal */
    if (working(c, M_COMMS) && c.station[S_COMMS]) {
        c.signal += has_research(c, R_RELAY) ? 2 : 1;
        news(c, 'The relay pushes the signal a little further.');
    }
    /* the lab */
    const p = c.project;
    if (p >= 0 && c.lab > 0) {
        c.progress[p] += research_rate(c);
        if (c.progress[p] >= RESEARCH[p].cost) {
            c.progress[p] = RESEARCH[p].cost;
            c.researched |= 1 << p;
            c.project = -1;
            news(c, `Research done: ${RESEARCH[p].name}.`);
            if (p === R_RELIC) c.signal += 2;
            if (p === R_MAGNETS) { add_card(c, C_MAGBOOTS); add_card(c, C_MAGBOOTS); }
        }
    }
    /* the reactor's fuel */
    if (c.online[M_REACTOR] && c.fuel > 0) c.fuel--;
    settle_power(c);
    /* the smelter feeding the workshop */
    if (linked(c, M_SMELTER, M_WORKSHOP) && !c.upgraded) {
        c.upgraded = true;
        for (let i = 0; i < c.ndeck; i++)
            if (c.deck[i] === C_ROUNDS) c.deck[i] = C_AP_ROUNDS;
        news(c, 'Smelter and workshop together: every basic round is now piercing.');
    }
    c.cycle++;
    if (!crew_alive(c) && !c.techs) { c.over = true; news(c, 'No one is left aboard.'); }
    else if (c.cycle > c.cycles_max) { c.over = true; news(c, 'The ship drifts out of comms range.'); }
    /* what the next wave will strike, shown in advance */
    const online = [];
    let n = 0;
    for (let k = 0; k < NUM_MODULES; k++)
        if (c.online[k]) online[n++] = k;
    c.debris_target = n ? online[rnd_to(c, n)] : -1;
    restock(c);
}

/* the loot, the wounds, the sector's state; then the cycle ends */
function after_mission(c, b) {
    c.nnews = 0;
    c.visits[b.sector]++;
    let someone_home = false;
    for (let i = 0; i < b.nunits; i++) someone_home = someone_home || (b.units[i].crew >= 0 && b.units[i].alive && b.units[i].escaped);
    if (someone_home) {
        const scrap = b.loot.scrap + (working(c, M_SMELTER) ? 1 : 0);
        news(c, cut_to(`Back from the ${SECTOR_NAMES[b.sector]} with ${scrap} scrap and ${b.loot.fuel} fuel cell${b.loot.fuel === 1 ? '' : 's'}.`, 96));
    }
    for (let i = 0; i < b.nunits; i++) {
        const t = b.units[i];
        if (t.crew < 0 || t.crew >= c.ncrew) continue;
        const cr = c.crew[t.crew];
        cr.alive = t.alive && t.escaped;
        if (!cr.alive) {
            /* remembered (the memorial keeps the last MAX_FALLEN: struct copies, as the C's memmove) */
            if (c.nfallen === MAX_FALLEN) {
                c.nfallen--;
                for (let k = 0; k < c.nfallen; k++) c.fallen[k] = Object.assign({}, c.fallen[k + 1]);
            }
            const f = c.fallen[c.nfallen++];
            f.name = cr.name;
            f.kind = cr.kind, f.missions = cr.missions, f.cycle = c.cycle, f.sector = b.sector;
            news(c, `${cr.name} did not come back.`);
            continue;
        }
        cr.hp = t.hp;
        const before = crew_rank(cr);
        cr.missions++;
        const rank = crew_rank(cr);
        if (rank !== before) {
            if (rank === RANK_SPECIALIST || rank === RANK_CHIEF) cr.maxhp++, cr.hp++;
            if (rank === RANK_VETERAN) cr.move++;
            news(c, cut_to(`${cr.name} is now a ${RANK_NAMES[rank]}${rank === RANK_VETERAN ? ': +1 move' : rank === RANK_SPACER ? '' : ': +1 health'}.`, 96));
        }
        if (cr.hp <= 1) { add_card(c, C_TRAUMA); news(c, `${cr.name} came back shaken: a Trauma card.`); }
    }
    /* the lost leave the roster (struct copies, as in C: no two places share one crew member) */
    let kept = 0;
    for (let i = 0; i < c.ncrew; i++)
        if (c.crew[i].alive) c.crew[kept++] = Object.assign({}, c.crew[i]);
    c.ncrew = kept;
    if (someone_home) {
        const l = b.loot;
        c.scrap += l.scrap + (working(c, M_SMELTER) ? 1 : 0);
        c.fuel += l.fuel;
        for (let i = 0; i < l.survivors; i++)
            if (c.techs < max_techs(c)) c.techs++;
        if (l.survivors) news(c, 'Rescued sleepers join the techs.');
        c.signal += l.relics;
        c.scrap += 2 * l.relics;
        c.data += l.data + l.relics;
        if (l.relics) news(c, 'Relic tech boosts the signal.');
        for (let i = 0; i < l.ncards; i++) add_card(c, l.cards[i]);
        for (let k = 0; k < BP_COUNT; k++) {
            if (!(l.blueprints & (1 << k)) || (c.blueprints & (1 << k))) continue;
            c.blueprints |= 1 << k;
            if ((1 << k) === BP_TECH) c.techs++;
            news(c, `Blueprint: ${BLUEPRINT_NAMES[k]}.`);
        }
    }
    /* what the mission left behind in the sector */
    let ice = 0, fire = 0;
    for (let y = 0; y < b.h; y++)
        for (let x = 0; x < b.w; x++) {
            if (b.floor[y][x] === F_ICE) ice++;
            if (b.fire[y][x]) fire++;
        }
    const s = b.sector;
    if (b.end === END_CASCADE && !(c.sector[s] & SEC_SEALED)) { c.sector[s] |= SEC_SEALED; news(c, `The ${SECTOR_NAMES[s]} is sealed for good.`); }
    if (ice >= 6 && !(c.sector[s] & SEC_FROZEN)) { c.sector[s] |= SEC_FROZEN; news(c, `The ${SECTOR_NAMES[s]} stays frozen.`); }
    if (fire >= 5 && !(c.sector[s] & SEC_SCORCHED)) { c.sector[s] |= SEC_SCORCHED; news(c, `The ${SECTOR_NAMES[s]} is scorched.`); }
    c.rng = (c.rng ^ b.rng) >>> 0;
    end_cycle(c);
}

function IN(v, lo, hi) { return v >= lo && v <= hi; }

/* every count and index in range: a save can be trusted (its shape is checked by load_campaign) */
function campaign_valid(c) {
    if (c.version !== CAMPAIGN_VERSION || !IN(c.cycle, 1, 99) || !IN(c.cycles_max, 1, 99)) return false;
    if (!IN(c.scrap, 0, 99999) || !IN(c.fuel, 0, 99999) || !IN(c.signal, 0, 999) || !IN(c.techs, 0, 99)) return false;
    if (!IN(c.ndeck, 0, MAX_PILE) || !IN(c.nnews, 0, 6) || !IN(c.debris_target, -1, NUM_MODULES - 1)) return false;
    for (let i = 0; i < c.ndeck; i++)
        if (!IN(c.deck[i], 0, C_COUNT - 1)) return false;
    for (let i = 0; i < 3; i++)
        if (!IN(c.shop[i], -1, C_COUNT - 1)) return false;
    if (!IN(c.ncrew, 0, MAX_ROSTER) || !IN(c.nfallen, 0, MAX_FALLEN) || !IN(c.data, 0, 9999)) return false;
    for (let i = 0; i < c.ncrew; i++) {
        const cr = c.crew[i];
        if (!IN(cr.kind, U_ENGINEER, U_MEDIC) || !IN(cr.maxhp, 1, 99) || !IN(cr.hp, 0, cr.maxhp) || !IN(cr.move, 1, 9)) return false;
        if (cr.name.length >= 20 || cr.missions < 0) return false;
    }
    for (let i = 0; i < c.nfallen; i++)
        if (c.fallen[i].name.length >= 20 || !IN(c.fallen[i].kind, U_ENGINEER, U_MEDIC) ||
            !IN(c.fallen[i].sector, 0, NUM_SECTORS - 1))
            return false;
    if (!IN(c.project, -1, R_COUNT - 1) || c.researched >> R_COUNT || c.funded >> R_COUNT) return false;
    for (let r = 0; r < R_COUNT; r++)
        if (!IN(c.progress[r], 0, RESEARCH[r].cost)) return false;
    let busy = c.lab;
    for (let s = 0; s < NUM_STATIONS; s++) {
        if (!IN(c.station[s], 0, 1)) return false;
        busy += c.station[s];
    }
    if (c.lab < 0 || busy > c.techs) return false;
    for (let s = 0; s < NUM_SECTORS; s++)
        if (!IN(c.sector[s], 0, 7) || !IN(c.visits[s], 0, 9999)) return false;
    for (let i = 0; i < 6; i++)
        if (c.news[i].length >= 96) return false;
    return true;
}

/* no sector can be boarded: the only way on is to wait a cycle */
function must_drift(c) {
    for (let s = 0; s < NUM_SECTORS; s++)
        if (can_launch(c, s, null)) return false;
    return !c.over && crew_alive(c) > 0;   /* with nobody aboard to send, recruit instead */
}

function drift_cycle(c) {
    if (!must_drift(c)) return;
    c.nnews = 0;
    news(c, 'No sector can be boarded: the crew wait out a cycle aboard the shuttle.');
    end_cycle(c);
}

function can_signal(c, why) {
    if (c.over) return fail(why, 'The campaign is over.');
    if (!working(c, M_COMMS)) return fail(why, 'The Comms Relay must be online and powered.');
    if (c.signal < SIGNAL_NEEDED) return fail(why, 'The signal is too weak: 6 needed.');
    return true;
}

function send_signal(c) {
    if (!can_signal(c, null)) return;
    c.won = c.over = true;
}

function purge_price() { return 2; }

function purge_card(c, i) {
    if (i < 0 || i >= c.ndeck || c.scrap < purge_price() || c.ndeck <= 5) return false;
    c.scrap -= purge_price();
    remove_card(c, i);
    return true;
}

function buy_card(c, i) {
    if (i < 0 || i >= 3 || c.shop[i] < 0 || !working(c, M_WORKSHOP)) return false;
    const card = c.shop[i];
    if (c.scrap < CARDS[card].price || c.ndeck >= MAX_PILE) return false;
    c.scrap -= CARDS[card].price;
    add_card(c, card);
    c.shop[i] = -1;
    return true;
}
