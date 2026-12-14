import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createGame, inspectGame, applyMove } from '../src/features/games/shadow-chess/rules.mjs';
import { createChessAudio } from '../src/features/games/shadow-chess/audio-runtime.mjs';
import { gateSounds } from '../src/features/games/shadow-chess/visuals/opening.js';
import {
  CAPTURE_MS, CLASH_FRACTION, COUNTER_FRACTION, STRIKE_FRACTION, RELIC_TOUCH_FRACTION,
  RELIC_BOUNCE_FRACTION, RELIC_TOPPLE_FRACTION, RELIC_ROCK_FRACTION, RELIC_REST_FRACTION,
  PROMOTION_MS, CASTLE_MS, CAPTURE_RETURN_MS, SPECIAL_RETURN_MS, moveStory,
} from '../src/features/games/shadow-chess/movement.mjs';
const captureTotal = CAPTURE_MS + CAPTURE_RETURN_MS;
const tick = () => new Promise(resolve => setImmediate(resolve));
test('unsupported browsers do not expose a retry button for missing Web Audio', () => {
  assert.equal(createChessAudio({ownerDocument:{defaultView:{}}}),null);
});
function target() {
  const handlers = new Map();
  return { handlers, addEventListener: (k, v) => handlers.set(k, v), removeEventListener: k => handlers.delete(k),
    fire(k, value = {}) { handlers.get(k)?.({ type: k, isTrusted: true, ...value }); } };
}
function harness({ delayed = false, quiet = false } = {}) {
  const root = target(), document = { ...target(), hidden: false }, window = target();
  const media = [], gains = [], pending = [], statuses = [];
  let created = 0;
  const context = { currentTime: 0, state: 'suspended', destination: {},
    resume() { this.state = 'running'; return Promise.resolve(); },
    suspend() { this.state = 'suspended'; return Promise.resolve(); },
    close() { this.state = 'closed'; return Promise.resolve(); },
    createMediaElementSource(element) { return { connect(node) { element.level = node.gain; }, disconnect() { this.disconnected = true; } }; },
    createGain() {
      const gain = { value: 0, ramps: [], cancelScheduledValues() {}, setValueAtTime(v) { this.value = v; },
        linearRampToValueAtTime(v, time) { this.value = v; this.ramps.push({ value: v, time }); } };
      gains.push(gain); return { gain, connect() {}, disconnect() {} };
    },
  };
  const audio = createChessAudio(root, {
    tracks: { gameMusic: { url: '/games/shadow-chess/audio/vigil.mp3', gain: 0.1, fadeSeconds: 4 }, gameSfx: { url: '/fire.mp3', gain: 0.08, fadeSeconds: 1 } },
    comfort: { gameMusic: !quiet, gameSfx: !quiet }, onStatus: s => statuses.push(s),
    environment: { document, window, makeContext() { created++; return context; }, makeAudio() {
      const a = { calls: 0, paused: true, play() { this.calls++; this.paused = false; return delayed ? new Promise((resolve, reject) => pending.push({ resolve, reject })) : Promise.resolve(); }, pause() { this.paused = true; }, removeAttribute() { delete this.src; }, load() {} }; media.push(a); return a;
    } },
  });
  return { audio, root, document, window, media, gains, pending, statuses, context, created: () => created };
}
test('audio remains unloaded before a trusted gesture and honors shared quiet preferences', async () => {
  const h = harness({ quiet: true }); h.audio.setReady(true);
  h.root.fire('pointerup'); assert.equal(h.created(), 0); assert.equal(h.media.length, 0);
  h.audio.setComfort({ gameMusic: true, gameSfx: false });
  h.root.fire('pointerup', { isTrusted: false }); assert.equal(h.created(), 0);
  h.root.fire('pointerup'); await tick();
  assert.equal(h.media.length, 1); assert.equal(h.media[0].src, '/games/shadow-chess/audio/vigil.mp3'); assert.equal(h.media[0].paused, false);
  h.audio.dispose();
});
test('scene readiness, rotation, page visibility and independent toggles gate playback', async () => {
  const h = harness(); h.root.fire('pointerup'); assert.equal(h.media.length, 0);
  h.audio.setReady(true); await tick(); assert.equal(h.media.length, 2);
  h.audio.setComfort({ gameMusic: false, gameSfx: true }); assert.equal(h.media[0].paused, true); assert.equal(h.media[1].paused, false);
  h.audio.setActive(false); assert.ok(h.media.every(a => a.paused));
  h.audio.setActive(true); await tick(); assert.equal(h.media[1].paused, false);
  h.document.hidden = true; h.document.fire('visibilitychange'); assert.ok(h.media.every(a => a.paused));
  h.document.hidden = false; h.document.fire('visibilitychange'); await tick(); assert.equal(h.media[1].paused, false);
  h.window.fire('pagehide'); assert.ok(h.media.every(a => a.paused));
  h.window.fire('pageshow'); await tick(); assert.equal(h.media[1].paused, false);
  h.audio.dispose(); assert.equal(h.context.state, 'closed');
  assert.equal(h.root.handlers.size + h.document.handlers.size + h.window.handlers.size, 0);
  assert.ok(h.media.every(a => a.paused && !a.src));
});
test('a late play completion cannot revive muted or destroyed sound', async () => {
  const h = harness({ delayed: true }); h.audio.setReady(true); h.root.fire('pointerup');
  h.audio.setComfort({ gameMusic: false, gameSfx: false });
  h.pending.forEach(p => p.resolve()); await tick(); assert.ok(h.media.every(a => a.paused));
  assert.ok(h.media.every(a => a.level.value === 0));
  h.audio.setComfort({ gameMusic: true, gameSfx: true });
  h.audio.dispose(); h.pending.forEach(p => p.resolve()); await tick();
  assert.ok(h.media.every(a => a.paused && !a.src)); assert.equal(h.context.state, 'closed');
});
test('blocked media retries only after another genuine interaction', async () => {
  const h = harness({ delayed: true }); h.audio.setReady(true); h.root.fire('pointerup');
  h.pending.forEach(p => p.reject(new Error('Activation expired'))); await tick();
  assert.equal(h.statuses.at(-1).failed, true);
  h.audio.setReady(true); assert.equal(h.media[0].calls, 1);
  h.root.fire('pointerup'); assert.equal(h.media[0].calls, 2);
  h.audio.dispose();
});

test('scores stream on demand, change smoothly and keep Vigil for an unknown saved score', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness({ quiet: true });
  t.after(() => h.audio.dispose());
  const pick = (chessScore, gameMusic = true) => h.audio.setComfort({ gameMusic, gameSfx: false, chessScore });
  pick('epic', false); h.audio.setReady(true); h.root.fire('click');
  pick('relaxed'); h.root.fire('click', { isTrusted: false });
  assert.equal(h.media.length, 0);
  h.root.fire('click'); await tick();
  assert.equal(h.media.length, 1);
  const [first] = h.media;
  assert.equal(first.src, '/games/shadow-chess/scores/relaxed.mp3');
  assert.equal(first.loop, true); assert.equal(first.preload, 'none');
  pick('relaxed'); h.root.fire('click'); await tick();
  assert.equal(first.calls, 1);
  pick('battle'); await tick();
  const second = h.media[1];
  assert.equal(second.src, '/games/shadow-chess/scores/battle.mp3');
  assert.deepEqual(first.level.ramps.at(-1), { value: 0, time: .55 });
  assert.equal(second.level.ramps.at(-1).time, .55);
  assert.equal(second.paused || first.paused, false);
  pick('relaxed'); await tick();  // reverse the fade while both are still running
  t.mock.timers.tick(650);
  assert.equal(first.calls, 1); assert.equal(first.paused, false);
  assert.ok(first.level.value > 0); assert.ok(second.paused && !second.src);
  for (const id of ['epic', 'melancholy', 'battle', 'relaxed', 'vigil', '../../unknown']) {
    pick(id); await tick(); t.mock.timers.tick(650);
    const expected = ['epic', 'melancholy', 'battle', 'relaxed'].includes(id) ? '/games/shadow-chess/scores/' + id + '.mp3' : '/games/shadow-chess/audio/vigil.mp3';
    assert.ok(statSync(new URL('../public' + expected, import.meta.url)).size > 0);
    assert.deepEqual(h.media.filter(m => !m.paused).map(m => m.src), [expected]);
  }
  const count = h.media.length;
  pick('battle', false); t.mock.timers.tick(1000);
  assert.equal(h.media.length, count); assert.ok(h.media.every(m => m.paused));
  pick('battle'); await tick();
  assert.equal(h.media.at(-1).src, '/games/shadow-chess/scores/battle.mp3');
});

test('outdated play results cannot replace the selected score or revive a fading stream', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness({ delayed: true });
  const pick = chessScore => h.audio.setComfort({ gameMusic: true, gameSfx: false, chessScore });
  pick('epic'); h.audio.setReady(true); h.root.fire('click');
  pick('relaxed'); pick('battle');
  h.pending[2].resolve(); h.pending[1].reject(new Error('old')); h.pending[0].resolve(); await tick();
  assert.ok(h.media.slice(0, 2).every(m => !m.src && m.paused && !m.level.value));
  assert.equal(h.statuses.at(-1).failed, false);
  assert.equal(h.media[2].paused, false); assert.ok(h.media[2].level.value > 0);
  pick('melancholy'); h.audio.setActive(false);
  h.pending[3].resolve(); await tick(); t.mock.timers.tick(700);
  assert.ok(h.media.every(m => m.paused && !m.level.value));
  h.audio.setActive(true); h.pending[4].resolve(); await tick();
  assert.equal(h.media.filter(m => !m.paused).length, 1);
  pick('vigil'); h.audio.dispose();
  h.pending[5].resolve(); await tick(); t.mock.timers.tick(1000);
  assert.ok(h.media.every(m => m.paused && !m.src && !m.level.value));
});

