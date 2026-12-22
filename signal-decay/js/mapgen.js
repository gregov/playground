'use strict';
/* Signal Decay: a mission's map (a port of mapgen.c). Each sector of the ship has its own look and its own trouble, and
 * keeps what earlier missions did to it (frozen, scorched). The dock where the shuttle waits is the corner nearest the
 * viewer; the vault is the far one. */

let R = null;   /* whose .rng pick() draws from: the battle being made */

function pick(n) { return rnd_to(R, n); }

function plain_floor(f) {
    return f === F_HULL || f === F_HULL_LIT || f === F_GRATE || f === F_FROST || f === F_SCORCH || f === F_GLASS || f === F_COOLANT;
}

function next_to_doorway(b, x, y) {
    for (let d = 0; d < 4; d++) {
        const e = edge_kind(b, x, y, d);
        if (e === W_DOOR || e === W_DOOR_OPEN || e === W_AIRLOCK || e === W_GLASS) return true;
    }
    return false;
}

function near_dock(b, x, y) { return x + y >= b.w + b.h - 4; }

function free_cell(b, x, y) {
    return in_map(b, x, y) && plain_floor(b.floor[y][x]) && b.prop[y][x] === P_NONE && !near_dock(b, x, y) &&
           !next_to_doorway(b, x, y) && unit_at(b, x, y) < 0;
}

/* a free cell, its x + y no more than far (the back of the map) when far >= 0: fills at.x, at.y; false if none found */
function find_cell(b, far, at) {
    for (let tries = 0; tries < 200; tries++) {
        const x = pick(b.w), y = pick(b.h);
        if (far >= 0 && x + y > far) continue;
        if (!free_cell(b, x, y)) continue;
        at.x = x, at.y = y;
        return true;
    }
    return false;
}

function place(b, prop, count, far) {
    for (let i = 0; i < count; i++) {
        const at = {};
        if (!find_cell(b, far, at)) return;
        b.prop[at.y][at.x] = prop;
    }
}

function paint(b, floor, count) {
    for (let i = 0; i < count; i++) {
        const x = pick(b.w), y = pick(b.h);
        if (b.floor[y][x] === F_HULL || b.floor[y][x] === F_HULL_LIT || b.floor[y][x] === F_GRATE) b.floor[y][x] = floor;
    }
}

/* a wall across the map with a door and maybe a glass pane in it */
function wall_x(b, k) {
    const door = 1 + pick(b.h - 3), glass = pick(b.h);
    for (let y = 0; y < b.h; y++) b.wall[y][k][EDGE_W] = W_HULL;
    b.wall[door][k][EDGE_W] = W_DOOR;
    if (glass !== door && pick(2)) b.wall[glass][k][EDGE_W] = W_GLASS;
}

function wall_y(b, k, from, to) {
    const door = from + pick(to - from), glass = from + pick(to - from);
    for (let x = from; x < to; x++) b.wall[k][x][EDGE_N] = W_HULL;
    b.wall[k][door][EDGE_N] = W_DOOR;
    if (glass !== door && pick(2)) b.wall[k][glass][EDGE_N] = W_GLASS;
}

/* every cell one can stand on can be reached from the dock (walls, props; doors open) */
function connected(b) {
    const seen = new_grid(false);
    const qx = [], qy = [];
    let head = 0, tail = 0;
    seen[b.h - 1][b.w - 1] = true;
    qx[tail] = b.w - 1, qy[tail++] = b.h - 1;
    while (head < tail) {
        const x = qx[head], y = qy[head++];
        for (let d = 0; d < 4; d++) {
            const nx = x + DX[d], ny = y + DY[d];
            if (!in_map(b, nx, ny) || seen[ny][nx] || edge_blocks(b, x, y, d)) continue;
            if (b.floor[ny][nx] === F_SPACE || b.floor[ny][nx] === F_BREACH || PROPS[b.prop[ny][nx]].blocks) continue;
            seen[ny][nx] = true;
            qx[tail] = nx, qy[tail++] = ny;
        }
    }
    for (let y = 0; y < b.h; y++)
        for (let x = 0; x < b.w; x++) {
            if (b.floor[y][x] === F_SPACE || b.floor[y][x] === F_BREACH) continue;
            if (!PROPS[b.prop[y][x]].blocks && !seen[y][x]) return false;
            /* what must be used has to have a free side someone can reach */
            const p = b.prop[y][x];
            if (p === P_VAULT || p === P_POD || p === P_TERMINAL || p === P_JUNCTION || p === P_FUEL || p === P_OXYGEN) {
                let ok = false;
                for (let d = 0; d < 4; d++) {
                    const nx = x + DX[d], ny = y + DY[d];
                    ok = ok || (in_map(b, nx, ny) && seen[ny][nx] && !edge_blocks(b, x, y, d));
                }
                if (!ok) return false;
            }
        }
    return true;
}

