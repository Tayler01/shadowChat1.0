import {
  CAPTURE_MS, CLASH_FRACTION, COUNTER_FRACTION, STRIKE_FRACTION, RELIC_TOUCH_FRACTION,
  RELIC_BOUNCE_FRACTION, RELIC_TOPPLE_FRACTION, RELIC_ROCK_FRACTION, RELIC_REST_FRACTION,
  PROMOTION_MS, CASTLE_MS, CAPTURE_RETURN_MS, SPECIAL_RETURN_MS,
} from './movement.mjs';
import { planDuel } from './visuals/duel-path.mjs';

// Compact stereo bank, 24 kHz PCM, rendered specifically for this room.
// Regions in seconds survive decodeAudioData resampling to the device rate.
// Both landing variants include the oak body, ceramic shell and stone reflections.
const regions = { lift: [0, .58], set: [.58, 1.32], base: [1.32, 2.06], clink: [2.06, 2.96], bell: [2.96, 4.8] };
const pieceRate = { P: 1.09, N: .95, B: 1.02, R: .86, Q: .90, K: .82 };
const inhaleSeconds = .4;
const collapseSeconds = .171;
const defenderArrival = .135;
const crestGlint = .236;
const longReturn = (CAPTURE_RETURN_MS + 320) / 1000;
const shortReturn = (SPECIAL_RETURN_MS + 214) / 1000;
// The second bank contains original mono recordings, with spatial placement
// at playback. Short guard regions isolate the cuts after MP3 decoding.
const hallRegions = {
  rain: [.2, 8.6], thunder: [8.8, 14.65], creak: [14.76, 16.1],
  ember: [16.18, 16.84], split: [16.88, 17.56], drop: [17.63, 18.21], felt: [18.27, 19.12],
  mantle: [19.2, 20.18], charger: [20.24, 21.22], arch: [21.28, 22.26],
  keep: [22.32, 23.3], phoenix: [23.36, 24.34], lion: [24.4, 25.38], shards: [25.46, 26.7],
  swell: [26.79, 27.87], vault: [27.93, 28.55],
};
// Each transformed piece has a travel sound and a characteristic voice.
// The same voice answers from the other side when that piece is defending.
const actors = {
  P: { voice: 'mantle',  pitch: .81, volume: .23,  travel: 'felt',    speed: .63,  weight: 1 },
  N: { voice: 'charger', pitch: .83, volume: .265, travel: 'phoenix', speed: .87,  weight: .891 },
  B: { voice: 'arch',    pitch: .5,  volume: .155, travel: 'bell',    speed: .5,   weight: 1.122 },
  R: { voice: 'keep',    pitch: .74, volume: .25,  travel: 'creak',   speed: .81,  weight: .841 },
  Q: { voice: 'phoenix', pitch: .76, volume: .26,  travel: 'ember',   speed: .82,  weight: 1.189 },
  K: { voice: 'lion',    pitch: .79, volume: .29,  travel: 'bell',    speed: .375, weight: .79 },
};
// Tune each fallen signet separately. Its mass colors the board thud, while
// the open strings answer on D, G or A at any point in the score's loop.
const signets = new Map([
  [actors.P, { name: 'sentryRing', register: 1,     mass: .84, note: 1 }],
  [actors.N, { name: 'riderRing',  register: .909,  mass: 1,   note: 4 / 3 }],
  [actors.B, { name: 'abbeyRing',  register: 1.16,  mass: .74, note: 3 / 2 }],
  [actors.R, { name: 'keepRing',   register: .752,  mass: 1.3, note: 1 }],
  [actors.Q, { name: 'royalRing',  register: .839,  mass: 1.1, note: 4 / 3 }],
]);
// The camera can cross the board to avoid an intervening piece. Use its
// actual staging decision, even on the same file or from Black's seat.
function duelSides(fen, cue) {
  const rows = (fen || '').split(' ', 1)[0].split('/').map(row =>
    row.replace(/[1-8]/g, n => '.'.repeat(Number(n))));
  const file = square => square.charCodeAt(0) - 97;
  const rank = square => 8 - Number(square[1]);
  const step = cue.viewer === 'b' ? -.06 : .06;
  const point = (x, z) => ({ x: x * step, z: z * step });
  const x = file(cue.square), z = rank(cue.square);
  // On en passant the opponent is beside us, not on the arrival square.
  const victimZ = rows[z]?.[x] === '.' ? rank(cue.from) : z;
  const rival = actors[rows[victimZ]?.[x]?.toUpperCase()] ?? actors.P;
  const cast = [];
  rows.forEach((row, r) => {
    for (let f = 0; f < row.length; f++) {
      if (row[f] === '.' || (f === x && r === victimZ) || (f === file(cue.from) && r === rank(cue.from))) continue;
      cast.push({ ...point(f, r), type: row[f].toUpperCase() });
    }
  });
  const { bank } = planDuel(point(file(cue.from), rank(cue.from)), point(x, victimZ), cast, 0);
  return { bank, rival };
}

// Short composites built once from the room bank, retaining its
// early reflections. Only one new source per contact in the audio graph.
function composite(context, bank, duration) {
  const rate = bank.arch.sampleRate;
  const buffer = context.createBuffer(1, Math.round(rate * duration), rate);
  const out = buffer.getChannelData(0);
  function layer(name, offset, start, seconds, amount, fadeIn, fadeOut, reverse = false) {
    const input = bank[name].getChannelData(0);
    const src = Math.round(start * rate), dest = Math.round(offset * rate);
    const length = Math.round(seconds * rate);
    const rise = fadeIn * rate, fall = fadeOut * rate;
    for (let i = 0; i < length; i++) {
      const taper = Math.min(1, i / rise, (length - i - 1) / fall);
      out[dest + i] += input[src + (reverse ? length - 1 - i : i)] * taper * amount;
    }
  }
  return { rate, out, layer, buffer };
}

function makeContact(context, bank, kind) {
  const duration = { ward: 1.01, breath: 1.61, strings: 1.08, glint: .71, reprise: .91, fracture: 1.24 }[kind] ?? .84;
  const { rate, out, layer, buffer } = composite(context, bank, duration);
  if (kind === 'fracture') {
    // A sharp surface crack precedes the lower, hollow collapse of the
    // entire figure. The second burst follows the silhouette breaking up.
    layer('shards', 0, 0, .303, .708, .0007, .236);
    layer('keep', .002, .618, .154, .373, .003, .119);
    layer('split', .007, .001, .327, .567, .001, .232);
    layer('shards', .074, .042, .097, .306, .091, .005, true);
    layer('shards', collapseSeconds, .025, .914, .602, .0008, .744);
    layer('keep', collapseSeconds + .005, .612, .2, .361, .002, .157);
    layer('vault', collapseSeconds + .011, .061, .227, .306, .006, .176);
    const shell = [[351,.184,29],[886,.163,31],[1613,.155,46],[2879,.107,34],[4407,.066,62]];
    resonate(out, rate, Math.round(rate * collapseSeconds), shell, 1, .835, Math.round(rate * .396));
    // Keep the body in the centre. Split individual chips to either
    // side as they clear it, in one voice with a stable mono downmix.
    const scatter = context.createBuffer(2, out.length, rate);
    const left = scatter.getChannelData(0), right = scatter.getChannelData(1);
    left.set(out);
    right.set(out);
    for (const [at, size, pan] of [[.031,.58,-.32],[.081,.46,.48],[.143,.37,-.43],
      [.236,.398,.56],[.307,.325,-.7],[.394,.243,.73]]) {
      const start = Math.round(at * rate);
      const end = start + Math.round(.16 * rate);
      out.fill(0, start, end);
      resonate(out, rate, start, [[970,.28,64],[1618,.29,57],[2358,.21,79],[4238,.13,84]],
        1.39 - size, size, start + Math.round(.102 * rate));
      layer('shards', at, .124 * size, .16, .764 * size, .0008, .138);
      layer('drop', at + .004, .064 * size, .086, .34 * size, .002, .072);
      for (let i = start; i < end; i++) {
        left[i] += out[i] * (1 - pan);
        right[i] += out[i] * (1 + pan);
      }
    }
    for (const side of [left, right]) {
      reflect(side, rate);
      for (let i = 0; i < side.length; i++) side[i] *= Math.SQRT1_2;
    }
    return scatter;
  }
  if (kind === 'reprise') {
    // An answering down-bow after the hush. Stagger the two desks and
    // blend the open fifth into the room as the board comes back into view.
    layer('swell', 0, .068, .836, .575, .234, .481, true);
    layer('swell', .087, .134, .758, .331, .218, .462, true);
    layer('arch', .166, .046, .721, .29, .148, .383);
    return buffer;
  }
  if (kind === 'breath') {
    // Inhale through the feathers. At .4 s, the wind turns into a low,
    // rolling column with crackles on top. Keep the tail diffuse so a
    // defender's faster reply can die away behind the other figure.
    layer('phoenix', 0, .367, .408, .48, .316, .046, true);
    layer('rain', .018, 2.491, .381, .148, .339, .042, true);
    layer('ember', .381, 0, .49, .53, .001, .18);
    layer('thunder', inhaleSeconds, .078, 1.186, .427, .081, .613);
    layer('phoenix', .388, .128, .846, .415, .092, .47);
    layer('rain', .407, 4.02, 1.182, .352, .077, .712);
    layer('lion', .45, .093, .864, .36, .163, .345);
    layer('split', .746, 0, .642, .68, .001, .117);
    layer('ember', .965, 0, .616, .43, .001, .146);
    // Hot air at the edges of the column. Shape a short turbulence
    // band above the rumble so the inhale still reads on phone speakers.
    const air = bank.rain.getChannelData(0);
    const end = Math.round(1.46 * rate), lag = Math.round(.00043 * rate);
    for (let i = Math.round(inhaleSeconds * rate); i < end; i++) {
      const t = i / rate - inhaleSeconds;
      const swell = Math.min(1, t * 4, (1.06 - t) * 1.75);
      out[i] += swell * .25 * (air[i] - air[i - lag]);
    }
    return buffer;
  }
  if (kind === 'glint') {
    // A narrow hiss grows brighter as the silver passes the camera.
    layer('felt', 0, .046, .658, .38, .129, .12);
    layer('phoenix', .129, .176, .581, .58, .32, .133, true);
    layer('mantle', .158, .343, .55, .52, .413, .073, true);
    layer('shards', .343, .008, .364, .51, .311, .029, true);
    return buffer;
  }
  if (kind === 'strings') {
    // A second desk, an octave above the viols. Let the open fifth of
    // the chapel answer, then pull both away together for the impact.
    const strings = bank.swell.getChannelData(0);
    out.set(strings.subarray(0, out.length));
    layer('arch', .07, 0, .887, .41, .114, .27, true);
    for (let i = 0, offset = Math.round(.529 * rate); i < strings.length / 2; i++) {
      out[offset + i] += .39 * strings[2 * i];
    }
    return buffer;
  }
  if (kind === 'stone') {
    // A deep impulse through masonry and a pair of loose blocks.
    layer('keep', 0, .619, .36, .81, .001, .13);
    layer('vault', .009, 0, .58, .49, .002, .14);
    layer('keep', .092, .199, .37, .48, .057, .17);
    layer('shards', .046, .066, .534, .26, .017, .22);
    layer('thunder', .082, .031, .75, .24, .037, .33);
    return buffer;
  }
  if (kind === 'wing') {
    // A hollow heel, the snap of a wing, then iron fittings ringing.
    layer('charger', 0, .288, .483, .82, .001, .176);
    layer('vault', .005, 0, .36, .42, .003, .178);
    layer('phoenix', .012, .149, .801, .65, .016, .172);
    layer('mantle', .026, .374, .581, .65, .001, .153);
    layer('arch', .038, .187, .748, .27, .005, .162);
    return buffer;
  }
  if (kind === 'metal') {
    // A bright glancing contact. A hollow rim rings behind the initial
    // click, with a short delayed return from the opposite wall.
    layer('mantle', 0, .374, .593, .83, .001, .07);
    layer('shards', 0, .004, .213, .58, .001, .117);
    layer('vault', .004, 0, .29, .43, .003, .15);
    layer('arch', .009, .014, .795, .44, .01, .18);
    layer('mantle', .069, .375, .508, .19, .003, .23);
    return buffer;
  }
  // The defending figure turns and strikes back. A low thump, an
  // uneven strain and a brittle rattle travel out from the contact.
  layer('shards', 0, .069, .306, .51, .201, .034, true);
  layer('mantle', .041, .125, .605, .71, .094, .15);
  layer('drop', .274, 0, .296, .47, .01, .08);
  layer('arch', .271, 0, .69, .42, .022, .181);
  layer('vault', .292, 0, .618, .91, .002, .14);
  layer('shards', .292, 0, .172, .45, .001, .114);
  layer('creak', .616, .094, .386, .88, .153, .104);
  layer('shards', .646, .127, .338, .48, .14, .113);
  return buffer;
}