function endingHarness({ hold = false, fail = false } = {}) {
  const h = harness({ quiet: true }), requests = [], voices = [], decodes = [];
  h.window.fetch = async (url, options) => {
    requests.push({ url, ...options });
    return { ok: !fail, arrayBuffer: async () => url };
  };
  h.context.decodeAudioData = async id => {
    if (hold) await new Promise(resolve => decodes.push(resolve));
    return { id, numberOfChannels: 2, duration: 9 };
  };
  h.context.createBufferSource = () => ({
    connect(level) { this.level = level; },
    disconnect() { this.disconnected = true; },
    start(time, offset, duration) { Object.assign(this, { time, offset, duration }); voices.push(this); },
    stop() { this.stopped = true; },
  });
  const policy = { gameMusic: true, gameSfx: false, chessBattles: false, chessEndings: false, reducedMotion: true };
  h.audio.setComfort(policy);
  return { ...h, policy, requests, voices, decodes };
}

test('victory and defeat are independent of animation and effects, with one cue per result and a shared music duck', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = endingHarness();
  t.after(() => h.audio.dispose());
  h.audio.playEnding(true); h.root.fire('click'); await tick();
  assert.equal(h.requests.length, 0, 'Opening still owns playback');
  h.audio.setReady(true); await tick();
  assert.deepEqual(h.requests.map(r => r.url), ['/games/shadow-chess/scores/victory.mp3', '/games/shadow-chess/scores/defeat.mp3']);
  assert.ok(h.requests.every(r => r.mode === 'same-origin' && r.credentials === 'omit'));
  assert.equal(h.voices.length, 0, 'no belated cue on unlock');
  h.audio.playEnding(undefined); h.audio.playEnding('draw'); h.audio.playEnding(false, NaN);
  h.audio.playEnding(true, -1); h.audio.playEnding(true, 9);
  assert.equal(h.voices.length, 0);
  h.audio.playEnding(true); h.audio.playEnding(true); await tick();
  assert.equal(h.voices.length, 1);
  const [win] = h.voices, duck = h.gains[1];
  assert.equal(win.buffer.id, h.requests[0].url); assert.equal(win.loop, false);
  assert.ok(duck.value < .05 && win.level.gain.value > 0);
  h.audio.setComfort({ ...h.policy, chessScore: 'battle' }); await tick();
  assert.equal(h.requests.length, 2); assert.ok(duck.value < .05);
  t.mock.timers.tick(8999); assert.ok(!win.stopped);
  t.mock.timers.tick(1);
  assert.ok(win.stopped && win.disconnected); assert.equal(duck.value, 1);
  h.audio.playEnding(true); h.root.fire('click'); await tick();
  assert.equal(h.voices.length, 1);
  h.audio.stopEnding(); h.audio.playEnding(false, 2.4);
  const loss = h.voices[1];
  assert.equal(loss.buffer.id, h.requests[1].url); assert.equal(loss.loop, false);
  assert.ok(loss.offset >= 2.4); assert.ok(Math.abs(loss.offset + loss.duration - 9) < .001);
  t.mock.timers.tick(6599); assert.ok(!loss.stopped);
  t.mock.timers.tick(1); assert.ok(loss.stopped && loss.disconnected);
  assert.equal(duck.value, 1);
});

test('skip and explicit resume retain sync without stale callbacks or duplicate endings', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = endingHarness();
  t.after(() => h.audio.dispose());
  h.audio.setReady(true); h.root.fire('click'); await tick();
  h.audio.playEnding(false);
  const oldEnd = h.voices[0].onended;
  t.mock.timers.tick(2400);
  h.audio.setActive(false); h.audio.stopEnding();
  assert.ok(h.voices[0].stopped && h.voices[0].disconnected);
  h.audio.setActive(true); h.audio.playEnding(false, 2.4);
  oldEnd(); await tick();
  assert.equal(h.voices.length, 2);
  assert.ok(!h.voices[1].stopped && h.voices[1].offset >= 2.4);
  h.voices[1].onended();
  assert.equal(h.gains[1].value, 1);
  h.audio.stopEnding(); h.audio.playEnding(true); h.audio.stopEnding();
  assert.ok(h.voices[2].stopped);
  t.mock.timers.tick(10000);
  assert.equal(h.voices.length, 3);
});

test('mute, visibility, rotation, opening and disposal cancel active and decoding endings', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const hold of [true, false]) for (const interrupt of [
    h => h.audio.setComfort({ ...h.policy, gameMusic: false }),
    h => { h.document.hidden = true; h.document.fire('visibilitychange'); },
    h => h.window.fire('pagehide'),
    h => h.audio.setActive(false),
    h => h.audio.setReady(false),
    h => h.audio.dispose(),
  ]) {
    const h = endingHarness({ hold });
    h.audio.setReady(true); h.root.fire('click'); await tick();
    h.audio.playEnding(true); interrupt(h);
    if (hold) assert.ok(h.requests.every(r => r.signal.aborted));
    else assert.ok(h.voices[0].stopped && h.voices[0].disconnected);
    h.document.hidden = false; h.document.fire('visibilitychange'); h.window.fire('pageshow');
    h.audio.setActive(true); h.audio.setComfort(h.policy); h.audio.setReady(true);
    h.decodes.forEach(resolve => resolve()); await tick();
    t.mock.timers.tick(10000);
    assert.equal(h.voices.length, hold ? 0 : 1);
    h.audio.dispose();
  }
});

test('late or missing score buffers never silence gameplay or resurrect a skipped scene', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const opts of [{ hold: true }, { fail: true }]) {
    const h = endingHarness(opts);
    h.audio.setReady(true); h.root.fire('click'); await tick();
    h.audio.playEnding(false); h.audio.stopEnding();
    h.decodes.forEach(resolve => resolve()); await tick();
    assert.equal(h.voices.length, 0); assert.equal(h.media[0].paused, false);
    assert.equal(h.gains[1].value, 1);
    h.audio.dispose();
  }
});

function cueHarness({ sampleRate = 48000, hold = false, failOnce = false, hall = false, texture = false } = {}) {
  const h = harness();
  const requests = [], endingRequests = [], plays = [], waits = [], pans = [];
  h.window.fetch = async (url, options) => {
    if (url.startsWith('/games/shadow-chess/scores/')) {
      endingRequests.push({ url, ...options });
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(3) };
    }
    requests.push({ url, ...options });
    if (hold) await new Promise(resolve => waits.push(resolve));
    return { ok: !failOnce || requests.length > 1, arrayBuffer: async () => new ArrayBuffer(url.endsWith('.mp3') ? 1 : 2) };
  };
  h.context.createBuffer = (numberOfChannels, length, rate) => {
    const channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
    return { numberOfChannels, duration: length / rate, sampleRate: rate, getChannelData: c => channels[c] };
  };
  h.context.decodeAudioData = async data => {
    if (data.byteLength === 3) return h.context.createBuffer(2, sampleRate * 9, sampleRate);
    const clip = h.context.createBuffer(data.byteLength, Math.round((data.byteLength === 1 ? 28.62 : 4.8) * sampleRate), sampleRate);
    if (data.byteLength === 1) {
      const samples = clip.getChannelData(0);
      // A quiet deterministic texture makes soft material envelopes
      // measurable independently of the ringing partials in the test bank.
      if (texture) for (let i = 0; i < samples.length; i++) samples[i] = (i % 29 - 14) * .008;
      for (const offset of [19.2, 20.24, 21.28, 22.32, 23.36, 24.4, 25.46, 26.79, 27.93]) samples[Math.round(offset * sampleRate)] = offset;
    }
    return clip;
  };
  const param = () => ({ value: 0, points: [], cancelScheduledValues() {},
    setValueAtTime(v, time) { this.value = v; this.points.push({ v, time }); },
    linearRampToValueAtTime(v, time) { this.value = v; this.points.push({ v, time }); },
    setTargetAtTime(v) { this.value = v; } });
  if (hall) {
    h.context.sampleRate = sampleRate;
    h.context.createGain = () => ({ gain: param(), connect() {}, disconnect() {} });
    h.context.createBiquadFilter = () => ({ gain: param(), Q: param(), frequency: param(), connect() {}, disconnect() {} });
  }
  h.context.createStereoPanner = () => {
    const p = { pan: param(), connect() {}, disconnect() {} };
    pans.push(p);
    return p;
  };
  h.context.createBufferSource = () => ({
    playbackRate: { value: 1 },
    connect(target) { this.level = target.gain; },
    disconnect() { this.disconnected = true; },
    start(t, offset = 0) {
      this.time = t; this.offset = offset; this.pan = pans.at(-1)?.pan.value;
      this.motion = pans.at(-1)?.pan.points;
      this.firstSample = this.buffer?.getChannelData(0)[0]; plays.push(this);
    },
    stop(when) { this.stopped = true; this.stopAt = when; },
  });
  h.audio.setReady(true);
  return { ...h, requests, endingRequests, plays, waits };
}
function positions(fen, move) {
  const game = createGame(fen), before = inspectGame(game);
  const after = inspectGame(applyMove(game, move, { color: before.turn, expectedRevision: before.revision }));
  return { before, after };
}
test('the separate gate layer follows the lift and hinge and leaves the speech clear', () => {
  for (const sampleRate of [44100, 48000]) {
    const h = cueHarness({ hall: true, sampleRate });
    const gate = gateSounds(h.context);
    assert.equal(gate.duration, 2.9);
    assert.equal(gate.numberOfChannels, 2);
    for (let side = 0; side < 2; side++) {
      const data = gate.getChannelData(side);
      const rms = (a, b) => {
        const part = data.subarray(Math.round(a * sampleRate), Math.round(b * sampleRate));
        return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
      };
      assert.ok(data.every(v => Number.isFinite(v) && Math.abs(v) < .7));
      assert.equal(rms(0, .73), 0);
      assert.ok(rms(.73, .81) > .01 && rms(1.12, 1.66) > .01);
      assert.ok(rms(2.64, 2.8) > .003 && rms(2.64, 2.8) < rms(.73, .81));
      assert.ok(rms(2.12, 2.55) < .001);
    }
    h.audio.dispose();
  }
});

