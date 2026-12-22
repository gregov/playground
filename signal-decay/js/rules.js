'use strict';
/* Signal Decay: the battle (a port of rules.c). Everything the hostiles and the hazards will do is decided at the start
 * of a round and shown; the crew then act, and when the turn ends it all happens as shown. Nothing here draws.
 *
 * Out-parameters of the C:
 *   rnd(s), rnd_to(s, n): s is any object holding a uint32 .rng (a Battle, a Campaign, or { rng: seed }); it advances.
 *   reach(b, u, dist): dist is a MAP_MAX x MAP_MAX [y][x] grid (new_grid(0)) it fills.
 *   trace(b, x, y, dir, range, hit): hit is an object it fills with .hx, .hy (where the shot ends) and .hit_unit.
 *   can_act(..., why), can_play(..., why): why is an optional object; on a refusal why.text says why. */

/* ------------------------------------------------------------------ small things */
function rnd(s) {
    let x = s.rng ? s.rng : 0x9e3779b9;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    s.rng = x >>> 0;
    return s.rng;
}

function rnd_to(s, n) { return n <= 0 ? 0 : rnd(s) % n; }   /* 0 .. n-1 */

function say(b, text) {
    if (b.nlog === LOG_LINES) {
        for (let i = 0; i < LOG_LINES - 1; i++) b.log[i] = b.log[i + 1];
        b.nlog--;
    }
    b.log[b.nlog++] = cut_to(text, 96);
}

function flash(b, x, y, kind) {
    if (b.nflash === b.flash.length) return;
    b.flash[b.nflash][0] = x;
    b.flash[b.nflash][1] = y;
    b.flash[b.nflash][2] = kind;
    b.nflash++;
}

function in_map(b, x, y) { return x >= 0 && y >= 0 && x < b.w && y < b.h; }

/* the wall on that side of the cell */
function edge_kind(b, x, y, dir) {
    if (!in_map(b, x, y)) return W_HULL;
    switch (dir) {
    case DIR_N: return b.wall[y][x][EDGE_N];
    case DIR_W: return b.wall[y][x][EDGE_W];
    case DIR_S: return y + 1 < b.h ? b.wall[y + 1][x][EDGE_N] : W_HULL;
    case DIR_E: return x + 1 < b.w ? b.wall[y][x + 1][EDGE_W] : W_HULL;
    }
    return W_HULL;
}

function set_edge(b, x, y, dir, kind) {
    if (!in_map(b, x, y)) return;
    switch (dir) {
    case DIR_N: b.wall[y][x][EDGE_N] = kind; break;
    case DIR_W: b.wall[y][x][EDGE_W] = kind; break;
    case DIR_S: if (y + 1 < b.h) b.wall[y + 1][x][EDGE_N] = kind; break;
    case DIR_E: if (x + 1 < b.w) b.wall[y][x + 1][EDGE_W] = kind; break;
    }
}

/* walking: through open edges and doors (a closed door opens as someone goes through) */
function edge_walkable(kind) { return kind === W_NONE || kind === W_DOOR || kind === W_DOOR_OPEN; }
/* a shot or a push: open edges only */
function edge_open(kind) { return kind === W_NONE || kind === W_DOOR_OPEN || kind === W_AIRLOCK_OPEN; }

/* can nothing walk from (x, y) towards dir */
function edge_blocks(b, x, y, dir) { return !edge_walkable(edge_kind(b, x, y, dir)); }

/* index, or -1 */
function unit_at(b, x, y) {
    for (let i = 0; i < b.nunits; i++)
        if (b.units[i].alive && !b.units[i].escaped && b.units[i].x === x && b.units[i].y === y) return i;
    return -1;
}

function floor_solid(f) { return f !== F_SPACE && f !== F_BREACH; }

/* a floor, no prop in the way, nobody there */
function walkable(b, x, y) {
    return in_map(b, x, y) && floor_solid(b.floor[y][x]) && !PROPS[b.prop[y][x]].blocks && unit_at(b, x, y) < 0;
}

function is_crew(b, u) { return u >= 0 && UNITS[b.units[u].kind].crew; }

function unit_name(b, u) {
    const t = b.units[u];
    return UNITS[t.kind].crew && t.name !== '' ? t.name : UNITS[t.kind].name;
}

function perk(b, r) { return ((b.perks >> r) & 1) !== 0; }

function cutter_range(b) { return perk(b, R_CUTTER) ? 4 : 3; }

/* ------------------------------------------------------------------ walking */
const parent = new_grid(-1);   /* how reach() came to each cell: the direction of the last step */

/* the cells a unit can walk to this move: dist, -1 if not; returns how many */
function reach(b, u, dist) {
    const t = b.units[u];
    for (let y = 0; y < MAP_MAX; y++)
        for (let x = 0; x < MAP_MAX; x++) dist[y][x] = -1, parent[y][x] = -1;
    const qx = [], qy = [];
    let head = 0, tail = 0, n = 0;
    dist[t.y][t.x] = 0;
    qx[tail] = t.x, qy[tail++] = t.y;
    while (head < tail) {
        const x = qx[head], y = qy[head++];
        if (dist[y][x] >= t.move) continue;
        for (let d = 0; d < 4; d++) {
            const nx = x + DX[d], ny = y + DY[d];
            if (!in_map(b, nx, ny) || dist[ny][nx] >= 0 || edge_blocks(b, x, y, d) || !walkable(b, nx, ny)) continue;
            dist[ny][nx] = dist[y][x] + 1;
            parent[ny][nx] = d;
            qx[tail] = nx, qy[tail++] = ny;
            n++;
        }
    }
    return n;
}