// The sentry's silver note. Couple a few short, inharmonic resonances
// to the actual room transient rather than scheduling more audio nodes.
// Slightly separated high partials beat together as the ring dies away.
function silver(context, body, time, register, level) {
  const rate = body.sampleRate, start = Math.round(time * rate);
  const src = body.getChannelData(0);
  const buffer = context.createBuffer(1, src.length, rate);
  const out = buffer.getChannelData(0);
  const modes = [
    [652, .145, 39], [1282, .19, 18], [1756, .17, 11], [1764, .125, 8],
    [2641, .17, 6], [3114, .095, 12], [4512, .104, 21], [6321, .09, 39],
  ];
  resonate(out, rate, start, modes, register, level);
  const delay = Math.round(.063 * rate);
  for (let i = start; i < out.length; i++) {
    if (i >= start + delay) out[i] += .21 * out[i - delay];
    out[i] *= Math.min(1, (i - start) / (.00083 * rate), (out.length - i - 1) / (.046 * rate));
  }
  for (let i = 0; i < out.length; i++) out[i] += src[i];
  return buffer;
}

// Advance damped sinusoids by recurrence. No per-sample trigonometry.
function resonate(out, rate, start, modes, register, level, end = out.length) {
  const release = end === out.length ? 0 : Math.round(.01 * rate);
  for (const [frequency, amplitude, loss] of modes) {
    const angle = 2 * Math.PI * register * frequency / rate;
    if (angle >= Math.PI * .95) continue;
    const decay = Math.exp(-loss / rate), a = 2 * decay * Math.cos(angle), b = decay * decay;
    let x = 0, y = -level * amplitude * Math.sin(angle) / decay;
    for (let i = start; i < end; i++) {
      const next = a * x - b * y;
      out[i] += i < end - release ? x : x * (end - i - 1) / release;
      y = x;
      x = next;
    }
  }
}

// The board returns a close reflection and the chamber gives a second,
// quieter answer. Damp the tail before the surviving piece comes to rest.
function reflect(out, rate) {
  const near = Math.round(.019 * rate), far = Math.round(.071 * rate);
  for (let i = far; i < out.length; i++) {
    out[i] += .143 * out[i - near] + .117 * out[i - far];
    out[i] *= Math.min(1, (out.length - i - 1) / (.066 * rate));
  }
}

const rimModes = [
  [733, .092, 39], [1406, .129, 29], [1926, .15, 17], [1934, .064, 19],
  [2873, .168, 22], [3474, .128, 31], [4194, .102, 47], [5863, .076, 81],
];

// Let the clasp catch twice under the cloth, then briefly sing on the
// close-up. The same partials return at full weight when the ring falls.
// Compensate for the defender's playback pitch in both time and frequency.
function makePortrait(context, body, register, pitch) {
  const samples = body.getChannelData(0), rate = body.sampleRate;
  const result = context.createBuffer(1, samples.length, rate);
  const out = result.getChannelData(0);
  const onset = (crestGlint - defenderArrival) * CAPTURE_MS / 1000;
  for (const [offset, scale, level] of [[-.089, .793, .123], [-.058, 1.19, .094], [0, 1, .394]]) {
    const start = Math.round((onset + offset) * rate * pitch);
    resonate(out, rate, start, rimModes, register * scale / pitch, level,
      start + Math.round(.231 * rate * pitch));
  }
  reflect(out, rate);
  for (let i = 0; i < out.length; i++) out[i] += samples[i];
  return result;
}

// Render each signet once. The rim excites a pair of close partials,
// while the stamp landing on its face couples more energy into the wood.
function makeSignet(context, bank, { register, mass }) {
  const { rate, out, layer, buffer } = composite(context, bank, 1.55);
  const time = phase => (phase - STRIKE_FRACTION) * CAPTURE_MS / 1000;
  const wood = [[188,.148,48],[314,.186,70],[637,.172,85],[1341,.103,108]];
  const touch = time(RELIC_TOUCH_FRACTION), bounce = time(RELIC_BOUNCE_FRACTION);
  const topple = time(RELIC_TOPPLE_FRACTION), rock = time(RELIC_ROCK_FRACTION);
  const rest = time(RELIC_REST_FRACTION);
  function tap(at, rim, stamp, tilt) {
    const start = Math.round(at * rate);
    const span = Math.round(rate * (.094 + .238 * rim));
    const end = Math.min(out.length, start + span);
    resonate(out, rate, start, rimModes, register * tilt, rim, end);
    resonate(out, rate, start, wood, 1 / Math.sqrt(mass), mass * stamp, end);
    layer('shards', at, .08 - .061 * rim, .075, rim * .53, .0007, .068);
    layer('vault', at + .002, .021, .109, stamp * mass * .365, .002, .083);
  }
  layer('felt', .064, .123, touch - .064, .167, .286, .064, true);
  tap(touch, 1, .349, 1);
  tap(bounce, .436, .186, 1.005);
  // The raised face briefly catches on a turn. The edge rattles faster
  // as the ring leans over, followed by a single heavy, much duller fall.
  layer('felt', bounce, .173, topple - bounce, .31, .101, .057);
  tap(bounce + .098, .095, .067, .999);
  tap(bounce + .169, .071, .046, .996);
  tap(bounce + .222, .052, .032, .993);
  tap(topple, .302, .838, .988);
  tap(rock, .217, .197, .991);
  tap(rest, .062, .103, .986);
  reflect(out, rate);
  return buffer;
}

// The camera draws back through the room. A final movement of armour
// catches the light, then the sound changes to felt and hollow ceramic.
// Leave the actual landing to the board callback, even on an early skip.
function makeReturn(context, bank, duration, family) {
  const { rate, out, layer, buffer } = composite(context, bank, duration);
  const t = fraction => Math.round(fraction * duration * rate);
  layer('rain', 0, 3.17, duration, .225, .34 * duration, .6 * duration, true);
  layer('thunder', 0, 1.15, duration, .177, .28 * duration, .68 * duration);
  layer('mantle', .05 * duration, .11, .61, family === 'wing' ? .18 : .395, .175, .24);
  // The last live movement is still above the seal. At about 5.76s the
  // wings fold or the guard kneels. The clay takes over on the withdrawal.
  if (family === 'wing') {
    layer('phoenix', 0, .158, .49, .526, .051, .286);
    layer('rain', .013, 2.188, .48, .273, .043, .347);
    layer('felt', .388, .007, .388, .526, .073, .241);
  } else if (family === 'guard') {
    layer('felt', .004, .012, .315, .422, .049, .195);
    for (const [at, pitch] of [[.083, .95], [.139, 1.032], [.175, .81]]) {
      resonate(out, rate, Math.round(rate * at), rimModes, pitch, .138, Math.round(rate * (at + .154)));
    }
    layer('vault', .482, .021, .284, .211, .011, .195);
  } else if (family === 'stone') {
    layer('creak', .012, .12, .584, .477, .106, .251);
    layer('keep', .414, .612, .225, .354, .004, .188);
  }
  layer('felt', .36 * duration, .008, .39, .39, .04, .28, true);
  for (const [at, pitch, gain] of [[.222, .8, .126], [.273, 1, .482], [.296, .981, .236]]) {
    resonate(out, rate, t(at), rimModes, pitch, family === 'wing' ? gain * .48 : gain, t(at + .39));
  }
  const wood = [[213, .22, 33], [509, .148, 55], [1033, .126, 76]];
  resonate(out, rate, t(.61), wood, .93, .76, t(.78));
  layer('vault', .61 * duration, .011, .21, .218, .008, .174);
  layer('felt', .66 * duration, 0, .25, .412, .016, .161);
  resonate(out, rate, t(.83), [[815, .18, 44], [1612, .12, 28], [3106, .14, 42]], .94, .49, t(.97));
  // The nap catches just before the base bears its full weight.
  layer('felt', duration - .172, .038, .17, .308, .119, .04, true);
  reflect(out, rate);
  return buffer;
}