test('ending contacts require a film, follow the crown bounces and resume at the next beat only', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true });
  t.after(() => h.audio.dispose());
  h.audio.setComfort({ gameMusic: false, gameSfx: true });
  h.root.fire('click'); await tick();
  const count = h.plays.length;
  h.audio.playEnding(false); assert.equal(h.plays.length, count);
  assert.equal(h.endingRequests.length, 0);
  h.audio.playEnding(false, 0, true);
  const fall = h.plays.slice(count);
  assert.deepEqual([...new Set(fall.map(s => s.time))], [2.24, 3.46, 3.754, 3.946, 4.8, 5.19, 5.29, 5.61, 5.975, 7.32]);
  assert.ok(fall.every(s => !s.stopped));
  assert.ok(fall.slice(1).every(s => s.time < 4 ? s.pan < 0 : s.pan > 0));
  h.audio.stopEnding();
  assert.ok(fall.every(s => s.stopped && s.disconnected));
  h.audio.playEnding(false, 5, true);
  const later = h.plays.slice(count + fall.length);
  assert.deepEqual(later.map(s => Math.round(s.time * 1000)), [0, 190, 290, 290, 610, 975, 2320]);
  assert.equal(later[0].buffer, fall[0].buffer);
  assert.equal(Math.round(later[0].offset * 1000), 2760, 'resume the wind, never the old impacts');
  h.audio.stopEnding();
  const before = h.plays.length;
  h.audio.playEnding(true, 0, true);
  const win = h.plays.slice(before);
  assert.deepEqual(win.map(s => s.time), [0, .037, 2.26, 4.79, 4.8, 4.8, 4.99, 5.08, 6.47]);
  assert.equal(win.at(-1).buffer, fall.at(-1).buffer);
  assert.ok(win.at(-1).motion[0].v < 0 && win.at(-1).pan > 0);
  assert.ok(fall.at(-1).motion[0].v > fall.at(-1).pan);
  assert.ok(win[0].pan < 0 && win[1].pan > 0 && win[3].pan < 0 && win[6].pan > 0);
  h.audio.stopEnding();
  const resumed = h.plays.length;
  h.audio.playEnding(true, 5.25, true);
  const [birds, ...flags] = h.plays.slice(resumed, -1);
  assert.equal(birds.buffer, win[2].buffer);
  assert.equal(Math.round(birds.offset * 1000), 2990);
  assert.equal(flags.length, 2);
  assert.ok(flags.every(s => s.buffer === win[0].buffer && s.time === 0));
  assert.deepEqual(flags.map(s => Math.round(s.offset / s.playbackRate.value * 1000)), [460, 260]);
  h.audio.stopEnding();
  h.audio.playEnding(true, 7.27, true);
  assert.equal(h.plays.at(-1).buffer, win.at(-1).buffer);
  assert.ok(Math.abs(h.plays.at(-1).offset - .8) < .001);
  h.audio.dispose();
  assert.ok(h.plays.every(s => s.stopped && s.disconnected));
});

test('skipping an ending releases active sounds but mute and hide still cut their tails immediately', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true });
  t.after(() => h.audio.dispose());
  h.root.fire('click'); await tick();
  const start = h.plays.length;
  h.audio.playEnding(false, 0, true);
  const all = h.plays.slice(start), score = all.find(s => s.buffer.duration === 9);
  const wind = all.find(s => s.buffer.duration === 6.36);
  h.context.currentTime = 3.59;
  h.audio.stopEnding();
  for (const voice of [score, wind]) {
    assert.equal(voice.stopAt, h.context.currentTime + .016);
    assert.ok(!voice.disconnected);
  }
  assert.ok(all.filter(s => s.time > 3.59).every(s => s.stopped && s.disconnected));
  h.audio.setComfort({ gameMusic: false, gameSfx: true });
  assert.ok(score.disconnected && !wind.disconnected);
  h.audio.setActive(false);
  assert.ok(wind.disconnected);
});

test('ending music and physical contacts have independent mutes, with no stale contacts on restart', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const muteMusic of [true, false]) {
    const h = cueHarness({ hall: true });
    h.root.fire('click'); await tick();
    const start = h.plays.length;
    h.audio.playEnding(false, 0, true);
    const all = h.plays.slice(start), score = all.find(s => s.buffer.duration === 9);
    assert.ok(score && all.length > 1);
    h.audio.setComfort({ gameMusic: !muteMusic, gameSfx: muteMusic });
    assert.equal(!!score.stopped, muteMusic);
    assert.ok(all.filter(s => s !== score).every(s => !!s.stopped !== muteMusic));
    h.audio.setComfort({ gameMusic: true, gameSfx: true });
    h.audio.setActive(false);
    assert.ok(all.every(s => s.stopped && s.disconnected));
    h.audio.dispose();
  }
});

test('heralds fly in stereo on the picture beats and the single raven settles on the right', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const sampleRate of [44100, 48000]) {
    const h = cueHarness({ hall: true, sampleRate, texture: true });
    h.audio.setComfort({ gameMusic: false, gameSfx: true });
    h.root.fire('click'); await tick();
    for (const won of [true, false]) {
      h.audio.playEnding(won, 0, true);
      const flight = h.plays.find(s => s.buffer.duration === (won ? 4.56 : 2.58));
      assert.equal(flight.buffer.numberOfChannels, won ? 2 : 1);
      assert.ok(!flight.stopped);
      for (let side = 0; side < flight.buffer.numberOfChannels; side++) {
        const pcm = flight.buffer.getChannelData(side);
        assert.ok(pcm.every(Number.isFinite));
        const power = (at, length = .038) => {
          const start = Math.round((at - flight.time) * sampleRate);
          return pcm.subarray(start, start + Math.round(length * sampleRate)).reduce((sum, v) => sum + v * v, 0);
        };
        for (let i = 0; i < (won ? 8 : 3); i++) {
          const beat = won ? 2.42 + .55 * i + .0201 * side : 5.35 + .61 * i;
          assert.ok(power(beat - .019) > 3 * power(beat - .144), 'downstroke carries the weight');
        }
        if (!won) {
          assert.ok(power(6.86) > 3 * power(6.8));
          assert.ok(power(7.26) > power(7.19));
          assert.ok(flight.motion[0].v > flight.pan && flight.pan > 0);
        }
      }
      h.audio.stopEnding();
      assert.ok(flight.stopped && flight.disconnected);
    }
    h.audio.dispose();
  }
});

test('skipping while room banks load cannot add the fallen crown after the board returns', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true, hold: true });
  h.audio.setComfort({ gameMusic: false, gameSfx: true });
  h.root.fire('click'); await tick();
  h.audio.playEnding(false, 0, true);
  h.audio.stopEnding();
  h.waits.forEach(resolve => resolve()); await tick();
  assert.equal(h.plays.length, 2, 'only window reflections');
  h.audio.dispose();
});

test('idle synthesis yields to urgent cues, rejects stale jobs and never plays a skipped sound', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true }), jobs = [], cancelled = [], buffers = [];
  const create = h.context.createBuffer;
  h.context.createBuffer = (channels, n, hz) => {
    buffers.push(n / hz);
    return create(channels, n, hz);
  };
  h.window.requestIdleCallback = run => { jobs.push(run); return jobs.length; };
  h.window.cancelIdleCallback = id => cancelled.push(id);
  h.root.fire('click'); await tick();
  assert.equal(jobs.length, 1);
  assert.ok(!buffers.includes(4.56) && !buffers.includes(2.58) && !buffers.includes(1.55));
  jobs[0]({ timeRemaining: () => 1 });
  assert.equal(jobs.length, 1, 'do not spin on a busy main thread');
  h.audio.setActive(true);
  const stale = jobs[1];
  h.audio.setActive(false);
  assert.deepEqual(cancelled, [2]);
  h.audio.setActive(true);
  const room = buffers.length;
  stale({ timeRemaining: () => 50 });
  assert.equal(buffers.length, room);
  h.audio.playEnding(true, 0, true);
  assert.equal(buffers.filter(s => s === 4.56).length, 1);
  assert.ok(!buffers.includes(2.58), 'only the selected ending is needed now');
  h.audio.stopEnding();
  const count = h.plays.length;
  for (let i = 2; i < jobs.length && i < 50; i++) jobs[i]({ timeRemaining: () => 50 });
  assert.ok(jobs.length < 50 && buffers.includes(2.58));
  assert.equal(buffers.filter(s => s === 4.56).length, 1, 'idle work reuses on-demand buffers');
  assert.equal(h.plays.length, count);
  h.audio.dispose();
});