function do_move(b, u, x, y) {
    const dist = new_grid(0);
    const t = b.units[u];
    if (t.ap < 1) return false;
    reach(b, u, dist);
    if (!in_map(b, x, y) || dist[y][x] <= 0) return false;
    /* walk back from the end to know the way, opening the doors and picking up the scrap on it */
    const steps = [];
    let n = 0, cx = x, cy = y;
    while (cx !== t.x || cy !== t.y) {
        const d = parent[cy][cx];
        steps[n++] = d;
        cx -= DX[d];
        cy -= DY[d];
    }
    for (let i = n - 1; i >= 0; i--) {
        const d = steps[i];
        if (edge_kind(b, cx, cy, d) === W_DOOR) set_edge(b, cx, cy, d, W_DOOR_OPEN);
        cx += DX[d];
        cy += DY[d];
        if (b.prop[cy][cx] === P_SCRAP && is_crew(b, u)) {
            b.prop[cy][cx] = P_NONE;
            b.loot.scrap += 2;
            say(b, `${unit_name(b, u)} picks up scrap (+2).`);
        }
    }
    t.ap--;
    t.x = x;
    t.y = y;
    t.facing = steps[0] * 2;
    slide(b, u, steps[0]);
    return true;
}

/* ------------------------------------------------------------------ hurting, pushing */
function hurt(b, u, dmg) {
    const t = b.units[u];
    if (!t.alive || t.escaped || dmg <= 0) return;
    t.hp -= dmg;
    if (t.hp > 0) return;
    t.hp = 0;
    t.alive = false;
    say(b, is_crew(b, u) ? `${unit_name(b, u)} is down.` : `${unit_name(b, u)} is destroyed.`);
}

function spaced(b, u) {
    const t = b.units[u];
    t.alive = false;
    t.hp = 0;
    flash(b, t.x, t.y, FX_VENT);
    say(b, `${unit_name(b, u)} is blown into space.`);
}

/* one step of a unit pushed or pulled towards dir; false if it went no further */
function shove(b, u, dir, bump) {
    const t = b.units[u];
    const kind = edge_kind(b, t.x, t.y, dir), nx = t.x + DX[dir], ny = t.y + DY[dir];
    if (kind === W_AIRLOCK_OPEN || (edge_open(kind) && in_map(b, nx, ny) && !floor_solid(b.floor[ny][nx]))) {
        spaced(b, u);
        return false;
    }
    if (!edge_open(kind) || !in_map(b, nx, ny) || PROPS[b.prop[ny][nx]].blocks) {
        if (bump) {
            const prop = edge_open(kind) && in_map(b, nx, ny) && PROPS[b.prop[ny][nx]].blocks;
            say(b, `${unit_name(b, u)} slams into the ${prop ? PROPS[b.prop[ny][nx]].name : 'wall'}.`);
            hurt(b, u, 1);
        }
        return false;
    }
    const other = unit_at(b, nx, ny);
    if (other >= 0) {
        if (bump) {
            say(b, `${unit_name(b, u)} and ${unit_name(b, other)} collide.`);
            hurt(b, u, 1);
            hurt(b, other, 1);
        }
        return false;
    }
    t.x = nx;
    t.y = ny;
    return true;
}

function push(b, u, dir, tiles) {
    if (b.units[u].kind === U_TURRET) return;
    for (let i = 0; i < tiles && b.units[u].alive; i++)
        if (!shove(b, u, dir, true)) break;
    if (b.units[u].alive) slide(b, u, dir);
}

/* ice: whoever steps or is pushed onto it keeps going until something stops them */
function slide(b, u, dir) {
    const t = b.units[u];
    for (let guard = 0; guard < MAP_MAX * 2 && t.alive; guard++) {
        if (b.floor[t.y][t.x] !== F_ICE || t.anchored || t.insulated || t.kind === U_TURRET) return;
        const x = t.x, y = t.y;
        if (!shove(b, u, dir, false) || (t.x === x && t.y === y)) return;
        if (guard === 0) say(b, `${unit_name(b, u)} slides on the ice.`);
    }
}

/* ------------------------------------------------------------------ shots */
const HIT_NOTHING = 0, HIT_EDGE = 1, HIT_PROP = 2, HIT_UNIT = 3;

/* Follows a shot from (x, y) towards dir, up to range cells. Fills out: .hx, .hy the cell it ends in (for a wall: the
 * cell before it); .hit_unit the unit hit, or -1; .covered: the unit hit has low cover right in front of it (0 or 1). */
function trace_full(b, x, y, dir, range, out) {
    let cx = x, cy = y, low = 0;
    out.hit_unit = -1;
    out.covered = 0;
    for (let i = 0; i < range; i++) {
        const kind = edge_kind(b, cx, cy, dir), nx = cx + DX[dir], ny = cy + DY[dir];
        if (!edge_open(kind)) {
            out.hx = cx, out.hy = cy;
            return HIT_EDGE;
        }
        if (!in_map(b, nx, ny)) {
            out.hx = cx, out.hy = cy;
            return HIT_NOTHING;
        }
        cx = nx, cy = ny;
        const u = unit_at(b, cx, cy);
        if (u >= 0) {
            out.hx = cx, out.hy = cy, out.hit_unit = u;
            out.covered = low;
            return HIT_UNIT;
        }
        const cover = PROPS[b.prop[cy][cx]].cover;
        if (cover === 2) {
            out.hx = cx, out.hy = cy;
            return HIT_PROP;
        }
        low = cover === 1 ? 1 : 0;
    }
    out.hx = cx, out.hy = cy;
    return HIT_NOTHING;
}

/* cells a shot travels: returns HIT_; fills hit.hx, hit.hy, hit.hit_unit (and hit.covered) */
function trace(b, x, y, dir, range, hit) {
    return trace_full(b, x, y, dir, range, hit);
}

function burst_cryo(b, x, y) {
    b.prop[y][x] = P_CRYO_BURST;
    say(b, 'The cryo tank bursts: ice everywhere.');
    for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (!in_map(b, nx, ny)) continue;
            const f = b.floor[ny][nx];
            if (floor_solid(f) && f !== F_DOCK && f !== F_VAULT) b.floor[ny][nx] = F_ICE;
            b.fire[ny][nx] = false;
            flash(b, nx, ny, FX_ICE);
        }
}