// A low board mode under the glaze, followed by the diminishing secondary
// contacts of a curved foot. The direct ceramic sample carries the attack.
function makeSeat(context, bank) {
  const { rate, out, layer, buffer } = composite(context, bank, .62);
  const foot = [[127,.218,22],[218,.21,29],[378,.165,25],[832,.077,43],[1213,.07,73]];
  layer('vault', 0, .01, .52, .39, .003, .32);
  for (const [time, pressure] of [[0,.95],[.061,.192],[.104,.079]]) {
    const index = Math.round(time * rate);
    resonate(out, rate, index, foot, 1 + time * .39, pressure);
    layer('felt', time, .017, .194, pressure * .39, .007, .13);
  }
  reflect(out, rate);
  return buffer;
}

function makeFeather(context, bank) {
  const { rate, out, layer, buffer } = composite(context, bank, 1.47);
  const air = bank.rain.getChannelData(0), lag = Math.round(.00027 * rate);
  layer('felt', .47, .008, .382, .432, .28, .084, true);
  layer('felt', .805, .003, .39, .284, .024, .24);
  for (let i = lag; i < out.length; i++) {
    const t = i / rate;
    const arc = Math.max(0, 1 - ((t - .8) / .644) ** 2);
    const tip = Math.max(0, 1 - ((t - .747) / .135) ** 2);
    out[i] += (.18 * arc * arc + .312 * tip) * (air[i] - air[i - lag]);
  }
  return buffer;
}

// Short, asymmetric returns off the oak and the opposite gallery. Keep the
// direct sound in both ears and roll the top off the longer stone paths.
// Bake only these reflections into the short game clips. Skips, pitch and
// mute then work on the entire acoustic event, with no reverb left running.
function gallery(context, body, width) {
  const rate = body.sampleRate, src = body.getChannelData(0);
  const stereo = context.createBuffer(2, src.length, rate);
  for (const side of [0, 1]) {
    const out = stereo.getChannelData(side);
    const near = Math.round(rate * (side ? .0097 : .0139));
    const far = Math.round(rate * (side ? .074 : .059));
    const arch = Math.round(rate * (side ? .117 : .143));
    let low = 0;
    const coefficient = 1 - Math.exp(-2 * Math.PI * 2300 / rate);
    for (let i = 0; i < out.length; i++) {
      const reflected = i < far ? 0 : src[i - far] + (i >= arch ? .56 * src[i - arch] : 0);
      low += coefficient * (reflected - low);
      const early = i < near ? 0 : src[i - near];
      const tail = Math.min(1, (out.length - i - 1) / (.052 * rate));
      out[i] = Math.SQRT1_2 * (.974 * src[i] + width * tail * (.155 * early + .183 * low));
    }
  }
  return stereo;
}

// A rolling pressure stroke, an airy trailing edge and a softer recovery
// between beats. Take a different stretch of air for every feather pass.
function makeFlight(context, bank, pair) {
  const rate = bank.rain.sampleRate, air = bank.rain.getChannelData(0);
  const cloth = bank.felt.getChannelData(0), low = bank.thunder.getChannelData(0);
  const wings = context.createBuffer(pair ? 2 : 1, Math.round(rate * (pair ? 4.56 : 2.58)), rate);
  for (let bird = 0; bird < wings.numberOfChannels; bird++) {
    const out = wings.getChannelData(bird);
    for (let beat = 0; beat < (pair ? 8 : 3); beat++) {
      const at = .16 + beat * (pair ? .55 : .61);
      // The right bird trails by .23 radians in epilogue-wings.js.
      const center = Math.round(rate * (at + bird * .23 * .55 / (2 * Math.PI)));
      const weight = pair ? [.73, .84, .96, 1, .79, .64, .52, .36][beat] : [.74, 1, .71][beat];
      const span = rate * (pair ? .1 : .137) * (1 + .04 * (beat % 3));
      const seed = Math.round(rate * (.29 + beat * .631 + bird * 2.21));
      const rumble = Math.round(rate * (.27 + .19 * beat + .074 * bird));
      const gap = Math.round(rate * (.00024 + .00005 * (beat % 3)));
      const fold = pair ? .28 : .12;
      let feather = 0;
      for (let j = -Math.floor(span); j < Math.ceil(3 * span); j++) {
        const u = j / span, down = Math.max(0, 1 - u * u);
        const up = Math.max(0, 1 - (u - 1.88) ** 2);
        const i = seed + j, edge = air[i] - air[i - gap];
        const pressure = low[rumble + j];
        const tip = cloth[Math.round((u + 1) * rate * .071)];
        feather += fold * (edge - feather);
        out[center + j] += weight * (down * down * (.593 * pressure + .42 * tip + .21 * air[i])
          + .131 * up * up * air[i] + (.108 * up + .434 * down) * feather);
      }
    }
    if (pair) {
      // Two short braid releases at the seating of the crown.
      const release = Math.round(rate * (2.54 + .026 * bird));
      resonate(out, rate, release, rimModes, .846 + .062 * bird, .17, release + Math.round(.191 * rate));
    } else {
      // A muffled double step at 6.86s, then the last fold of the wing.
      for (const at of [1.67, 1.719]) {
        const start = Math.round(rate * at);
        resonate(out, rate, start, [[328,.16,57],[777,.13,68],[1282,.094,44]], 1, .83,
          start + Math.round(rate * .119));
      }
      const start = Math.round(2.07 * rate);
      for (let i = 0; i < .42 * rate; i++) out[start + i] += .38 * cloth[i] * Math.min(1, i / (.019 * rate), (.42 - i / rate) * 9);
    }
    reflect(out, rate);
  }
  if (pair) {
    // Both heard by both ears. Reach the closest separation at release.
    const left = wings.getChannelData(0), right = wings.getChannelData(1);
    for (let i = 0; i < left.length; i++) {
      const l = left[i], r = right[i];
      const other = .17 + .22 * Math.max(0, 1 - Math.abs(i / rate - 2.54) / 1.83);
      left[i] += other * r;
      right[i] += other * l;
    }
  }
  return wings;
}

// Silk unrolls in folds. Couple each quick rustle to a lower thrum
// as the cloth takes up the slack, with a quiet brass fitting at the end.
function makeStandard(context, bank) {
  const { rate, out, layer, buffer } = composite(context, bank, 1.46);
  layer('felt', 0, .005, .39, .674, .008, .263);
  layer('rain', .023, 5.3, 1.143, .264, .31, .56);
  for (const [at, size] of [[.061, .76], [.257, 1], [.414, .8], [.54, .62], [.65, .48], [.742, .39]]) {
    layer('felt', at, .016, .284, .566 * size, .143, .093, true);
    layer('rain', at + .101, 1 + at, .113, .4 * size, .038, .074);
    resonate(out, rate, Math.round((at + .159) * rate), [[114, .18, 27], [232, .14, 49]],
      .68 + .47 * size, size, Math.round((at + .34) * rate));
  }
  layer('mantle', .703, .16, .666, .354, .24, .297);
  layer('creak', .975, .047, .469, .267, .042, .341);
  // The pole dips under the weight of the cloth. The braid slides
  // through the brass eye before the embroidered edge folds back.
  layer('creak', .326, .229, .832, .274, .214, .317, true);
  layer('felt', .947, .039, .381, .517, .184, .164, true);
  resonate(out, rate, Math.round(.61 * rate), rimModes, .919, .162, Math.round(.84 * rate));
  resonate(out, rate, Math.round(1.12 * rate), rimModes, .734, .304);
  reflect(out, rate);
  return buffer;
}

// Wind through the torn cloth. Cool, airy grains pass behind the heavy
// fall, with two soft tears before the last strip leaves the pole.
function makeCinders(context, bank) {
  const { rate, out, layer, buffer } = composite(context, bank, 6.36);
  layer('rain', 0, 1.46, 6.36, .194, .95, 2.07, true);
  layer('thunder', .16, 1.8, 3.87, .223, .77, 2.68);
  layer('felt', .016, 0, .485, .42, .11, .16, true);
  layer('mantle', .69, .052, .899, .231, .48, .312);
  layer('creak', 1.363, .088, .985, .266, .24, .513);
  layer('felt', 1.568, .024, .425, .488, .263, .123, true);
  for (const at of [1.185, 3.858]) {
    layer('felt', at, .017, .425, .535, .023, .211);
    layer('split', at + .017, 0, .342, .294, .001, .219);
    layer('rain', at + .123, at, 1.91, .227, .64, 1.25);
  }
  const air = bank.rain.getChannelData(0), lag = Math.round(.00023 * rate);
  for (const [at, duration, weight] of [[.06, 1.04, .23], [1.56, .91, .17], [3.68, 2.56, .42]]) {
    const first = Math.round(at * rate), length = Math.round(duration * rate);
    for (let i = 0; i < length; i++) {
      const j = first + i;
      const u = i / length;
      out[j] += weight * 4 * u * (1 - u) * (air[j] - air[j - lag]);
    }
  }
  return buffer;
}

const between = (min, max) => min + Math.random() * (max - min);

function sliceBank(context, decoded, cuts) {
  const { numberOfChannels, sampleRate } = decoded;
  const bank = {};
  for (const [name, [a, b]] of Object.entries(cuts)) {
    const start = Math.round(a * sampleRate), end = Math.round(b * sampleRate);
    const buffer = context.createBuffer(numberOfChannels, end - start, sampleRate);
    for (let c = 0; c < numberOfChannels; c++) {
      buffer.getChannelData(c).set(decoded.getChannelData(c).subarray(start, end));
    }
    bank[name] = buffer;
  }
  return bank;
}

