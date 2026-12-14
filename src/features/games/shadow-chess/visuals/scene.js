// Shadow Chess · candlelit castle and playable board.
// Presentation only: no chess legality, no network, no storage.
// Coordinates, colours and piece types arrive as domain data (FEN + squares).
//
// Canvas side-channel (so ui.js and scene.js stay decoupled from the coordinator):
//   scene -> ui : CustomEvent "shadowchess:scene"  detail {state:"loading"|"ready"|"error", message, tier}
//   scene -> ui : CustomEvent "shadowchess:viewchange" detail {view:"seat"|"top", auto:boolean}  (the camera actually in use)
//   ui -> scene : CustomEvent "shadowchess:view"   detail {view:"seat"|"top"|"reset"}
//   ui -> scene : CustomEvent "shadowchess:retry"
//   ui -> scene : canvas.dataset.scLocked === "1"  -> taps are not reported
//   ui -> scene : canvas.dataset.scPaused === "1"  -> nothing is drawn (the rotation gate covers the canvas). The
//                 opening shot waits for the first unpaused frame, so a phone opened upright still gets it.
import { makeRails, makeFootprints, markInlay, Glaze, CabinetFinish } from './board-finish.js';
import { installStormCourt } from './storm-court.js';
import { createCinematicLens } from './cinematic-lens.js';
import { createChronicle } from './chronicle.js';
import { createEpilogue } from './epilogue.js';
import { createTales } from './tales.js';
import { travelMs, moveStory, storyPhase, CAPTURE_MS, STRIKE_FRACTION } from '../movement.mjs';
import * as B from './babylon-runtime.js';
import { createFlameRuntime } from './flame-runtime.js';

// Two exports from the same Tripo/Blender room. The selected profile is loaded on demand.
const DEFAULT_GLB_URL = new URL("./castle-vigil-v13.glb", import.meta.url).href;
const PHONE_GLB_URL = new URL("./castle-vigil-v13-phone.glb", import.meta.url).href;
// Filmed-fire sheet for the two rear hearth cards: "Fire looped 1" by Frank Vincentz, looping adaptation by Jahobr,
// CC BY-SA 3.0, adapted. The attribution notice must stay reachable by players (the Game sheet's Credits link).
// If the file is missing or fails to load, the rear cards keep the shader fire and nothing else changes.
// callbacks.realFire === false turns the sheet off. callbacks.realFireUrl replaces the address.
// Ship one WebP. The runtime retains the shader fallback if a texture fails to load or decode.
const REAL_FIRE_R6 = { cols: 9, rows: 6, frames: 54, fps: 12.5, cellAspect: 176 / 184 };
const REAL_FIRE_SOURCES = [
  Object.assign({ url: new URL("./flame-r6b-real-fire-sheet.webp", import.meta.url).href }, REAL_FIRE_R6),
];
const HEARTH_FOOT_DROP = 0.06; // metres from the old flame cards' position down to the fire's foot (round 4 and 5 captures)
const isRoomMesh = (m) => /^(Room_|Prop_|FX_)/.test(m.name); // room shell, hearth and fire share the room's lights
// Every light is one uniform block in both shader stages, on top of Babylon's own blocks (scene, mesh, material,
// plus headroom for blocks added by features such as instancing or shadows). WebGL2 only guarantees 12 per stage,
// and the RTX 4060 / ANGLE D3D11 desktop that failed in revision 2 exposes exactly that minimum.
const NON_LIGHT_UNIFORM_BLOCKS = 5;
const LIGHT_PRIORITY = ["hemi", "key", "wash", "hearth", "moon", "candleL", "candleR", "sconce1", "sconce3", "sconce2", "sconce4"];
// Which lights can reach which meshes. Each group's count must fit the device's light budget.
const ROOM_ONLY = ["sconce1", "sconce2", "sconce3", "sconce4"];   // wall pools
const NOT_ON_ROOM = ["key", "candleL", "candleR"];                // board pool and table candles
const PIECE_RE = /^Piece_([wb])_([KQRBNP])_([a-h][1-8])$/;
const S = 0.06; // fallback square size (m); real value is derived from the loaded pieces

// ---- tuning block (all visual numbers live here so screenshot revisions are one-line edits) ----
const LIGHT_SCALE = 1.0; // global multiplier on every direct light
const LOOK = { exposure: 1.33, contrast: 1.19, clear: [0.012, 0.014, 0.026] };
const LIGHTS = {
  // rev 2 (from browser captures): less flat fill, stronger key, so piece shadows and the light pool read.
  // rev 6 (from the qa-final captures): more light on the far ranks and the seat face; see READABILITY-REVISION-REVIEW.md
  hemi: { intensity: 0.33, sky: [0.40, 0.65, 1.0], ground: [0.42, 0.20, 0.09] },
  key: { intensity: 6.75, color: [1.0, 0.74, 0.45], angle: 0.75, inner: 0.29 }, // shadow caster, pool on the board
  wash: { intensity: 0.56, color: [1.0, 0.58, 0.32] }, // unshadowed chandelier spill for the room
  hearth: { intensity: 6.65, color: [1.0, 0.34, 0.095] },
  moon: { intensity: 31.0, color: [0.21, 0.53, 1.0], angle: 1.45, inner: 0.76 },
  // rev 9: was 0.17. The two table candles stand between the board and the high seat, so they are the lights that
  // reach the seat's carved face and the far ranks without adding a light to the budget.
  candle: { intensity: 0.46, color: [1.0, 0.51, 0.16] },
  sconce: { intensity: 0.58, color: [1.0, 0.52, 0.2] },
};
const TIERS = {
  // `lights` is what a tier wants; applyTier() trims it to the device's uniform-block budget before anything compiles.
  low: { dpr: 1.0, lights: ["hemi", "key", "wash", "hearth"], maxLights: 4, shadow: 1024, pcf: "LOW", glow: false, idleMs: 66 },
  medium: { dpr: 1.5, lights: ["hemi", "key", "wash", "hearth", "moon", "candleL", "candleR"], maxLights: 7, shadow: 1024, pcf: "MEDIUM", glow: false, idleMs: 34 }, // r8: 40 -> 34, so idle is every second frame at 60 Hz (see the render loop)
  high: { dpr: 2.0, lights: ["hemi", "key", "wash", "hearth", "moon", "candleL", "candleR", "sconce1", "sconce2", "sconce3", "sconce4"], maxLights: 11, shadow: 2048, pcf: "HIGH", glow: true, idleMs: 33 },
};
const MARK = {
  gold: [1.0, 0.74, 0.22], amber: [1.0, 0.6, 0.18], crimson: [0.95, 0.08, 0.1],
  // Audit r6 (after-move.png, 844 x 390): the last-move squares were barely distinguishable on the phone. 0.26 -> 0.38.
  selAlpha: 0.6, dotAlpha: 0.9, ringAlpha: 0.95, checkAlpha: 0.6,
};
const LIFT = 0.006, TAP_SLOP = 8, TAP_MS = 700;
// Travel timing is shared with audio and the solo controller. Heights are in metres.
const MOVE = { lift: 0.010, knightArc: 0.046, captureMinMs: 150, captureMaxMs: 240, captureAloneMs: 200 };
//   Camera: a critically damped spring (no overshoot, no sudden change of speed). `follow` and `touch` are its
//   natural frequencies in rad/s: ordinary changes of view, and while a finger or the mouse is down.
const CAM = { follow: 15, touch: 24, rest: 0.0008 };
//   Opening shot: one timed path with zero speed at both ends, landing exactly on the seat.
const INTRO_MS = { landscape: 2600, portraitHold: 700, portraitMove: 2600 };
// Framing (rev 2). Portrait: a steeper, longer-lens seat so the far rank keeps ~85% of the near rank's width,
// and the playing area is fitted edge to edge. Landscape: the exported desktop camera, moved in.
const FRAME = {
  portraitFov: 0.7, landscapeFov: 0.86,
  portraitPitch: 0.5,      // radians from vertical
  portraitDrop: 0.13,      // rev 6: was 0.09; shows more of the carved seat above the board without changing board size      // metres the aim point moves toward the far side, which lowers the board on screen
  desktopCloser: 0.84,     // fraction of the exported desktop camera distance
  fitSquares: 4.12,        // half-width of the fitted area in squares (4 = playing area, 4.92 = frame)
  fitX: 0.964, fitTop: 0.8, fitBottom: -0.82, // NDC limits; the top leaves room for the status pill
};
// rev 9 zoom. `zoom` multiplies the fitted camera distance: 1 is the default view, which is unchanged.
const ZOOM = {
  max: 1.7,
  minPortrait: 0.5, minLandscape: 0.2, // closest: about a quarter of a metre from a piece on desktop
  wheel: 0.0032,                       // per pixel of scroll: one mouse notch is about 1.38x, a trackpad nudge about 1%
  wheelCap: 300,                       // pixels honoured from a single event
  aimLift: 0.035,                      // metres above the board that zooming aims at (mid-height of a piece)
};
// rev 9 portrait opening shot: hearth, seat edge and board in one frame, held briefly, then the descent to the seat.
const INTRO = { back: 1.9, up: 0.96, toHearth: 0.38, aimUp: 0.21 };
// Landscape revision: phones play on their side. A short, wide canvas gets its own seat: centred, steeper than the
// desktop camera and fitted to the board, so squares are large enough to tap. The desktop composition is untouched:
// `compact` is 0 for any canvas at least `tallPx` CSS pixels high, and 1 at or below `shortPx`.
// Unseen values, to be tuned from the 844x390, 932x430 and 667x375 captures.
// Round 2 (from the 844x390 WebKit capture): round 1 filled the frame with the board and showed almost no castle.
// The seat is now lower and aimed past the board's centre, and the fit keeps the far pieces below the top fifth of
// the frame, so the table candles, the carved seat and the room beyond stand above the far rank. The board becomes
// wider and a little shallower on screen. Round 1 values, for rollback: pitch 0.66, drop 0.045, fov 0.74, and no
// fitTop / fitBottom (the FRAME limits applied). Still arithmetic until the next capture.
const LAND = { shortPx: 440, tallPx: 540, pitch: 0.8, drop: 0.13, fov: 0.84, fitTop: 0.56, fitBottom: -0.76, minZoom: 0.42 };
// Keep a three-quarter profile from either seat, with slightly more turn on the near flank.
const KNIGHT_TURN = 0.78;
const OBS_PHONE_RIM = { enabled: true, intensity: 0.7, roughness: 0.45, color: [0.56, 0.68, 0.95] };
const HEARTH_SEAT = { enabled: true, yaw: 0.09, pitch: 0.86, fov: 0.96, fitTop: 0.69, minScale: 0.89 };

const V = (x, y, z) => new B.Vector3(x, y, z);
const C3 = (a) => new B.Color3(a[0], a[1], a[2]);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

function parseFen(fen) {
  const map = new Map();
  if (typeof fen !== "string") return map;
  const rows = fen.split(" ")[0].split("/");
  for (let i = 0; i < rows.length && i < 8; i++) {
    let f = 0;
    for (const ch of rows[i]) {
      if (ch >= "1" && ch <= "8") { f += Number(ch); continue; }
      const up = ch.toUpperCase();
      if ("KQRBNP".includes(up) && f < 8) map.set("abcdefgh"[f] + (8 - i), { c: ch === up ? "w" : "b", t: up });
      f++;
    }
  }
  return map;
}
function normTargets(list) {
  const out = new Map();
  for (const e of list || []) {
    const sq = typeof e === "string" ? (e.length >= 4 ? e.slice(2, 4) : e) : e && e.to;
    if (typeof sq === "string" && /^[a-h][1-8]$/.test(sq)) out.set(sq, out.get(sq) || !!(e && e.capture));
  }
  return out;
}
function normMove(m) {
  if (!m) return null;
  if (typeof m === "string" && m.length >= 4) return { from: m.slice(0, 2), to: m.slice(2, 4) };
  return m.from && m.to ? { from: m.from, to: m.to } : null;
}