function flammable(b, x, y) {
    if (!in_map(b, x, y)) return false;
    const f = b.floor[y][x], p = b.prop[y][x];
    return floor_solid(f) && f !== F_ICE && f !== F_COOLANT && f !== F_FROST && f !== F_DOCK &&
           (p === P_NONE || p === P_CRATE || p === P_SCRAP || p === P_GAS || p === P_DEBRIS);
}

function explode(b, x, y, depth) {
    b.prop[y][x] = P_NONE;
    say(b, 'The gas canister explodes.');
    for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (!in_map(b, nx, ny)) continue;
            flash(b, nx, ny, FX_BLAST);
            const u = unit_at(b, nx, ny);
            if (u >= 0) hurt(b, u, 2);
            if (b.prop[ny][nx] === P_GAS && depth < 4) explode(b, nx, ny, depth + 1);
            else if (b.prop[ny][nx] === P_CRYO) burst_cryo(b, nx, ny);
            if (flammable(b, nx, ny)) b.fire[ny][nx] = true;
        }
}

/* what a shot does to what it hits other than a unit */
function strike(b, kind, x, y, dir, cutter) {
    if (kind === HIT_PROP) {
        if (b.prop[y][x] === P_CRYO) burst_cryo(b, x, y);
        else if (b.prop[y][x] === P_GAS) explode(b, x, y, 0);
        else flash(b, x, y, FX_SPARK);
    } else if (kind === HIT_EDGE) {
        const e = edge_kind(b, x, y, dir);
        flash(b, x, y, FX_SPARK);
        if (e === W_GLASS) { set_edge(b, x, y, dir, W_GLASS_CRACKED); say(b, 'The glass cracks.'); }
        else if (e === W_GLASS_CRACKED) { set_edge(b, x, y, dir, W_NONE); say(b, 'The glass shatters.'); }
        else if (e === W_WELDED && cutter) { set_edge(b, x, y, dir, W_DOOR_OPEN); say(b, 'The cutter slices the weld open.'); }
    }
}

function shoot(b, u, dir, dmg, pierce_cover) {
    const hit = {};
    const t = b.units[u];
    const kind = trace_full(b, t.x, t.y, dir, MAP_MAX * 2, hit);
    const hu = hit.hit_unit;
    flash(b, hit.hx, hit.hy, FX_SHOT);
    if (kind === HIT_UNIT) {
        const d = dmg - (hit.covered && !pierce_cover ? 1 : 0);
        if (hit.covered && !pierce_cover) say(b, `${unit_name(b, u)} hits ${unit_name(b, hu)} behind cover: ${d}.`);
        else say(b, `${unit_name(b, u)} hits ${unit_name(b, hu)}: ${d}.`);
        hurt(b, hu, d);
    } else {
        say(b, `${unit_name(b, u)} fires: ${kind === HIT_PROP ? 'the shot hits cover' : kind === HIT_EDGE ? 'the shot hits a wall' : 'nothing there'}.`);
        strike(b, kind, hit.hx, hit.hy, dir, false);
    }
}

/* ------------------------------------------------------------------ vents */
/* A breach in the floor or an open airlock pulls whoever stands in a straight, open line up to 3 tiles from it.
 * Returns the direction a vent pulls a unit standing at (x, y), or DIR_NONE. */
function vent_pull(b, x, y) {
    let best = DIR_NONE, best_dist = 99;
    for (let d = 0; d < 4; d++) {
        let cx = x, cy = y;
        for (let i = 1; i <= 3; i++) {
            const kind = edge_kind(b, cx, cy, d);
            if (kind === W_AIRLOCK_OPEN) { if (i < best_dist) best = d, best_dist = i; break; }
            if (!edge_open(kind)) break;
            cx += DX[d], cy += DY[d];
            if (!in_map(b, cx, cy)) break;
            if (b.floor[cy][cx] === F_BREACH) { if (i < best_dist) best = d, best_dist = i; break; }
            if (PROPS[b.prop[cy][cx]].blocks || unit_at(b, cx, cy) >= 0) break;
        }
    }
    return best;
}

/* ------------------------------------------------------------------ the deck */
function shuffle(b, pile, n) {
    for (let i = n - 1; i > 0; i--) {
        const j = rnd_to(b, i + 1), t = pile[i];
        pile[i] = pile[j];
        pile[j] = t;
    }
}

function draw_cards(b, n) {
    for (let i = 0; i < n && b.nhand < HAND_MAX; i++) {
        if (!b.ndraw) {
            if (!b.ndiscard) return;
            for (let k = 0; k < b.ndiscard; k++) b.draw[k] = b.discard[k];
            b.ndraw = b.ndiscard;
            b.ndiscard = 0;
            shuffle(b, b.draw, b.ndraw);
        }
        b.hand[b.nhand++] = b.draw[--b.ndraw];
    }
}

function discard_card(b, card) {
    if (b.ndiscard < MAX_PILE) b.discard[b.ndiscard++] = card;
}

/* ------------------------------------------------------------------ the hostiles */
function hazard_penalty(b, x, y) {
    let p = 0;
    if (b.fire[y][x]) p += 30;
    if (b.floor[y][x] === F_ELECTRIC) p += 30;
    if (b.floor[y][x] === F_ICE) p += 5;
    if (vent_pull(b, x, y) !== DIR_NONE) p += 20;
    for (let i = 0; i < b.nmeteor; i++)
        if (b.meteor[i][0] === x && b.meteor[i][1] === y) p += 40;
    return p;
}