test('a short idle deadline and browsers without idle callbacks both prepare one contact at a time', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const idle of [false, true]) {
    const h = cueHarness({ hall: true }), jobs = [], idleJobs = [], allocated = [];
    const create = h.context.createBuffer;
    h.context.createBuffer = (channels, n, hz) => {
      allocated.push(n / hz);
      return create(channels, n, hz);
    };
    if (idle) h.window.requestIdleCallback = fn => idleJobs.push(fn);
    h.window.setTimeout = fn => jobs.push(fn);
    h.root.fire('click'); await tick();
    if (idle) idleJobs.shift()({ timeRemaining: () => 1 });
    assert.equal(jobs.length, 1);
    assert.ok(!allocated.includes(1.61) && !allocated.includes(.84), 'sampling the room does not synthesize contacts');
    const before = allocated.length;
    jobs.shift()();
    assert.deepEqual(allocated.slice(before), [.84]);
    if (idle) idleJobs.shift()({ timeRemaining: () => 0 });
    h.audio.setActive(false);
    jobs.shift()();
    assert.equal(allocated.length, before + 1);
    assert.equal(jobs.length, 0);
    h.audio.dispose();
  }
});

test('a cold first capture yields between derived cues but schedules every sample on the original audio clock', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { before, after } = positions('7k/7p/8/3p4/4P3/8/P7/4K3 w - - 0 1', 'e4d5');
  for (const mode of ['play', 'skip', 'rotate', 'dispose', 'music']) {
    const h = cueHarness({ hall: true }), jobs = [], idle = [];
    const opts = { session: 'cold', animate: true, durationMs: captureTotal };
    h.window.requestIdleCallback = run => idle.push(run);
    h.window.setTimeout = run => jobs.push(run);
    h.root.fire('click'); await tick();
    h.audio.syncBoard(before, opts);
    let allocations = 0;
    const create = h.context.createBuffer;
    h.context.createBuffer = (...args) => { allocations++; return create(...args); };
    h.context.currentTime = 10;
    h.audio.syncBoard(after, opts);
    assert.equal(allocations, 0, 'nothing synthesized in the move handler');
    assert.equal(jobs.length, 1);
    assert.ok(h.plays.some(s => Math.abs(s.time - 10.2072) < .00001), 'attacker is already scheduled');
    idle.shift()({ timeRemaining: () => 50 });
    assert.equal(allocations, 0, 'the cold move takes priority');
    if (mode === 'skip') h.audio.land('d5');
    if (mode === 'dispose') h.audio.dispose();
    if (mode === 'rotate') h.audio.setActive(false);
    if (mode === 'music') {
      h.audio.setComfort({ gameMusic: false, gameSfx: true });
      h.audio.setComfort({ gameMusic: true, gameSfx: true });
    }
    const count = h.plays.length;
    let steps = 0;
    while (jobs.length && ++steps < 20) {
      assert.equal(jobs.length, 1);
      h.context.currentTime += .027;
      jobs.shift()();
    }
    if (mode === 'play' || mode === 'music') {
      assert.ok(steps > 6 && steps < 20);
      const events = h.plays.slice(count);
      for (const time of [.756, 1.1536, 1.8648, 3.808, 5.28]) {
        assert.ok(events.some(s => Math.abs(s.time - 10 - time) < .00001), 'sample at ' + time);
      }
      assert.equal(events.some(s => s.buffer.duration === .91), mode === 'play');
      assert.equal(idle.length, 0, 'keep unrelated synthesis out of the scene');
      h.context.currentTime += 7;
      h.audio.land('d5');
      assert.equal(idle.length, 1, 'resume background preparation on landing');
    } else {
      assert.equal(h.plays.length, count);
      assert.equal(allocations, 0);
    }
    h.audio.dispose();
  }
});

test('absent or failing idle APIs and late callbacks after disposal cannot block playback or rearm it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const broken of [false, true]) {
    const h = cueHarness({ hall: true });
    let late;
    h.window.requestIdleCallback = job => {
      late = job;
      if (broken) throw new Error('Unavailable');
      return 1;
    };
    h.root.fire('click'); await tick();
    h.audio.playEnding(false, 0, true);
    const raven = h.plays.find(s => s.buffer.duration === 2.58);
    assert.ok(raven && !raven.stopped);
    h.audio.dispose();
    assert.ok(raven.stopped);
    h.context.createBuffer = () => assert.fail('late synthesis');
    const count = h.plays.length;
    late({ timeRemaining: () => 50 });
    assert.equal(h.plays.length, count);
  }
});
test('lossless ceramic bank decodes to stereo PCM, correctly sized and only fetched after consent', async () => {
  const file = readFileSync(new URL('../public/games/shadow-chess/audio/ceramics-r10.flac', import.meta.url));
  assert.equal(file.toString('ascii', 0, 4), 'fLaC');
  assert.equal(file[4] & 0x7f, 0, 'STREAMINFO');
  const info = file.readBigUInt64BE(18);
  assert.equal(Number(info >> 44n), 24000);
  assert.equal(Number((info >> 41n) & 7n) + 1, 2);
  assert.equal(Number((info >> 36n) & 31n) + 1, 16);
  assert.equal(Number(info & 0xfffffffffn), 24000 * 4.8);
  const h = cueHarness();
  h.root.fire('pointerup', { isTrusted: false });
  h.audio.setComfort({ gameMusic: true, gameSfx: false });
  h.root.fire('pointerup'); await tick();
  assert.equal(h.requests.length, 0);
  h.audio.setComfort({ gameMusic: true, gameSfx: true });
  h.root.fire('click'); await tick();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].credentials, 'omit');
  assert.equal(h.requests[0].mode, 'same-origin');
  assert.equal(h.requests[0].url, '/games/shadow-chess/audio/ceramics-r10.flac');
  h.audio.dispose();
});
test('a projected landing sounds once at its real arrival, at either output sample rate', async () => {
  const { before, after } = positions(undefined, 'e2e4');
  const opts = { session: 'a', animate: true, durationMs: 530 };
  for (const sampleRate of [44100, 48000]) {
    const h = cueHarness({ sampleRate });
    h.root.fire('click'); await tick();
    h.audio.syncBoard(before, opts);
    h.audio.syncBoard(before, { ...opts, selectedSquare: 'e2', impactPan: .33 });
    h.audio.syncBoard(before, { ...opts, selectedSquare: 'e2' });
    h.audio.syncBoard(after, opts);
    h.audio.land('e5');
    assert.equal(h.plays.length, 1);
    assert.equal(h.plays[0].pan, .33);
    assert.equal(h.plays[0].buffer.duration, .58);
    h.context.currentTime = .511;
    h.audio.land('e4', -.41);
    h.audio.land('e4');
    h.audio.syncBoard(after, opts);
    assert.equal(h.plays.length, 3);
    assert.equal(h.plays[1].buffer.duration, .74);
    assert.equal(h.plays[1].buffer.sampleRate, sampleRate);
    assert.equal(h.plays[1].pan, -.41);
    assert.equal(h.plays[1].time, .511);
    assert.ok(h.plays[2].time > .511);
    h.audio.dispose();
    assert.ok(h.plays.every(p => p.stopped && p.disconnected));
  }
});
test('a missing animation callback settles once and never replays after reconnection', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness();
  h.root.fire('click'); await tick();
  const { before, after } = positions(undefined, 'e2e4');
  const opts = { session: 'a', animate: true, durationMs: 475 };
  h.audio.syncBoard(before, opts);
  h.audio.syncBoard(after, opts);
  t.mock.timers.tick(524);
  assert.equal(h.plays.length, 1);
  t.mock.timers.tick(1);
  assert.equal(h.plays.length, 3);
  h.audio.land('e4');
  h.audio.syncBoard(after, { ...opts, session: 'b' });
  h.audio.syncBoard({ ...after, revision: 20 }, { ...opts, session: 'b' });
  assert.equal(h.plays.length, 3);
  h.audio.dispose();
});
test('castle, en passant, promotion and checkmate have different material and bell cues', async () => {
  const scenarios = [
    ['r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1g1', [.74, .74, .74]],
    ['4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 3', 'e5d6', [.9, .74, .74]],
    ['4k3/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7a8q', [.74, .74, 1.84]],
    ['7k/8/5KQ1/8/8/8/8/8 w - - 0 1', 'g6g7', [.74, .74, 1.84, 1.84, 1.84]],
  ];
  for (const [fen, move, expected] of scenarios) {
    const h = cueHarness();
    h.root.fire('click'); await tick();
    const { before, after } = positions(fen, move);
    h.audio.syncBoard(before, { session: 'a' });
    h.audio.syncBoard(after, { session: 'a', animate: false });
    assert.deepEqual(h.plays.map(s => s.buffer.duration), expected, move);
    h.audio.dispose();
  }
});
test('muting, hiding, flipping to portrait and switching sessions all silence pending pieces', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { before, after } = positions(undefined, 'g1f3');
  const opts = { session: 'a', animate: true, durationMs: 530 };
  for (const interrupt of [
    h => h.audio.setComfort({ gameMusic: true, gameSfx: false }),
    h => h.window.fire('pagehide'),
    h => h.audio.setActive(false),
    h => h.audio.syncBoard(after, { ...opts, session: 'b' }),
    h => h.audio.dispose(),
  ]) {
    const h = cueHarness();
    h.root.fire('click'); await tick();
    h.audio.syncBoard(before, opts);
    h.audio.syncBoard(after, opts);
    assert.equal(h.plays.length, 1);
    interrupt(h);
    h.audio.land('f3');
    t.mock.timers.tick(600);
    assert.equal(h.plays.length, 1);
    assert.equal(h.plays[0].stopped, true);
    h.audio.dispose();
  }
});
test('effects retry after a real gesture and a late bank response stays silent', async () => {
  const h = cueHarness({ failOnce: true });
  h.root.fire('click'); await tick();
  assert.equal(h.statuses.at(-1).failed, true);
  h.audio.setReady(true); await tick(); assert.equal(h.requests.length, 1);
  h.root.fire('click'); await tick();
  assert.equal(h.requests.length, 2);
  assert.equal(h.statuses.at(-1).failed, false);
  h.audio.dispose();
  const blocked = cueHarness({ hold: true });
  blocked.root.fire('click'); await tick();
  blocked.audio.setActive(false);
  assert.ok(blocked.requests[0].signal.aborted);
  blocked.waits.shift()(); await tick();
  assert.equal(blocked.plays.length, 0);
  blocked.audio.dispose();
});