export async function createChessScene(canvas, callbacks = {}) {
  const host = canvas.closest(".sc");
  const { onSquare, onReady, onError, onIntroComplete } = callbacks;
  // Coarse-pointer and small-screen devices get the phone profile (fewer triangles, smaller textures, same art).
  // A host that supplies its own URLs receives the profile name: callbacks.glbUrl({ profile: "phone" | "desktop" }).
  const assetProfile = (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) ||
    Math.min(window.innerWidth, window.innerHeight) < 700 ? "phone" : "desktop";
  const PROFILE_URL = assetProfile === "phone" ? PHONE_GLB_URL : DEFAULT_GLB_URL;
  const GLB_URL = typeof callbacks.glbUrl === "function" ? callbacks.glbUrl({ profile: assetProfile }) || PROFILE_URL : callbacks.glbUrl || PROFILE_URL;
  let tierName = (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) ||
    Math.min(window.innerWidth, window.innerHeight) < 700 ? "medium" : "high";
  const emit = (state, message) => {
    try { canvas.dispatchEvent(new CustomEvent("shadowchess:scene", { detail: { state, message: message || "", tier: tierName } })); } catch (_) { /* ignore */ }
  };
  const fail = (err, where) => {
    const message = (where ? where + ": " : "") + (err && err.message ? err.message : String(err));
    emit("error", message);
    if (onError) onError(err instanceof Error ? err : new Error(message));
  };

  let engine;
  try {
    engine = new B.Engine(canvas, true, { stencil: false, preserveDrawingBuffer: false, powerPreference: "high-performance", adaptToDeviceRatio: false }, false);
  } catch (err) {
    fail(err, "WebGL unavailable");
    return { update() {}, resize() {}, dispose() {}, getInfo: () => ({ ready: false, tier: null }) };
  }

  // Light budget from the real device limits, read before any material is compiled.
  let lightBudget = 4, uniformBlockCap = null;
  try {
    const gl = engine._gl || canvas.getContext("webgl2");
    if (gl && typeof gl.MAX_VERTEX_UNIFORM_BUFFERS === "number") {
      const v = gl.getParameter(gl.MAX_VERTEX_UNIFORM_BUFFERS), f = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_BUFFERS);
      if (v > 0 && f > 0) { uniformBlockCap = Math.min(v, f); lightBudget = clamp(uniformBlockCap - NON_LIGHT_UNIFORM_BLOCKS, 2, 8); }
    }
  } catch (_) { /* keep the conservative default of 4 */ }
  let activeLights = [], activeMax = 4;

  const scene = new B.Scene(engine);
  scene.useRightHandedSystem = true; // glTF space is used as-is: +X files a->h, -Z ranks 1->8, +Y up
  scene.clearColor = new B.Color4(LOOK.clear[0], LOOK.clear[1], LOOK.clear[2], 1);
  scene.skipPointerMovePicking = true;
  try { scene.detachControl(); } catch (_) { /* input is handled below */ }
  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = LOOK.exposure;
  ip.contrast = LOOK.contrast;
  ip.vignetteEnabled = true;
  ip.vignetteWeight = 1.92;
  ip.vignetteStretch = .46;
  ip.vignetteFOV = .62;
  ip.vignetteColor = new B.Color4(.003,.004,.012,1);

  const camTarget = V(0, 0.8, 0);
  const camera = new B.ArcRotateCamera("SC_RuntimeCam", Math.PI / 2, 0.7, 1.4, camTarget, scene);
  camera.minZ = 0.08; camera.maxZ = 30;
  camera.lowerRadiusLimit = 0.18; camera.upperRadiusLimit = 9;
  camera.lowerBetaLimit = 0.02; camera.upperBetaLimit = 1.45;
  scene.activeCamera = camera;

  // ------------------------------------------------------------------ state
  let disposed = false, ready = false, imported = false, dirty = true;
  let pending = null; // latest update() args
  let opts = { selectedSquare: null, legal: new Map(), lastMove: null, flip: false, reducedMotion: false, highContrast: false };
  let occupancy = new Map(), snap = null, firstSync = true;
  const pieces = []; // {node, color, type, square, tween, baseQuat, baseScale, meshes}
  const meshToPiece = new Map();
  let cloneCount = 0;
  const board = { a1: V(-3.5 * S, 0.7915, 3.5 * S), fileV: V(S, 0, 0), rankV: V(0, 0, -S), center: V(0, 0.7915, 0), y: 0.7915 };
  const L = {}; // runtime lights by key
  let shadowGen = null, glow = null;
  const mats = { sqLight: null, sqDark: null, sqLightBase: null, sqDarkBase: null };
  const marks = {};
  let flames = null, flameNote = "";   // the flame module, and why it is absent or on its fallback
  const oldFlameMeshes = [];           // the GLB's static flame cards: hidden while the module is running
  let introUntil = 0, introHold = 0, introDone = false, introPending = false, wasPaused = false;
  let introActive = false, introSignalled = false;
  // Tells the host, once, that the opening shot is over (or that there was none). Timing only.
  function finishIntro() {
    introActive = false;
    if (introSignalled) return;
    introSignalled = true;
    if (typeof onIntroComplete === "function") { try { onIntroComplete(); } catch (err) { console.warn("[shadow-chess] onIntroComplete threw", err); } }
  }
  let frameT = 1; // 0 = portrait framing, 1 = landscape framing; set by computeGoal()
  let compactT = 0; // 1 = short landscape canvas (a phone on its side), 0 = desktop-sized; set by computeGoal()
  let fitTopOverride = null, seatFraming = "approved"; // r6c candidate bookkeeping; see computeGoal()
  let view = "seat", userView = false;
  const presets = {
    phone: { pos: V(0, 1.72, 0.72), target: V(0, 0.8, 0) },
    desktop: { pos: V(0.6, 1.36, 1.05), target: V(-0.03, 0.84, -0.12) },
  };
  const goal = { alpha: Math.PI / 2, beta: 0.7, radius: 1.4, target: V(0, 0.8, 0) };
  const cur = { alpha: Math.PI / 2, beta: 0.7, radius: 1.4, target: V(0, 0.8, 0) };
  const user = { dAlpha: 0, dBeta: 0, zoom: 1, pan: V(0, 0, 0) }; // pan: where a close zoom is aimed, relative to the default target
  let camSnap = true;

  // ------------------------------------------------------------------ board maths
  const tmp = V(0, 0, 0);
  function idx(sq) {
    let f = sq.charCodeAt(0) - 97, r = sq.charCodeAt(1) - 49;
    if (opts.flip) { f = 7 - f; r = 7 - r; }
    return [f, r];
  }
  function center(sq, out) {
    const [f, r] = idx(sq);
    out.copyFrom(board.a1);
    out.addInPlace(tmp.copyFrom(board.fileV).scaleInPlace(f));
    out.addInPlace(tmp.copyFrom(board.rankV).scaleInPlace(r));
    return out;
  }
  // Project the sound source through the active camera, including zoom, orbit and Black's seat.
  function impactPan(square) {
    if (!square || !ready || host?.dataset.view === 'flat') return undefined;
    const position = center(square, V(0, 0, 0));
    B.Vector3.TransformCoordinatesToRef(position, scene.getTransformMatrix(), position);
    return clamp(position.x, -1, 1);
  }
  function squareAt(point) {
    const d = point.subtract(board.a1);
    let f = Math.round(B.Vector3.Dot(d, board.fileV) / board.fileV.lengthSquared());
    let r = Math.round(B.Vector3.Dot(d, board.rankV) / board.rankV.lengthSquared());
    if (f < 0 || f > 7 || r < 0 || r > 7) return null;
    if (opts.flip) { f = 7 - f; r = 7 - r; }
    return "abcdefgh"[f] + (r + 1);
  }

  // ------------------------------------------------------------------ loading
  async function loadGlb() {
    if (typeof B.ImportMeshAsync === "function") return B.ImportMeshAsync(GLB_URL, scene, { pluginExtension: ".glb" });
    const cut = GLB_URL.lastIndexOf("/") + 1;
    return B.SceneLoader.ImportMeshAsync("", GLB_URL.slice(0, cut), GLB_URL.slice(cut), scene, undefined, ".glb");
  }
  function node(name) { return scene.getNodeByName(name); }
  function absPos(name, fallback) {
    const n = node(name);
    if (!n) return fallback.clone();
    if (n.computeWorldMatrix) n.computeWorldMatrix(true);
    if (n.getAbsolutePosition) return n.getAbsolutePosition().clone();
    return n.globalPosition ? n.globalPosition.clone() : fallback.clone();
  }
  function geoMeshes(n) {
    const out = [];
    if (n.getTotalVertices && n.getTotalVertices() > 0) out.push(n);
    if (n.getChildMeshes) for (const m of n.getChildMeshes(false)) if (m.getTotalVertices() > 0) out.push(m);
    return out;
  }
  function registerPiece(n, color, type, square) {
    if (!n.rotationQuaternion) n.rotationQuaternion = B.Quaternion.FromEulerAngles(n.rotation.x, n.rotation.y, n.rotation.z);
    // r7: the authored pose is remembered on the node the first time it is seen, so registering the same node
    // again (a scene retry) can never take an already-turned knight as its starting pose.
    if (!n.__scBaseQuat) n.__scBaseQuat = n.rotationQuaternion.clone();
    const p = { node: n, color, type, square, tween: null, baseQuat: n.__scBaseQuat.clone(), baseScale: n.scaling.clone(), meshes: geoMeshes(n) };
    for (const m of p.meshes) {
      meshToPiece.set(m.uniqueId, p);
      m.isPickable = true;
      m.alwaysSelectAsActiveMesh = false;
      (m.sourceMesh || m).receiveShadows = true;
      if (shadowGen) shadowGen.addShadowCaster(m, false);
    }
    pieces.push(p);
    if (type === "N") orient(p);      // r7: knights stand turned from the first frame, not only after a flip
    return p;
  }

  let rails, footprints, court, tales, lens, film, filmTime=null;
  let epilogue, ending=null;
  function setupMaterials() {
    const gold = { SC_Brass: [0.86, 0.6, 0.2], SC_BoardInlay: [0.9, 0.66, 0.22], SC_PieceObsidianTrim: [0.95, 0.7, 0.24], SC_PieceIvoryTrim: [0.82, 0.6, 0.27] };
    for (const m of scene.materials) {
      if (!(B.PBRMaterial && m instanceof B.PBRMaterial)) continue;
      // No environment map is shipped (no external assets), so metals would render black: keep them near-dielectric.
      m.metallic = Math.min(m.metallic == null ? 0 : m.metallic, 0.1);
      if (m.roughness == null) m.roughness = 0.7;
      if (/^SC3_Piece(Ivory|Obsidian)$/.test(m.name) && !m.pluginManager?.getPlugin('SC_Glaze')) {
        new Glaze(m);
        if (m.name.endsWith('Ivory')) m.roughness = .53;
      }
      if (/^SC_Square(Light|Dark)$/.test(m.name)) {
        new CabinetFinish(m,true);
        m.roughness=.51;
      }
      if (m.name === 'SC3_Furnishings') {
        const table=node('Table_wood_table');
        if(table?.material===m) {
          const wood=m.clone('SC_TableLacquer');
          wood.roughness=.69;
          table.material=wood;
          new CabinetFinish(wood,false);
        }
      }
      if (gold[m.name]) m.albedoColor = C3(gold[m.name]);
      if (m.name === "SC_PieceObsidian") { m.albedoColor = new B.Color3(0.05, 0.05, 0.085); m.roughness = 0.24; }
      if (m.name === "SC_PieceIvory") m.albedoColor = new B.Color3(0.84, 0.77, 0.62);
      // Textured obsidian (v2 vertex-coloured, v3 atlas): remembered so standard and high contrast can lift it.
      if (m.name === "SC3_PieceObsidian" || m.name === "SC2_PieceObsidian") {
        mats.obs = m; mats.obsBase = m.albedoColor ? m.albedoColor.clone() : new B.Color3(1, 1, 1);
        // With a generated roughness texture (v4 on) this value multiplies the texture; without one it is absolute.
        m.roughness = m.metallicTexture ? 0.51 : 0.28;
      }
    }
    mats.sqLight = scene.getMaterialByName("SC_SquareLight");
    mats.sqDark = scene.getMaterialByName("SC_SquareDark");
    if (mats.sqLight && mats.sqLight.albedoColor) mats.sqLightBase = mats.sqLight.albedoColor.clone();
    if (mats.sqDark && mats.sqDark.albedoColor) mats.sqDarkBase = mats.sqDark.albedoColor.clone();
  }

  function setupLights() {
    const roomMeshes = scene.meshes.filter(isRoomMesh);
    const mk = (key, light, base) => { light.intensity = base * LIGHT_SCALE; light.metadata = { base: base * LIGHT_SCALE }; L[key] = light; return light; };

    const hemi = mk("hemi", new B.HemisphericLight("SC_L_Hemi", V(0.1, 1, 0.45), scene), LIGHTS.hemi.intensity);
    hemi.diffuse = C3(LIGHTS.hemi.sky); hemi.groundColor = C3(LIGHTS.hemi.ground); hemi.specular = new B.Color3(0.12, 0.1, 0.08);

    // Light from the right bank of the chandelier, with a diagonal shadow across the ranks.
    const keyPos = absPos("LightAnchor_Key_Chandelier", V(0, 2.43, 0)).add(V(0.80, -0.48, 0.23));
    // Slightly off vertical: a perfectly vertical spot degenerates the shadow view matrix.
    const key = mk("key", new B.SpotLight("SC_L_Key", keyPos, board.center.subtract(keyPos).normalize(), LIGHTS.key.angle, 1.5, scene), LIGHTS.key.intensity);
    key.innerAngle = LIGHTS.key.inner; key.diffuse = C3(LIGHTS.key.color); key.specular = C3(LIGHTS.key.color);
    key.falloffType = B.Light.FALLOFF_GLTF;
    key.shadowMinZ = Math.max(0.3, keyPos.y - board.y - 0.45); key.shadowMaxZ = keyPos.y - board.y + 0.25;

    const wash = mk("wash", new B.PointLight("SC_L_Wash", keyPos.add(V(-0.8, 0.50, -0.23)), scene), LIGHTS.wash.intensity);
    wash.diffuse = C3(LIGHTS.wash.color); wash.specular = new B.Color3(0, 0, 0);

    const hearth = mk("hearth", new B.PointLight("SC_L_Hearth", absPos("LightAnchor_Fire_Hearth", V(-1.6, 0.5, -2.45)), scene), LIGHTS.hearth.intensity);
    hearth.diffuse = C3(LIGHTS.hearth.color); hearth.specular = C3(LIGHTS.hearth.color).scale(0.6);

    const moonPos = V(-2.89, 1.91, -2.03);
    const moon = mk("moon", new B.SpotLight("SC_L_Moon", moonPos, board.center.subtract(moonPos).normalize(), LIGHTS.moon.angle, 1.2, scene), LIGHTS.moon.intensity);
    moon.innerAngle = LIGHTS.moon.inner; moon.diffuse = C3(LIGHTS.moon.color); moon.specular = C3(LIGHTS.moon.color);
    moon.falloffType = B.Light.FALLOFF_GLTF;

    const cands = [["candleL", "LightAnchor_Candle_TableLeft", V(-0.42, 1.06, -0.42)], ["candleR", "LightAnchor_Candle_TableRight", V(0.43, 1.222, -0.41)]];
    for (const [k, name, fb] of cands) {
      const c = mk(k, new B.PointLight("SC_L_" + k, absPos(name, fb), scene), LIGHTS.candle.intensity);
      c.diffuse = C3(LIGHTS.candle.color); c.specular = C3(LIGHTS.candle.color); c.range = 3;
    }
    const sfb = [V(-2.92, 2.1, -2.2), V(-2.92, 2.1, 2.2), V(2.92, 2.1, -2.2), V(2.92, 2.1, 2.2)];
    for (let i = 0; i < 4; i++) {
      const s = mk("sconce" + (i + 1), new B.PointLight("SC_L_Sconce" + (i + 1), absPos("LightAnchor_Sconce_" + (i + 1), sfb[i]), scene), LIGHTS.sconce.intensity);
      s.diffuse = C3(LIGHTS.sconce.color); s.specular = new B.Color3(0, 0, 0); s.range = 4;
      if (roomMeshes.length) s.includedOnlyMeshes = roomMeshes; // wall pools only; never touches board or pieces
    }
    // The board pool and the table candles do not light the room shell. This keeps the room's light count
    // (ambient, wash, hearth, moon, sconces) separate from the table's (ambient, key, wash, hearth, moon, candles).
    if (roomMeshes.length) for (const k of NOT_ON_ROOM) L[k].excludedMeshes = roomMeshes;

    // One shadow map, one light: the phone budget from DESIGN.md.
    try {
      shadowGen = new B.ShadowGenerator(TIERS[tierName].shadow, key);
      shadowGen.usePercentageCloserFiltering = true;
      shadowGen.bias = 0.0008; shadowGen.normalBias = 0.0017;
      shadowGen.setDarkness(0.06);
      for (const name of ["Board", "Table_wood_table"]) {
        const n = node(name);
        if (n) for (const m of geoMeshes(n)) m.receiveShadows = true;
      }
    } catch (err) { shadowGen = null; console.warn("[shadow-chess] shadows disabled:", err); }
  }

  function setupMarkers() {
    const mat = (name, rgb, alpha) => {
      const m = new B.StandardMaterial(name, scene);
      m.disableLighting = true; m.emissiveColor = C3(rgb); m.alpha = alpha; m.backFaceCulling = false;
      return m;
    };
    const sq = board.fileV.length();
    const fin = (mesh, m) => { mesh.material = m; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.setEnabled(false); return mesh; };
    marks.selMat = mat("SC_M_Sel", MARK.gold, MARK.selAlpha);
    marks.lastMat = mat("SC_M_Last", [0,0,0], 1);
    marks.lastMat.emissiveTexture = marks.lastMat.opacityTexture = markInlay(scene);
    marks.checkMat = mat("SC_M_Check", MARK.crimson, MARK.checkAlpha);
    marks.dotMat = mat("SC_M_Dot", MARK.gold, MARK.dotAlpha);
    marks.ringMat = mat("SC_M_Ring", MARK.gold, MARK.ringAlpha);
    marks.sel = fin(B.MeshBuilder.CreateGround("SC_MarkSel", { width: sq * 0.96, height: sq * 0.96 }, scene), marks.selMat);
    marks.lastA = fin(B.MeshBuilder.CreateGround("SC_MarkLastA", { width: sq * 0.98, height: sq * 0.98 }, scene), marks.lastMat);
    marks.lastB = fin(B.MeshBuilder.CreateGround("SC_MarkLastB", { width: sq * 0.98, height: sq * 0.98 }, scene), marks.lastMat);
    marks.check = fin(B.MeshBuilder.CreateCylinder("SC_MarkCheck", { diameter: sq * 0.95, height: 0.0005, tessellation: 28 }, scene), marks.checkMat);
    marks.dots = fin(B.MeshBuilder.CreateCylinder("SC_MarkDots", { diameter: sq * 0.3, height: 0.0006, tessellation: 20 }, scene), marks.dotMat);
    const ring = B.MeshBuilder.CreateTorus("SC_MarkRings", { diameter: sq * 0.86, thickness: sq * 0.075, tessellation: 28 }, scene);
    ring.scaling.y = 0.12; ring.bakeCurrentTransformIntoVertices();
    marks.rings = fin(ring, marks.ringMat);
    // Selection frame: a bright square outline on the square's edge, where the piece's base cannot cover it.
    const frame = B.MeshBuilder.CreateTorus("SC_MarkSelFrame", { diameter: sq * 1.3, thickness: sq * 0.07, tessellation: 4 }, scene);
    frame.rotation.y = Math.PI / 4; frame.scaling.y = 0.12; frame.bakeCurrentTransformIntoVertices();
    marks.selFrame = fin(frame, marks.ringMat);
    if (glow) for (const k of ["sel", "selFrame", "lastA", "lastB", "check", "dots", "rings"]) glow.addExcludedMesh(marks[k]);
  }

  // Interim flames. The module creates meshes and shaders only: no light, no shadow caster. It is handed the three
  // existing flame lights and drives them from the same signal as the flames, which replaces the old sine flicker.
  // Anything that goes wrong here leaves the room playable: the old cards come back and the lights stay steady.
  function showOldFlames(on) { for (const m of oldFlameMeshes) m.setEnabled(on); }
  function dropFlames(why) {
    flameNote = why;
    if (flames) { try { flames.dispose(); } catch (_) { /* ignore */ } flames = null; }
    showOldFlames(true);
    dirty = true;
  }
  function setupFlames() {
    if (flames) { try { flames.dispose(); } catch (_) { /* ignore */ } flames = null; }
    flameNote = "";
    try {
      const wicks = [];
      for (let i = 1; i <= 16; i++) {
        const n = node("FlameAnchor_" + (i < 10 ? "0" + i : i));
        if (!n) continue;
        n.computeWorldMatrix(true);
        wicks.push(n.getAbsolutePosition().clone());
      }
      // The fire's foot: just under where the old hearth cards stand, or under the hearth light if they are missing.
      const oldHearth = oldFlameMeshes.find((m) => m.name === "FX_HearthFlames");
      let foot = null;
      if (oldHearth) { foot = oldHearth.getAbsolutePosition().clone(); foot.y -= HEARTH_FOOT_DROP; }
      else if (L.hearth) { foot = L.hearth.position.clone(); foot.y -= 0.15 + HEARTH_FOOT_DROP; }
      if (!wicks.length && !foot) { flameNote = "no flame anchors in this model"; return; }
      const sheet = callbacks.realFire === false ? null
        : { sources: callbacks.realFireUrl ? [Object.assign({ url: callbacks.realFireUrl }, REAL_FIRE_R6)] : REAL_FIRE_SOURCES, onReady: () => { dirty = true; } };
      flames = createFlameRuntime({ Vector3: B.Vector3, ShaderMaterial: B.ShaderMaterial, Mesh: B.Mesh, VertexData: B.VertexData, Texture: B.Texture }, scene, {
        wicks,
        hearth: foot ? { base: foot, toward: { x: 0, y: 0, z: 1 } } : null, // the hearth is on the far wall: the room is toward +Z
        lights: { hearth: L.hearth || null,
          candles: [L.candleL, L.candleR, L.sconce1, L.sconce2, L.sconce3, L.sconce4].filter(Boolean) },
        realFire: sheet,
        reducedMotion: opts.reducedMotion, highContrast: opts.highContrast,
        onError: (name, errors) => {
          // The sheet failing is not an error for the player: the module has already kept the shader on the rear cards.
          if (name === "SC_FX_RealFire") { flameNote = "filmed fire unavailable, shader used: " + errors; console.warn("[shadow-chess] " + flameNote); dirty = true; return; }
          // A flame shader that will not compile would leave an empty hearth or dark wicks: go back to the old cards.
          console.warn("[shadow-chess] flame shader failed, old flame cards restored:", name, errors);
          dropFlames("flame shader failed: " + name);
        },
      });
      showOldFlames(false);
      for (const m of scene.meshes) {
        if (m.name.indexOf("SC_FX_") !== 0) continue;
        m.isPickable = false;
        if (glow) glow.addExcludedMesh(m); // as the old cards were: already emissive and alpha-blended
      }
    } catch (err) {
      console.warn("[shadow-chess] flames unavailable, old flame cards kept:", err);
      dropFlames("flame module failed: " + (err && err.message ? err.message : err));
    }
  }

  function setup() {
    // Pieces and board frame of reference, derived from the exported start position.
    const found = new Map();
    for (const n of [...scene.transformNodes, ...scene.meshes]) {
      const m = PIECE_RE.exec(n.name);
      if (m && !found.has(n.name)) found.set(n.name, { n, color: m[1], type: m[2], square: m[3] });
    }
    if (found.size < 32) throw new Error("GLB is missing piece nodes (found " + found.size + " of 32)");
    const at = (name) => { const e = found.get(name); e.n.computeWorldMatrix(true); return e.n.getAbsolutePosition().clone(); };
    if (found.has("Piece_w_R_a1") && found.has("Piece_w_R_h1") && found.has("Piece_b_R_a8")) {
      board.a1 = at("Piece_w_R_a1");
      board.fileV = at("Piece_w_R_h1").subtract(board.a1).scale(1 / 7);
      board.rankV = at("Piece_b_R_a8").subtract(board.a1).scale(1 / 7);
    }
    board.y = board.a1.y;
    board.center = board.a1.add(board.fileV.scale(3.5)).add(board.rankV.scale(3.5));

    for (const key of ["phone", "desktop"]) {
      const name = key === "phone" ? "Cam_PhonePlay" : "Cam_DesktopPlay";
      const n = node(name);
      if (!n) continue;
      presets[key].pos = absPos(name, presets[key].pos);
      const ex = n.metadata && n.metadata.gltf && n.metadata.gltf.extras && n.metadata.gltf.extras.sc_target_xyz;
      if (ex && ex.length === 3) presets[key].target = V(ex[0], ex[2], -ex[1]); // Blender Z-up -> glTF Y-up
    }
    for (const c of scene.cameras.slice()) if (c !== camera) c.dispose(); // exported cameras are presets only
    scene.activeCamera = camera;

    setupMaterials();
    setupLights();
    if (TIERS[tierName].glow && B.GlowLayer) {
      try { glow = new B.GlowLayer("SC_Glow", scene, { mainTextureRatio: 0.5, blurKernelSize: 32 }); glow.intensity = 0.4; } catch (_) { glow = null; }
    }
    for (const e of found.values()) registerPiece(e.n, e.color, e.type, e.square);
    setupMarkers();
    rails = makeRails(scene, board);
    footprints = makeFootprints(scene, board);
    if (glow) glow.addExcludedMesh(footprints.mesh);
    if (glow) glow.addExcludedMesh(rails.mesh);

    for (const m of scene.meshes) {
      if (meshToPiece.has(m.uniqueId) || m.name.indexOf("SC_Mark") === 0) continue;
      m.isPickable = false;
      if (m.name === "FX_HearthFlames" || m.name === "FX_CandleFlames") { // the old static cards: kept only as a last resort
        if (oldFlameMeshes.indexOf(m) < 0) oldFlameMeshes.push(m);
        if (glow) glow.addExcludedMesh(m); // already emissive and alpha-blended; glow would smear the cards
      }
      m.computeWorldMatrix(true);
      m.freezeWorldMatrix();
      m.doNotSyncBoundingInfo = true;
    }
    setupFlames();
    lens=createCinematicLens(scene,camera,assetProfile==="phone",board.y);
    tales=createTales(scene,camera,board,lens,host,L,pieces);
    film=createChronicle(scene,camera,board,pieces,tales,marks,L.key,lens);
    epilogue=createEpilogue(scene,camera,board,pieces,L.key,lens);
    court=installStormCourt(scene,L.moon,callbacks.onLightning);
    if(glow)for(const m of court.panes)glow.addExcludedMesh(m);
    applyTier();
    applyContrast(); // also sets the standard-contrast obsidian lift; high contrast re-applies it when toggled
    camSnap = true;
  }

  // ------------------------------------------------------------------ tiers
  function applyTier() {
    const t = TIERS[tierName];
    const dpr = Math.min(window.devicePixelRatio || 1, t.dpr);
    engine.setHardwareScalingLevel(1 / dpr);
    // Trim the tier's lights to the device budget, lowest priority first, until both mesh groups fit.
    const chosen = LIGHT_PRIORITY.filter((k) => t.lights.includes(k) && L[k]);
    const count = (room) => chosen.filter((k) => (room ? !NOT_ON_ROOM.includes(k) : !ROOM_ONLY.includes(k))).length;
    for (let i = chosen.length - 1; i >= 0 && (count(true) > lightBudget || count(false) > lightBudget); i--) {
      const k = chosen[i];
      const hurtsRoom = !NOT_ON_ROOM.includes(k) && count(true) > lightBudget;
      const hurtsTable = !ROOM_ONLY.includes(k) && count(false) > lightBudget;
      if (hurtsRoom || hurtsTable) chosen.splice(i, 1);
    }
    activeLights = chosen;
    // Hard guarantee: no material may ever compile with more light blocks than the budget, whatever the scene holds.
    activeMax = Math.max(1, Math.min(lightBudget, Math.max(count(true), count(false))));
    for (const k of Object.keys(L)) L[k].setEnabled(chosen.includes(k));
    for (const m of scene.materials) if ("maxSimultaneousLights" in m) m.maxSimultaneousLights = activeMax;
    if (shadowGen) shadowGen.filteringQuality = B.ShadowGenerator["QUALITY_" + t.pcf];
    if (glow && !t.glow) { glow.dispose(); glow = null; }
    engine.resize();
    dirty = true;
  }
  function stepDown() {
    const next = tierName === "high" ? "medium" : tierName === "medium" ? "low" : null;
    if (!next) return;
    tierName = next;
    applyTier();
    computeGoal();
    emit("ready", "quality lowered to " + next);
  }
  function applyContrast() {
    const hc = opts.highContrast;
    if (L.hemi) L.hemi.intensity = L.hemi.metadata.base * (hc ? 1.9 : 1);
    if (L.wash) L.wash.intensity = L.wash.metadata.base * (hc ? 1.4 : 1);
    // Square contrast. Materials SC_SquareLight / SC_SquareDark are the contract.
    // v3 squares are textured: albedoColor multiplies the wood texture, so high contrast keeps the light wood at full
    // value with a small emissive lift and takes the dark wood down to about a third. v1/v2 squares are flat colours
    // and keep the original absolute values.
    const textured = (m) => !!(m && m.albedoTexture);
    if (mats.sqLightBase) {
      if (textured(mats.sqLight)) {
        mats.sqLight.albedoColor = mats.sqLightBase.clone();
        mats.sqLight.emissiveColor = hc ? new B.Color3(0.10, 0.085, 0.06) : new B.Color3(0, 0, 0);
      } else mats.sqLight.albedoColor = hc ? new B.Color3(0.88, 0.78, 0.58) : mats.sqLightBase.clone();
    }
    if (mats.sqDarkBase) {
      // rev 6: 0.34 made the dark squares near black and hid the black pieces standing on them. A mid red-brown is
      // enough, because the light squares are already lifted.
      if (textured(mats.sqDark)) mats.sqDark.albedoColor = hc ? mats.sqDarkBase.multiply(new B.Color3(0.78, 0.7, 0.68)) : mats.sqDarkBase.clone();
      else mats.sqDark.albedoColor = hc ? new B.Color3(0.09, 0.035, 0.025) : mats.sqDarkBase.clone();
    }
    if (marks.selMat) {
      marks.selMat.alpha = hc ? 0.7 : MARK.selAlpha;
      marks.lastMat.alpha = hc ? 1 : .91;
      marks.dotMat.alpha = 1; marks.ringMat.alpha = 1;
    }
    // Obsidian pieces. Their texture is near black, so the base colour is used as a gain above 1 and a small cool
    // emissive gives a floor that does not depend on any light reaching them. Stronger in high contrast, where the
    // overhead camera sees mostly piece tops against dark squares.
    if (mats.obs) {
      // rev 8: the v4 captures showed slate-grey pieces in standard contrast and pale lilac ones in high contrast.
      // Standard now leaves the dark stone nearly as authored and relies on highlights; high contrast lifts it to a
      // clear charcoal, not to grey.
      // rev 9: the phone profile gets a slightly higher standard lift. On a small screen the far black pawns on dark
      // squares relied on highlights alone (V5-ACTUAL-RUNTIME-REVIEW.md, watch item). Desktop is unchanged.
      const phone = assetProfile === "phone";
      const g = hc ? 2.1 : phone ? 1.4 : 1.2;
      mats.obs.albedoColor = new B.Color3(mats.obsBase.r * g, mats.obsBase.g * g, mats.obsBase.b * g * 1.06);
      mats.obs.emissiveColor = hc ? new B.Color3(0.05, 0.055, 0.075) : phone ? new B.Color3(0.014, 0.016, 0.023) : new B.Color3(0.01, 0.011, 0.016);
      // Supplemental edge light for obsidian on compact screens.
      if (OBS_PHONE_RIM.enabled && phone && mats.obs.sheen) {
        const sh = mats.obs.sheen;
        if (!sh.isEnabled) {
          sh.isEnabled = true;
          sh.albedoScaling = false;                 // the black underneath is not dimmed to pay for the edge
          sh.roughness = OBS_PHONE_RIM.roughness;   // how far the edge reaches in from the outline
          sh.color = new B.Color3(OBS_PHONE_RIM.color[0], OBS_PHONE_RIM.color[1], OBS_PHONE_RIM.color[2]);
        }
        sh.intensity = hc ? 0 : OBS_PHONE_RIM.intensity;
      }
    }
    if (marks.selMat) {
      const s = hc ? 1.35 : 1;
      marks.dotScale = s;
    }
    if (!userView) view = hc ? "top" : "seat";
    computeGoal();
    announceView(!userView);
  }
  // The scene owns which 3D camera is active. Every change, automatic or manual, is announced on the canvas so the
  // UI's view label can never disagree with the camera: CustomEvent "shadowchess:viewchange", detail {view, auto}.
  function announceView(auto) {
    try { canvas.dispatchEvent(new CustomEvent("shadowchess:viewchange", { detail: { view, auto: !!auto } })); } catch (_) { /* ignore */ }
  }

  // ------------------------------------------------------------------ camera framing
  function anglesFor(target, pos) {
    camTarget.copyFrom(target);
    camera.setTarget(camTarget);
    camera.setPosition(pos.clone());
    return { alpha: camera.alpha, beta: camera.beta, radius: camera.radius };
  }
  function fits() {
    const m = camera.getViewMatrix(true).multiply(camera.getProjectionMatrix(true));
    const hf = board.fileV.scale(FRAME.fitSquares), hr = board.rankV.scale(FRAME.fitSquares);
    // Compact landscape seat view has its own vertical limits (room above the far rank); every other view is unchanged.
    const k = view === "top" ? 0 : compactT;
    const top = fitTopOverride != null ? fitTopOverride : lerp(FRAME.fitTop, LAND.fitTop, k), bottom = lerp(FRAME.fitBottom, LAND.fitBottom, k);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const up of [0, 0.1]) {
      const p = board.center.add(hf.scale(sx)).add(hr.scale(sz));
      p.y += up;
      const n = B.Vector3.TransformCoordinates(p, m);
      if (Math.abs(n.x) > FRAME.fitX || n.y > top || n.y < bottom) return false;
    }
    return true;
  }
  // Smallest camera distance at which the fitted area is fully inside the limits (never closer than minR).
  function fitRadius(minR) {
    let lo = 0.6, hi = 6; // 0.6 m keeps every tested point in front of the camera
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      camera.radius = mid;
      if (fits()) hi = mid; else lo = mid;
    }
    return Math.max(hi, minR);
  }
  function computeGoal() {
    const w = engine.getRenderWidth(), h = Math.max(1, engine.getRenderHeight());
    const t = clamp((w / h - 0.8) / 0.4, 0, 1); // 0 = portrait framing, 1 = landscape framing
    frameT = t;
    // Compact landscape: judged on the canvas's CSS height, so a large desktop window is never affected.
    const cssH = canvas.clientHeight || h;
    const c = t * clamp((LAND.tallPx - cssH) / (LAND.tallPx - LAND.shortPx), 0, 1);
    compactT = c;
    fitTopOverride = null; // r6c: the candidate's own top limit applies only while it is being tried or is in use
    const far = board.rankV.clone(); far.y = 0; far.normalize(); // toward the opponent's side of the table
    let target, pos, minR = 0;
    if (view === "top") {
      camera.fov = lerp(FRAME.portraitFov, 0.6, t);
      target = board.center.clone();
      pos = board.center.add(V(0, 1.2, 0)).add(far.scale(-0.13));
    } else {
      camera.fov = lerp(FRAME.portraitFov, FRAME.landscapeFov, t);
      const pTarget = board.center.add(far.scale(FRAME.portraitDrop));
      const pPos = pTarget.add(V(0, Math.cos(FRAME.portraitPitch) * 1.2, 0)).add(far.scale(-Math.sin(FRAME.portraitPitch) * 1.2));
      const dPos = presets.desktop.target.add(presets.desktop.pos.subtract(presets.desktop.target).scale(FRAME.desktopCloser));
      dPos.y += .10; dPos.z -= .06;
      target = B.Vector3.Lerp(pTarget, presets.desktop.target, t);
      pos = B.Vector3.Lerp(pPos, dPos, t);
      if (c > 0) {
        const cTarget = board.center.add(far.scale(LAND.drop));
        const cPos = cTarget.add(V(0, Math.cos(LAND.pitch) * 1.2, 0)).add(far.scale(-Math.sin(LAND.pitch) * 1.2));
        target = B.Vector3.Lerp(target, cTarget, c);
        pos = B.Vector3.Lerp(pos, cPos, c);
        camera.fov = lerp(camera.fov, LAND.fov, c);
      }
    }
    const a = anglesFor(target, pos);
    // Landscape keeps room context; portrait and compact landscape are a pure fit to the board.
    if (view !== "top") minR = a.radius * t * (1 - c);
    camera.alpha = a.alpha; camera.beta = a.beta;
    a.radius = fitRadius(minR);
    // ---- r6c CANDIDATE: phone seat turned toward the hearth. Everything above this line is the approved framing
    // and is always computed first. The candidate is tried only for the seat view on a fully compact landscape
    // canvas (440 CSS px high or less), and is kept only if the board comes out at least 97% of the approved size.
    // Otherwise the approved framing stands, untouched. To remove the candidate: HEARTH_SEAT.enabled = false.
    seatFraming = "approved";
    if (HEARTH_SEAT.enabled && view !== "top" && c >= 0.999 && L.hearth) {
      const baseFov = camera.fov;
      camera.radius = a.radius;
      const baseWidth = boardWidthOnScreen();
      const side = V(far.z, 0, -far.x); // across the board
      const toHearth = L.hearth.position.subtract(board.center); toHearth.y = 0;
      const away = B.Vector3.Dot(side, toHearth) >= 0 ? -1 : 1; // the seat steps away from the hearth's side, so it looks toward it
      const back = far.scale(-Math.cos(HEARTH_SEAT.yaw)).add(side.scale(away * Math.sin(HEARTH_SEAT.yaw)));
      let tg = board.center.add(far.scale(LAND.drop)), ang = a, r = a.radius;
      camera.fov = HEARTH_SEAT.fov;
      fitTopOverride = HEARTH_SEAT.fitTop;
      for (let i = 0; i < 4; i++) {
        const ps = tg.add(V(0, Math.cos(HEARTH_SEAT.pitch) * 1.2, 0)).add(back.scale(Math.sin(HEARTH_SEAT.pitch) * 1.2));
        ang = anglesFor(tg, ps);
        camera.alpha = ang.alpha; camera.beta = ang.beta;
        r = fitRadius(0);
        camera.radius = r;
        if (i === 3) break;
        // Centre the turned board between the two vertical limits, so neither its near nor its far corner is cut.
        const e = boardExtentY();
        const up = ((HEARTH_SEAT.fitTop - e.max) - (e.min - LAND.fitBottom)) / 2; // above 0: the board should sit higher
        if (Math.abs(up) < 0.004) break;
        tg = tg.add(far.scale(-up * r * Math.tan(camera.fov / 2) / Math.max(0.3, Math.cos(HEARTH_SEAT.pitch))));
      }
      const width = boardWidthOnScreen();
      if (width >= baseWidth * HEARTH_SEAT.minScale && boardInside()) {
        a.alpha = ang.alpha; a.beta = ang.beta; a.radius = r; target = tg;
        seatFraming = "hearth-r6c";
      } else {
        // The board would shrink or be cut: the board wins. Back to the approved framing, exactly.
        camera.fov = baseFov;
        fitTopOverride = null;
        const again = anglesFor(target, pos);
        camera.alpha = again.alpha; camera.beta = again.beta;
        seatFraming = "approved (candidate rejected: board " + Math.round(100 * width / Math.max(1e-6, baseWidth)) + "% of approved)";
      }
    }
    goal.alpha = a.alpha; goal.beta = a.beta; goal.radius = a.radius; goal.target.copyFrom(target);
    dirty = true;
  }
  // r6c helpers. All read the camera as it stands and change nothing.
  function boardNdc(p) { return B.Vector3.TransformCoordinates(p, camera.getViewMatrix(true).multiply(camera.getProjectionMatrix(true))); }
  // Width of the board through its centre (file a to file h), in units of screen height. The size the player sees.
  function boardWidthOnScreen() {
    const aspect = engine.getRenderWidth() / Math.max(1, engine.getRenderHeight());
    const l = boardNdc(board.center.subtract(board.fileV.scale(4))), rr = boardNdc(board.center.add(board.fileV.scale(4)));
    return Math.hypot((rr.x - l.x) * aspect, rr.y - l.y);
  }
  function boardExtentY() {
    const hf = board.fileV.scale(FRAME.fitSquares), hr = board.rankV.scale(FRAME.fitSquares);
    let min = Infinity, max = -Infinity;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const up of [0, 0.1]) {
      const p = board.center.add(hf.scale(sx)).add(hr.scale(sz));
      p.y += up;
      const n = boardNdc(p);
      if (n.y < min) min = n.y;
      if (n.y > max) max = n.y;
    }
    return { min, max };
  }
  // Every corner of the playing area is on screen, sideways and vertically.
  function boardInside() {
    const hf = board.fileV.scale(4), hr = board.rankV.scale(4);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const n = boardNdc(board.center.add(hf.scale(sx)).add(hr.scale(sz)));
      if (Math.abs(n.x) > 0.99 || n.y > 0.99 || n.y < -0.99) return false;
    }
    return true;
  }
  const aim = V(0, 0, 0);
  // r8 camera. Three ways of getting to the wanted pose, and never a sudden change of speed between them:
  //   jump    reduced motion, or a pose set while the canvas was hidden: there at once.
  //   opening one timed path from the opening pose to the seat (introHold .. introUntil), eased so that speed and
  //           acceleration are zero at both ends. It ends exactly on the seat, on a frame of its own.
  //   follow  everything else (view changes, zoom, orbit, resize): a critically damped spring. It keeps the camera's
  //           speed from frame to frame, so an opening cut short by a touch carries on smoothly into the seat
  //           instead of lurching, and a change of target mid-move bends the motion instead of restarting it.
  // Returns true on every frame the pose changed, including the last one, so that frame is always drawn.
  const vel = { alpha: 0, beta: 0, radius: 0, target: V(0, 0, 0) };
  const introFrom = { alpha: 0, beta: 0, radius: 0, target: V(0, 0, 0) };
  function camLand(ta, tb, tr) {
    cur.alpha = ta; cur.beta = tb; cur.radius = tr; cur.target.copyFrom(aim);
    vel.alpha = vel.beta = vel.radius = 0; vel.target.set(0, 0, 0);
  }
  function camApply() {
    camTarget.copyFrom(cur.target);
    camera.setTarget(camTarget);
    camera.alpha = cur.alpha; camera.beta = cur.beta; camera.radius = cur.radius;
  }
  const motionProgress = u => u * u * u * (u * (u * 6 - 15) + 10);
  let hearthPan = -2, hearthStrength = -2;
  const hearthNdc = V(0, 0, 0);
  const leftWindow=V(-3.05,1.77,-2.115);
  function soundField() {
    if(callbacks.onWindowView){
      B.Vector3.TransformCoordinatesToRef(leftWindow,scene.getTransformMatrix(),hearthNdc);
      callbacks.onWindowView(clamp(hearthNdc.x,-1,1),clamp(1.12-.104*B.Vector3.Distance(camera.globalPosition,leftWindow),.29,1));
    }
    if (!callbacks.onHearthView || !L.hearth) return;
    B.Vector3.TransformCoordinatesToRef(L.hearth.position, scene.getTransformMatrix(), hearthNdc);
    const pan = clamp(hearthNdc.x, -1, 1);
    const distance = B.Vector3.Distance(camera.globalPosition, L.hearth.position);
    const edge = Math.max(Math.abs(hearthNdc.y), Math.abs(hearthNdc.x));
    const strength = clamp(0.84 + (3.75-distance)*.14 - .21*clamp(edge-.55,0,2.5), .28, 1);
    if (Math.abs(pan-hearthPan)+Math.abs(strength-hearthStrength) < .009) return;
    callbacks.onHearthView(pan, strength);
    hearthPan = pan; hearthStrength = strength;
  }
  function stepCamera(dtMs) {
    const now = performance.now(), dt = Math.max(0, dtMs) / 1000;
    const ta = goal.alpha + user.dAlpha, tb = clamp(goal.beta + user.dBeta, 0.05, 1.3), tr = goal.radius * user.zoom;
    aim.copyFrom(goal.target).addInPlace(user.pan);
    const off = () => Math.abs(cur.alpha - ta) + Math.abs(cur.beta - tb) + Math.abs(cur.radius - tr) + B.Vector3.Distance(cur.target, aim);
    if (camSnap || opts.reducedMotion) {
      const moved = off() > 0;
      camLand(ta, tb, tr);
      camSnap = false;
      if (introUntil) introUntil = introHold = 0; // an opening in progress ends here; the render loop reports it
      camApply();
      return moved;
    }
    if (introUntil) {
      const u = clamp((now - introHold) / Math.max(1, introUntil - introHold), 0, 1);
      if (u >= 1) {
        camLand(ta, tb, tr); // exactly on the seat
        introUntil = introHold = 0;
        camApply();
        return true;
      }
      const e = motionProgress(u); // zero speed and zero acceleration at both ends
      const pa = cur.alpha, pb = cur.beta, pr = cur.radius, px = cur.target.x, py = cur.target.y, pz = cur.target.z;
      cur.alpha = lerp(introFrom.alpha, ta, e); cur.beta = lerp(introFrom.beta, tb, e); cur.radius = lerp(introFrom.radius, tr, e);
      B.Vector3.LerpToRef(introFrom.target, aim, e, cur.target);
      if (dt > 0) { // remembered, so a touch that cuts the opening short hands this speed to the spring
        vel.alpha = (cur.alpha - pa) / dt; vel.beta = (cur.beta - pb) / dt; vel.radius = (cur.radius - pr) / dt;
        vel.target.set((cur.target.x - px) / dt, (cur.target.y - py) / dt, (cur.target.z - pz) / dt);
      }
      camApply();
      return true; // also while the portrait opening frame is held, as before
    }
    const speed = Math.abs(vel.alpha) + Math.abs(vel.beta) + Math.abs(vel.radius) + vel.target.length();
    if (off() + speed * 0.05 < CAM.rest) {
      const moved = off() > 0;
      camLand(ta, tb, tr); // the last frame is exact, and is drawn
      camApply();
      return moved;
    }
    // Critically damped spring, integrated exactly for this frame's real length: stable at any frame time.
    const w = pointers.size > 0 ? CAM.touch : CAM.follow, en = Math.exp(-w * dt);
    const spring = (x, v, g) => { const d = x - g, c = (v + w * d) * dt; springV = (v - w * c) * en; return g + (d + c) * en; };
    cur.alpha = spring(cur.alpha, vel.alpha, ta); vel.alpha = springV;
    cur.beta = spring(cur.beta, vel.beta, tb); vel.beta = springV;
    cur.radius = spring(cur.radius, vel.radius, tr); vel.radius = springV;
    cur.target.x = spring(cur.target.x, vel.target.x, aim.x); vel.target.x = springV;
    cur.target.y = spring(cur.target.y, vel.target.y, aim.y); vel.target.y = springV;
    cur.target.z = spring(cur.target.z, vel.target.z, aim.z); vel.target.z = springV;
    camApply();
    return true;
  }
  let springV = 0; // second result of spring(), to avoid allocating per frame

  // ------------------------------------------------------------------ pieces
  const scratch = V(0, 0, 0);
  function rest(p, out) {
    center(p.square, out);
    if (p.square === opts.selectedSquare) out.y += LIFT;
    return out;
  }
  function orient(p) {
    // r7 CANDIDATE: knights stand at three quarters. Every knight is turned the same way about the vertical from
    // its authored inward-facing pose. Because the two armies already face each other, the same turn gives each
    // player a three-quarter profile of the knights opposite, and of their own from behind. It is applied on top of
    // the flip, so it holds for either seat, and to promoted knights, which come through here as well.
    const turn = (opts.flip ? Math.PI : 0) + (p.type === "N" ? KNIGHT_TURN : 0);
    p.node.rotationQuaternion = turn
      ? B.Quaternion.RotationAxis(B.Axis.Y, turn).multiply(p.baseQuat)
      : p.baseQuat.clone();
  }
  function placeAll() {
    for (const p of pieces) {
      if (!p.square || p.tween) continue;
      p.node.setAbsolutePosition(rest(p, scratch));
    }
    dirty = true;
  }
  function show(p, sq) {
    p.square = sq; p.tween = null;
    p.node.scaling.copyFrom(p.baseScale);
    p.node.setEnabled(true);
    orient(p);
    p.node.setAbsolutePosition(rest(p, scratch));
  }
  function movePiece(p, sq, animate, now) {
    const dur = travelMs(p.square, sq);
    const from = p.node.getAbsolutePosition().clone();
    const knight = p.type === "N";
    p.square = sq;
    p.node.scaling.copyFrom(p.baseScale);
    if (!animate) { p.tween = null; p.node.setAbsolutePosition(rest(p, scratch)); return; }
    p.tween = { kind: "move", from, t0: now, dur, arc: knight ? MOVE.knightArc : MOVE.lift };
    return dur;
  }
  function capturePiece(p, animate, now, travelMs) {
    p.square = null;
    if (!animate) { p.tween = null; p.node.setEnabled(false); return; }
    // Tie the capture to the second half of this move. The piece is already out of play.
    const dur = travelMs ? clamp(travelMs / 2, MOVE.captureMinMs, MOVE.captureMaxMs) : MOVE.captureAloneMs;
    p.tween = { kind: "capture", t0: now + Math.max(0, travelMs - dur), dur };
  }
  function spawn(color, type, sq) {
    let p = pieces.find((x) => !x.square && !x.tween && x.color === color && x.type === type);
    if (!p) {
      const tpl = pieces.find((x) => x.color === color && x.type === type);
      if (!tpl) return;
      const n = tpl.node.clone("Piece_" + color + "_" + type + "_x" + (++cloneCount), tpl.node.parent);
      if (!n) return;
      n.rotationQuaternion = tpl.baseQuat.clone();
      n.scaling.copyFrom(tpl.baseScale);
      for (const m of geoMeshes(n)) m.setEnabled(true);
      p = registerPiece(n, color, type, null);
      p.baseQuat = tpl.baseQuat.clone(); p.baseScale = tpl.baseScale.clone();
    }
    show(p, sq);
    return p;
  }
  function syncPieces() {
    const want = new Map(occupancy);
    const free = [];
    for (const p of pieces) {
      if (!p.square) continue;
      const t = want.get(p.square);
      if (t && t.c === p.color && t.t === p.type) want.delete(p.square); else free.push(p);
    }
    if(tales?.active && (free.length||want.size))finishMove();
    const animate = !firstSync && !opts.reducedMotion && host?.dataset.view !== "flat" && want.size + free.length <= 6;
    const lm = opts.lastMove, now = performance.now();
    let arrivalMs = 0;
    const dist = (a, b) => Math.abs(a.charCodeAt(0) - b.charCodeAt(0)) + Math.abs(a.charCodeAt(1) - b.charCodeAt(1));
    for (const [sq, t] of want) {
      let best = -1, bestD = 1e9;
      for (let i = 0; i < free.length; i++) {
        const p = free[i];
        if (p.color !== t.c || p.type !== t.t) continue;
        const d = lm && lm.to === sq && lm.from === p.square ? -1 : dist(p.square, sq);
        if (d < bestD) { bestD = d; best = i; }
      }
      if (best >= 0) {
        const duration = movePiece(free.splice(best, 1)[0], sq, animate, now);
        if (duration && (!lm || lm.to === sq)) arrivalMs = duration;
      }
      else {
        // A new queen/rook/minor travels from the promoting pawn's actual position.
        // Do not make an extra queen appear at the destination while the pawn shrinks on its old file.
        const pawnIndex = animate && lm?.to===sq && (sq[1]==='1' || sq[1]==='8') ?
          free.findIndex(p=>p.square===lm.from && p.type==='P' && p.color===t.c) : -1;
        if (pawnIndex < 0) { spawn(t.c, t.t, sq); continue; }
        const pawn = free.splice(pawnIndex,1)[0];
        const promoted = spawn(t.c, t.t, lm.from);
        if (promoted) {
          promoted.node.setAbsolutePosition(pawn.node.getAbsolutePosition());
          arrivalMs = movePiece(promoted, sq, true, now);
          promoted.tween.arc = MOVE.lift;
        }
        capturePiece(pawn, false, now, 0);
      }
    }
    const enabled=opts.cinematic&&!opts.reducedMotion&&!opts.highContrast;
    const actor=lm&&arrivalMs&&pieces.find(p=>p.square===lm.to&&p.tween?.kind==='move');
    const story=actor&&enabled?moveStory(snap,true):null;
    if(story&&story.ms){
      const end=center(lm.to,V(0,0,0));
      tales?.start(actor,free[0],end,story.kind,now,story.ms,
        lm.from.charCodeAt(0)*31+lm.to.charCodeAt(0)+Number(lm.to[1]));
      if(story.kind==='castle'){
        for(const p of pieces)if(p.type==='R'&&p.tween?.t0===now){
          // Both pieces share the same final deceleration on a castle.
          p.tween.castleRook=true;p.tween.dur=story.ms;p.tween.arc=.046;
        }
      }
    }
    for (const p of free){
      capturePiece(p,animate,now,arrivalMs);
      if(p.tween && story?.kind==='capture'){
        p.tween.t0=now+CAPTURE_MS*STRIKE_FRACTION;
        p.tween.dur=CAPTURE_MS*.005;
      }
    }
    firstSync = false;
  }
  function finishMove(){
    const wasBusy=tales?.active;
    stepTweens(Infinity);
    tales?.hide();
    if(wasBusy){
      const sq=opts.lastMove?.to;
      if(sq)callbacks.onLand?.(sq,impactPan(sq));
      dirty=true;
    }
  }
  function stepTweens(now) {
    let active = false;
    for (const p of pieces) {
      const tw = p.tween;
      if (!tw) continue;
      active = true; // The landing frame also needs to reach the display.
      const k = tw.castleRook ?
        clamp((storyPhase('castle', now - tw.t0) - .19) / .76, 0, 1) :
        clamp((now - tw.t0) / tw.dur, 0, 1);
      const e = motionProgress(k);
      if (tw.kind === "move") {
        rest(p, scratch);
        B.Vector3.LerpToRef(tw.from, scratch, e, scratch);
        if (k < 1) scratch.y += tw.arc * Math.sin(Math.PI * e);
        tales?.pose(p,k,scratch);
        p.node.setAbsolutePosition(scratch);
        if (k >= 1) {
          p.tween = null;
          if (!tw.liftOnly && Number.isFinite(now) && p.square === opts.lastMove?.to) callbacks.onLand?.(p.square, impactPan(p.square));
        }
      } else {
        const s = Math.max(0.001, 1 - e);
        p.node.scaling.set(p.baseScale.x * s, p.baseScale.y * s, p.baseScale.z * s);
        if (k >= 1) { p.tween = null; p.node.setEnabled(false); p.node.scaling.copyFrom(p.baseScale); }
      }
    }
    return active;
  }

  // ------------------------------------------------------------------ markers
  function thin(mesh, squares, y, scale) {
    if (!squares.length) { mesh.setEnabled(false); return; }
    const buf = new Float32Array(squares.length * 16);
    squares.forEach((sq, i) => {
      center(sq, scratch);
      B.Matrix.Compose(V(scale, 1, scale), B.Quaternion.Identity(), V(scratch.x, y, scratch.z)).copyToArray(buf, i * 16);
    });
    mesh.thinInstanceSetBuffer("matrix", buf, 16, false);
    mesh.setEnabled(true);
  }
  function single(mesh, sq, y) {
    if (!sq) { mesh.setEnabled(false); return; }
    center(sq, scratch);
    mesh.position.set(scratch.x, y, scratch.z);
    mesh.setEnabled(true);
  }
  function refreshMarkers() {
    if (!marks.sel) return;
    const y = board.y;
    const sel = opts.selectedSquare;
    single(marks.sel, sel, y + 0.0009);
    single(marks.selFrame, sel, y + 0.0018);
    single(marks.lastA, opts.lastMove && opts.lastMove.from, y + 0.0006);
    single(marks.lastB, opts.lastMove && opts.lastMove.to, y + 0.0006);
    let king = null;
    if (snap && snap.check) for (const [sq, t] of occupancy) if (t.t === "K" && t.c === snap.turn) king = sq;
    single(marks.check, king, y + 0.0012);
    const dots = [], rings = [];
    const mover = sel ? occupancy.get(sel) : null;
    for (const [sq, flagged] of opts.legal) {
      const pawnDiag = mover && mover.t === "P" && sel[0] !== sq[0]; // en passant shows as a capture
      (flagged || occupancy.has(sq) || pawnDiag ? rings : dots).push(sq);
    }
    thin(marks.dots, dots, y + 0.0014, marks.dotScale || 1);
    thin(marks.rings, rings, y + 0.0016, 1);
    dirty = true;
  }

  // ------------------------------------------------------------------ update
  function apply(snapshot, o) {
    o = o || {};
    const priorSelection = opts.selectedSquare;
    const prevFlip = opts.flip, prevHc = opts.highContrast, prevRm = opts.reducedMotion;
    snap = snapshot || snap;
    opts = {
      selectedSquare: o.selectedSquare || null,
      legal: normTargets(o.legalTargets),
      lastMove: normMove(o.lastMove),
      cinematic: o.cinematic!==false,
      opening: o.chessOpening!==false,
      flip: o.viewerColor === "b" || o.viewerColor === "black",
      reducedMotion: !!o.reducedMotion,
      highContrast: !!o.highContrast,
    };
    rails?.update(opts.flip);
    if (opts.flip !== prevFlip || (opts.reducedMotion && !prevRm) ||
        (tales?.active&&(!opts.cinematic||opts.highContrast))) {
      // Finish pending removals as well as moves so a flip cannot leave a captured mesh behind.
      finishMove();
    }
    if (opts.flip !== prevFlip) {
      // The board is symmetric under a half turn, so the room and camera stay put and only the pieces swap sides.
      for (const p of pieces) { p.tween = null; if (p.square) orient(p); }
      firstSync = true;
    }
    if (snap && snap.fen) { occupancy = parseFen(snap.fen); syncPieces(); }
    if (!opts.reducedMotion && prevFlip===opts.flip && priorSelection!==opts.selectedSquare && host?.dataset.view!=='flat') {
      for (const p of pieces) {
        if (!p.square || (p.square!==priorSelection && p.square!==opts.selectedSquare)) continue;
        if (p.tween && !p.tween.liftOnly) continue;
        p.tween = {kind:'move',from:p.node.getAbsolutePosition().clone(),dur:138,arc:0,t0:performance.now(),liftOnly:true};
      }
    }
    placeAll();
    if (opts.highContrast !== prevHc) {
      if (opts.highContrast && introActive) { introUntil = introHold = 0; finishIntro(); }
      applyContrast();
    }
    // Comfort for the flames: reduced motion is one still with steady lights; high contrast keeps the lights steady.
    if (flames && (opts.reducedMotion !== prevRm || opts.highContrast !== prevHc)) { flames.setReducedMotion(opts.reducedMotion); flames.setHighContrast(opts.highContrast); }
    refreshMarkers();
  }

  // ------------------------------------------------------------------ input (own handling; Babylon camera controls are never attached)
  const pointers = new Map();
  let gesture = null, pinch = null;
  function pick(ev) {
    if (!ready || canvas.dataset.scLocked === "1" || !onSquare) return;
    const r = canvas.getBoundingClientRect();
    const ray = scene.createPickingRay(ev.clientX - r.left, ev.clientY - r.top, B.Matrix.Identity(), camera);
    let viaPiece = null, viaPlane = null;
    const hit = scene.pickWithRay(ray, (m) => meshToPiece.has(m.uniqueId));
    if (hit && hit.hit && hit.pickedMesh) { const p = meshToPiece.get(hit.pickedMesh.uniqueId); viaPiece = p && p.square; }
    if (Math.abs(ray.direction.y) > 1e-5) {
      const t = (board.y - ray.origin.y) / ray.direction.y;
      if (t > 0) viaPlane = squareAt(ray.origin.add(ray.direction.scale(t)));
    }
    // A tall piece can cover the square behind it. With a selection active, prefer whichever candidate is a marked target.
    let sq = viaPiece || viaPlane;
    if (viaPiece && viaPlane && viaPiece !== viaPlane && opts.selectedSquare && !opts.legal.has(viaPiece) && opts.legal.has(viaPlane)) sq = viaPlane;
    if (sq) onSquare(sq);
  }
  function centroid() {
    let x = 0, y = 0;
    for (const p of pointers.values()) { x += p.x; y += p.y; }
    const n = pointers.size || 1;
    const pts = [...pointers.values()];
    const d = pts.length >= 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
    return { x: x / n, y: y / n, d };
  }
  function orbit(dx, dy) {
    user.dAlpha = clamp(user.dAlpha - dx * 0.005, -0.61, 0.61);
    user.dBeta = clamp(user.dBeta - dy * 0.004, -0.9, 0.6);
    dirty = true;
  }
  // Where a screen point meets the playing surface (world space), or null.
  function boardPoint(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    const ray = scene.createPickingRay(clientX - r.left, clientY - r.top, B.Matrix.Identity(), camera);
    if (Math.abs(ray.direction.y) < 1e-5) return null;
    const t = (board.y - ray.origin.y) / ray.direction.y;
    return t > 0 ? ray.origin.add(ray.direction.scale(t)) : null;
  }
  // One zoom path for wheel and pinch. Zooming in closes on the board point under the pointer, so any piece can be
  // inspected; zooming back out returns to the default aim, and at zoom 1 or wider the default view is exact.
  function zoomBy(factor, clientX, clientY) {
    const lo = lerp(lerp(ZOOM.minPortrait, ZOOM.minLandscape, frameT), LAND.minZoom, compactT);
    const old = user.zoom, z = clamp(old * factor, lo, ZOOM.max);
    if (z === old) return;
    if (z >= 1) user.pan.set(0, 0, 0);
    else if (z < old) {
      const p = ready && clientX != null ? boardPoint(clientX, clientY) : null;
      if (p) {
        const half = board.fileV.length() * 4.6;
        p.x = clamp(p.x, board.center.x - half, board.center.x + half);
        p.z = clamp(p.z, board.center.z - half, board.center.z + half);
        p.y = board.y + ZOOM.aimLift;
        user.pan.addInPlace(p.subtractInPlace(goal.target).subtractInPlace(user.pan).scaleInPlace(1 - z / old));
      }
    } else if (old < 1) user.pan.scaleInPlace((1 - z) / (1 - old));
    user.zoom = z;
    dirty = true;
  }
  function skipShot() {
    if(!tales?.closeUp)return;
    finishMove();
    callbacks.onSkip?.();
  }
  function onDown(ev) {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    if(tales?.closeUp){skipShot();return;}
    if (introUntil) { introHold = 0; introUntil = 0; } // any touch ends the opening shot at once; input is never delayed
    if (introActive) finishIntro();
    try { canvas.setPointerCapture(ev.pointerId); } catch (_) { /* ignore */ }
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointers.size === 1) gesture = { sx: ev.clientX, sy: ev.clientY, stamp: ev.timeStamp, t: performance.now(), moved: false, multi: false };
    else { if (gesture) gesture.multi = true; pinch = centroid(); }
  }
  function onMove(ev) {
    const p = pointers.get(ev.pointerId);
    if (!p || !gesture) return;
    const dx = ev.clientX - p.x, dy = ev.clientY - p.y;
    p.x = ev.clientX; p.y = ev.clientY;
    if (pointers.size === 1 && !gesture.multi) {
      if (Math.hypot(ev.clientX - gesture.sx, ev.clientY - gesture.sy) > TAP_SLOP) gesture.moved = true;
      // One finger never orbits (it is reserved for squares); a mouse or pen drag does.
      if (gesture.moved && ev.pointerType !== "touch") orbit(dx, dy);
    } else if (pointers.size >= 2 && pinch) {
      const c = centroid();
      orbit(c.x - pinch.x, c.y - pinch.y);
      if (pinch.d > 10 && c.d > 10) zoomBy(pinch.d / c.d, c.x, c.y);
      pinch = c;
      dirty = true;
    }
  }
  function onUp(ev) {
    if (!pointers.has(ev.pointerId)) return;
    const g = gesture;
    const last = pointers.size === 1;
    pointers.delete(ev.pointerId);
    try { canvas.releasePointerCapture(ev.pointerId); } catch (_) { /* ignore */ }
    if (pointers.size >= 2) pinch = centroid(); else pinch = null;
    if (!last) return;
    gesture = null;
    if (!g || g.moved || g.multi || ev.type !== "pointerup") return;
    // Capture-phase audio unlock and shader setup can delay pointerup delivery.
    // Compare the two event clocks, falling back only if they're unavailable.
    const elapsed = Number.isFinite(g.stamp) && g.stamp > 0 && Number.isFinite(ev.timeStamp) && ev.timeStamp >= g.stamp
      ? ev.timeStamp - g.stamp : performance.now() - g.t;
    if (elapsed < TAP_MS) pick(ev);
  }
  function onWheel(ev) {
    ev.preventDefault();
    // rev 9: the zoom follows the scroll amount. Line and page deltas are converted to pixels; a trackpad pinch
    // (reported as ctrl + wheel with small deltas) is amplified so it feels like the same gesture.
    let dy = ev.deltaY * (ev.deltaMode === 1 ? 32 : ev.deltaMode === 2 ? 400 : 1);
    if (ev.ctrlKey) dy *= 3;
    if (!dy) return;
    if (introUntil) { introHold = 0; introUntil = 0; }
    if (introActive) finishIntro();
    zoomBy(Math.exp(clamp(dy, -ZOOM.wheelCap, ZOOM.wheelCap) * ZOOM.wheel), ev.clientX, ev.clientY);
  }
  function onView(ev) {
    if(tales?.active)finishMove();
    const v = ev.detail && ev.detail.view;
    if (introActive) { introUntil = introHold = 0; finishIntro(); }
    if (v === "seat" || v === "top") { view = v; userView = true; }
    user.dAlpha = 0; user.dBeta = 0; user.zoom = 1; user.pan.set(0, 0, 0);
    if (ready) computeGoal();
    announceView(false);
  }
  const noMenu = (ev) => ev.preventDefault();
  const onRetry = () => { if (!ready) load(); };
  canvas.style.touchAction = "none";
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", noMenu);
  canvas.addEventListener("shadowchess:view", onView);
  canvas.addEventListener("shadowchess:skip", skipShot);
  canvas.addEventListener("shadowchess:retry", onRetry);

  function setFilmTime(seconds, verdict=null) {
    if(disposed || !ready || !film || !Number.isFinite(seconds))return;
    if(filmTime===null){
      finishMove();
      introUntil=introHold=0;
      introPending=introActive=false;
      footprints?.mesh.setEnabled(true);
    }
    ending=verdict;
    filmTime=seconds;
    dirty=true;
  }
  function endFilm() {
    if(disposed||!ready)return;
    filmTime=null;
    if(ending)epilogue?.end();
    else film?.end();
    ending=null;
    introUntil=introHold=0;
    introPending=false;
    placeAll();
    refreshMarkers();
    footprints?.mesh.setEnabled(true);
    footprints?.update(pieces);
    resize();
    camSnap=true;
    stepCamera(0);
    finishIntro();
  }
  function resize() {
    if (disposed) return;
    engine.resize();
    // The full-size battle canvas reveals more room, but the player's
    // underlying seat must stay framed to the original stage until landing.
    if (ready && !host?.dataset.battle) computeGoal();
    if (flames) flames.invalidate();
    dirty = true;
  }
  let ro = null;
  if (typeof ResizeObserver === "function") { ro = new ResizeObserver(resize); ro.observe(canvas); }
  const ctxLost = engine.onContextLostObservable.add(() => emit("error", "The 3D view was interrupted (graphics context lost)."));
  const ctxBack = engine.onContextRestoredObservable.add(() => { dirty = true; if (flames) flames.invalidate(); if (ready) emit("ready"); });

  // ------------------------------------------------------------------ render loop (throttled when idle)
  let lastFrame = performance.now(), lastRender = 0, readyAt = 0, slowSum = 0, slowN = 0;
  let lowerQuality = false;
  // Quantize the idle interval to whole display refreshes. Hysteresis prevents jitter
  // near a rounding boundary from alternating between two different cadences.
  let frameMs = 1000 / 60, idleStride = 0, idleFrames = 0;
  // ---- first complete frame (r7 ready fix)
  // Before this, load() announced "ready" as soon as the model was built. The interface then switched from the flat
  // board to the 3D canvas while the room's shaders were still compiling, so the first frames showed only what was
  // already compiled: the flames, on black. Now the room is drawn into the canvas while it is still hidden behind
  // the flat board, frame by frame, until Babylon reports every material and the shadow map ready. Only then is the
  // first frame the player will see drawn, in the pose it will be seen from, and only then is "ready" announced.
  //   - No fixed delay: it ends on the frame the scene becomes ready.
  //   - No hang: after WARM_MAX_MS of drawing time (or WARM_MAX_FRAMES frames) it goes ahead anyway, as before.
  //   - Nothing is drawn while the rotation gate is up or the page is hidden. Warming waits and resumes after.
  //   - A failure while warming goes to the same error and retry path as a failed load.
  const WARM_MAX_MS = 6000, WARM_MAX_FRAMES = 480;
  let built = false, warm = null, firstFrameComplete = null; // warm: { ms, frames, last, resolve, reject } while warming
  function warmStep() {
    const w = warm;
    if (canvas.dataset.scPaused === "1" || canvas.ownerDocument.hidden) { w.last = 0; return; }
    const now = performance.now();
    // Submit the five setup batches immediately. While waiting for pending
    // shaders, a full draw on every display refresh competes with compilation
    // and with the visible flat board. This limit ends before the first film.
    if (w.frames >= 5 && w.last && now - w.last < 30) return;
    if (w.last) w.ms += Math.min(now - w.last, 100); // only time spent drawing counts toward the limit
    w.last = now; w.frames++;
    try {
      if (w.frames === 1) { engine.resize(); computeGoal(); camSnap = true; }
      stepCamera(0);
      footprints?.update(pieces);
      if (flames) flames.tick(0);
      scene.render();
      // Use the hidden room frames while the board shaders are compiling.
      // Never hold the playable board back to finish optional battle work.
      if (w.frames <= 5 && opts.cinematic && !opts.reducedMotion && !opts.highContrast) {
        tales?.prepareCapture(w.frames);
        if (w.frames === 5 && host && tierName !== 'low') lens?.prepare(host.clientWidth, host.clientHeight);
      }
      // The exterior is disabled in the room. Babylon may consider the
      // indoor scene complete while its first outdoor shader is compiling.
      const complete = scene.isReady(true) && (!opts.opening || court.ready());
      if (complete || w.ms >= WARM_MAX_MS || w.frames >= WARM_MAX_FRAMES) { warm = null; w.resolve(complete); }
    } catch (err) { warm = null; w.reject(err); }
  }
  engine.runRenderLoop(() => {
    if (disposed) return;
    if (warm) { warmStep(); return; }
    if (!ready) return;
    // Rotation gate: the canvas is covered, so nothing is stepped or drawn. The last frame stays in the buffer.
    if (canvas.dataset.scPaused === "1" || canvas.ownerDocument.hidden) { wasPaused = true; return; }
    if (host?.dataset.view === "flat" && filmTime===null) {
      if(tales?.active)finishMove();
      // Flat play still receives live positions and sound, without paying for a hidden room.
      if (introActive || introPending) {
        introPending = false;
        introUntil = introHold = 0;
        finishIntro();
      }
      wasPaused = true;
      return;
    }
    if (wasPaused) {
      // First frame after the gate lifts. This can run before the ResizeObserver has seen the turned canvas, so the
      // size and framing are refreshed here, and the deferred opening shot starts from the landscape framing.
      wasPaused = false;
      lastRender = 0;
      lastFrame = performance.now();
      engine.resize();
      computeGoal();
      if (introPending) { introPending = false; if (!opts.reducedMotion && !opts.highContrast && view === "seat") startIntro(); else finishIntro(); }
      if (flames) flames.invalidate();
      dirty = true;
    }
    const now = performance.now(), dt = now - lastFrame;
    lastFrame = now;
    const projecting = filmTime !== null;
    // Resizing the backing store clears the previous frame. Only resize
    // before a fresh draw, once the moving matte has returned to the seat.
    if (lowerQuality && !projecting && !tales?.active && !introActive) {
      lowerQuality = false;
      stepDown();
    }
    const moving = !projecting && stepTweens(now);
    const camMoving = projecting || stepCamera(Math.min(dt, 100));
    if(projecting && ending) {
      for(const id of ['sel','selFrame','lastA','lastB','check','dots','rings'])marks[id]?.setEnabled(false);
      epilogue.frame(filmTime,ending.won,ending.viewer);
    } else if(projecting) film.frame(filmTime);
    if (introActive && !introUntil) finishIntro();
    if(tales?.active){tales.shot(view);tales.draw();}
    if (projecting || moving || dirty) footprints?.update(pieces,projecting);
    const active = moving || camMoving || pointers.size > 0;
    const flicker = !opts.reducedMotion;
    if (dt > 2 && dt < 80) frameMs += (dt - frameMs) / 16;
    const stride = TIERS[tierName].idleMs / frameMs;
    if (!idleStride || Math.abs(stride - idleStride) > 0.65) idleStride = Math.max(1, Math.round(stride));
    if (!dirty && !active && (!flicker || ++idleFrames < idleStride)) return;
    idleFrames = 0;
    // Flames and their three lights: one shared signal per flame, from the flame module. The old independent sine
    // flicker and the scaling of the old hearth cards are gone. Under reduced motion the module holds one still and
    // the lights at base level; under high contrast it moves the flames but no light. The time handed over is the
    // time since the last drawn frame, so the idle throttle does not slow the fire.
    if (flames) flames.tick(lastRender ? (now - lastRender) / 1000 : 0);
    court?.update(lastRender ? (now-lastRender)/1000:0, !flicker, opts.highContrast);
    if (flicker) {
      if (marks.checkMat) marks.checkMat.alpha = MARK.checkAlpha * (0.75 + 0.25 * Math.sin(now / 1000 * 3.2));
    } else {
      // Without the module (it failed, or the model has no anchors) the flame lights simply stay at base level.
      if (!flames) for (const k of ["candleL", "candleR", "hearth", "sconce1", "sconce2", "sconce3", "sconce4"]) if (L[k]) L[k].intensity = L[k].metadata.base;
      if (marks.checkMat) marks.checkMat.alpha = opts.highContrast ? 0.85 : MARK.checkAlpha;
    }
    scene.render();
    if (camMoving || moving || dirty || !lastRender) soundField();
    // Reduced motion idles indefinitely, so do not stop on an empty first frame
    // while asynchronous material/shadow shaders are still compiling.
    lastRender = now; dirty = opts.reducedMotion && !scene.isReady(true);
    // Auto step-down: only judge frames rendered back to back while something is animating.
    if (active && !lowerQuality && tierName !== 'low' && now - readyAt > 2500 && dt < 500) {
      slowSum += dt; slowN++;
      if (slowN >= 90) { lowerQuality = slowSum / slowN > 36; slowSum = 0; slowN = 0; }
    }
  });

  // The opening can start on the first frame after the rotation gate.
  function startIntro() {
    const t0 = performance.now();
    if (frameT < 0.5 && L.hearth) {
      // rev 9, portrait: the v5 start pose left the hearth out of a narrow frame. The camera now starts behind the
      // board on the line that runs from the hearth through the board, looking at a point between them, so the
      // fire sits in the upper half and the board in the lower half. Desktop keeps its accepted opening shot.
      const hp = L.hearth.position;
      const dir = board.center.subtract(hp); dir.y = 0; dir.normalize();
      const pos = board.center.add(dir.scale(INTRO.back)); pos.y = board.y + INTRO.up;
      const tg = B.Vector3.Lerp(board.center, hp, INTRO.toHearth); tg.y = board.y + INTRO.aimUp;
      const a = anglesFor(tg, pos);
      cur.alpha = a.alpha; cur.beta = a.beta; cur.radius = a.radius; cur.target.copyFrom(tg);
      introHold = t0 + INTRO_MS.portraitHold;
      introUntil = introHold + INTRO_MS.portraitMove;
    } else {
      cur.alpha = goal.alpha - 0.42;
      cur.beta = Math.min(1.22, goal.beta + 0.62);
      cur.radius = goal.radius * 1.85;
      cur.target.copyFrom(goal.target); cur.target.y += 0.12;
      introHold = t0;
      introUntil = t0 + INTRO_MS.landscape;
    }
    introFrom.alpha = cur.alpha; introFrom.beta = cur.beta; introFrom.radius = cur.radius;
    introFrom.target.copyFrom(cur.target);
    camSnap = false;
    introActive = true; // finishIntro() reports the end, once
  }

  let loading = false;
  async function load() {
    if (disposed || loading) return;
    loading = true;
    emit("loading");
    try {
      if (!imported) { await loadGlb(); imported = true; }
      if (disposed) return;
      // A failed warm-up can be retried with the existing meshes, lights and flame runtime.
      if (!built) setup();
      firstFrameComplete = null;
      built = true; // update() now applies positions and Comfort straight away, so nothing is stale when ready comes
      if (pending) apply(pending[0], pending[1]); else placeAll();
      // Warm the room in the hidden canvas (see warmStep). The interface stays on the playable flat board meanwhile.
      const complete = await new Promise((resolve, reject) => { warm = { ms: 0, frames: 0, last: 0, resolve, reject }; });
      if (disposed) return;
      firstFrameComplete = !!complete;
      if (!complete) console.warn("[shadow-chess] the room was not fully ready after warming; continuing");
      const covered = canvas.dataset.scPaused === "1" || canvas.ownerDocument.hidden;
      if (!covered) { engine.resize(); computeGoal(); }
      // Opening shot: start wide and low enough to see the hearth, the seat and the walls, then settle into the play
      // view. This is how a phone player sees the castle at all; the play view itself keeps the board at full size.
      // Skipped under reduced motion, in high contrast, and on any later reload of the scene. Input is never blocked.
      // It is chosen before the first visible frame is drawn, so that frame is already in the opening pose.
      if (!introDone && opts.opening && !opts.reducedMotion && !opts.highContrast && view === "seat") {
        // Behind the rotation gate nothing is drawn, so the shot is held back until the first frame after it lifts.
        if (canvas.dataset.scPaused === "1") introPending = true; else startIntro();
      }
      introDone = true;
      // The first frame the player will see: complete, and in the pose it will be seen from. Drawn before "ready".
      if (!covered) {
        stepCamera(0);
        if (flames) { flames.invalidate(); flames.tick(0); }
        scene.render();
      }
      ready = true; readyAt = performance.now(); lastFrame = readyAt; dirty = true;
      emit("ready");
      announceView(!userView); // covers a scene that starts in high contrast, and a UI mounted before the scene
      if (onReady) onReady({ tier: tierName, pieces: pieces.length });
      // callbacks.onIntroComplete(): once, when the opening shot ends or is cut short by the player. With no opening
      // shot (reduced motion, high contrast, a reload) it comes straight after onReady. If the shot is waiting behind
      // the rotation gate, it comes after the shot that plays when the gate lifts.
      if (!introActive && !introPending) finishIntro();
    } catch (err) {
      if (disposed) return;
      console.error("[shadow-chess] scene load failed", err);
      fail(err, "Could not load the castle");
    } finally {
      loading = false;
    }
  }
  // Expose update/dispose while the network request is in flight. This lets the
  // first frame use current Comfort settings and makes exit during loading safe.
  void load();

  return {
    update(snapshot, o) {
      if (disposed) return;
      pending = [snapshot, o];
      if (ready || built) apply(snapshot, o); // also while the room is warming, so the first frame is never stale
    },
    resize, impactPan, setFilmTime, endFilm,
    openingReady: () => ready && court.ready(),
    getInfo: () => ({ ready, tier: tierName, assetProfile, glbUrl: GLB_URL, view, pieces: pieces.length, dpr: 1 / engine.getHardwareScalingLevel(), uniformBlockCap, lightBudget, lights: activeLights.slice(), maxLightsPerMaterial: activeMax,
      seatFraming, // r6c: "approved", "hearth-r6c", or "approved (candidate rejected: board N% of approved)"
      flames: flames ? flames.info() : null, flameNote, introComplete: introSignalled,
      warming: !!warm, firstFrameComplete }), // r7 ready fix: null until ready; false if the warm-up limit was reached
    dispose() {
      if (disposed) return;
      disposed = true;
      if (warm) { const w = warm; warm = null; w.resolve(false); } // lets a load that is still warming finish and stop
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", noMenu);
      canvas.removeEventListener("shadowchess:view", onView);
      canvas.removeEventListener("shadowchess:skip", skipShot);
      canvas.removeEventListener("shadowchess:retry", onRetry);
      if (ro) ro.disconnect();
      engine.onContextLostObservable.remove(ctxLost);
      engine.onContextRestoredObservable.remove(ctxBack);
      engine.stopRenderLoop();
      pointers.clear(); meshToPiece.clear(); pieces.length = 0;
      // Chromium can still be resolving parallel program links after the last
      // draw. Keep *all* borrowers of those programs alive until the import,
      // BRDF decode and effect compilation have drained. Never block exit.
      const deadline = performance.now() + WARM_MAX_MS;
      function releaseGraphics() {
        const brdf = scene.environmentBRDFTexture;
        const pendingGpu = (loading && !imported) || (brdf && !brdf.isReady()) || !engine.areAllEffectsReady();
        if (pendingGpu && performance.now() < deadline) {
          setTimeout(releaseGraphics, 32);
          return;
        }
        try {
          flames?.dispose();
          epilogue?.dispose?.();
          film?.dispose?.();
          tales?.dispose();
          lens?.dispose();
          oldFlameMeshes.length = 0;
          glow?.dispose();
          shadowGen?.dispose();
        } finally {
          try { scene.dispose(); } finally { engine.dispose(); }
        }
      }
      // Allow queued frame and driver callbacks to retire first, including
      // the last queued callbacks of a hidden tab that won't get another RAF.
      setTimeout(releaseGraphics, 66);
    },
  };
}