/* how far each cell is from the nearest crew member, walking around walls and props but not around units; fills dist */
function crew_distance(b, dist) {
    const qx = [], qy = [];
    let head = 0, tail = 0;
    for (let y = 0; y < MAP_MAX; y++)
        for (let x = 0; x < MAP_MAX; x++) dist[y][x] = 99;
    for (let i = 0; i < b.nunits; i++) {
        const t = b.units[i];
        if (!t.alive || t.escaped || !UNITS[t.kind].crew) continue;
        dist[t.y][t.x] = 0;
        qx[tail] = t.x, qy[tail++] = t.y;
    }
    while (head < tail) {
        const x = qx[head], y = qy[head++];
        for (let d = 0; d < 4; d++) {
            const nx = x + DX[d], ny = y + DY[d];
            if (!in_map(b, nx, ny) || dist[ny][nx] <= dist[y][x] + 1 || edge_blocks(b, x, y, d)) continue;
            if (!floor_solid(b.floor[ny][nx]) || PROPS[b.prop[ny][nx]].blocks) continue;
            dist[ny][nx] = dist[y][x] + 1;
            qx[tail] = nx, qy[tail++] = ny;
        }
    }
}

/* the score of shooting towards dir from where the unit stands */
function aim_score(b, u, dir) {
    const hit = {};
    const t = b.units[u];
    const kind = trace_full(b, t.x, t.y, dir, MAP_MAX * 2, hit);
    if (kind !== HIT_UNIT) return 0;
    if (!is_crew(b, hit.hit_unit)) return -50;
    return 100 + (6 - b.units[hit.hit_unit].hp) * 3 - hit.covered * 10;
}

function plan(b, u) {
    const t = b.units[u];
    t.attack = DIR_NONE;
    if (t.kind === U_TURRET) {
        if (t.off) return;
        let best = 0;
        for (let d = 0; d < 4; d++) {
            const s = aim_score(b, u, d);
            if (s > best) best = s, t.attack = d;
        }
        if (t.attack !== DIR_NONE) t.facing = t.attack * 2;
        return;
    }
    const dist = new_grid(0), near = new_grid(0);
    reach(b, u, dist);
    crew_distance(b, near);
    let best = -100000, bx = t.x, by = t.y, bd = DIR_NONE;
    for (let y = 0; y < b.h; y++)
        for (let x = 0; x < b.w; x++) {
            if (dist[y][x] < 0) continue;
            t.x = x, t.y = y;
            const base = -hazard_penalty(b, x, y) - dist[y][x];
            for (let d = 0; d < 4; d++) {
                const a = aim_score(b, u, d);
                if (a <= 0) continue;   /* only a line with a crew member in it counts as an attack */
                if (base + a > best) best = base + a, bx = x, by = y, bd = d;
            }
            /* nobody to shoot from here: then as close as it can get */
            const s = base - near[y][x] * 5;
            if (s > best) best = s, bx = x, by = y, bd = DIR_NONE;
        }
    t.x = bx, t.y = by;
    if (bd === DIR_NONE) {
        /* face the nearest crew member anyway, along the longer way to them */
        let best_d = 99;
        for (let i = 0; i < b.nunits; i++) {
            const c = b.units[i];
            if (!c.alive || c.escaped || !UNITS[c.kind].crew) continue;
            const dx = c.x - bx, dy = c.y - by, d = Math.abs(dx) + Math.abs(dy);
            if (d >= best_d) continue;
            best_d = d;
            bd = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? DIR_E : DIR_W) : (dy > 0 ? DIR_S : DIR_N);
        }
    }
    t.attack = bd;
    if (bd !== DIR_NONE) t.facing = bd * 2;
}

function resolve_attack(b, u) {
    const t = b.units[u];
    if (!t.alive || t.attack === DIR_NONE || t.off) return;
    const hit = {}, dir = t.attack;
    const kind = trace_full(b, t.x, t.y, dir, MAP_MAX * 2, hit);
    const hu = hit.hit_unit;
    flash(b, hit.hx, hit.hy, FX_SHOT);
    if (kind === HIT_UNIT) {
        const d = UNITS[t.kind].damage - hit.covered;
        say(b, `${unit_name(b, u)} fires on ${unit_name(b, hu)}: ${d}.`);
        hurt(b, hu, d);
        if (t.kind === U_HEAVY && b.units[hu].alive) push(b, hu, dir, 1);
    } else {
        say(b, `${unit_name(b, u)} fires and misses.`);
        strike(b, kind, hit.hx, hit.hy, dir, false);
    }
}

/* ------------------------------------------------------------------ the round */
function meteor_cell(b, x, y) {
    const f = b.floor[y][x];
    return floor_solid(f) && f !== F_DOCK && f !== F_VAULT;
}

function choose_hazards(b) {
    /* the next shower */
    b.nmeteor = 0;
    const showers = b.round >= 5 ? 2 : b.round >= 2 ? 1 : 0;
    for (let tries = 0; b.nmeteor < showers && tries < 50; tries++) {
        const x = rnd_to(b, b.w), y = rnd_to(b, b.h);
        if (!meteor_cell(b, x, y)) continue;
        let dup = false;
        for (let i = 0; i < b.nmeteor; i++) dup = dup || (b.meteor[i][0] === x && b.meteor[i][1] === y);
        if (dup) continue;
        b.meteor[b.nmeteor][0] = x;
        b.meteor[b.nmeteor][1] = y;
        b.nmeteor++;
    }
    /* where the fire goes next: each fire may take one neighbour, three at most */
    b.nspread = 0;
    for (let y = 0; y < b.h; y++)
        for (let x = 0; x < b.w; x++) {
            if (!b.fire[y][x] || b.nspread >= 3) continue;
            const start = rnd_to(b, 4);
            for (let k = 0; k < 4; k++) {
                const d = (start + k) % 4, nx = x + DX[d], ny = y + DY[d];
                if (!flammable(b, nx, ny) || b.fire[ny][nx] || edge_blocks(b, x, y, d)) continue;
                let dup = false;
                for (let i = 0; i < b.nspread; i++) dup = dup || (b.spread[i][0] === nx && b.spread[i][1] === ny);
                if (dup) continue;
                b.spread[b.nspread][0] = nx;
                b.spread[b.nspread][1] = ny;
                b.nspread++;
                break;
            }
        }
}