test('hearth follows the camera smoothly and uses its own downstream controls', async () => {
  const h = harness(), spatial = [], ramps = [];
  const param = () => ({
    value: 0,
    cancelScheduledValues() {},
    setValueAtTime(v) { this.value = v; },
    setTargetAtTime(v, now, tau) { this.value = v; ramps.push({ now, tau }); },
  });
  function node() {
    const n = { gain: param(), frequency: param(), Q: param(), pan: param(), connect() {}, disconnect() { this.off = true; } };
    spatial.push(n); return n;
  }
  h.context.sampleRate = 48000;
  h.context.createBiquadFilter = node;
  h.context.createStereoPanner = node;
  const gain = h.context.createGain;
  let gains = 0;
  h.context.createGain = () => [1, 4].includes(++gains) ? gain() : node();
  h.audio.setReady(true);
  h.audio.setHearthView(-.85, .15);
  assert.equal(spatial.length, 0);
  h.root.fire('click'); await tick();
  const [input, body, volume, pan, level, shelf, cutoff] = spatial;
  assert.equal(input.gain.value, 1);
  assert.equal(body.type, 'lowshelf');
  const far = [level.gain.value, shelf.gain.value, cutoff.frequency.value];
  assert.ok(pan.pan.value < 0 && far[1] < 0);
  h.audio.setHearthView(.87, 1);
  assert.ok(pan.pan.value > 0);
  assert.ok(level.gain.value > far[0] && shelf.gain.value > far[1] && cutoff.frequency.value > far[2]);
  assert.equal(ramps.length, 4);
  assert.ok(ramps.every(ramp => ramp.tau > 0));
  h.audio.setHearthView(.871, 1);
  h.audio.setHearthView(NaN, 1);
  assert.equal(ramps.length, 4);
  h.audio.setComfort({ gameMusic: true, gameSfx: false });
  const { before, after } = positions('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 3', 'e5d6');
  h.audio.syncBoard(before, { session: 'a' });
  h.audio.syncBoard(after, { session: 'a' });
  assert.ok(ramps.slice(4).some(ramp => ramp.now > 2));
  assert.equal(volume.gain.value, 1);
  h.audio.setHearthView(-.7, .8);
  assert.equal(h.gains[0].value, .1);
  assert.equal(h.gains[1].value, 0);
  h.audio.dispose();
  assert.ok(spatial.every(n => n.off));
});

test('a first tap can unlock the bank, but a superseded or stale selection never replays', async t => {
  const { before } = positions(undefined, 'e2e4');
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  for (const [deselect, wait, expected] of [[true, 15, 0], [false, 15, 1], [false, 90, 0]]) {
    const h = cueHarness({ hold: true });
    h.audio.syncBoard(before, { session: 'idle' });
    h.root.fire('pointerup');
    h.audio.syncBoard(before, { session: 'idle', selectedSquare: 'e2' });
    if (deselect) h.audio.syncBoard(before, { session: 'idle', selectedSquare: null });
    assert.equal(h.plays.length, 0);
    now += wait;
    h.waits.shift()();
    await tick();
    assert.equal(h.plays.length, expected);
    h.audio.dispose();
  }
});

test('six distinct capture stories hit the shared strike clock and finish at the actual landing', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true });
  t.after(() => h.audio.dispose());
  h.root.fire('click'); await tick();
  assert.equal(h.plays.filter(s => s.loop).length, 2);
  assert.equal(h.requests.filter(r => r.url.endsWith('hall-r10.mp3')).length, 1);
  const cases = [
    ['7k/7p/8/3p4/4P3/8/P7/4K3 w - - 0 1','e4d5',19.2],
    ['7k/7p/8/3p4/8/2N5/P7/4K3 w - - 0 1','c3d5',20.24],
    ['7k/7p/8/3p4/2B5/8/P7/4K3 w - - 0 1','c4d5',21.28],
    ['7k/7p/8/3p4/8/8/P2R4/4K3 w - - 0 1','d2d5',22.32],
    ['7k/7p/8/3p4/8/8/P2Q4/4K3 w - - 0 1','d2d5',23.36],
    ['7k/7p/8/3p4/4K3/8/P7/8 w - - 0 1','e4d5',24.4],
  ];
  for (const [fen, move, offset] of cases) {
    const { before, after } = positions(fen, move);
    const opts = { session: String(offset), animate: true, durationMs: captureTotal };
    h.audio.syncBoard(before, opts);
    const begin = h.plays.length;
    h.audio.syncBoard(after, opts);
    const cues = h.plays.slice(begin);
    assert.ok(cues.some(s => Math.abs(s.firstSample - offset) < .001), move);
    const [shatter] = cues.filter(s => s.buffer.duration === 1.24);
    const swell = cues.find(s => Math.abs(s.firstSample - 26.79) < .001);
    const vault = cues.find(s => s.buffer.duration === .62);
    assert.ok(Math.abs(vault.firstSample - 27.93 * (vault.buffer.numberOfChannels === 2 ? .974 * Math.SQRT1_2 : 1)) < .001);
    assert.ok(swell && vault && !swell.stopped && !vault.stopped);
    assert.equal(vault.time, shatter.time);
    assert.ok(cues.every(s => !s.stopped), 'the voice cap should never steal the first scheduled sound');
    const breath = shatter.time - (swell.time + swell.buffer.duration / swell.playbackRate.value);
    assert.ok(breath > .19 && breath < .21);
    const [probe] = cues.filter(s => s.buffer.duration === .84);
    assert.ok(probe.buffer.getChannelData(0).every(Number.isFinite));
    assert.ok(Math.abs(probe.time - h.context.currentTime - CAPTURE_MS * CLASH_FRACTION / 1000) < .001);
    assert.ok(cues.some(s => Math.abs(s.time - h.context.currentTime - CAPTURE_MS * COUNTER_FRACTION / 1000) < .001));
    assert.ok(cues.some(s => s.buffer.duration === 1.55 && s.time === shatter.time && s.playbackRate.value === 1));
    assert.ok(!cues.some(s => s.buffer.duration === .74), 'save the ceramic landing for the board return');
    assert.ok(cues.some(s => s.time > h.context.currentTime + .85 * CAPTURE_MS / 1000));
    const target = h.context.currentTime + STRIKE_FRACTION * CAPTURE_MS / 1000;
    assert.ok(Math.abs(shatter.time - target) < .001);
    h.context.currentTime += captureTotal / 1000;
    const end = h.plays.length;
    h.audio.land('d5', .42);
    assert.equal(h.plays[end].time, h.context.currentTime);
    assert.equal(h.plays[end].pan, .42);
  }
});