function add(b, kind, x, y, crew) {
    const t = new_unit();
    b.units[b.nunits++] = t;
    t.kind = kind;
    t.x = x, t.y = y;
    t.hp = t.maxhp = UNITS[kind].hp;
    if ((kind === U_DRONE || kind === U_HEAVY) && (b.perks >> R_TEARDOWN & 1) && t.maxhp > 1) t.hp = --t.maxhp;
    t.move = UNITS[kind].move;
    t.crew = crew;
    t.facing = UNITS[kind].crew ? 6 : 2;
    t.attack = DIR_NONE;
    t.alive = true;
}

function layout(b, c, sector) {
    const st = c.sector[sector];
    b.w = b.h = 9;
    for (let y = 0; y < b.h; y++)
        for (let x = 0; x < b.w; x++) b.floor[y][x] = F_HULL;
    /* lit seams and grates for some life */
    const seam = 2 + pick(5);
    for (let x = 0; x < b.w; x++) b.floor[seam][x] = F_HULL_LIT;
    paint(b, F_GRATE, 6);
    /* the outer walls, with an airlock in each */
    for (let x = 0; x < b.w; x++) b.wall[0][x][EDGE_N] = W_HULL;
    for (let y = 0; y < b.h; y++) b.wall[y][0][EDGE_W] = W_HULL;
    b.wall[0][2 + pick(b.w - 4)][EDGE_N] = W_AIRLOCK;
    b.wall[2 + pick(b.h - 5)][0][EDGE_W] = W_AIRLOCK;
    /* rooms */
    const kind = pick(3);
    if (kind === 0 || kind === 2) wall_x(b, 4 + pick(2));
    if (kind === 1) wall_y(b, 4 + pick(2), 0, b.w);
    if (kind === 2) wall_y(b, 3 + pick(2), 0, 4);
    /* the dock */
    b.floor[b.h - 1][b.w - 1] = b.floor[b.h - 2][b.w - 1] = b.floor[b.h - 1][b.w - 2] = F_DOCK;

    /* the sector's look */
    switch (sector) {
    case 0: paint(b, F_CRACKED, 4); break;
    case 1: paint(b, F_FROST, 18); paint(b, F_ICE, 3); break;
    case 2: {
        const y = 1 + pick(4), x0 = pick(4);
        for (let x = x0; x < x0 + 4 && x < b.w; x++) b.floor[y][x] = F_ELECTRIC;
        paint(b, F_SCORCH, 6);
        break;
    }
    case 3: paint(b, F_GLASS, 5); paint(b, F_CRACKED, 3); break;
    case 4: paint(b, F_COOLANT, 6); break;
    case 5: paint(b, F_GRATE, 6); break;
    }
    if (st & SEC_FROZEN) { paint(b, F_FROST, 20); paint(b, F_ICE, 8); }
    if (st & SEC_SCORCHED) paint(b, F_SCORCH, 22);

    /* the vault, the far corner */
    if (c.visits[sector] < 2) {
        const x = pick(2) + 1, y = pick(2) + 1;
        b.floor[y][x] = F_VAULT;
        b.prop[y][x] = P_VAULT;
    }
    /* props for cover and trouble */
    const common = [P_CRATE, P_CRATE, P_CRATES, P_PIPE_N, P_PIPE_W, P_DEBRIS, P_CONSOLE];
    for (let i = 0; i < 8; i++) place(b, common[pick(common.length)], 1, -1);
    place(b, P_SCRAP, 2, -1);
    place(b, P_GAS, 1 + (sector === 2 ? 1 : 0), -1);
    place(b, P_CRYO, sector === 1 ? 3 : 1, -1);
    place(b, P_OXYGEN, 1, -1);
    place(b, P_FUEL, sector === 2 || sector === 4 ? 2 : 1, b.w + b.h - 6);
    place(b, P_POD, sector === 3 ? 2 : pick(2), b.w + b.h - 6);
    if (st & SEC_SCORCHED) place(b, P_DEBRIS, 3, -1);
    if (sector === 2) place(b, P_JUNCTION, 1, -1);
    if (sector === 5 || pick(10) < 3) place(b, P_TERMINAL, 1, -1);

    /* hazards already burning */
    if (sector === 2 || (st & SEC_SCORCHED)) {
        for (let i = 0; i < 2; i++) {
            const at = {};
            if (find_cell(b, b.w + b.h - 6, at)) b.fire[at.y][at.x] = true;
        }
    }
    if (sector === 0 || sector === 3) {
        const at = {};
        if (find_cell(b, b.w + b.h - 7, at)) b.floor[at.y][at.x] = F_BREACH;
    }
    /* cover by the dock, from a blueprint */
    if (c.blueprints & BP_DOCK) {
        if (b.prop[b.h - 3][b.w - 1] === P_NONE) b.prop[b.h - 3][b.w - 1] = P_COVER;
        if (b.prop[b.h - 1][b.w - 3] === P_NONE) b.prop[b.h - 1][b.w - 3] = P_COVER;
    }
}