function hostiles_alive(b) {
    let n = 0;
    for (let i = 0; i < b.nunits; i++)
        if (b.units[i].alive && !UNITS[b.units[i].kind].crew) n++;
    return n;
}

function add_unit(b, kind, x, y) {
    if (b.nunits >= MAX_UNITS) {
        /* reuse the place of one long gone (a copy of the struct, as in C, not a second reference to it) */
        for (let i = 0; i < b.nunits; i++)
            if (!b.units[i].alive && !UNITS[b.units[i].kind].crew) { b.units[i] = Object.assign({}, b.units[--b.nunits]); break; }
        if (b.nunits >= MAX_UNITS) return;
    }
    const t = new_unit();
    b.units[b.nunits++] = t;
    t.kind = kind;
    t.x = x, t.y = y;
    t.hp = t.maxhp = UNITS[kind].hp;
    if ((kind === U_DRONE || kind === U_HEAVY) && perk(b, R_TEARDOWN) && t.maxhp > 1) t.hp = --t.maxhp;
    t.move = UNITS[kind].move;
    t.crew = -1;
    t.facing = 4;
    t.attack = DIR_NONE;
    t.alive = true;
}

/* the hostiles move and show what they will do, the hazards too */
function battle_begin_round(b) {
    b.round++;
    if (b.round > 1) say(b, `-- Round ${b.round} --`);
    /* a drone comes in where it was shown */
    if (b.spawn[0] >= 0) {
        if (walkable(b, b.spawn[0], b.spawn[1])) {
            add_unit(b, U_DRONE, b.spawn[0], b.spawn[1]);
            say(b, 'A drone drops in from a maintenance shaft.');
        }
        b.spawn[0] = -1;
    }
    if (b.round % 4 === 3 && hostiles_alive(b) < 5) {
        for (let tries = 0; tries < 40; tries++) {
            const x = rnd_to(b, b.w), y = rnd_to(b, Math.trunc(b.h / 3) + 1);
            if (!walkable(b, x, y) || b.fire[y][x] || b.floor[y][x] === F_ICE) continue;
            b.spawn[0] = x, b.spawn[1] = y;
            break;
        }
    }
    choose_hazards(b);
    for (let i = 0; i < b.nunits; i++) {
        const t = b.units[i];
        if (!t.alive || !UNITS[t.kind].crew) continue;
        t.ap = 3;
    }
    draw_cards(b, HAND_SIZE - b.nhand);
    for (let i = 0; i < b.nunits; i++)
        if (b.units[i].alive && !UNITS[b.units[i].kind].crew) plan(b, i);
}

function crew_left(b) {
    let n = 0;
    for (let i = 0; i < b.nunits; i++)
        if (b.units[i].alive && !b.units[i].escaped && UNITS[b.units[i].kind].crew) n++;
    return n;
}

function on_dock(b, u) { return b.floor[b.units[u].y][b.units[u].x] === F_DOCK; }

function lose_stragglers(b, how) {
    for (let i = 0; i < b.nunits; i++) {
        const t = b.units[i];
        if (!t.alive || t.escaped || !UNITS[t.kind].crew) continue;
        if (on_dock(b, i)) { t.escaped = true; continue; }
        t.alive = false;
        say(b, `${unit_name(b, i)} is ${how}.`);
    }
}

function extract(b) {
    lose_stragglers(b, 'left behind');
    b.end = END_EXTRACTED;
    say(b, 'The shuttle casts off.');
}

/* what was shown happens; then the next round begins */
function battle_end_turn(b) {
    if (b.end) return;
    /* the hand goes to the discard */
    for (let i = 0; i < b.nhand; i++) discard_card(b, b.hand[i]);
    b.nhand = 0;
    /* 1: the hostiles fire as shown */
    for (let i = 0; i < b.nunits; i++)
        if (!UNITS[b.units[i].kind].crew) resolve_attack(b, i);
    /* 2: the shower */
    for (let i = 0; i < b.nmeteor; i++) {
        const x = b.meteor[i][0], y = b.meteor[i][1];
        flash(b, x, y, FX_BLAST);
        let u = unit_at(b, x, y);
        if (u >= 0) { say(b, `Micrometeorites strike ${unit_name(b, u)}: 2.`); hurt(b, u, 2); }
        if (b.floor[y][x] === F_CRACKED) {
            b.floor[y][x] = F_BREACH;
            b.prop[y][x] = P_NONE;
            b.fire[y][x] = false;
            say(b, 'The hull gives way: a new breach.');
            u = unit_at(b, x, y);
            if (u >= 0) spaced(b, u);
        } else if (meteor_cell(b, x, y) && b.floor[y][x] !== F_ICE) b.floor[y][x] = F_CRACKED;
        if (b.prop[y][x] === P_GAS) explode(b, x, y, 0);
    }
    b.nmeteor = 0;
    /* 3: the fire spreads; a canister in it goes off */
    for (let i = 0; i < b.nspread; i++)
        if (flammable(b, b.spread[i][0], b.spread[i][1])) b.fire[b.spread[i][1]][b.spread[i][0]] = true;
    b.nspread = 0;
    for (let y = 0; y < b.h; y++)
        for (let x = 0; x < b.w; x++)
            if (b.fire[y][x] && b.prop[y][x] === P_GAS) explode(b, x, y, 0);
    /* 4: the vents pull, the nearest first */
    for (let dist = 1; dist <= 3; dist++)
        for (let i = 0; i < b.nunits; i++) {
            const t = b.units[i];
            if (!t.alive || t.escaped || t.anchored || t.kind === U_TURRET) continue;
            const d = vent_pull(b, t.x, t.y);
            if (d === DIR_NONE) continue;
            /* only those this far from their vent, this time round */
            let cx = t.x, cy = t.y, k = 0;
            while (k < 3) {
                k++;
                if (edge_kind(b, cx, cy, d) === W_AIRLOCK_OPEN) break;
                cx += DX[d], cy += DY[d];
                if (!in_map(b, cx, cy) || b.floor[cy][cx] === F_BREACH) break;
            }
            if (k !== dist) continue;
            flash(b, t.x, t.y, FX_VENT);
            if (shove(b, i, d, false)) say(b, `The vent drags ${unit_name(b, i)}.`);
            if (t.alive) slide(b, i, d);
        }
    /* 5: fire and live floors */
    for (let i = 0; i < b.nunits; i++) {
        const t = b.units[i];
        if (!t.alive || t.escaped) continue;
        if (b.fire[t.y][t.x] && !t.insulated && t.kind !== U_TURRET) { say(b, `${unit_name(b, i)} burns: 1.`); hurt(b, i, 1); }
        if (t.alive && b.floor[t.y][t.x] === F_ELECTRIC && t.kind !== U_TURRET) { say(b, `${unit_name(b, i)} is shocked: 1.`); hurt(b, i, 1); }
    }
    /* 6: air */
    if (b.air > 0) b.air--;
    if (b.air === 0) {
        say(b, 'No air left: the crew are suffocating.');
        for (let i = 0; i < b.nunits; i++)
            if (b.units[i].alive && !b.units[i].escaped && UNITS[b.units[i].kind].crew) hurt(b, i, 1);
    }
    /* 7: the vault's gauge */
    if (b.gauge >= 0) {
        b.gauge += 1 + rnd_to(b, 2);
        if (b.gauge >= b.gauge_max) {
            b.gauge = b.gauge_max;
            say(b, 'Cascade breach! The sector seals itself.');
            lose_stragglers(b, 'sealed in');
            b.end = END_CASCADE;
            return;
        }
    }
    for (let i = 0; i < b.nunits; i++) b.units[i].anchored = b.units[i].insulated = false;
    if (!crew_left(b)) {
        b.end = END_WIPED;
        say(b, 'The whole crew is lost.');
        return;
    }
    battle_begin_round(b);
}