// Only the selected long score streams. The two short endings are decoded
// after consent so their first beat can land on the result camera cut.
const alternateScores = new Set(['epic', 'relaxed', 'battle', 'melancholy']);
const scorePath = id => '/games/shadow-chess/scores/' + id + '.mp3';
const switchSeconds = .55;
const endingSeconds = 9;
// Seconds match the physical contacts in epilogue.js. Use the same ceramic,
// silver and wood as the board, with diminishing rebounds toward camera right.
// Entries are [time, sample, gain, playback rate, stereo position, optional final pan].
const coronation = [
  [0, 'standard', .111, 1.78, -.31, -.69],
  [.037, 'standard', .106, 1.92, .32, .73],
  [2.26, 'heralds', .154, 1, 0, -.045],
  [4.79, 'standard', .18, 1, -.16, -.56],
  [4.8, 'silver', .079, 1.094, 0],
  [4.8, 'clink', .063, 1.31, 0],
  [4.99, 'standard', .171, .979, .16, .56],
  [5.08, 'clink', .018, 1.24, .012],
  [6.47, 'feather', .098, 1, -.28, .186],
];
const fallenCrown = [
  [2.24, 'cinders', .147, 1, -.44, .39],
  [3.46, 'base', .334, .67, -.165],
  [3.46, 'vault', .212, .739, -.087],
  [3.754, 'set', .106, .823, -.137],
  [3.946, 'base', .042, .92, -.123],
  [4.8, 'silver', .139, .81, .12],
  [4.8, 'clink', .136, .946, .125],
  [4.8, 'base', .11, 1.11, .106],
  [5.19, 'raven', .162, 1, .51, .102],
  [5.29, 'clink', .072, 1.097, .18],
  [5.29, 'silver', .046, .858, .169],
  [5.61, 'clink', .042, 1.238, .208],
  [5.975, 'felt', .019, .952, .21],
  [7.32, 'feather', .084, 1, .3, .04],
];

