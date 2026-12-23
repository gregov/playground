'use strict';
/* Signal Decay: the campaign in the browser's localStorage, as JSON, written between missions (a port of save.c). A save
 * from a build whose campaign is laid out differently, or a damaged one, is refused with a message, not misread. The
 * settings have a key of their own: a new campaign keeps them. */

const SAVE_KEY = 'signal-decay.save';
const GUIDE_KEY = 'signal-decay.guide';

function save_campaign(c) {
    try {
        localStorage.setItem(SAVE_KEY, JSON.stringify(c));
        return true;
    } catch (e) {
        console.warn(`${SAVE_KEY}: could not save: ${e}`);
        return false;
    }
}

/* the C's check of the save's size: value has the shape of model (a new_campaign()), key for key, every array as long,
 * every number an integer that fits the C's int or uint32_t */
function same_shape(model, value) {
    if (Array.isArray(model)) {
        if (!Array.isArray(value) || value.length !== model.length) return false;
        for (let i = 0; i < model.length; i++)
            if (!same_shape(model[i], value[i])) return false;
        return true;
    }
    if (typeof model === 'object') {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
        const keys = Object.keys(model);
        if (Object.keys(value).length !== keys.length) return false;
        for (const k of keys)
            if (!Object.prototype.hasOwnProperty.call(value, k) || !same_shape(model[k], value[k])) return false;
        return true;
    }
    if (typeof model === 'number') return Number.isInteger(value) && value >= -0x80000000 && value <= 0xffffffff;
    return typeof value === typeof model;
}

/* fills c with the saved campaign; false, with a message, if there is none or it cannot be trusted (c is then untouched) */
function load_campaign(c) {
    let text;
    try {
        text = localStorage.getItem(SAVE_KEY);
    } catch (e) {
        console.warn(`${SAVE_KEY}: could not read: ${e}`);
        return false;
    }
    if (text === null) return false;
    let saved;
    try {
        saved = JSON.parse(text);
    } catch (e) {
        console.warn(`${SAVE_KEY}: damaged, not loaded: ${e}`);
        return false;
    }
    if (!same_shape(new_campaign(), saved) || saved.version !== CAMPAIGN_VERSION) {
        console.warn(`${SAVE_KEY}: from another version of the game, not loaded`);
        return false;
    }
    if (!campaign_valid(saved)) {
        console.warn(`${SAVE_KEY}: damaged or from another version, not loaded`);
        return false;
    }
    Object.assign(c, saved);
    return true;
}

function has_save() {
    const c = new_campaign();
    return load_campaign(c) && !c.over;
}

function delete_save() {
    try {
        localStorage.removeItem(SAVE_KEY);
    } catch (e) {
        console.warn(`${SAVE_KEY}: could not delete: ${e}`);
    }
}

/* the guide to the ship opens by itself only until then */
function guide_seen() {
    try {
        return localStorage.getItem(GUIDE_KEY) === '1';
    } catch (e) {
        return false;
    }
}

function guide_mark_seen() {
    try {
        localStorage.setItem(GUIDE_KEY, '1');
    } catch (e) {
        console.warn(`${GUIDE_KEY}: could not save: ${e}`);
    }
}