test('the defender answers at its projected square, with the right register before capture and en passant', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true, sampleRate: 44100 });
  t.after(() => h.audio.dispose());
  h.root.fire('click'); await tick();
  const cases = [...'pnbrq'].map(type => ['7k/7p/8/3' + type + '4/4P3/8/P7/K7 w - - 0 1', 'e4d5']);
  cases.push(['7k/7p/8/3pP3/8/8/P7/K7 w - d6 0 1', 'e5d6']);
  const pitches = [], replies = [];
  for (const [fen, move] of cases) {
    const { before, after } = positions(fen, move);
    const opts = { session: fen, animate: true, durationMs: captureTotal, impactPan: -.43 };
    h.audio.syncBoard(before, opts);
    const index = h.plays.length;
    h.audio.syncBoard(after, opts);
    const cues = h.plays.slice(index);
    const ward = cues.find(s => s.buffer.duration === 1.01);
    assert.equal(ward.pan, opts.impactPan);
    assert.ok(ward.buffer.getChannelData(0).every(Number.isFinite));
    const counter = CAPTURE_MS * COUNTER_FRACTION / 1000;
    assert.ok(Math.abs(ward.time + .292 / ward.playbackRate.value - counter) < .001);
    const response = cues.find(s => s.buffer.duration === 1.61 || Math.abs(s.time - counter) < .001);
    assert.ok(response.pan > opts.impactPan, 'the response moves back toward the attacker');
    if (response.buffer.duration === 1.61) {
      // The phoenix exhales *into* the counter. The separate contact
      // buffer above still anchors the impact itself at .44.
      assert.ok(Math.abs(response.time + .4 / response.playbackRate.value - CAPTURE_MS * .381 / 1000) < .001);
      replies.push('fire');
    } else replies.push(Math.round(response.firstSample * 100));
    assert.ok(cues.every(s => !s.stopped));
    pitches.push(ward.playbackRate.value);
    h.audio.land(move.slice(2));
    assert.ok(ward.stopped && ward.disconnected);
  }
  assert.equal(new Set(pitches.slice(0, 5)).size, 5);
  assert.equal(pitches.at(-1), pitches[0]);
  assert.deepEqual(replies, [1920, 2024, 2128, 2232, 'fire', 1920]);
});

test('the two phoenixes ignite in order and only the strings stop when music is muted', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true });
  t.after(() => h.audio.dispose());
  h.root.fire('click'); await tick();
  const { before, after } = positions('7k/7p/8/3q4/8/8/P2Q4/4K3 w - - 0 1', 'd2d5');
  const opts = { session: 'flight', animate: true, durationMs: captureTotal, impactPan: .61 };
  h.audio.syncBoard(before, opts);
  const start = h.plays.length;
  h.audio.syncBoard(after, opts);
  const cues = h.plays.slice(start);
  const fire = cues.filter(s => s.buffer.duration === 1.61);
  assert.equal(fire.length, 2);
  assert.equal(fire[0].buffer, fire[1].buffer);
  assert.ok(fire[0].pan < fire[1].pan);
  for (const [i, phase] of [.381, .575].entries()) {
    const ignition = fire[i].time + .4 / fire[i].playbackRate.value;
    assert.ok(Math.abs(ignition - CAPTURE_MS * phase / 1000) < .001);
  }
  assert.ok(cues.every(s => !s.stopped));
  h.audio.setComfort({ gameMusic: false, gameSfx: true });
  assert.deepEqual(cues.filter(s => s.stopped).map(s => s.buffer.duration), [1.08, .91]);
  h.audio.land('d5');
  assert.ok(fire.every(s => s.stopped && s.disconnected));
  h.audio.syncBoard(before, opts);
  const replay = h.plays.length;
  h.audio.syncBoard(after, opts);
  assert.ok(!h.plays.slice(replay).some(s => [1.08, .91].includes(s.buffer.duration)));
  assert.equal(h.plays.slice(replay).filter(s => s.buffer.duration === 1.61).length, 2);
});

test('same-file attacks follow the camera side, then clear the signet and glide to the projected square', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true, texture: true });
  t.after(() => h.audio.dispose());
  h.root.fire('click'); await tick();
  const { before, after } = positions('7k/7p/8/3p4/8/8/P2Q4/4K3 w - - 0 1', 'd2d5');
  for (const viewerColor of ['w', 'b']) {
    const opts = { session: viewerColor, viewerColor, animate: true, durationMs: captureTotal, impactPan: -.22 };
    h.audio.syncBoard(before, opts);
    const first = h.plays.length;
    h.audio.syncBoard(after, opts);
    const cues = h.plays.slice(first);
    const launch = cues.find(s => s.buffer.duration === 1.61);
    assert.equal(launch.buffer.numberOfChannels, 2);
    assert.notDeepEqual(launch.buffer.getChannelData(0), launch.buffer.getChannelData(1));
    assert.ok(Math.abs(launch.motion[0].time - 3.22) < .001, 'hold at the beak until the exhale');
    assert.equal(Math.sign(launch.motion[0].v), viewerColor === 'w' ? -1 : 1);
    assert.equal(Math.sign(launch.pan), -Math.sign(launch.motion[0].v));
    const [loud, soft] = launch.level.points;
    assert.ok(loud.time < 3.808 && soft.time > 3.808 && soft.v < .4 * loud.v);
    const crack = cues.find(s => s.buffer.duration === 1.24);
    assert.ok(crack.level.points.at(-1).time < 4.3568);
    const returnPan = cues.find(s => s.buffer.duration === 1.62).motion;
    assert.equal(returnPan.length, 5);
    assert.equal(returnPan.at(-1).v, opts.impactPan);
    assert.ok(returnPan.at(-1).time > 6.7 && returnPan.at(-1).time < 6.9);
  }
});

test('the room keeps its loop through the pullback and the different survivors share one ceramic seat', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true, texture: true });
  t.after(() => h.audio.dispose());
  const events = [], original = h.context.createBiquadFilter;
  h.context.createBiquadFilter = () => {
    const filter = original();
    filter.frequency.setTargetAtTime = (value, time, seconds) => events.push({ value, time, seconds });
    return filter;
  };
  h.root.fire('click'); await tick();
  const rain = h.plays.filter(s => s.loop), bodies = [], seats = [];
  for (const [move, row] of [['d2d5', '8/8/P2Q4/4K3'], ['e4d5', '4P3/8/P7/4K3'], ['d2d5', '8/8/P2R4/4K3']]) {
    const { before, after } = positions('7k/7p/8/3p4/' + row + ' w - - 0 1', move);
    const opts = { session: 'room', animate: true, durationMs: captureTotal };
    h.context.currentTime = 0;
    h.audio.syncBoard(before, opts);
    const index = h.plays.length;
    h.audio.syncBoard(after, opts);
    h.context.currentTime = 3.26;
    events.length = 0;
    h.audio.setWindowView(.35, .8);
    const [close, open] = events;
    assert.ok(close.value < open.value);
    assert.equal(open.time, 4.8384);
    assert.equal(open.seconds, .54);
    assert.ok(rain.every(s => !s.stopped));
    const glide = h.plays.slice(index).find(s => s.buffer.duration === 1.62);
    const data = glide.buffer.getChannelData(0);
    assert.ok(data.every(Number.isFinite));
    bodies.push(data[Math.round(.092 * glide.buffer.sampleRate)]);
    h.context.currentTime = 6.9;
    h.audio.land('d5');
    const seat = h.plays.at(-1);
    assert.ok(Math.abs(seat.time - 6.913) < .001);
    assert.equal(seat.buffer.numberOfChannels, 2);
    seats.push(seat.buffer);
  }
  assert.equal(new Set(bodies).size, 3);
  assert.equal(new Set(seats).size, 1);
});

test('the clasp catches the close-up light at .236 at every pitch without a new playback source', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const sampleRate of [44100, 48000]) {
    const h = cueHarness({ hall: true, sampleRate });
    t.after(() => h.audio.dispose());
    h.root.fire('click'); await tick();
    for (const role of 'pnbrq') {
      const { before, after } = positions('7k/7p/8/3' + role + '4/4P3/8/P7/4K3 w - - 0 1', 'e4d5');
      const opts = { session: role, animate: true, durationMs: captureTotal };
      h.audio.syncBoard(before, opts);
      const begin = h.plays.length;
      h.audio.syncBoard(after, opts);
      const cues = h.plays.slice(begin);
      assert.equal(cues.length, 15); // Lift pair, twelve combat voices and one return.
      const defender = cues.find(s => Math.abs(s.time - .135 * CAPTURE_MS / 1000) < .001);
      const samples = defender.buffer.getChannelData(0);
      const rate = sampleRate * defender.playbackRate.value;
      const glint = Math.round((.236 * CAPTURE_MS / 1000 - defender.time) * rate);
      const energy = (a, b) => samples.subarray(glint + Math.round(rate * a), glint + Math.round(rate * b))
        .reduce((sum, x) => sum + x * x, 0);
      assert.ok(samples.every(Number.isFinite));
      assert.ok(energy(-.089, -.012) > .001);
      assert.ok(energy(0, .015) > 5 * energy(-.015, 0));
      assert.ok(energy(.19, .205) < .04 * energy(0, .015));
      h.audio.land();
      assert.ok(defender.stopped && defender.disconnected);
    }
  }
});