// Shared Comfort owns the independent music and effects permissions. The
// controller supplies confirmed positions and the renderer reports landings.
export function createChessAudio(root, {
  tracks = {}, comfort = {}, onStatus = () => {},
  environment = {},
} = {}) {
  const doc = environment.document || root.ownerDocument;
  const win = environment.window || doc.defaultView;
  if (!environment.makeContext && !win?.AudioContext && !win?.webkitAudioContext) return null;
  const makeAudio = environment.makeAudio || (() => new win.Audio());
  const makeContext = environment.makeContext || (() => new (win.AudioContext || win.webkitAudioContext)());
  const layers = new Map();
  const fadingScores = new Map(), endings = new Map();
  let musicMix = null, ending = null;
  const voicesPlaying = new Set(), musicVoices = new Set(), resultChimes = new Set();
  const releasing = new Set();
  let clips = null, request = null, bankFailed = false;
  let hall = null, hallRequest = null, hallFailed = false;
  const unprepared = new Map();
  let idleJob = null;
  const rain = [], roomVoices = new Set();
  let detailTimer = null, nextCreak = 0, nextRoll = 0, lastRoll = -Infinity;
  let windowPan = .65, windowStrength = .6, gust = 1;
  let firstLift = null;
  let board = null, pending = null, sequence = 0;
  let hearthPan = 0, hearthStrength = .78;
  let policy = { ...comfort }, context = null, unlocked = false;
  let disposed = false, ready = false, active = true, pageHidden = false;
  let contextResume = null;
  const battlesEnabled = () => policy.chessBattles !== false && !policy.highContrast && !policy.reducedMotion;
  const allowed = key => !disposed && unlocked && ready && active && !pageHidden && !doc.hidden && policy[key] === true;
  async function loadBank() {
    if (clips || request || bankFailed || !win?.fetch || !context?.decodeAudioData) return;
    const abort = new AbortController();
    request = abort;
    try {
      const response = await win.fetch('/games/shadow-chess/audio/ceramics-r10.flac', {
        mode: 'same-origin', credentials: 'omit', signal: abort.signal,
      });
      if (!response.ok) throw new Error('Unavailable chess sounds');
      const bytes = await response.arrayBuffer();
      if (abort.signal.aborted) return;
      const decoded = await context.decodeAudioData(bytes);
      if (abort.signal.aborted || !allowed('gameSfx')) return;
      if (decoded.numberOfChannels !== 2 || Math.abs(decoded.duration - 4.8) > .001) throw new Error('Unexpected chess sounds');
      // Separate the slices once so even a slowed, low-pitched king cannot
      // play through the edge of one sound into the next.
      clips = sliceBank(context, decoded, regions);
      if (ending) scheduleEndingEffects(ending);
      // A tap on a piece can also be the gesture that unlocks Web Audio.
      // Only the still-current selection gets a short grace period to load.
      if (firstLift && performance.now() - firstLift.at <= 75 && board?.selectedSquare === firstLift.square) {
        lift(firstLift.pan, firstLift.pitch);
      }
    } catch {
      if (!abort.signal.aborted && !disposed) { bankFailed = true; status(); }
    } finally {
      if (request === abort) { request = null; firstLift = null; }
    }
  }
  // Only the room slices are needed immediately. Keep a single copy of
  // each derived buffer, shared by idle preparation and live cues.
  function sound(name) {
    const ready = clips?.[name] ?? hall?.[name];
    if (ready || !hall || !unprepared.has(name) || !allowed('gameSfx')) return ready;
    const build = unprepared.get(name);
    unprepared.delete(name);
    try { hall[name] = build(); } catch { return undefined; }
    return hall[name];
  }
  function prepareIdle() {
    // Leave the rest of the frame budget for the actors. Unrelated
    // material can wait until the camera returns to the board.
    if (idleJob || !unprepared.size || !allowed('gameSfx') || pending?.story) return;
    const job = idleJob = {};
    function run(deadline) {
      if (idleJob !== job) return;
      idleJob = null;
      if (!allowed('gameSfx') || !unprepared.size || pending?.story) return;
      const name = unprepared.keys().next().value;
      // A continuously animated scene can give every idle callback too
      // little time. Yield a few frames, then make one clip, never a batch.
      if (!deadline?.didTimeout && deadline?.timeRemaining?.() < (name === 'heralds' ? 24 : 9)) {
        fallback();
        return;
      }
      sound(name);
      prepareIdle();
    }
    function fallback() {
      if (!win?.setTimeout) return;
      idleJob = job;
      try { job.timer = win.setTimeout(run, 64); } catch { idleJob = null; }
    }
    if (win?.requestIdleCallback) {
      try { job.id = win.requestIdleCallback(run, { timeout: 160 }); return; }
      catch { /* use the same paced fallback as browsers without idle callbacks */ }
    }
    idleJob = null;
    fallback();
  }
  async function loadHall() {
    if (hall || hallRequest || hallFailed || !win?.fetch || !context?.decodeAudioData ||
        !context.createBiquadFilter || !context.createStereoPanner) return;
    const abort = new AbortController();
    hallRequest = abort;
    try {
      const response = await win.fetch('/games/shadow-chess/audio/hall-r10.mp3', {
        mode: 'same-origin', credentials: 'omit', signal: abort.signal,
      });
      if (!response.ok) throw new Error('Unavailable room sounds');
      const bytes = await response.arrayBuffer();
      if (abort.signal.aborted) return;
      const decoded = await context.decodeAudioData(bytes);
      if (abort.signal.aborted || !allowed('gameSfx')) return;
      if (decoded.numberOfChannels !== 1 || Math.abs(decoded.duration - 28.62) > .1) throw new Error('Unexpected room sounds');
      hall = sliceBank(context, decoded, hallRegions);
      for (const kind of ['metal', 'ward', 'glint', 'strings', 'reprise', 'fracture', 'wing', 'stone']) {
        unprepared.set(kind, () => makeContact(context, hall, kind));
      }
      unprepared.set('breath', () => gallery(context, makeContact(context, hall, 'breath'), .92));
      unprepared.set('silver', () => gallery(context, silver(context, sound('metal'), 0, 1, .83), .92));
      unprepared.set('riposte', () => gallery(context, silver(context, sound('ward'), .292, 1.123, .93), .92));
      unprepared.set('knell', () => gallery(context, silver(context, hall.vault, 0, .937, .68), .92));
      for (const [actor, ring] of signets) {
        unprepared.set(ring.name, () => makeSignet(context, hall, ring));
        unprepared.set(ring.name + 'Voice', () => makePortrait(context, hall[actor.voice], ring.register, actor.pitch * 1.12));
        if (hall[actor.travel]) {
          unprepared.set(ring.name + 'Travel', () => makePortrait(context, hall[actor.travel], ring.register, actor.speed));
        }
      }
      for (const family of ['guard', 'wing', 'stone']) {
        unprepared.set(family + 'Return', () =>
          gallery(context, makeReturn(context, hall, longReturn, family), 1.22));
      }
      unprepared.set('shortReturn', () => gallery(context, makeReturn(context, hall, shortReturn), .92));
      unprepared.set('seat', () => gallery(context, makeSeat(context, hall), 1.19));
      unprepared.set('feather', () => makeFeather(context, hall));
      unprepared.set('standard', () => makeStandard(context, hall));
      unprepared.set('cinders', () => makeCinders(context, hall));
      unprepared.set('heralds', () => makeFlight(context, hall, true));
      unprepared.set('raven', () => makeFlight(context, hall, false));
      if (ending) scheduleEndingEffects(ending);
      startWeather();
      prepareIdle();
    } catch {
      if (!abort.signal.aborted && !disposed) { hallFailed = true; status(); }
    } finally {
      if (hallRequest === abort) hallRequest = null;
    }
  }
  function glide(param, value, seconds) {
    param.cancelScheduledValues(context.currentTime);
    param.setTargetAtTime(value, context.currentTime, seconds);
  }
  // Keep the same loops running through the close-ups. Soften the room's
  // high end at table height and reopen it as the camera leaves the seal.
  // A camera update can change the destination, never the departure time.
  function roomTarget(param, value, closeRatio, seconds) {
    const leave = pending?.wideAt;
    if (leave && context.currentTime < leave) {
      glide(param, value * closeRatio, .33);
      param.setTargetAtTime(value, leave, .54);
    } else glide(param, value, leave ? .36 : seconds);
  }
  function roomView() {
    adjustRain();
    positionHearth(layers.get('gameSfx'), false);
  }
  function adjustRain() {
    for (const layer of rain) {
      // Direct patter on the nearest pane, plus a darker reflection from the
      // far wall. No rapid gain changes during an orbit or a camera cut.
      const edge = Math.abs(windowPan);
      // Turning towards the window brightens the direct patter. At a
      // grazing angle, a quieter reflection carries across the gallery.
      const scalar = layer.reflection ? .022 + .007 * edge : .048 - .006 * edge;
      const width = layer.reflection ? -.29 - .15 * edge : .81;
      const cutoff = layer.reflection ? 1340 - 346 * edge : 2090 + 2950 * windowStrength - 550 * edge;
      roomTarget(layer.level.gain, scalar * (.53 + .81 * windowStrength) * gust, layer.reflection ? .98 : .84, .36);
      roomTarget(layer.pan.pan, width * windowPan, .7, .16);
      roomTarget(layer.tone.frequency, cutoff, .57, .28);
    }
  }
  function setWindowView(pan, strength) {
    if (disposed || !Number.isFinite(pan) || !Number.isFinite(strength)) return;
    windowPan = Math.max(-1, Math.min(1, pan));
    windowStrength = Math.max(0, Math.min(1, strength));
    adjustRain();
  }
  function thunder(distanceSeconds = 3) {
    if (!hall || !allowed('gameSfx') || context.currentTime - lastRoll < 12) return;
    lastRoll = context.currentTime;
    const delay = Number.isFinite(distanceSeconds) ? Math.max(.4, Math.min(9, distanceSeconds)) : 3;
    const pitch = between(.81, 1.05), level = between(.091, .126) * (1.12 - .047 * delay);
    strike('thunder', level, windowPan * .54, pitch, delay, roomVoices);
    strike('thunder', level * .44, -windowPan * .44, pitch * .81, delay + between(.21, .64), roomVoices);
  }
  function nextDetail() {
    if (!allowed('gameSfx') || !rain.length) return;
    const now = context.currentTime;
    gust = between(.79, 1.21);
    adjustRain();
    // Reduced motion suppresses the visual flash. A distant roll can still
    // cross the valley when room audio is enabled independently.
    if (policy.reducedMotion && now >= nextRoll) {
      thunder(between(2.8, 6.4));
      nextRoll = now + between(42, 85);
    } else if (now >= nextCreak) {
      strike('creak', between(.042, .069), between(-.6, .6), between(.71, 1.08), 0, roomVoices);
      nextCreak = now + between(38, 73);
    } else if (Math.random() < .49) {
      strike('drop', between(.026, .067), windowPan + between(-.16, .16), between(.71, 1.24), 0, roomVoices);
    } else if (Math.random() < .55) {
      strike(Math.random() < .5 ? 'ember' : 'split', between(.037, .078) * hearthStrength,
        hearthPan * .63, between(.74, 1.24), 0, roomVoices);
    }
    detailTimer = setTimeout(nextDetail, between(2700, 6900));
  }
  function startWeather() {
    if (!hall || rain.length || !allowed('gameSfx')) return;
    // Two independently drifting readings of the same window. Offset starts
    // and unrelated rates avoid repeating a recognisable pattern of hits.
    for (const reflection of [false, true]) {
      const source = context.createBufferSource(), level = context.createGain();
      const pan = context.createStereoPanner(), tone = context.createBiquadFilter();
      level.gain.value = 0;
      tone.type = 'lowpass'; tone.Q.value = -3;
      source.buffer = hall.rain;
      source.loop = true;
      source.playbackRate.value = reflection ? between(.75, .85) : between(.963, 1.047);
      source.connect(tone); tone.connect(level); level.connect(pan); pan.connect(context.destination);
      rain.push({ source, level, pan, tone, reflection });
      source.start(context.currentTime, reflection ? between(4.4, 8) : between(0, 3.9));
    }
    adjustRain();
    nextCreak = context.currentTime + between(18, 38);
    nextRoll = context.currentTime + between(23, 55);
    detailTimer = setTimeout(nextDetail, between(1700, 4600));
  }
  function stopWeather() {
    const job = idleJob;
    idleJob = null;
    if (job) {
      try {
        if (job.timer !== undefined) win.clearTimeout?.(job.timer);
        else win.cancelIdleCallback?.(job.id);
      } catch { /* stale job guard above */ }
    }
    hallRequest?.abort(); hallRequest = null;
    clearTimeout(detailTimer); detailTimer = null;
    for (const voice of roomVoices) voice.stop();
    for (const { source, level, pan, tone } of rain) {
      try { source.stop(); } catch { /* interrupted before playback */ }
      source.disconnect(); level.disconnect(); pan.disconnect(); tone.disconnect();
    }
    rain.length = 0;
  }
  // A cut may occur halfway through a loud transient. Retire only sources
  // already sounding, on the audio clock. Future contacts, a mute and
  // disposal are always immediate, including during a short release.
  function stopSource(src, level, start, key, smooth, disconnect) {
    const now = context.currentTime;
    if (smooth && allowed(key) && context.state === 'running' && now > start) {
      const tail = { key, stop: done };
      function done() {
        if (!releasing.delete(tail)) return;
        src.onended = null;
        disconnect();
      }
      releasing.add(tail);
      src.onended = done;
      try {
        ramp(level.gain, 0, .014);
        src.stop(now + .016);
      } catch {
        try { src.stop(); } catch { /* natural end */ }
        done();
      }
      return;
    }
    src.onended = null;
    try { src.stop(); } catch { /* natural end */ }
    disconnect();
  }
  function cancelPending(smooth = true) {
    const resetRoom = pending?.wideAt && pending.story;
    const wasStory = pending?.started !== undefined;
    if (pending) {
      clearTimeout(pending.timer);
      if (pending.prep?.length) win.clearTimeout?.(pending.prepTimer);
      if (pending.story) {
        for (const voice of pending.story) voice.stop(smooth);
        // A skip also cancels the hush and crest scheduled on the music.
        if (musicMix?.body) {
          glide(musicMix.body.gain, 0, .22);
          glide(musicMix.volume.gain, 1, .14);
        }
      }
    }
    pending = null;
    if (wasStory) prepareIdle();
    if (resetRoom) roomView();
  }
  function silence() {
    firstLift = null;
    cancelPending(false);
    for (const voice of voicesPlaying) voice.stop();
    for (const voice of resultChimes) voice.stop();
    if (ending) stopEndingEffects(ending);
  }
  function strike(name, gain, pan, pitch = 1, delay = 0, group = voicesPlaying, endPan, offset = 0) {
    const buffer = sound(name);
    if (!buffer || !allowed('gameSfx') || !context?.createBufferSource || context.state === 'closed') return;
    const music = name === 'strings' || name === 'reprise';
    if (music && !allowed('gameMusic')) return;
    // Effects are optional on partial Web Audio implementations. A failed
    // allocation must never interrupt input, a successful move or the score.
    let voice;
    try {
      const src = context.createBufferSource(), level = context.createGain();
      const panner = context.createStereoPanner?.();
      const disconnect = () => {
        src.disconnect(); level.disconnect(); panner?.disconnect();
      };
      const detach = () => {
        group.delete(voice); voicesPlaying.delete(voice); musicVoices.delete(voice);
      };
      let start;
      voice = { stop(smooth = false) {
        detach();
        stopSource(src, level, start, music ? 'gameMusic' : 'gameSfx', smooth, disconnect);
      } };
      // Films schedule contacts well ahead of playback. Keep the first
      // voice alive when scheduling the long return or the raven's arrival.
      const limit = group === ending?.effects ? 14 : group === pending?.story ? 13 : 12;
      if (group.size >= limit) group.values().next().value.stop();
      src.buffer = buffer;
      src.playbackRate.value = pitch;
      level.gain.value = gain;
      const origin = group === pending?.story ? pending.started :
        group === ending?.effects ? ending.batchTime : context.currentTime;
      start = origin + delay;
      if (offset) {
        level.gain.setValueAtTime(0, start);
        level.gain.linearRampToValueAtTime(gain, start + .018);
      }
      // Recede behind the next close-up. Shape only the outgoing sound,
      // leaving music and room level untouched. Never gate a hard contact.
      if (group === pending?.story && pending.fractureAt) {
        const fade = (at, until, amount) => {
          level.gain.setValueAtTime(gain, at);
          level.gain.linearRampToValueAtTime(gain * amount, until);
        };
        if (name === 'breath') {
          const exhale = start + inhaleSeconds / pitch;
          const clear = pitch > 1 ? exhale + .64 : pending.fractureAt;
          fade(clear - .204, clear + .012, .33);
        } else if (name === 'vault' || name === 'knell' || name === 'fracture') {
          const touch = pending.started + RELIC_TOUCH_FRACTION * CAPTURE_MS / 1000;
          fade(start + (name === 'fracture' ? .358 : .197), touch - .031, name === 'fracture' ? .58 : .34);
        }
      }
      src.connect(level);
      if (panner) {
        panner.pan.value = Math.min(.76, Math.max(-.76, pan));
        if (Number.isFinite(endPan) && panner.pan.linearRampToValueAtTime) {
          // Inhalation stays at the beak. Only the expelled fire travels.
          const travel = .62 * buffer.duration, target = Math.min(.76, Math.max(-.76, endPan));
          const here = panner.pan.value + (target - panner.pan.value) * Math.min(1, offset / travel);
          panner.pan.setValueAtTime(here, name === 'breath' ? start + inhaleSeconds / pitch : start);
          if (name.endsWith('Return')) {
            // The dolly holds the survivor near centre before travelling
            // to the playing position. Ease the pan into the same seat.
            for (const [at, progress] of [[.15,.025],[.42,.31],[.68,.79],[.94,1]]) {
              panner.pan.linearRampToValueAtTime(here + progress * (target - here), start + at * buffer.duration);
            }
          } else if (offset < travel) panner.pan.linearRampToValueAtTime(target, start + (travel - offset) / pitch);
        }
        level.connect(panner); panner.connect(context.destination);
      } else level.connect(context.destination);
      group.add(voice);
      if (music) musicVoices.add(voice);
      src.onended = () => { src.onended = null; detach(); disconnect(); };
      src.start(start, offset);
    } catch { voice?.stop(); }
  }
  function lift(pan, pitch, scale = 1) {
    strike('lift', .054 * scale, pan, pitch);
    strike('felt', .044 * scale, pan, pitch * between(.88, 1.07), .009);
  }
  function story(cue, from, durationMs, coreMs, beforeFen) {
    if (!hall || !(cue.capture || cue.castle || cue.promotion)) return;
    const seconds = coreMs / 1000;
    cue.story = new Set();
    cue.started = context.currentTime;
    cue.endAt = cue.started + durationMs / 1000;
    let attackerPan = from, defenderPan = cue.pan;
    const type = cue.castle ? 'R' : cue.promotion || cue.type;
    // The attacker is already decoded. Even on a cold board the first
    // derived voice (the opponent) has 756 ms of lead. Yield between
    // builds without moving the origin of any scheduled sample. Offline
    // contexts must receive the whole graph before rendering begins.
    const defer = win?.setTimeout && !context.startRendering;
    function schedule(name, level, pan, pitch, delay, endPan) {
      const music = name === 'strings' || name === 'reprise';
      if (music && !allowed('gameMusic')) return;
      const play = () => strike(name, level, pan, pitch, delay, cue.story, endPan);
      if (!defer || !unprepared.has(name)) { play(); return; }
      cue.prep ??= [];
      cue.prep.push({ delay, play, music });
    }
    function prepareNext() {
      if (pending !== cue || !allowed('gameSfx')) return;
      const next = cue.prep.shift();
      if ((!next.music || !cue.musicStopped) && context.currentTime < cue.started + next.delay) next.play();
      yieldPrep();
    }
    function yieldPrep() {
      if (!cue.prep?.length) return;
      try { cue.prepTimer = win.setTimeout(prepareNext, 8); }
      catch { prepareNext(); }
    }
    // Events use fractions of the visual timeline. Pan sweeps from the lifted
    // piece into its projected target. Pitch follows material, not travel time.
    function play(name, phase, level, pitch, travel, offset = 0, endTravel) {
      const pan = attackerPan + (defenderPan - attackerPan) * travel;
      const endPan = endTravel === undefined ? undefined : attackerPan + (defenderPan - attackerPan) * endTravel;
      schedule(name, level * cue.scale, pan, pitch, phase * seconds + offset, endPan);
    }
    // Only the return stretches. Preserve every clash, recoil and signet
    // beat on the original clock, including a promotion by capture.
    function playReturn() {
      if (durationMs <= coreMs) return;
      const family = type === 'Q' || type === 'N' ? 'wing' : type === 'B' || type === 'R' ? 'stone' : 'guard';
      const name = cue.capture ? family + 'Return' : 'shortReturn';
      const rate = hall.arch.sampleRate;
      const length = Math.round((cue.capture ? longReturn : shortReturn) * rate) / rate;
      schedule(name, (cue.capture ? .2 : .126) * cue.scale, cue.pan * .16, 1,
        durationMs / 1000 - length, cue.pan);
    }
    if (cue.capture && durationMs >= CAPTURE_MS) {
      cue.fractureAt = cue.started + seconds * STRIKE_FRACTION;
      cue.wideAt = cue.started + seconds * RELIC_TOPPLE_FRACTION;
      roomView();
      const hero = actors[type], { bank, rival } = duelSides(beforeFen, cue);
      attackerPan = bank * .43;
      defenderPan = -attackerPan;
      const ring = signets.get(rival) ?? signets.get(actors.P);
      // Keep twelve scheduled voices. The two arrivals come from opposite
      // squares. The first rush advances, the answer comes back across it.
      play(hero.voice, .037, hero.volume, hero.pitch, .02, 0, .31);
      const mirror = rival === hero && hall[hero.travel];
      play(ring.name + (mirror ? 'Travel' : 'Voice'), defenderArrival, rival.volume * .77,
        mirror ? rival.speed : rival.pitch * 1.12, 1, 0, .58);
      if (type === 'P') play('glint', .206, .238, 1, .13, 0, .76);
      else play(hero.travel, .206, hero.travel === 'bell' ? .063 : .17, hero.speed, .13, 0, .76);
      const contact = type === 'R' || type === 'K' ? 'stone' : type === 'N' || type === 'Q' ? 'wing' : 'metal';
      play(type === 'P' ? 'silver' : contact, CLASH_FRACTION, .26, hero.weight, .76);
      play(rival === actors.P ? 'riposte' : 'ward', COUNTER_FRACTION, .243, rival.weight, 1, -.292 / rival.weight);
      // Anchor ignition to the open beak. A phoenix on defense has a
      // shorter breath. In a mirror match the two fly in opposite pans.
      if (rival === actors.Q) play('breath', .381, .403, 1.44, 1, -inhaleSeconds / 1.44, .22);
      else play(rival.voice, COUNTER_FRACTION, rival.volume * .87, rival.pitch * 1.36, .91, 0, .31);

      // Rise through the counter, then leave a breath to the room before
      // the final blow. The attacker's voice follows the last charge.
      const rate = type === 'K' || type === 'R' ? .44545 : type === 'N' || type === 'Q' ? .56123 : .5;
      const start = seconds * STRIKE_FRACTION - 1.08 / rate - .198;
      play('strings', 0, .148, rate, .35, Math.max(0, start), .72);
      const rush = type === 'K' ? .93 : type === 'B' ? 1 : Math.max(1.16, hero.pitch * 1.5);
      if (type === 'Q') play('breath', .575, .44, 1, .17, -inhaleSeconds, 1);
      else if (type === 'P') play('glint', STRIKE_FRACTION, .274, 1.22, .24, -.71 / 1.22, .96);
      else play(hero.voice, 0, hero.volume, rush, .24, seconds * STRIKE_FRACTION - .98 / rush - .237, .96);

      // Scatter the ceramic away from the ring. Keep its own playback
      // rate fixed so even the last rocking motion stays on the picture clock.
      play(type === 'P' ? 'knell' : 'vault', STRIKE_FRACTION, .354, cue.pitch * .727, .89);
      // Keep the second burst 150–200 ms after contact at every register.
      const crackRate = 1 + .42 * (rival.weight - 1) + between(-.03, .03);
      // The floor camera follows the stamp into the centre, leaving the
      // brittle pieces audible on each side of its narrower trajectory.
      schedule('fracture', .253 * cue.scale, defenderPan * .37, crackRate, STRIKE_FRACTION * seconds, 0);
      schedule(ring.name, .284 * cue.scale, defenderPan * .57, 1, STRIKE_FRACTION * seconds, 0);
      play('reprise', RELIC_TOPPLE_FRACTION, .124, ring.note, .8, 0, .35);
      playReturn();
      if (defer && unprepared.has('seat')) {
        cue.prep ??= [];
        cue.prep.push({ delay: durationMs / 1000, play: () => sound('seat') });
      }
      cue.prep?.sort((a, b) => a.delay - b.delay);
      yieldPrep();
      return;
    }
    switch (type) {
      case 'N':
        play('charger', .073, .272, .91, .14);
        play('phoenix', .271, .146, .84, .49);
        play('felt', .487, .14, .62, .74);
        break;
      case 'B':
        play('arch', .08, .192, 1, .10);
        play('bell', .21, .085, .50, .39);
        play('arch', .397, .10, 1.33, .71);
        break;
      case 'R':
        play('creak', .04, .132, .91, .08);
        play('keep', .128, .242, .82, .23);
        play('set', .499, .151, .58, .70);
        break;
      case 'Q':
        play('phoenix', .045, .244, .79, .09);
        play('ember', .242, .136, .89, .34);
        play('phoenix', .347, .185, 1.27, .65);
        play('split', .55, .164, 1.19, .94);
        break;
      case 'K':
        play('bell', .04, .13, .375, .03);
        play('lion', .139, .285, .94, .32);
        play('lion', .245, .145, .82, .73);
        break;
      default:
        play('mantle', .067, .233, .87, .12);
        play('felt', .31, .146, .68, .44);
        play('phoenix', .385, .095, 1.34, .72);
    }
    if (cue.capture) {
      play('shards', STRIKE_FRACTION, .21, cue.pitch * between(.85, 1.03), 1);
      play('clink', STRIKE_FRACTION, .095, cue.pitch * 1.18, 1, .026);
      play('split', STRIKE_FRACTION, .09, .92, .89, .166);
    }
    playReturn();
    yieldPrep();
  }
  function scoreMood(state, move, storyMs) {
    const mix = musicMix;
    if (!mix?.body || !allowed('gameMusic')) return;
    const capture = !!move?.san.includes('x');
    const pressure = state.check || move?.promotion ? 1 : capture ? .71 : .17;
    const now = context.currentTime;
    // The low strings swell on a capture, with a short crest at check.
    // Return to the same master gradually, without restarting the score.
    const strength = state.result ? .45 : pressure;
    const crest = now + (storyMs / 1000) * STRIKE_FRACTION;
    if (storyMs) {
      const longCapture = capture && storyMs >= CAPTURE_MS;
      const seconds = storyMs / 1000;
      const returnAt = longCapture ? now + seconds * RELIC_REST_FRACTION : crest;
      glide(mix.body.gain, longCapture ? 1.6 : 0, .19);
      glide(mix.volume.gain, longCapture ? .68 : .77, .22);
      if (longCapture) {
        mix.volume.gain.setTargetAtTime(.46, now + seconds * CLASH_FRACTION - .12, .085);
        mix.volume.gain.setTargetAtTime(.72, now + seconds * COUNTER_FRACTION + .056, .22);
        mix.volume.gain.setTargetAtTime(.16, crest - .34, .073);
        mix.body.gain.setTargetAtTime(0, crest - .34, .085);
        // Bring back some low strings, then a pocket of quiet around
        // the first touch. Recover the full arrangement after the object rests.
        mix.volume.gain.setTargetAtTime(.68, crest, .143);
        mix.volume.gain.setTargetAtTime(.325, now + seconds * RELIC_TOUCH_FRACTION - .164, .067);
      }
      mix.body.gain.setTargetAtTime(3.2 * strength, returnAt, .56);
      mix.volume.gain.setTargetAtTime(1 + .145 * strength, returnAt, longCapture ? .31 : .69);
    } else {
      glide(mix.body.gain, 3.2 * strength, .56);
      glide(mix.volume.gain, 1 + .145 * strength, .69);
    }
    mix.body.gain.setTargetAtTime(0, crest + 2.9, 2.5);
    mix.volume.gain.setTargetAtTime(state.result ? .87 : 1, crest + 3.2, 2.2);
  }
  function cadence(result, viewer, wait) {
    if (ending?.effects) return;
    const win = result.outcome === (viewer === 'w' ? 'white' : 'black');
    const notes = win ? [.5, .75, 1] : result.outcome === 'draw' ? [.75, .5] : [.5, .375];
    notes.forEach((pitch, i) => strike('bell', .084 - i * .012, (i - 1) * .16, pitch, wait + i * .24, resultChimes));
  }
  const settled = cue => cue.story && context.currentTime >= cue.endAt - .065;
  function land(square, projectedX) {
    if (!pending || (square && pending.square !== square)) return;
    const cue = pending;
    // On a normal landing let stone reflections decay. An interrupted move
    // cancels its scheduled sound, including any future shatter.
    const completed = settled(cue);
    if (completed) {
      for (const voice of cue.story) voicesPlaying.add(voice);
      cue.story = null;
    }
    cancelPending();
    if (!allowed('gameSfx')) return;
    const pan = Number.isFinite(projectedX) ? projectedX : cue.pan;
    const clink = cue.capture && !completed && (!cue.fractureAt || context.currentTime < cue.fractureAt);
    if (clink) strike('clink', .22 * cue.scale, pan, cue.pitch * 1.04);
    const mass = 1 + (.99 - cue.pitch) * .69;
    strike(cue.variant, .31 * cue.scale * mass, pan, cue.pitch, clink ? .036 : 0);
    strike('base', .041 * cue.scale * mass, pan, cue.pitch * 1.12, (clink ? .036 : 0) + .029 * mass);
    if (completed && cue.capture) strike('seat', .168 * cue.scale * mass, pan, cue.pitch, .013);
    if (cue.castle) strike('set', .24 * cue.scale, pan * .55, pieceRate.R, .112);
    if (cue.result) cadence(cue.result, cue.viewer, .23);
    else if (cue.check || cue.promotion) strike('bell', .073, pan * .32, cue.promotion ? 1 : .75, .165);
  }
  function syncBoard(state, { selectedSquare, session, viewerColor = 'w', animate = false, durationMs = 0, impactPan } = {}) {
    if (disposed) return;
    const last = board;
    board = { session, state, selectedSquare };
    if (firstLift && firstLift.square !== selectedSquare) firstLift = null;
    if (!last || session !== last.session || state.revision < last.state.revision || state.revision > last.state.revision + 1) {
      if (last) stopEnding();
      silence();
      return;
    }
    const panFor = sq => (sq.charCodeAt(0) - 100.5) * (viewerColor === 'b' ? -.17 : .17);
    if (state.revision === last.state.revision) {
      if (!allowed('gameSfx')) return;
      if (pending?.story && (!animate || !battlesEnabled())) land();
      if (state.result && !last.state.result) cadence(state.result, viewerColor, 0);
      else if (selectedSquare && selectedSquare !== last.selectedSquare) {
        const pan = Number.isFinite(impactPan) ? impactPan : panFor(selectedSquare);
        const pitch = 1 + .05 * Math.sin(++sequence);
        if (!clips && request) firstLift = { square: selectedSquare, at: performance.now(), pan, pitch };
        else lift(pan, pitch);
      }
      return;
    }
    const move = state.lastMove;
    // A promoted piece shares both squares with all three alternatives.
    // The confirmed SAN carries the choice even when lastMove omits it.
    const promoted = state.history?.at(-1)?.match(/=([NBRQ])/)?.[1].toLowerCase();
    const legal = move && last.state.legalMoves.find(m => m.from === move.from && m.to === move.to &&
      (!promoted || m.promotion === promoted));
    if (!legal) { cancelPending(); return; }
    const cinematic = animate && battlesEnabled() &&
      durationMs >= Math.min(CASTLE_MS, PROMOTION_MS, CAPTURE_MS) - 100;
    // The engine can reply after the full move clock but just before the
    // final animation frame. Seat the survivor once before the next lift.
    if (pending?.story && !settled(pending)) cancelPending();
    else land();
    const capture = legal.san.includes('x'), castle = legal.san.startsWith('O-');
    const coreMs = Math.min(durationMs, capture ? CAPTURE_MS : castle ? CASTLE_MS : PROMOTION_MS);
    scoreMood(state, legal, cinematic && hall && allowed('gameSfx') ? coreMs : 0);
    if (!allowed('gameSfx')) return;
    const pan = Number.isFinite(impactPan) ? impactPan : panFor(move.to);
    const type = legal.san.startsWith('O-') ? 'K' : pieceRate[legal.san[0]] ? legal.san[0] : 'P';
    const piece = pieceRate[type];
    const rank = Number(move.to[1]);
    const near = viewerColor === 'b' ? rank : 9 - rank;
    const scale = .71 + .037 * near;
    const pitch = piece * (1 + .024 * Math.sin(++sequence * 2.4));
    if (animate && !last.selectedSquare) lift(panFor(move.from), pitch, .89 * scale);
    const variant = (rank + move.to.charCodeAt(0) + state.revision) % 2 ? 'base' : 'set';
    pending = { from: move.from, square: move.to, pan, scale, pitch, variant, viewer: viewerColor, type, capture,
      castle, promotion: legal.promotion?.toUpperCase(), result: state.result, check: state.check };
    if (cinematic) story(pending, panFor(move.from), durationMs, coreMs, last.state.fen);
    if (animate && durationMs > 0) pending.timer = setTimeout(land, durationMs + 50);
    else land();
  }
  function status() {
    if (!disposed) onStatus({ unlocked, failed: ((bankFailed || hallFailed) && policy.gameSfx === true) || [...layers.values()].some(x => x.failed) });
  }
  function pause(layer) {
    layer.epoch++;
    layer.pending = false;
    layer.playing = false;
    layer.media.pause();
    layer.gain.gain.cancelScheduledValues(context.currentTime);
    layer.gain.gain.setValueAtTime(0, context.currentTime);
  }
  function release(layer) {
    clearTimeout(layer.fadeTimer);
    fadingScores.delete(layer.url);
    layer.media.onerror = null;
    pause(layer);
    layer.media.removeAttribute('src'); layer.media.load();
    layer.source.disconnect(); layer.gain.disconnect();
    if (layer.spatial) for (const node of Object.values(layer.spatial)) node.disconnect();
  }
  function ramp(param, level, seconds) {
    const now = context.currentTime;
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
    else {
      const at = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(at, now);
    }
    if (seconds > 0) param.linearRampToValueAtTime(level, now + seconds);
    else param.setValueAtTime(level, now);
  }
  function scoreSpec(spec) {
    if (!alternateScores.has(policy.chessScore)) return spec;
    // Keep one decibel of headroom for the four mastered scores.
    return { ...spec, url: scorePath(policy.chessScore), gain: spec.gain * .89125 };
  }
  function musicInput() {
    if (musicMix) return musicMix.input;
    // A single bus keeps scheduled battle dynamics through a score change.
    // Ending ducking is a separate stage, independent of those automations.
    const input = context.createGain();
    input.gain.value = 1;
    musicMix = { input };
    if (context.createBiquadFilter) {
      const body = context.createBiquadFilter(), volume = context.createGain();
      body.type = 'lowshelf'; body.frequency.value = 258;
      musicMix.body = body; musicMix.volume = volume;
      input.connect(body); body.connect(volume); volume.connect(context.destination);
    } else input.connect(context.destination);
    return input;
  }
  function fadeScore(layer) {
    if (!layer.playing) { release(layer); return; }
    ramp(layer.gain.gain, 0, switchSeconds);
    fadingScores.set(layer.url, layer);
    layer.fadeTimer = setTimeout(() => {
      if (fadingScores.get(layer.url) === layer) release(layer);
    }, switchSeconds * 1000 + 40);
  }
  function scheduleEndingEffects(cue, elapsed = cue.offset + (performance.now() - cue.at) / 1000) {
    if (!cue.effects || ending !== cue || !allowed('gameSfx')) return;
    cue.batchTime = context.currentTime;
    for (const beat of cue.id === 'victory' ? coronation : fallenCrown) {
      const [at, name, gain, pitch, pan, endPan] = beat;
      if (cue.scheduled.has(beat)) continue;
      const buffer = sound(name);
      if (!buffer) continue;
      // Rotation can pause a cloth fold or gust. Resume those sustained
      // sounds in place but never replay an impact that already happened.
      const offset = Math.max(0, elapsed - at) * pitch;
      if (offset && (!Number.isFinite(endPan) || offset >= buffer.duration)) continue;
      cue.scheduled.add(beat);
      strike(name, gain, pan, pitch, Math.max(0, at - elapsed), cue.effects, endPan, offset);
    }
  }
  function stopEndingEffects(cue, smooth = false) {
    if (!cue.effects) return;
    for (const voice of cue.effects) voice.stop(smooth);
    cue.effects = null;
  }
  function finishEndingMusic(cue, smooth = false) {
    if (!cue || ending !== cue || cue.musicDone) return;
    cue.musicDone = true;
    if (cue.source) {
      const { source, level } = cue;
      stopSource(source, level, cue.started, 'gameMusic', smooth, () => {
        source.disconnect(); level?.disconnect();
      });
      cue.source = cue.level = null;
      if (musicMix) ramp(musicMix.input.gain, 1, allowed('gameMusic') ? .55 : 0);
    }
  }
  function finishEnding(cue, smooth = false) {
    if (!cue || ending !== cue) return;
    clearTimeout(cue.timer);
    finishEndingMusic(cue, smooth);
    stopEndingEffects(cue, smooth);
  }
  function stopEnding() {
    finishEnding(ending, true);
    ending = null;
  }
  function startEnding(cue, buffer) {
    if (ending !== cue || cue.musicDone || cue.source || !allowed('gameMusic')) return;
    // Decode can finish during the sequence. Join the current beat and
    // preserve the original nine-second deadline.
    const offset = cue.offset + (performance.now() - cue.at) / 1000;
    const remaining = Math.min(endingSeconds, buffer.duration) - offset;
    if (remaining <= 0 || context.state === 'closed') { finishEndingMusic(cue); return; }
    try {
      const source = cue.source = context.createBufferSource();
      const level = cue.level = context.createGain();
      source.buffer = buffer;
      source.loop = false;
      source.connect(level); level.connect(context.destination);
      const now = context.currentTime;
      cue.started = now;
      const gain = Math.min(1, Math.max(0, tracks.gameMusic.gain));
      level.gain.setValueAtTime(0, now);
      level.gain.linearRampToValueAtTime(gain, now + Math.min(.018, remaining));
      source.onended = () => finishEndingMusic(cue);
      ramp(musicInput().gain, .045, .12);
      source.start(now, offset, remaining);
    } catch { finishEndingMusic(cue); }
  }
  async function warmEnding(id) {
    if (endings.has(id) || !win?.fetch || !context.decodeAudioData || !context.createBufferSource) return;
    const entry = { abort: new AbortController() };
    endings.set(id, entry);
    const { signal } = entry.abort;
    try {
      const response = await win.fetch(scorePath(id), { mode: 'same-origin', credentials: 'omit', signal });
      if (signal.aborted) return;
      if (!response.ok) throw new Error('Unavailable ending');
      const bytes = await response.arrayBuffer();
      if (signal.aborted) return;
      const buffer = await context.decodeAudioData(bytes);
      if (signal.aborted || !allowed('gameMusic')) return;
      if (buffer.numberOfChannels !== 2 || Math.abs(buffer.duration - endingSeconds) > .15) throw new Error('Invalid ending');
      entry.buffer = buffer;
      if (ending?.id === id) startEnding(ending, buffer);
    } catch {
      if (signal.aborted) return;
      entry.failed = true;
      if (ending?.id === id) finishEndingMusic(ending);
    }
  }
  function playEnding(won, offsetSeconds = 0, animated = false) {
    if (ending || typeof won !== 'boolean' ||
        !Number.isFinite(offsetSeconds) || offsetSeconds < 0 || offsetSeconds >= endingSeconds) return;
    const id = won ? 'victory' : 'defeat';
    const entry = allowed('gameMusic') && endings.get(id);
    const effects = animated && allowed('gameSfx');
    const music = entry && !entry.failed;
    if (!effects && !music) return;
    // Retain the finished cue until the controller explicitly resets it.
    // Renders, reconnects and preference updates cannot repeat the result.
    const cue = ending = { id, offset: offsetSeconds, at: performance.now(), musicDone: !music };
    cue.timer = setTimeout(() => finishEnding(cue), (endingSeconds - offsetSeconds) * 1000);
    if (music && entry.buffer) startEnding(cue, entry.buffer);
    if (effects) {
      for (const voice of resultChimes) voice.stop();
      cue.effects = new Set();
      cue.scheduled = new Set();
      scheduleEndingEffects(cue, offsetSeconds);
    }
  }
  function silenceMusic() {
    if (pending?.prep?.length) pending.musicStopped = true;
    for (const voice of musicVoices) voice.stop();
    for (const layer of fadingScores.values()) release(layer);
    finishEndingMusic(ending);
    for (const [id, entry] of endings) {
      if (entry.buffer) continue;
      entry.abort.abort();
      endings.delete(id);
    }
  }
  function positionHearth(layer, initial) {
    const spatial = layer?.spatial;
    if (!spatial) return;
    const now = context.currentTime;
    function adjust(param, value, closeRatio = 1) {
      if (initial) param.setValueAtTime(value, now);
      else roomTarget(param, value, closeRatio, .085);
    }
    // Preserve the far ear and room reflections. The high shelf loses
    // sparkle with distance while the low fire bed carries through the hall.
    adjust(spatial.pan.pan, hearthPan * .50, .76);
    adjust(spatial.level.gain, (.39 + .78 * hearthStrength) * (1 - .075 * Math.abs(hearthPan)), .89);
    adjust(spatial.shelf.gain, (hearthStrength - .78) * 7.0);
    adjust(spatial.cutoff.frequency, Math.min(context.sampleRate * .46, 3600 + 12000 * hearthStrength), .59);
  }
  function setHearthView(pan, strength) {
    if (disposed || !Number.isFinite(pan) || !Number.isFinite(strength)) return;
    const x = Math.max(-1, Math.min(1, pan)), proximity = Math.max(0, Math.min(1, strength));
    if (Math.abs(x - hearthPan) < .012 && Math.abs(proximity - hearthStrength) < .006) return;
    hearthPan = x;
    hearthStrength = proximity;
    positionHearth(layers.get('gameSfx'), false);
  }
  function getLayer(key, spec) {
    const old = layers.get(key);
    if (old?.url === spec.url) return old;
    if (old) {
      fadeScore(old);
      // A quick A → B → A can reuse the still-playing stream without
      // seeking to the beginning or racing its scheduled teardown.
      const returning = fadingScores.get(spec.url);
      if (returning) {
        clearTimeout(returning.fadeTimer);
        fadingScores.delete(spec.url);
        layers.set(key, returning);
        ramp(returning.gain.gain, returning.level, switchSeconds);
        return returning;
      }
    }
    const media = makeAudio();
    media.preload = 'none';
    media.loop = true;
    media.src = spec.url;
    const source = context.createMediaElementSource(media);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, context.currentTime);
    const layer = { media, source, gain, url: spec.url, level: Math.min(1, Math.max(0, spec.gain ?? 0)),
      switching: !!old, epoch: 0, pending: false, playing: false, failed: false };
    source.connect(gain);
    if (key === 'gameMusic') {
      gain.connect(musicInput());
    } else if (key === 'gameSfx' && context.createStereoPanner && context.createBiquadFilter) {
      const pan = context.createStereoPanner(), level = context.createGain();
      const shelf = context.createBiquadFilter(), cutoff = context.createBiquadFilter();
      shelf.type = 'highshelf'; shelf.frequency.value = 1800;
      cutoff.type = 'lowpass'; cutoff.Q.value = -3;
      layer.spatial = { shelf, cutoff, level, pan };
      positionHearth(layer, true);
      gain.connect(shelf); shelf.connect(cutoff); cutoff.connect(level);
      level.connect(pan); pan.connect(context.destination);
    } else gain.connect(context.destination);
    media.onerror = () => {
      if (disposed) return;
      if (fadingScores.get(layer.url) === layer) { release(layer); return; }
      if (layers.get(key) !== layer) return;
      pause(layer); layer.failed = true; status();
    };
    layers.set(key, layer);
    return layer;
  }
  function synchronize() {
    if (disposed || !context) return;
    for (const tail of releasing) if (!allowed(tail.key)) tail.stop();
    if (!allowed('gameMusic')) silenceMusic();
    if (allowed('gameSfx')) {
      void loadBank();
      void loadHall();
      startWeather();
      prepareIdle();
    }
    else {
      request?.abort(); request = null;
      stopWeather();
      silence();
    }
    let audible = false;
    for (const [key, track] of Object.entries(tracks)) {
      if (!allowed(key)) { const layer = layers.get(key); if (layer) pause(layer); continue; }
      audible = true;
      const spec = key === 'gameMusic' ? scoreSpec(track) : track;
      const layer = getLayer(key, spec);
      if (layer.playing || layer.pending || layer.failed) continue;
      const epoch = ++layer.epoch;
      layer.pending = true;
      // Call play synchronously in the gesture stack for iOS. A late settlement
      // must never revive a hidden, muted, rotated or destroyed game.
      let attempt;
      try { attempt = layer.media.play(); } catch (error) { attempt = Promise.reject(error); }
      Promise.resolve(attempt).then(() => {
        if (!allowed(key) || layers.get(key) !== layer) { layer.media.pause(); return; }
        if (epoch !== layer.epoch) return;
        layer.pending = false; layer.playing = true;
        const now = context.currentTime;
        layer.gain.gain.cancelScheduledValues(now);
        layer.gain.gain.setValueAtTime(0, now);
        layer.gain.gain.linearRampToValueAtTime(layer.level, now + (layer.switching ? switchSeconds : Math.max(0, spec.fadeSeconds ?? 0)));
        layer.switching = false;
        status();
      }).catch(() => {
        if (disposed || epoch !== layer.epoch) return;
        layer.pending = false; layer.playing = false;
        // Browser activation may expire while loading the room. Next real
        // gesture retries; audio failure never blocks chess interaction.
        layer.failed = true; status();
      });
    }
    if (tracks.gameMusic && endings.size < 2 && allowed('gameMusic')) {
      void warmEnding('victory');
      void warmEnding('defeat');
    }
    if (audible && context.state === 'suspended' && !contextResume) {
      contextResume = Promise.resolve(context.resume()).catch(() => {}).finally(() => {
        contextResume = null;
        if (!disposed && (!active || pageHidden || doc.hidden || !ready || !Object.keys(tracks).some(allowed))) void context.suspend().catch(() => {});
      });
    } else if (!audible && context.state === 'running') void context.suspend().catch(() => {});
  }
  function gesture(event) {
    if (disposed || !event.isTrusted || (event.type === 'keydown' && (event.repeat || event.ctrlKey || event.metaKey || event.altKey))) return;
    if (!active || pageHidden || doc.hidden || !Object.keys(tracks).some(key => policy[key] === true)) return;
    try { context ||= makeContext(); unlocked = true; }
    catch { onStatus({ unlocked: false, failed: true }); return; }
    bankFailed = false;
    hallFailed = false;
    for (const [id, entry] of endings) if (entry.failed) endings.delete(id);
    for (const layer of layers.values()) layer.failed = false;
    synchronize(); status();
  }
  const visibility = () => synchronize();
  const hide = () => { pageHidden = true; synchronize(); };
  const show = () => { pageHidden = false; synchronize(); };
  root.addEventListener('pointerup', gesture, true);
  root.addEventListener('click', gesture);
  root.addEventListener('keydown', gesture, true);
  doc.addEventListener('visibilitychange', visibility);
  win.addEventListener('pagehide', hide);
  win.addEventListener('pageshow', show);
  return {
    syncBoard,
    land,
    setHearthView,
    setWindowView,
    thunder,
    playEnding,
    stopEnding,
    setComfort(value) {
      policy = { ...value };
      synchronize();
      if (pending?.story && !battlesEnabled()) land();
    },
    setReady(value) { ready = !!value; synchronize(); },
    setActive(value) { active = !!value; synchronize(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const tail of releasing) tail.stop();
      request?.abort(); request = null;
      stopWeather(); unprepared.clear(); hall = null;
      stopEnding(); silenceMusic(); endings.clear();
      silence(); board = null; clips = null;
      root.removeEventListener('pointerup', gesture, true);
      root.removeEventListener('click', gesture);
      root.removeEventListener('keydown', gesture, true);
      doc.removeEventListener('visibilitychange', visibility);
      win.removeEventListener('pagehide', hide);
      win.removeEventListener('pageshow', show);
      for (const layer of layers.values()) release(layer);
      if (musicMix) for (const node of Object.values(musicMix)) node.disconnect();
      musicMix = null;
      layers.clear();
      if (context) void context.close().catch(() => {});
    },
  };
}
