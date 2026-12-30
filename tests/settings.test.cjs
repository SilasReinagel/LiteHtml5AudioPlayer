// Run with node --test tests/settings.test.cjs. No browser, audio files or packages needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const source = readFileSync(join(__dirname, '../js/audioplayer.js'), 'utf8');

function store() {
    const map = new Map();
    return {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value)
    };
}

function page(localStorage, pathname = '/demo') {
    const controls = {};
    const document = {
        getElementById(id) {
            return controls[id] ??= {
                style: {},
                setAttribute(key, value) { this[key] = value; },
                appendChild() {},
                cloneNode: () => ({
                    getElementsByTagName: () => [{ removeAttribute() {} }],
                    removeAttribute() {}
                })
            };
        }
    };
    const ctx = { window: { location: { pathname }, localStorage }, document, navigator: {} };
    runInNewContext(source, ctx, { timeout: 1000 });
    const settings = new ctx.AudioSettings({ volume: 80, isLooping: false });
    new ctx.VolumeControl(settings);
    const played = [];
    const audio = {
        addOnEndedListener(fn) { this.ended = fn; },
        setAudioSources() {},
        play() {}
    };
    new ctx.Playlist([{ name: 'first' }, { name: 'last' }], audio,
        song => played.push(song.name), settings);
    return { controls, settings, audio, played };
}

test('zero persists and unmuting after reload restores the previous volume', () => {
    const db = store();
    const { controls } = page(db);
    controls['volume-control'].value = '26';
    controls['volume-control'].oninput();
    controls['volume-img'].onclick();
    const next = page(db);
    assert.equal(next.settings.volume, 0);
    next.controls['volume-img'].onclick();
    assert.equal(page(db).settings.volume, 26);
    assert.equal(page(db, '/different').settings.volume, 80);
});

test('looping wraps only at the end and updates the navigation controls', () => {
    const db = store();
    page(db).controls['loop-button'].onclick();
    const { audio, controls, played } = page(db);
    assert.equal(controls['loop-button']['aria-pressed'], 'true');
    assert.equal(controls['previous-button'].disabled, false);
    audio.ended();
    audio.ended();
    assert.deepEqual(played, ['first', 'last', 'first']);
    assert.equal(page(db, '/different').settings.isLooping, false);
    controls['loop-button'].onclick();
    assert.equal(controls['previous-button'].disabled, true);
    audio.ended();
    audio.ended();
    assert.deepEqual(played, ['first', 'last', 'first', 'last']);
    assert.equal(controls['next-button'].disabled, true);
    assert.equal(page(db).settings.isLooping, false);
});

test('broken storage leaves live controls usable', () => {
    for (const invalid of ['{', '{"level":999}', '"true"']) {
        const { settings, controls } = page({
            getItem: () => invalid,
            setItem() { throw Error('quota'); }
        });
        assert.equal(settings.volume, 80);
        assert.equal(settings.isLooping, false);
        controls['loop-button'].onclick();
        controls['volume-img'].onclick();
        assert.equal(settings.volume, 0);
        assert.equal(settings.isLooping, true);
    }
});