/* ------------------------------------------------------------------ what the crew can do */
function role_act_ap(kind) { return 1; }

function role_act_name(kind) {
    switch (kind) {
    case U_ENGINEER: return 'Weld';
    case U_BREAKER: return 'Shove';
    default: return 'Patch';
    }
}

/* the medic's patch needs no direction; the others do */
function role_needs_dir(kind) { return kind !== U_MEDIC; }

/* the cell next to unit u towards dir: fills at.x, at.y */
function adjacent(b, u, dir, at) {
    at.x = b.units[u].x + DX[dir];
    at.y = b.units[u].y + DY[dir];
}

function interact_ap(b, u, dir) {
    if (dir < 0) return 1;
    const at = {};
    adjacent(b, u, dir, at);
    const x = at.x, y = at.y;
    const e = edge_kind(b, b.units[u].x, b.units[u].y, dir);
    if (e === W_DOOR || e === W_DOOR_OPEN || e === W_AIRLOCK || e === W_AIRLOCK_OPEN) return 1;
    if (!in_map(b, x, y) || !edge_open(e)) return 1;
    const p = b.prop[y][x];
    return p === P_TERMINAL || p === P_VAULT ? 2 : 1;
}

/* what using the cell towards dir does, or null if nothing */
function interact_name(b, u, dir) {
    if (dir < 0) return 'Use';
    const at = {};
    adjacent(b, u, dir, at);
    const x = at.x, y = at.y;
    const e = edge_kind(b, b.units[u].x, b.units[u].y, dir);
    switch (e) {
    case W_DOOR: return 'Open door';
    case W_DOOR_OPEN: return 'Close door';
    case W_AIRLOCK: return 'Open airlock';
    case W_AIRLOCK_OPEN: return 'Close airlock';
    }
    if (!in_map(b, x, y) || !edge_open(e)) return null;
    switch (b.prop[y][x]) {
    case P_TERMINAL: return 'Hack terminal';
    case P_JUNCTION: return 'Kill the power';
    case P_POD: return 'Wake the sleeper';
    case P_VAULT: return 'Crack the vault';
    case P_VAULT_OPEN: return 'Push deeper';
    case P_FUEL: return 'Take fuel cells';
    case P_OXYGEN: return 'Take oxygen';
    }
    return null;
}

/* a refusal: why.text says why, when the caller asked (every reason fits the C's 96-byte buffers) */
function fail(why, text) {
    if (why) why.text = text;
    return false;
}

function can_act(b, u, act, dir, why) {
    const t = b.units[u];
    if (b.end || !t.alive || t.escaped || !UNITS[t.kind].crew) return fail(why, 'Not now.');
    if (act === ACT_EXTRACT) {
        for (let i = 0; i < b.nunits; i++)
            if (b.units[i].alive && !b.units[i].escaped && UNITS[b.units[i].kind].crew && on_dock(b, i)) return true;
        return fail(why, 'Nobody is on the dock.');
    }
    if (t.ap < 1) return fail(why, 'No AP left.');
    if (act === ACT_MOVE) return true;
    if (act === ACT_ROLE) {
        if (t.ap < role_act_ap(t.kind)) return fail(why, 'Not enough AP.');
        if (!role_needs_dir(t.kind) || dir < 0) return true;
        const at = {};
        adjacent(b, u, dir, at);
        const x = at.x, y = at.y;
        if (t.kind === U_ENGINEER) {
            const e = edge_kind(b, t.x, t.y, dir);
            if (e !== W_DOOR && e !== W_DOOR_OPEN && e !== W_WELDED) return fail(why, 'No door there.');
            if (e === W_DOOR_OPEN && unit_at(b, x, y) >= 0) return fail(why, 'Someone is in the doorway.');
            return true;
        }
        const o = in_map(b, x, y) && edge_open(edge_kind(b, t.x, t.y, dir)) ? unit_at(b, x, y) : -1;
        if (o < 0) return fail(why, 'Nobody there to shove.');
        if (b.units[o].kind === U_TURRET) return fail(why, 'A turret is bolted down.');
        return true;
    }
    if (act === ACT_INTERACT) {
        if (dir < 0) return true;
        if (!interact_name(b, u, dir)) return fail(why, 'Nothing to use there.');
        if (t.ap < interact_ap(b, u, dir)) return fail(why, 'Not enough AP.');
        const at = {};
        adjacent(b, u, dir, at);
        const e = edge_kind(b, t.x, t.y, dir);
        if (e === W_DOOR_OPEN && unit_at(b, at.x, at.y) >= 0) return fail(why, 'Someone is in the doorway.');
        return true;
    }
    return fail(why, 'Not now.');
}