test('all five signets fall, rebound, topple and come to rest on the picture clock, including en passant', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const sampleRate of [44100, 48000]) {
    const h = cueHarness({ hall: true, sampleRate, texture: true });
    t.after(() => h.audio.dispose());
    h.root.fire('click'); await tick();
    const voices = [];
    for (const role of [...'pnbrq', 'ep']) {
      const ep = role === 'ep';
      const { before, after } = ep
        ? positions('7k/7p/8/3pP3/8/8/P7/K7 w - d6 0 1', 'e5d6')
        : positions('7k/7p/8/3' + role + '4/4P3/8/P7/K7 w - - 0 1', 'e4d5');
      const opts = { session: role, animate: true, durationMs: captureTotal };
      h.audio.syncBoard(before, opts);
      const index = h.plays.length;
      h.audio.syncBoard(after, opts);
      const cues = h.plays.slice(index);
      const relic = cues.find(s => s.buffer.duration === 1.55);
      const reply = cues.find(s => s.buffer.duration === .91);
      assert.ok(relic && reply && !cues.some(s => s.stopped));
      const samples = relic.buffer.getChannelData(0);
      voices.push(samples);
      assert.ok(samples.every(Number.isFinite));
      const at = phase => Math.round((phase - STRIKE_FRACTION) * sampleRate * CAPTURE_MS / 1000);
      const power = (phase, first, last) => samples.subarray(at(phase) + first, at(phase) + last)
        .reduce((sum, v) => sum + v * v, 0);
      const contacts = [
        [RELIC_TOUCH_FRACTION, 4.3568], [RELIC_BOUNCE_FRACTION, 4.5696],
        [RELIC_TOPPLE_FRACTION, 4.8384], [RELIC_ROCK_FRACTION, 4.9784], [RELIC_REST_FRACTION, 5.0792],
      ];
      for (const [phase, seconds] of contacts) {
        assert.ok(Math.abs(relic.time + at(phase) / sampleRate - seconds) < .00002);
        assert.ok(power(phase, 100, 1130) > power(phase, -1130, -100), role + ' at ' + phase);
      }
      assert.ok(power(RELIC_TOPPLE_FRACTION, 100, 1130) > power(RELIC_ROCK_FRACTION, 100, 1130));
      assert.ok(Math.abs(reply.time - 4.8384) < .00002);
      assert.ok(power(RELIC_REST_FRACTION, 8500, 9300) < .01);
      // Interrupt between rebound and topple. No late sound or music reply.
      h.context.currentTime = 4.64;
      h.audio.land();
      assert.ok(relic.stopped && !relic.disconnected && reply.stopped && reply.disconnected);
      assert.deepEqual(relic.level.points.at(-1), { v: 0, time: h.context.currentTime + .014 });
      assert.equal(relic.stopAt, h.context.currentTime + .016);
      relic.onended();
      assert.ok(relic.disconnected);
      h.context.currentTime = 0;
    }
    assert.equal(new Set(voices).size, 5);
    assert.equal(voices[0], voices.at(-1));
    const edge = Math.round((RELIC_TOUCH_FRACTION - STRIKE_FRACTION) * sampleRate * CAPTURE_MS / 1000);
    assert.equal(new Set(voices.map(samples => samples[edge + 87])).size, 5);
  }
});

test('the ceramic shell gives way after the initial crack, then smaller chips scatter before the ring touches down', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true });
  t.after(() => h.audio.dispose());
  h.root.fire('click'); await tick();
  const { before, after } = positions('7k/7p/8/3r4/4P3/8/P7/K7 w - - 0 1', 'e4d5');
  const opts = { session: 'ceramics', animate: true, durationMs: captureTotal };
  h.audio.syncBoard(before, opts);
  h.audio.syncBoard(after, opts);
  const fracture = h.plays.find(s => s.buffer.duration === 1.24);
  const ring = h.plays.find(s => s.buffer.duration === 1.55);
  assert.equal(fracture.time, ring.time);
  const collapse = .171 / fracture.playbackRate.value;
  assert.ok(collapse >= .15 && collapse <= .2);
  assert.ok(.394 / fracture.playbackRate.value < (RELIC_TOUCH_FRACTION - STRIKE_FRACTION) * CAPTURE_MS / 1000);
  const x = fracture.buffer.getChannelData(0), y = fracture.buffer.getChannelData(1);
  assert.equal(fracture.buffer.numberOfChannels, 2);
  assert.ok(x.every(Number.isFinite) && y.every(Number.isFinite));
  const at = Math.round(.171 * fracture.buffer.sampleRate);
  const energy = (a, b) => x.subarray(at + a, at + b).reduce((sum, v) => sum + v * v, 0);
  assert.ok(energy(0, 550) > 2 * energy(-550, 0));
  for (const [index, seconds] of [.031, .081, .143, .236, .307, .394].entries()) {
    const start = Math.round(fracture.buffer.sampleRate * seconds);
    const power = side => side.subarray(start, start + 400).reduce((sum, sample) => sum + sample ** 2, 0);
    assert.ok(index % 2 ? power(y) > power(x) : power(x) > power(y));
    assert.ok(x.subarray(start, start + 400).some((v, i) => Math.abs((v + y[start + i]) / 2) > .02));
  }
  assert.ok([x, y].every(side => side.subarray(-400).every(v => Math.abs(v) < .001)));
});

test('the music hush follows the loose relic and a music mute still catches its returning strings', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true });
  t.after(() => h.audio.dispose());
  const createGain = h.context.createGain, events = [];
  h.context.createGain = () => {
    const node = createGain();
    node.gain.setTargetAtTime = (value, time) => events.push({ value, time });
    return node;
  };
  h.root.fire('click'); await tick();
  const { before, after } = positions('7k/7p/8/3p4/4P3/8/P7/K7 w - - 0 1', 'e4d5');
  const opts = { session: 'echo', animate: true, durationMs: captureTotal };
  h.audio.syncBoard(before, opts);
  h.audio.syncBoard(after, opts);
  const echo = h.plays.find(s => s.buffer.duration === .91);
  const floor = h.plays.find(s => s.buffer.duration === 1.55);
  const hush = events.find(e => e.value === .325);
  assert.ok(hush.time < RELIC_TOUCH_FRACTION * CAPTURE_MS / 1000);
  assert.ok(events.some(e => e.value > 1 && Math.abs(e.time - RELIC_REST_FRACTION * CAPTURE_MS / 1000) < .001));
  h.context.currentTime = captureTotal / 1000;
  h.audio.land('d5');
  assert.ok(!echo.stopped && !floor.stopped);
  h.audio.setComfort({ gameSfx: true, gameMusic: false });
  assert.ok(echo.stopped && !floor.stopped);
});

test('the sentries carry a different decaying metallic note at each contact without extra live voices', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const sampleRate of [44100, 48000]) {
    const h = cueHarness({ hall: true, sampleRate });
    t.after(() => h.audio.dispose());
    h.root.fire('click'); await tick();
    const { before, after } = positions('7k/7p/8/3p4/4P3/8/P7/4K3 w - - 0 1', 'e4d5');
    const opts = { session: 'silver', animate: true, durationMs: captureTotal };
    h.audio.syncBoard(before, opts);
    const start = h.plays.length;
    h.audio.syncBoard(after, opts);
    const cues = h.plays.slice(start);
    // The three hits still use a single voice apiece, plus one for the return.
    assert.equal(cues.length, 15);
    assert.ok(cues.every(s => !s.stopped));
    assert.equal(cues.filter(s => s.buffer.duration === .71).length, 2);
    const onsets = [];
    for (const [length, offset] of [[.84, 0], [1.01, .292], [.62, 0]]) {
      const x = cues.find(s => s.buffer.duration === length).buffer.getChannelData(0);
      assert.ok(x.every(Number.isFinite));
      const i = Math.round(sampleRate * offset);
      const power = a => x.subarray(i + a, i + a + 512).reduce((sum, v) => sum + v * v, 0);
      assert.ok(power(60) > .1 && power(60) > 4 * power(Math.round(.4 * sampleRate)));
      onsets.push(x[i + 60]);
    }
    assert.equal(new Set(onsets).size, 3);
  }
});

test('the survivor returns through the hall and lands once, even when a recapture beats the final render frame', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fen = '7k/7p/2p5/3p4/4P3/8/P7/4K3 w - - 0 1';
  const game = applyMove(createGame(fen), 'e4d5', { color: 'w', expectedRevision: 0 });
  const before = inspectGame(createGame(fen)), after = inspectGame(game);
  const reply = inspectGame(applyMove(game, 'c6d5', { color: 'b', expectedRevision: after.revision }));
  assert.equal(moveStory(after, true).ms, captureTotal);
  assert.equal(captureTotal, 6900);
  for (const action of ['complete', 'skip', 'cpu', 'early', 'muted']) {
    const h = cueHarness({ hall: true, sampleRate: 44100, texture: true });
    t.after(() => h.audio.dispose());
    h.root.fire('click'); await tick();
    const opts = { session: 'exchange', animate: true, durationMs: captureTotal, impactPan: -.52 };
    h.audio.syncBoard(before, opts);
    h.audio.syncBoard(after, opts);
    const glide = h.plays.find(s => s.buffer.duration === 1.62);
    assert.ok(glide && !glide.stopped);
    assert.equal(glide.pan, opts.impactPan);
    assert.equal(Math.round(glide.time * 1000), 5280);
    assert.equal(Math.round((glide.time + glide.buffer.duration) * 1000), captureTotal);
    const x = glide.buffer.getChannelData(0);
    assert.ok(x.every(Number.isFinite));
    const energy = (a, b) => x.subarray(Math.floor(x.length * a), Math.floor(x.length * b))
      .reduce((sum, s) => sum + s * s, 0);
    for (const beat of [.273, .61, .83]) {
      assert.ok(energy(beat, beat + .01) > 2 * energy(beat - .01, beat));
    }
    const start = h.plays.length;
    h.context.currentTime = ['complete', 'cpu'].includes(action) ? 6.9 : 6.01;
    if (action === 'muted') h.audio.setComfort({ gameMusic: true, gameSfx: false });
    else if (action === 'cpu' || action === 'early') h.audio.syncBoard(reply, opts);
    else h.audio.land('d5');
    const seats = h.plays.slice(start).filter(s => s.buffer.duration === .74);
    const seated = !['muted', 'early'].includes(action);
    assert.equal(seats.length, seated ? 2 : 0, action);
    assert.ok(!h.plays.slice(start).some(s => s.buffer.duration === .9), 'the ceramic has already shattered');
    assert.equal(!!glide.stopped, !['complete', 'cpu'].includes(action));
    const returns = h.plays.filter(s => s.buffer.duration === 1.62);
    if (action === 'cpu' || action === 'early') {
      assert.equal(returns.length, 2);
      assert.ok(!returns[1].stopped);
      assert.ok(Math.abs(returns[1].time - h.context.currentTime - 5.28) < .001);
    }
    h.audio.setActive(false);
    const count = h.plays.length;
    t.mock.timers.tick(captureTotal * 2);
    assert.ok(returns.every(s => s.stopped && s.disconnected));
    assert.equal(h.plays.length, count);
    h.audio.dispose();
  }
});

