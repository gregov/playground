'use strict';
/* Signal Decay: the ship screen's arrows and its guide, played by keys as playground-native/decay/test/shipui.sh plays
 * them, read back from the campaign.
 *   node tests/signal-decay/shipui.js */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const BTN = { U: 0, D: 1, L: 2, R: 3, A: 4, B: 5, X: 6, Y: 7, S: 11 };
const app = { pressed: new Array(13).fill(0), repeat: new Array(13).fill(0) };
const sounds = {};
for (const s of ['BACK', 'CLICK', 'NO', 'REPAIR', 'SCAN', 'TURN']) sounds['SFX_' + s] = 0;
const context = vm.createContext({
    console, app, ...sounds, sfx: () => {}, app_now: () => 0,
    BTN_UP: 0, BTN_DOWN: 1, BTN_LEFT: 2, BTN_RIGHT: 3, BTN_A: 4, BTN_B: 5, BTN_X: 6, BTN_Y: 7, BTN_START: 11,
});
for (const f of ['decay.js', 'rules.js', 'mapgen.js', 'ship.js', 'shipui.js']) {
    const file = path.join(__dirname, '..', '..', 'signal-decay', 'js', f);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
}

const K = name => vm.runInContext(name, context);   /* a const of the game's */

/* the campaign after the keys, one a frame; shot as in the native: campaign (new), ship (12 scrap, a tech at the
 * relay), guide (the same, the guide open) */
function play(shot, keys) {
    const c = context.new_campaign();
    context.campaign_new(c, 7);
    if (shot !== 'campaign') {
        c.scrap = 12;
        c.online[K('M_SOLAR')] = c.online[K('M_HYDRO')] = c.online[K('M_REACTOR')] = true;
        c.powered[K('M_HYDRO')] = true;
        c.fuel = 2;
        c.station[K('S_COMMS')] = 1;
    }
    context.ship_ui_open(c, shot === 'guide');
    for (const k of keys.split(' ').filter(Boolean)) {
        app.pressed.fill(0);
        app.pressed[BTN[k]] = 1;
        context.ship_ui_step(1 / 60, {});
    }
    return c;
}

let fail = 0;
function expect(shot, keys, what, ok) {
    if (!ok(play(shot, keys))) { console.log(`FAIL: ${shot} "${keys}": ${what}`); fail = 1; }
}
const relay_on = c => c.online[K('M_COMMS')];
const station = (s, n) => c => c.station[s] === n;

expect('campaign', 'U U U U A', 'relay repaired', relay_on);
expect('campaign', 'D D D U U U U U A', 'relay repaired', relay_on);
expect('campaign', 'U U U U D R U A', 'relay repaired', relay_on);
expect('campaign', 'U U U U R R D U A', 'relay repaired', relay_on);
expect('campaign', 'L A', 'Hull Patching staffed', station(3, 1));
expect('campaign', 'L U D L L A', 'Comms Relay staffed', station(1, 1));
expect('campaign', 'L L L R R R R U U U U U A', 'relay repaired', relay_on);
expect('campaign', 'U U U A', 'relay still offline', c => !relay_on(c));

expect('guide', 'A A A A A A L A', 'Hull Patching staffed', station(3, 1));
expect('guide', 'S L A', 'Hull Patching staffed', station(3, 1));
expect('guide', 'A A A A A L A', 'Hull Patching empty', station(3, 0));
expect('ship', 'Y S L A', 'Hull Patching staffed', station(3, 1));
expect('ship', 'Y L A', 'Hull Patching empty', station(3, 0));
expect('ship', 'S D A S L A', 'Hull Patching staffed', station(3, 1));

if (!fail) console.log('ship screen: ok');
process.exit(fail);