function loot_card(b) {
    const rare = [C_CUTTER, C_AP_ROUNDS, C_REROUTE, C_COOLANT, C_GAUNTLET, C_THERMAL, C_SCAN, C_MAGBOOTS, C_STIM];
    const c = rare[rnd_to(b, rare.length)];
    if (b.loot.ncards < 8) b.loot.cards[b.loot.ncards++] = c;
    say(b, `Found: ${CARDS[c].name} (card).`);
}

function do_act(b, u, act, dir) {
    if (!can_act(b, u, act, dir, null)) return false;
    const t = b.units[u];
    if (act === ACT_EXTRACT) { extract(b); return true; }
    if (act === ACT_MOVE) return false;   /* moving goes through do_move */
    if (dir < 0 && (act === ACT_INTERACT || role_needs_dir(t.kind))) return false;
    if (dir >= 0) t.facing = dir * 2;
    const at = { x: 0, y: 0 };
    if (dir >= 0) adjacent(b, u, dir, at);
    const x = at.x, y = at.y;
    if (act === ACT_ROLE) {
        t.ap -= role_act_ap(t.kind);
        if (t.kind === U_ENGINEER) {
            const e = edge_kind(b, t.x, t.y, dir);
            set_edge(b, t.x, t.y, dir, e === W_WELDED ? W_DOOR : W_WELDED);
            flash(b, t.x, t.y, FX_SPARK);
            say(b, e === W_WELDED ? 'Engineer cuts the weld.' : 'Engineer welds the door shut.');
        } else if (t.kind === U_BREAKER) {
            const o = unit_at(b, x, y);
            say(b, `Breaker shoves ${unit_name(b, o)}.`);
            push(b, o, dir, 1);
        } else {
            for (let i = 0; i < b.nunits; i++) {
                const c = b.units[i];
                if (!c.alive || c.escaped || !UNITS[c.kind].crew) continue;
                const dx = c.x - t.x, dy = c.y - t.y;
                if (dx * dx + dy * dy > 1 || c.hp >= c.maxhp) continue;
                c.hp += perk(b, R_MEDICINE) ? 2 : 1;
                if (c.hp > c.maxhp) c.hp = c.maxhp;
                flash(b, c.x, c.y, FX_HEAL);
            }
            say(b, `${unit_name(b, u)} patches up the crew nearby.`);
        }
        return true;
    }
    /* interact */
    const e = edge_kind(b, t.x, t.y, dir);
    t.ap -= interact_ap(b, u, dir);
    switch (e) {
    case W_DOOR: set_edge(b, t.x, t.y, dir, W_DOOR_OPEN); return true;
    case W_DOOR_OPEN: set_edge(b, t.x, t.y, dir, W_DOOR); return true;
    case W_AIRLOCK: set_edge(b, t.x, t.y, dir, W_AIRLOCK_OPEN); say(b, 'The airlock opens: the room vents.'); return true;
    case W_AIRLOCK_OPEN: set_edge(b, t.x, t.y, dir, W_AIRLOCK); say(b, 'The airlock closes.'); return true;
    }
    switch (b.prop[y][x]) {
    case P_TERMINAL:
        b.prop[y][x] = P_TERMINAL_HACKED;
        for (let i = 0; i < b.nunits; i++)
            if (b.units[i].kind === U_TURRET && b.units[i].alive) b.units[i].off = true, b.units[i].attack = DIR_NONE;
        b.loot.data++;
        say(b, 'Terminal hacked: the turrets power down. A data core copied.');
        break;
    case P_JUNCTION:
        for (let yy = 0; yy < b.h; yy++)
            for (let xx = 0; xx < b.w; xx++)
                if (b.floor[yy][xx] === F_ELECTRIC) b.floor[yy][xx] = F_HULL;
        b.prop[y][x] = P_CONSOLE;
        say(b, 'Power cut: the live floors go dead.');
        break;
    case P_POD:
        b.prop[y][x] = P_POD_EMPTY;
        b.loot.survivors++;
        say(b, 'A survivor wakes and follows you: one more tech.');
        break;
    case P_VAULT:
        b.prop[y][x] = P_VAULT_OPEN;
        b.gauge = 0;
        b.loot.scrap += 3;
        b.loot.fuel += 1;
        b.loot.data += 1;
        say(b, 'Vault cracked: 3 scrap, 1 fuel cell, 1 data core. The hull groans.');
        loot_card(b);
        break;
    case P_VAULT_OPEN:
        b.pulls++;
        b.gauge++;
        if (b.pulls === 1) loot_card(b);
        else if (b.pulls === 2) { b.loot.blueprints |= 1 << rnd_to(b, BP_COUNT); say(b, 'Found: a ship blueprint.'); }
        else { b.loot.relics++; say(b, 'Found: relic tech.'); }
        if (b.gauge >= b.gauge_max) {
            b.gauge = b.gauge_max;
            say(b, 'Cascade breach! The sector seals itself.');
            lose_stragglers(b, 'sealed in');
            b.end = END_CASCADE;
        }
        break;
    case P_FUEL:
        b.prop[y][x] = P_NONE;
        b.loot.fuel++;
        say(b, 'Took a fuel cell.');
        break;
    case P_OXYGEN:
        b.prop[y][x] = P_NONE;
        b.air += 3;
        say(b, 'Fresh oxygen: +3 air.');
        break;
    }
    return true;
}