function people(b, c, sector) {
    /* the squad on the dock: whoever is picked and fit, three at most */
    const dock = [[8, 7], [8, 8], [7, 8]];
    let n = 0;
    for (let i = 0; i < c.ncrew && n < MAX_SQUAD; i++) {
        const cr = c.crew[i];
        if (!cr.squad || !crew_ready(cr)) continue;
        add(b, cr.kind, dock[n][0] - (9 - b.w), dock[n][1] - (9 - b.h), i);
        n++;
        const t = b.units[b.nunits - 1];
        t.hp = cr.hp;
        t.maxhp = cr.maxhp;
        t.move = cr.move;
        t.name = cr.name;
    }
    /* the hostiles at the back */
    let drones = 2 + Math.trunc(c.cycle / 3);
    const heavies = (c.cycle >= 4 ? 1 : 0) + (sector === 5 ? 1 : 0);
    if (drones > 4) drones = 4;
    const far = b.w + b.h - 9;
    for (let i = 0; i < drones; i++) {
        const at = {};
        if (find_cell(b, far, at)) add(b, U_DRONE, at.x, at.y, -1);
    }
    for (let i = 0; i < heavies; i++) {
        const at = {};
        if (find_cell(b, far, at)) add(b, U_HEAVY, at.x, at.y, -1);
    }
    let terminal = false;
    for (let y = 0; y < b.h; y++)
        for (let x = 0; x < b.w; x++) terminal = terminal || b.prop[y][x] === P_TERMINAL;
    if (terminal) {
        const at = {};
        if (find_cell(b, far + 2, at)) add(b, U_TURRET, at.x, at.y, -1);
    }
}

/* fills b (made with new_battle()) with the mission to the sector, and begins its first round */
function battle_make(b, c, sector) {
    const seed = (c.rng ^ (sector * 7919 + c.cycle * 104729 + c.visits[sector] * 31 + 1)) >>> 0;
    for (let attempt = 0; attempt < 60; attempt++) {
        Object.assign(b, new_battle());
        b.rng = (seed + Math.imul(attempt, 2654435761)) >>> 0;
        b.perks = c.researched;
        R = b;
        layout(b, c, sector);
        if (connected(b)) break;
    }
    if (!connected(b)) {
        /* still a pocket somewhere: clear the clutter */
        for (let y = 0; y < b.h; y++)
            for (let x = 0; x < b.w; x++) {
                const p = b.prop[y][x];
                if (p !== P_VAULT && p !== P_POD && p !== P_TERMINAL && p !== P_JUNCTION) b.prop[y][x] = P_NONE;
            }
    }
    b.sector = sector;
    people(b, c, sector);
    /* the deck */
    for (let i = 0; i < c.ndeck; i++) b.draw[i] = c.deck[i];
    b.ndraw = c.ndeck;
    for (let i = b.ndraw - 1; i > 0; i--) {
        const j = rnd_to(b, i + 1), t = b.draw[i];
        b.draw[i] = b.draw[j];
        b.draw[j] = t;
    }
    b.air = mission_air(c);
    b.gauge = -1;
    b.gauge_max = has_research(c, R_VAULT) ? 10 : 8;
    b.spawn[0] = -1;
    say(b, `Docked at the ${SECTOR_NAMES[sector]}.`);
    battle_begin_round(b);
    if (c.blueprints & BP_SURGE)
        for (let i = 0; i < b.nunits; i++)
            if (UNITS[b.units[i].kind].crew) b.units[i].ap++;
}
