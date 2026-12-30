const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(filename, imports, globals = {}) {
  const code = fs.readFileSync(path.resolve(__dirname, '../src/lib', filename), 'utf8');
  const module = { exports: {} };
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  vm.runInNewContext(outputText, { module, exports: module.exports, require: name => {
    assert.ok(Object.hasOwn(imports, name), name);
    return imports[name];
  }, ...globals });
  return module.exports;
}

test('only a validated opted-in active native session can pulse once and the capability is same origin', () => {
  let now = 100;
  const calls = [];
  const appState = { currentState: 'active' };
  const { parseNativeWebMessage } = load('nativeWebProtocol.ts', {});
  const api = load('hapticFeedback.ts', {
    expo: { requireOptionalNativeModule: () => ({ play: async (...args) => calls.push(args) }) },
    'react-native': { AppState: appState },
  }, { performance: { now: () => now } });
  const controller = api.createHapticController();
  const send = (message) => {
    const parsed = parseNativeWebMessage(JSON.stringify({ version: 1, ...message }));
    if (parsed) controller.handle(parsed);
  };
  const cue = { type: 'play_haptic', cue: 'confirmation', style: 'standard' };
  send(cue);
  send({ type: 'haptic_preferences', enabled: 'true', style: 'standard' });
  send(cue);
  send({ type: 'haptic_preferences', enabled: true, style: 'light' });
  send({ ...cue, cue: 'arbitrary' });
  send(cue);
  send(cue);
  assert.deepEqual(calls, [['confirmation', 'light']]);
  now += 100;
  appState.currentState = 'background';
  send(cue);
  appState.currentState = 'active';
  controller.reset();
  send(cue);
  assert.equal(calls.length, 1);
  for (const origin of ['https://app.example.test', 'https://other.example.test']) {
    const window = { location: { origin } };
    window.top = window;
    vm.runInNewContext(api.hapticCapabilityScript('https://app.example.test'), { window });
    assert.equal(window.__SHADOWCHAT_NATIVE_HAPTICS__ === true, origin === 'https://app.example.test');
  }
});

test('Android keeps legacy channels and creates a vibration variant only when requested by the wire', async () => {
  const calls = [];
  const created = new Map();
  const api = load('notifications/config.ts', {
    './foregroundArbitration': {},
    expo: { requireOptionalNativeModule: () => ({
      soundChannelVariant: (base, id, name, vibrate) => { calls.push([base, id, vibrate]); return id; },
    }) },
    'expo-notifications': {
      AndroidImportance: { HIGH: 6, LOW: 4 }, AndroidNotificationVisibility: { PRIVATE: 2 },
      getNotificationChannelAsync: async id => created.get(id),
      setNotificationChannelAsync: async (id, value) => created.set(id, value),
    },
    'react-native': { Platform: { OS: 'android', Version: 35 } },
  });
  assert.equal(api.pushVibrationEnabled('silent', undefined), false);
  assert.equal(api.pushVibrationEnabled('low_glass', undefined), true);
  assert.equal(api.pushVibrationEnabled('silent', 'true'), true);
  assert.equal(api.pushVibrationEnabled('low_glass', 'false'), false);
  assert.equal(await api.ensurePushSoundChannel('low_glass', true), 'shadowchat_sound_low_glass_v2');
  assert.equal(await api.ensurePushSoundChannel('silent', false), 'shadowchat_sound_silent_v2');
  assert.equal(await api.ensurePushSoundChannel('system_default', true), 'shadowchat_sound_system_default_v2');
  assert.equal(created.get('shadowchat_sound_silent_v2').sound, null);
  assert.equal(created.get('shadowchat_sound_low_glass_v2').sound, 'low_glass.wav');
  assert.equal(Object.hasOwn(created.get('shadowchat_sound_system_default_v2'), 'sound'), false);
  assert.equal(calls.length, 0);
  assert.equal(await api.ensurePushSoundChannel('low_glass', false), 'shadowchat_sound_low_glass_quiet_v3');
  assert.equal(await api.ensurePushSoundChannel('silent', true), 'shadowchat_sound_silent_vibrate_v3');
  assert.equal(calls.length, 2);
});