function can_play(b, u, hand_index, dir, why) {
    const t = b.units[u];
    if (b.end || !t.alive || t.escaped || !UNITS[t.kind].crew) return fail(why, 'Not now.');
    if (hand_index < 0 || hand_index >= b.nhand) return fail(why, 'No such card.');
    const c = CARDS[b.hand[hand_index]];
    if (t.ap < c.ap) return fail(why, 'Not enough AP.');
    if (c.aim === AIM_SELF || dir < 0) return true;
    const at = {};
    adjacent(b, u, dir, at);
    const x = at.x, y = at.y;
    if (c.aim === AIM_LINE) return true;
    const open = in_map(b, x, y) && edge_open(edge_kind(b, t.x, t.y, dir));
    const o = open ? unit_at(b, x, y) : -1;
    switch (b.hand[hand_index]) {
    case C_GAUNTLET: return o >= 0 ? true : fail(why, 'Nobody there.');
    case C_COVER: return open && walkable(b, x, y) && b.prop[y][x] === P_NONE ? true : fail(why, 'No room there.');
    case C_SEAL: return open && (b.floor[y][x] === F_BREACH || b.fire[y][x]) ? true : fail(why, 'No breach or fire there.');
    case C_TRIAGE: return o >= 0 && is_crew(b, o) ? true : fail(why, 'No crewmate there.');
    }
    return true;
}

function play_card(b, u, hand_index, dir) {
    if (!can_play(b, u, hand_index, dir, null)) return false;
    const info = CARDS[b.hand[hand_index]];
    if (info.aim !== AIM_SELF && dir < 0) return false;
    const t = b.units[u];
    const card = b.hand[hand_index];
    for (let i = hand_index; i < b.nhand - 1; i++) b.hand[i] = b.hand[i + 1];
    b.nhand--;
    discard_card(b, card);
    t.ap -= info.ap;
    if (dir >= 0) t.facing = dir * 2;
    const at = { x: 0, y: 0 };
    if (dir >= 0) adjacent(b, u, dir, at);
    const x = at.x, y = at.y;
    switch (card) {
    case C_ROUNDS: shoot(b, u, dir, 1, false); break;
    case C_AP_ROUNDS: shoot(b, u, dir, 2, true); break;
    case C_CUTTER: {
        let cx = t.x, cy = t.y;
        for (let i = 0; i < cutter_range(b); i++) {
            const e = edge_kind(b, cx, cy, dir);
            if (!edge_open(e)) { strike(b, HIT_EDGE, cx, cy, dir, true); break; }
            cx += DX[dir], cy += DY[dir];
            if (!in_map(b, cx, cy)) break;
            flash(b, cx, cy, FX_SHOT);
            const o = unit_at(b, cx, cy);
            if (o >= 0) { say(b, `The cutter burns through ${unit_name(b, o)}: 2.`); hurt(b, o, 2); }
            if (PROPS[b.prop[cy][cx]].cover === 2) { strike(b, HIT_PROP, cx, cy, dir, true); break; }
        }
        break;
    }
    case C_OVERLOAD: t.ap += 2; discard_card(b, C_SHORT); say(b, 'Capacitor overloaded: +2 AP.'); break;
    case C_GAUNTLET: {
        const o = unit_at(b, x, y);
        say(b, `${unit_name(b, u)} rams ${unit_name(b, o)}: 1.`);
        hurt(b, o, 1);
        if (b.units[o].alive) push(b, o, dir, 2);
        break;
    }
    case C_COVER: b.prop[y][x] = P_COVER; say(b, 'A cover panel snaps open.'); break;
    case C_SEAL:
        if (b.floor[y][x] === F_BREACH) b.floor[y][x] = F_CRACKED;
        b.fire[y][x] = false;
        say(b, 'Sealed.');
        break;
    case C_STIM: t.ap += 1; if (t.hp < t.maxhp) t.hp++; flash(b, t.x, t.y, FX_HEAL); break;
    case C_MAGBOOTS: t.anchored = true; say(b, 'Mag boots locked.'); break;
    case C_COOLANT: {
        let cx = t.x, cy = t.y;
        for (let i = 0; i < 3; i++) {
            if (!edge_open(edge_kind(b, cx, cy, dir))) break;
            cx += DX[dir], cy += DY[dir];
            if (!in_map(b, cx, cy) || PROPS[b.prop[cy][cx]].cover === 2) break;
            const f = b.floor[cy][cx];
            if (floor_solid(f) && f !== F_DOCK && f !== F_VAULT) b.floor[cy][cx] = F_ICE;
            b.fire[cy][cx] = false;
            flash(b, cx, cy, FX_ICE);
        }
        say(b, 'Coolant floods the floor and freezes.');
        break;
    }
    case C_REROUTE:
        for (let yy = 0; yy < b.h; yy++)
            for (let xx = 0; xx < b.w; xx++)
                if (b.floor[yy][xx] === F_ELECTRIC) b.floor[yy][xx] = F_HULL;
        for (let i = 0; i < b.nunits; i++)
            if (b.units[i].kind === U_TURRET) b.units[i].attack = DIR_NONE;
        say(b, 'Power rerouted: turrets idle this round.');
        break;
    case C_TRIAGE: {
        const o = b.units[unit_at(b, x, y)];
        o.hp = o.hp + 2 > o.maxhp ? o.maxhp : o.hp + 2;
        flash(b, x, y, FX_HEAL);
        break;
    }
    case C_SCAN: draw_cards(b, 2); break;
    case C_THERMAL: t.insulated = true; say(b, 'Thermal gear on.'); break;
    case C_SHORT: say(b, 'The short circuit is cleared.'); break;
    case C_TRAUMA: say(b, `${unit_name(b, u)} takes a breath and pushes on.`); break;
    }
    return true;
}