test('promotion by capture uses the confirmed role, the original clash and the long return', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true });
  t.after(() => h.audio.dispose());
  h.root.fire('click'); await tick();
  for (const [piece, sample] of [['q', 23.36], ['b', 21.28], ['n', 20.24], ['r', 22.32]]) {
    const { before, after } = positions('1r2k3/P7/8/8/8/8/P7/4K3 w - - 0 1', 'a7b8' + piece);
    const opts = { session: piece, animate: true, durationMs: moveStory(after, true).ms };
    assert.equal(opts.durationMs, captureTotal);
    h.audio.syncBoard(before, opts);
    const start = h.plays.length;
    h.audio.syncBoard(after, opts);
    const cues = h.plays.slice(start);
    const actor = cues.find(s => Math.abs(s.time - .037 * CAPTURE_MS / 1000) < .001);
    assert.ok(Math.abs(actor.firstSample - sample) < .001, piece);
    assert.ok(cues.some(s => Math.abs(s.time - 3.808) < .001 && s.buffer.duration === 1.24));
    assert.ok(cues.some(s => Math.abs(s.time - 5.28) < .001 && s.buffer.duration === 1.62));
  }
});

test('cinematic skip, fast mode and Comfort prevent belated shatters', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true });
  t.after(() => h.audio.dispose());
  h.root.fire('click'); await tick();
  const { before, after } = positions('7k/7p/8/3p4/4P3/8/P7/4K3 w - - 0 1','e4d5');
  const opts = { session: 'skip', animate: true, durationMs: captureTotal };
  h.audio.syncBoard(before, opts);
  h.audio.syncBoard(after, opts);
  h.context.currentTime = .13;
  h.audio.land('d5');
  const shatter = h.plays.find(s => s.buffer.duration === 1.24);
  assert.ok(shatter.stopped && shatter.disconnected);
  for (const variation of [{ animate: false }, { durationMs: 420 }, { reducedMotion: true }, { highContrast: true }, { chessBattles: false }]) {
    h.audio.setComfort({ gameSfx: true, ...variation });
    const o = { ...opts, ...variation, session: JSON.stringify(variation) };
    h.audio.syncBoard(before, o);
    h.audio.syncBoard(after, o);
    h.audio.land('d5');
  }
  assert.equal(h.plays.filter(s => s.buffer.duration === 1.24).length, 1);
  assert.equal(h.plays.filter(s => s.buffer.duration === 1.01).length, 1);
  assert.equal(h.plays.filter(s => s.buffer.duration === 1.55).length, 1);
  assert.equal(h.plays.filter(s => s.buffer.duration === .91).length, 1);
});

test('interrupting a long capture cancels all future sounds and any scheduled music dip', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { before, after } = positions('7k/7p/8/3p4/4P3/8/P7/4K3 w - - 0 1','e4d5');
  for (const change of [{ reducedMotion: true }, { highContrast: true }, { chessBattles: false }, { gameSfx: false }]) {
    const h = cueHarness({ hall: true, sampleRate: 44100 });
    const createGain = h.context.createGain, params = [];
    h.context.createGain = () => {
      const node = createGain(), events = [];
      params.push(events);
      node.gain.setTargetAtTime = (value, time) => events.push({ value, time });
      node.gain.cancelScheduledValues = time => {
        for (const e of events) if (e.time >= time) e.cancelled = true;
      };
      return node;
    };
    h.root.fire('click'); await tick();
    const opts = { session: 'long', animate: true, durationMs: captureTotal };
    h.audio.syncBoard(before, opts);
    h.audio.syncBoard(after, opts);
    const dip = params.flat().find(e => e.value === .16);
    assert.ok(dip && !dip.cancelled);
    h.context.currentTime = .63;
    const pending = h.plays.filter(s => s.time > .63);
    assert.ok(pending.length >= 6);
    h.audio.setComfort({ gameMusic: true, gameSfx: true, ...change });
    assert.ok(pending.every(s => s.stopped && s.disconnected));
    assert.ok(dip.cancelled);
    const count = h.plays.length;
    t.mock.timers.tick(captureTotal + 200);
    assert.ok(!h.plays.slice(count).some(s => s.buffer.duration === .74));
    h.audio.dispose();
  }
});

test('skipping after either contact stops the reply and final impact without replaying material', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const phase of [CLASH_FRACTION, COUNTER_FRACTION]) {
    const h = cueHarness({ hall: true });
    h.root.fire('click'); await tick();
    const { before, after } = positions('7k/7p/8/3q4/8/2N5/P7/4K3 w - - 0 1', 'c3d5');
    const opts = { session: 'exchange', animate: true, durationMs: captureTotal };
    h.audio.syncBoard(before, opts);
    h.audio.syncBoard(after, opts);
    const pending = h.plays.filter(s => !s.loop && s.time > .2);
    h.context.currentTime = (phase + .02) * CAPTURE_MS / 1000;
    h.audio.land('d5');
    const playing = pending.filter(s => s.time < h.context.currentTime);
    const future = pending.filter(s => s.time >= h.context.currentTime);
    assert.ok(playing.length && future.length);
    for (const voice of playing) {
      assert.ok(voice.stopped && !voice.disconnected);
      assert.deepEqual(voice.level.points.at(-1), { v: 0, time: h.context.currentTime + .014 });
      assert.equal(voice.stopAt, h.context.currentTime + .016);
      voice.onended();
    }
    assert.ok(future.every(s => s.disconnected && s.stopAt === undefined));
    assert.ok(pending.length >= 10 && pending.every(s => s.stopped && s.disconnected));
    const count = h.plays.length;
    t.mock.timers.tick(captureTotal + 100);
    assert.ok(!h.plays.slice(count).some(s => [.84, 1.01, 1.24, .74].includes(s.buffer.duration)));
    h.audio.dispose();
  }
});

test('a castle moves the gate, promotion sounds the arriving piece and both leave the victim effect silent', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true });
  t.after(() => h.audio.dispose());
  h.root.fire('click'); await tick();
  for (const [fen, move, ms, offset] of [
    ['r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1g1', CASTLE_MS, 22.32],
    ['4k3/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7a8q', PROMOTION_MS, 23.36],
  ]) {
    const { before, after } = positions(fen, move);
    const opts = { session: move, animate: true, durationMs: moveStory(after, true).ms };
    assert.equal(opts.durationMs, ms + SPECIAL_RETURN_MS);
    h.audio.syncBoard(before, opts);
    const count = h.plays.length;
    h.audio.syncBoard(after, opts);
    const sounds = h.plays.slice(count);
    const call = sounds.find(s => Math.abs(s.firstSample - offset) < .001);
    assert.ok(Math.abs(call.time - ms / 1000 * (ms === CASTLE_MS ? .128 : .045)) < .001);
    const glide = sounds.find(s => s.buffer.duration === .914);
    assert.ok(Math.abs(glide.time + glide.buffer.duration - opts.durationMs / 1000) < .001);
    assert.ok(glide.buffer.getChannelData(0).every(Number.isFinite));
  }
  assert.ok(!h.plays.some(s => s.buffer.duration === 1.24));
});

test('weather respects room consent, distance, flash cooldown, visibility and disposal', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = cueHarness({ hall: true });
  h.audio.setComfort({ gameMusic: true, gameSfx: false });
  h.audio.setWindowView(.7, .6);
  h.root.fire('click'); await tick();
  assert.equal(h.requests.length, 0);
  h.audio.setComfort({ gameMusic: true, gameSfx: true });
  await tick();
  h.audio.thunder(4.2);
  h.audio.thunder(2);
  const booms = h.plays.filter(s => s.buffer.duration === 5.85);
  assert.equal(booms.length, 2);
  assert.equal(booms[0].time, 4.2);
  assert.ok(booms[0].pan > 0 && booms[1].pan < 0);
  h.document.hidden = true; h.document.fire('visibilitychange');
  const count = h.plays.length;
  assert.ok(h.plays.every(s => s.stopped && s.disconnected));
  t.mock.timers.tick(120000);
  assert.equal(h.plays.length, count);
  h.document.hidden = false; h.document.fire('visibilitychange'); await tick();
  assert.equal(h.requests.length, 2);
  assert.equal(h.plays.length, count + 2);
  h.audio.dispose();
  t.mock.timers.tick(120000);
  assert.equal(h.plays.length, count + 2);
  assert.ok(h.plays.every(s => s.stopped));
});
