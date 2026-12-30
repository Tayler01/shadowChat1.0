import { loadingScreen } from "./loading.js";

// Shadow Chess - browser UI. Presentation only: every decision is a handler call.
// Clockless by design: this version has no time controls, so no clocks are shown anywhere.
//
// mountChessUI(root, handlers) -> { canvas, opening, setOpening(on), update(model), dispose() }
// Optional extras this module understands but does not require:
//   handlers.onCancelPromotion()            -> shows a Cancel button in the promotion sheet
//   handlers.deviceClass ("phone"|"desktop", or a function returning one) -> overrides phone detection for the
//                                              rotation gate (tests, or a host that already knows). Absent: detected.
//   model.pairing ('waiting'|'paired')      -> authoritative online seat state; drives all waiting/opponent wording
//   model.matchLink (string)                -> invite link, shown in the Game sheet only while pairing is 'waiting'
//   model.reducedMotion / model.highContrast -> shared Comfort preferences, passed in by the controller
//   model.errorKind ('game'|'scene'|null)   -> how model.error is presented; see errorText()
// Canvas side-channel with scene.js is documented at the top of scene.js.
//
// Landscape revision ("Vigil" interface):
//   - Layout is chosen from the game's own box, not from the device: data-layout = "land" (short and wide: rails left
//     and right of the stage), "wide" (top bar and a right rail) or "tall" (top bar and a bottom tray).
//   - Phones play in landscape only. A phone held upright gets the rotation gate: a modal screen over the whole game.
//     The match is untouched underneath; turning sideways removes the gate at once, turning upright restores it.
//     While the gate is up the rest of the game is inert, the canvas is locked (data-sc-locked) and the scene is told
//     to stop drawing (data-sc-paused).
//   - The optional "Full screen, sideways" button is offered only where the Fullscreen and ScreenOrientation.lock
//     APIs both exist. It runs from the tap itself, a rejection is handled, and only what this game acquired is
//     released (on exit, on dispose, and when the browser leaves full screen by itself).


const NAME = { K: "king", Q: "queen", R: "rook", B: "bishop", N: "knight", P: "pawn" };
// A lantern, a crown, a harp, a standard and a waning moon. These are
// decorative. The visible mood names also label the native radio controls.
const SCORES = [
  { id: "vigil", name: "Vigil", seal: "M8 27h16M11 24h10M9 10l7-5 7 5-2 2v10l-2 2h-6l-2-2V12ZM11 12h10M14 6a3 3 0 1 1 4 0M16 21c-4 0-2-4 0-7 0 2 5 7 0 7ZM4 16h3m18 0h3M6 8l2 2m16 0 2-2" },
  { id: "epic", name: "Epic", seal: "M4 10l7 5 5-9 5 9 7-5-3 11H7ZM7 24h18M9 27h14M16 13l2 3-2 3-2-3ZM8 14l2 4m14-4-2 4M16 2v1M9 5l1 2m13-2-1 2" },
  { id: "relaxed", name: "Relaxed", seal: "M5 7q2-6 9-2t10 0l3 2-2 4v14l2 2H15C9 25 5 18 5 7ZM6 7q4-2 9 1t10 0M8 7q1 11 9 18h8M13 8v10m4-8v12m4-12v15M11 27h17" },
  { id: "battle", name: "Battle", seal: "M8 29V4l2-2 2 2-2 2M5 7h22M11 8v12l7 6 7-6V8M14 8v10l4 4 4-4V8M18 10v8m-2-5h4M6 11v7l-2 3" },
  { id: "melancholy", name: "Melancholy", seal: "M17 4a12 12 0 1 0 11 17A13 13 0 0 1 17 4ZM9 13q-3 8 5 11M23 5l1 4 4 1-4 1-1 4-1-4-4-1 4-1ZM16 15v4m-2-2h4" },
];
const DIFFS = [
  { id: "beginner", name: "Page", note: "Gentle" },
  { id: "casual", name: "Squire", note: "Casual" },
  { id: "challenging", name: "Captain", note: "Challenging" },
  { id: "strongest", name: "Castellan", note: "Strongest" },
];
const PROMO = [["q", "Q", "Queen"], ["r", "R", "Rook"], ["b", "B", "Bishop"], ["n", "N", "Knight"]];
const STATUS_TEXT = {
  loading: "Setting the board…", pending: "Sending your move…", rejected: "That move was not accepted",
  thinking: "Opponent is thinking…", waiting: "Waiting for an opponent…", recovering: "Restoring the game…",
  reconnecting: "Reconnecting…",
};
const CLAIM_TEXT = [[/three|repet/i, "Threefold repetition"], [/fifty|50/i, "Fifty-move rule"], [/insufficient/i, "Insufficient material"]];
const VIEWS = [["seat", "3D"], ["top", "Overhead"], ["flat", "2D"]];
// Layout and gate thresholds (CSS px).
const LAND_MAX_HEIGHT = 540;   // a box wider than tall and shorter than this uses the two-rail landscape layout
const WIDE_MIN_WIDTH = 1024;   // otherwise, at or above this width the right rail is used
const PHONE_SHORT_SIDE = 600;  // a touch-first device whose shorter viewport side is below this is a phone

// Icons are authored here as stroke paths on a 24 x 24 grid. Nothing is fetched.
const ICON = {
  back: ["M20 12H4", "M11 5L4 12L11 19","M14 9L11 12L14 15", "M16 9L19 12L16 15"],
  eye: ["M2.5 12Q12 1 21.5 12Q12 23 2.5 12Z", "M12 8.8a3.2 3.2 0 1 0 0 6.4a3.2 3.2 0 1 0 0-6.4Z","M12 4V2M12 20V22M6 6L4 4M6 18L4 20M18 6L20 4M18 18L20 20"],
  tower: ["M6 20h12", "M7.5 20v-9.5", "M16.5 20v-9.5", "M5 10.5h14", "M5 10.5V5h3v2h2.5V5h3v2H16V5h3v5.5"],
  scales: ["M12 4v16", "M7.5 20h9", "M5 7h14", "M5 7l-2.5 6a2.5 2.5 0 0 0 5 0L5 7", "M19 7l-2.5 6a2.5 2.5 0 0 0 5 0L19 7"],
  flag: ["M6 21V4", "M6 5h11l-2.5 3.5L17 12H6"],
  play: ["M7 4.5v15l12-7.5z"],
  notes: ["M9 18V6l11-3v12","M9 10l11-3","M9 18c0 3.4-6 4-6 1 0-2.8 6-4 6-1zM20 15c0 3.4-6 4-6 1 0-2.8 6-4 6-1z"],
  hearth: ["M12 21C5 21 2 14 7 8c0 3 1 4 2 4 4-4 0-8 3-10 0 3 5 5 5 10l2-3c3 8-2 12-7 12Z", "M10 20q-1-2 2-6 4 4 1 7"],
  forward: ["M5 6l6 6-6 6M12 6l6 6-6 6"],
  // Sound controls (audio revision): a horn-shaped speaker with waves, the same crossed out, a note, a flame.
  soundOn: ["M4 9.5h3.5L12 6v12l-4.5-3.5H4z", "M15.5 9.2a4 4 0 0 1 0 5.6", "M18 6.8a7.6 7.6 0 0 1 0 10.4"],
  soundOff: ["M4 9.5h3.5L12 6v12l-4.5-3.5H4z", "M16 9.5l5 5", "M21 9.5l-5 5"],
  crest: ["M12 2.5l8 2.5v6.5c0 5-3.4 8.3-8 10-4.6-1.7-8-5-8-10V5l8-2.5z", "M9.2 16v-5", "M14.8 16v-5", "M8.6 16h6.8", "M8.4 11V8.2h1.7v1.2h1.1V8.2h1.6v1.2h1.1V8.2h1.7V11z"],
};
const SVGNS = "http://www.w3.org/2000/svg";
// The public plain-text attribution notice for the filmed hearth fire (same site, no external request).
const CREDIT_NOTICE_URL = "/games/shadow-chess/licenses/fire-texture-ATTRIBUTION.txt";

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === "class") el.className = v; else if (k === "text") el.textContent = v; else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids) if (kid != null) el.append(kid);
  return el;
}
function s(tag, attrs, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const k in attrs || {}) el.setAttribute(k, attrs[k]);
  for (const kid of kids) if (kid != null) el.append(kid);
  return el;
}
function icon(name, cls) {
  const svg = s("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round", "stroke-linejoin": "round", focusable: "false" },
    ...ICON[name].map((d) => s("path", { d })));
  return h("span", { class: "sc-ico" + (cls ? " " + cls : ""), "aria-hidden": "true" }, svg);
}
function scoreSeal(path) {
  return s("svg", { class: "sc-score-seal", viewBox: "0 0 52 66", fill: "none",
    stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" },
  s("path", { d: "M3 53V25Q3 12 26 2Q49 12 49 25V53L26 64ZM6 51V25Q6 14 26 6Q46 14 46 25V51L26 60Z", opacity: ".68" }),
  s("path", { d: "M26 10l2 3-2 3-2-3ZM26 50l3 3-3 3-3-3ZM10 46l9 5-6-1ZM42 46l-9 5 6-1Z", fill: "currentColor" }),
  s("path", { d: path, transform: "translate(10 17)", "stroke-width": "1.55" }));
}
// Rotation-gate emblem: an upright phone (ghosted), the same phone on its side holding a small board, and the turn.
function gateArt() {
  const board = s("g", { class: "sc-ga-board" });
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if ((r + c) % 2 === 0) board.append(s("rect", { x: 91 + c * 9, y: 50 + r * 9, width: 9, height: 9 }));
  const svg = s("svg", { viewBox: "0 0 170 112", fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round", focusable: "false" },
    s("rect", { class: "sc-ga-ghost", x: 18, y: 12, width: 46, height: 88, rx: 8 }),
    s("path", { class: "sc-ga-ghost", d: "M35 20h12" }),
    s("path", { class: "sc-ga-turn", d: "M58 8c26-6 52 2 64 22" }),
    s("path", { class: "sc-ga-turn", d: "M122 30l-11-3M122 30l2-11" }),
    s("rect", { class: "sc-ga-phone", x: 60, y: 40, width: 98, height: 56, rx: 8 }),
    s("rect", { class: "sc-ga-screen", x: 68, y: 46, width: 82, height: 44, rx: 3 }),
    board,
    s("rect", { class: "sc-ga-frame", x: 91, y: 50, width: 36, height: 36 }),
    s("path", { class: "sc-ga-phone", d: "M64 62v12" }));
  return h("div", { class: "sc-gate-art", "aria-hidden": "true" }, svg);
}
// Engraved Staunton profiles for the flat board and promotion choices. Each
// profile has a silhouette, the cuts on its dark side and the fine incisions
// on its face. The two armies use the same dies with different enamels.
const DIES = {
  P: [
    "M17 50Q26 44 26 35L23 33V30L26 29A10 10 0 1 1 38 29L41 30V33L38 35Q38 44 47 50Z",
    "M35 13A9 9 0 0 1 34 29H29Q40 25 35 13M32 35H37Q37 44 45 49H35Q37 43 32 35",
    "M25 30H39M25 34H39",
    "M26 19Q27 16 31 15M30 38Q29 43 25 46",
  ],
  R: [
    "M14 9H22V16H28V9H36V16H42V9H50V23L44 29L43 43L48 50H16L21 43L20 29L14 23Z",
    "M44 11H48V22L42 28L41 43L46 49H32L36 43L37 29L40 23H44ZM32 11H35V17H32Z",
    "M15 23H49M20 28H44M21 43H43M30 39V34Q30 30 32 30Q34 30 34 34V39",
    "M18 12V19H30M24 31V40",
  ],
  B: [
    "M18 50Q26 44 25 35Q20 35 21 31L24 30Q13 23 29 12A5 5 0 1 1 35 12Q51 23 40 30L43 31Q44 35 39 35Q38 44 46 50Z",
    "M35 14Q49 25 38 29H33Q43 24 35 14M33 35H38Q37 44 44 49H34Q36 43 33 35",
    "M24 30H40M24 34H40M26 16L34 24",
    "M24 24L26 27M29 37L25 46M31 7H32",
  ],
  N: [
    "M15 50Q16 41 27 35Q33 31 31 26L26 29L22 29L16 36L10 34L8 29L15 22L16 18L23 14L21 5L30 11L35 6L36 12Q50 15 55 34L50 31L53 42L48 40L48 50Z",
    "M37 15Q49 20 51 30L46 27L50 38L44 34L46 47H31Q48 36 37 15M12 31L19 25L23 27L15 34L11 33Z",
    "M20 21L25 18L23 21ZM36 13Q45 26 40 40M31 27Q34 26 35 23M13 30L15 29M22 47L36 38",
    "M19 17L26 14L29 15M19 45Q25 40 29 38M35 18Q37 20 37 25",
  ],
  Q: [
    "M11 19L23 26L21 12L29 24L32 9L36 24L43 12L41 26L53 19L44 33Q46 37 41 38Q41 43 48 50H16Q23 43 23 38Q18 37 20 33Z",
    "M43 28L51 22L42 33H35L38 29L42 17L40 28ZM34 38H40L45 49H33Q37 44 34 38",
    "M20 33Q32 29 44 33M22 37Q32 34 42 37M23 42H41",
    "M24 29L28 28M26 44L22 48",
    [[10,17],[20,10],[32,7],[44,10],[54,17]],
  ],
  K: [
    "M29 13V10H24V6H29V2H35V6H40V10H35V13L39 19Q52 14 52 24Q52 29 43 34Q46 38 41 39Q41 44 48 50H16Q23 44 23 39Q18 38 21 34Q12 29 12 24Q12 14 25 19Z",
    "M43 19Q54 20 48 27L41 32L35 31Q47 27 43 19M35 39H40L45 49H35Q37 46 35 39",
    "M24 19Q32 22 32 31Q32 22 40 19M21 34Q32 30 43 34M22 38Q32 35 42 38",
    "M17 24Q18 21 21 22M28 40L23 47",
  ],
};
function engraved(type) {
  const [face, shade, cuts, glint, jewels] = DIES[type];
  const svg = s("svg", { viewBox: "0 0 64 64", class: "sc-man", "aria-hidden": "true", focusable: "false",
    "stroke-linejoin": "round", "stroke-linecap": "round", fill: "var(--ivory)", stroke: "var(--edge)", "stroke-width": 2.4 },
    s("path", { d: face }),
    s("path", { d: shade, stroke: "none", fill: "var(--shadow)" }),
    s("path", { d: cuts, fill: "none", stroke: "var(--carve)", "stroke-width": type === "P" ? 2 : 2.35 }),
    s("path", { d: glint, fill: "none", stroke: "var(--lit)", "stroke-width": 2.5 }),
    s("path", { d: "M16 49Q32 46 48 49L49 52Q54 53 54 59Q32 62 10 59Q10 53 15 52Z" }),
    s("path", { d: "M15 52Q32 50 49 52M18 57H41", fill: "none", stroke: "var(--carve)", "stroke-width": 1.9 }),
    s("path", { d: "M38 54L48 53L52 58L35 59Z", stroke: "none", fill: "var(--shadow)" }));
  for (const [cx, cy] of jewels || []) svg.append(s("circle", { cx, cy, r: 3.35, fill: "var(--lit)", "stroke-width": 2 }));
  return svg;
}

// Hand-drawn heraldry, using a three-ink palette and no global paint-server IDs.
// The ivory court rides under the knight. The opposing court bears a rising
// firebird, recognizable by its two raised wings even in the narrow rail.
function arms() {
  const path = (d, fill = "none", stroke = "none", width = 1) => s("path", { d, fill, stroke, "stroke-width": width });
  const svg = s("svg", { viewBox: "0 0 64 72", fill: "none", "stroke-linejoin": "round", "stroke-linecap": "round", focusable: "false" },
    path("M5 15L17 13 32 8 47 13 59 15 57 39Q55 56 32 68Q9 56 7 39Z", "#654328", "#291908", 3),
    path("M5 14L17 12 32 7 47 12 59 14 57 37Q55 54 32 66Q9 54 7 37Z", "#d5a454", "#ffe9ac", 1.4),
    path("M9 17Q21 15 32 11Q43 15 55 17L53 37Q51 52 32 62Q13 52 11 37Z", "var(--field)", "#453019", 1.2),
    path("M13 20L15 38Q17 49 32 58Q47 49 49 38L51 20Q41 18 32 15Q23 18 13 20Z", "none", "#ac8443", .85),
    path("M11 5L23 10L21 3L28 8L32 1L36 8L43 3L41 10L53 5L48 14L32 10L16 14Z", "#e9c16f", "#49331c", 1),
    path("M15 9L18 12L32 8L46 12L49 9", "none", "#fff1b6", 1.6),
    s("g", { class: "sc-charge-knight" },
      path("M26 21L31 24L29 18L34 22Q46 24 48 41L44 38L46 45L42 43L43 47H23Q24 42 30 39Q35 36 33 31L29 33L27 33L22 38L17 35L21 30L22 27L27 24Z", "var(--charge)", "var(--outline)", .85),
      path("M24 29L29 26L27 29ZM19 34L22 32L21 34ZM35 24Q43 25 45 37Q42 30 38 29Q42 34 40 41Q38 35 36 33Q38 39 30 43Q39 35 35 24", "var(--outline)"),
      path("M23 49H42M26 52H39", "none", "var(--charge)", 1.8)),
    s("g", { class: "sc-charge-phoenix" },
      ...["translate(0 0)", "translate(64 0) scale(-1 1)"].map(transform => s("g", { transform },
        path("M33 34Q29 32 25 26L16 21Q17 27 22 30L16 28Q18 34 23 35L18 35Q21 40 26 39L22 42L29 41L25 46L29 45L28 50L33 45Z", "#dc872c", "#ffdd86", .85),
        path("M18 24L25 28L29 34L25 31ZM19 31L28 36L22 34ZM22 37L29 38L24 39Z", "#fff0bc"),
        path("M20 28L28 35M21 34L27 37M25 40L29 39", "none", "#7a2610", .85))),
      path("M32 54L28 35L32 30L30 26L26 27L29 23L34 22L38 19L36 24L38 27L35 26L37 35L34 44Z", "#ffdc8a", "#a44e19", .85),
      path("M31 24L34 23L32 26ZM30 35L33 32L35 36L32 44Z", "#761823")),
    path("M5 20L2 19L4 31L6 29M59 20L62 19L60 31L58 29", "#c49349"));
  // A cut-brass mantle behind the escutcheon. Keep strokes broad enough to
  // survive the phone-size miniature, then add the finer incisions above.
  for (const mirror of ["translate(0 0)", "translate(64 0) scale(-1 1)"]) {
    const half = s("g", { transform: mirror },
      path("M7 16C-6 18-7 14-12 9C-14 22-8 23-4 26C-15 27-16 35-12 42C-10 34-6 33-3 35C-10 39-8 53-3 57C-5 52-2 50 1 49C-1 56 5 64 16 65C11 61 12 58 14 57Q21 71 32 68L32 63L11 42L8 19Z", "#6c4222", "#190f0c", 2),
      path("M7 16Q-6 23-12 10Q-11 21 0 25Q-17 27-12 40Q-11 31-2 32Q-10 42-4 55Q-4 47 3 45Q2 62 16 64Q8 59 13 53Q23 70 32 66", "none", "#e3af58", 2.2),
      path("M-7 20L3 25Q-12 26-11 33Q-8 29-3 30Q6 32-1 40L3 37Q-6 45-4 50Q-2 45 4 43Q3 56 10 59Q6 52 12 48L13 44Z", "#ad7541"),
      path("M-12 13Q-8 21-1 21M-12 34Q-10 29-2 30M-5 45Q-4 41 1 37M5 50Q6 58 10 59M19 60Q21 66 33 67", "none", "#fff1bb", 1.3),
      path("M-6 11Q-9 3 5 6L10 13Q1 15-5 8Q3 18-6 11Z", "#ba8038", "#3b2013", 1.3));
    svg.prepend(half);
  }
  svg.append(
    path("M7 15L28 8L15 14L10 17L12 38L18 49L9 39ZM31 65L48 50L53 40L55 20L58 16L55 40L49 52Z", "#fff5c2"),
    path("M33 12L54 18L52 37Q48 50 32 60Z", "#00000028"),
    path("M11 6L16 13L31 9L48 13L53 6L40 10L42 3L36 8L32 1L28 8L22 3L24 10Z", "#cc9144", "#f9d48a", .7),
    path("M32 2L36 8L32 10L28 8Z", "#651218", "#ffefba", .9),
    path("M32 3L29 8L32 6Z", "#ffbdd0"),
    path("M12 6L17 11L23 11M39 11L47 11L51 7M13 16L23 13", "none", "#fffadc", 1),
    path("M31 54L35 57L32 60L29 57Z", "#fedc92"));
  return h("span", { class: "sc-swatch", "aria-hidden": "true" }, svg);
}

// A miniature of the two courts, drawn only for a finished game. The cloth
// belongs to the winner. A truce seats the two banners at the same height.
function illuminations(outcome, verdict) {
  const draw = verdict === "draw";
  const winner = draw ? "" : side(outcome);
  const gold = "url(#sc-leaf-gold)", jewel = "var(--sc-jewel)";
  const path = (d, fill, stroke = "none", width = 1) =>
    s("path", { d, fill, stroke, "stroke-width": width, "stroke-linejoin": "round" });
  const pair = (width, make) => ["", "translate(" + width + " 0) scale(-1 1)"].map(transform =>
    s("g", { transform }, ...make()));
  const glint = (x, y, r) => s("g", { transform: "translate(" + x + " " + y + ") scale(" + r + ")" },
    path("M0 -1L.18 -.18L1 0L.18 .18L0 1L-.18 .18L-1 0L-.18 -.18Z", "#fff3c0"));
  // The high chapel, a row of lit lancets and two ranks of crenellated walls.
  const hall = s("svg", { class: "sc-vista", viewBox: "0 0 520 160", preserveAspectRatio: "none" },
    path("M0 143V47L51 87L82 57L96 71L129 42L153 63L163 54L197 75L264 45L293 66L323 39L339 60L361 34L391 61L405 49L428 68L470 53L520 92V160H0Z", "#100f20a8"),
    path("M0 135V78L75 102L105 77L114 82L139 73L182 97L292 89L334 114L386 83L415 101L468 83L520 110V160H0Z", "#080a16b3"),
    ...pair(520, () => [
      path("M0 160V54H7V42H14V52H20V42H27V75H34V62H28L44 9L60 62H54V96H68V83H79V94H94V84H100V110H123V87H117L131 42L145 87H139V113H148V100H154V114H164V83L174 67L185 83V121H194V109H203V121H216V116H223V125L260 132V160Z", "#0c0c14", "#b2784363"),
      path("M31 61L44 16V61ZM38 63H44V128H35ZM119 86L131 49V86ZM124 89H131V131H124Z", "#7851335a"),
      path("M44 10V3L67 9L44 13ZM131 44V31L146 34L131 39Z", "#aa5831"),
      path("M41 81V73L44 68L47 73V81ZM40 110V100L43 94L46 100V110ZM127 105V98L130 94L133 98V105ZM171 98V90L174 85L177 90V98Z", "#ffc66e"),
      path("M43 68V82M42 97V111M130 95V106M174 87V99", "none", "#62351a", 1.5),
      path("M0 160V114H10V104H22V114H32V105H41V118H53V107H63V119L135 138L172 124L201 148L260 150V160Z", "#060609", "#76452b", .8),
      path("M15 140V127L19 122L23 127V140ZM36 144V130L40 125L44 130V144ZM163 142V135L166 132L169 135V142Z", "#d6843e"),
      glint(72,25,4), glint(110,40,3), glint(154,25,5), glint(167,13,2), glint(115,16,2),
    ]));
  const metal = s("linearGradient", { id: "sc-leaf-gold", x1: "0%", x2: "91%", y1: "0%", y2: "72%" },
    ...["#b86b29", "#fff7c7", "#dfac50", "#804016", "#ffd984", "#fff4b5", "#b86f2a"].map((color,i) =>
      s("stop", { offset: i/6, "stop-color": color })));
  const device = s("svg", { class: "sc-diadem", viewBox: "0 0 254 160", fill: "none" },
    s("defs", {}, metal),
    // Gilt compass rose, chased petals and a ring of tiny beads.
    s("circle", { cx:127, cy:78, r:66, fill:"#100c14c9", stroke:gold, "stroke-width":2 }),
    s("circle", { cx:127, cy:78, r:62, stroke:"#d39e57", "stroke-dasharray":"1 4", "stroke-width":2 }),
    s("circle", { cx:127, cy:78, r:57, fill:jewel, "fill-opacity":.29, stroke:gold }),
    ...Array.from({ length: 12 }, (_,i) => s("g", { transform:"rotate(" + i*30 + " 127 78)" },
      path("M127 23L137 47L127 66L117 47Z", "#deb55914", "#eac58b53", .8),
      path("M127 25L131 36L127 40L123 36Z", gold))),
    ...pair(254, () => [
      path("M121 147Q26 131 33 29Q12 134 121 151Z", gold, "#3d1e0c", .8),
      ...Array.from({ length: 7 }, (_,i) => s("g", { transform:"rotate(" + (8-i*12) + " 127 53)" },
        path("M34 69Q18 65 10 42Q26 47 34 69M35 64Q33 46 51 35Q49 52 35 64Z", gold, "#4a2614", 1.1),
        path("M16 50Q30 62 34 69M46 44L36 61", "none", "#854122", 1.1))),
      glint(51,24,5), glint(69,10,3), glint(35,112,4),
    ]));
  if (draw) {
    device.append(
      path("M124 46L127 31L130 46L130 107L147 114H107L124 107ZM75 57Q86 47 102 51T127 47Q140 53 152 51T179 57L173 60Q161 53 151 57T127 55Q114 60 103 57T81 60Z", gold, "#421d08", 1.4),
      ...pair(254, () => [
        path("M65 89L84 55L102 89M84 58V89", "none", "#f6ca79", 1.8),
        path("M63 88Q82 119 105 88Z", gold, "#54240e", 1.5),
        path("M67 89H102", "none", "#fff6be", 2),
      ]));
  } else {
    const crown = s("g", { class: "sc-coronet", transform: verdict === "loss" ? "translate(6 1) rotate(14 127 87)" : "" },
      path("M54 45Q127 16 200 45L181 105Q127 120 73 105Z", "#250c12", "#ac6937", 1.4),
      path("M64 55Q127 32 190 55L181 94Q127 78 73 94Z", jewel),
      ...pair(254, () => [
        path("M71 103L50 40L76 61L84 83L91 52L83 28L101 43L106 67L127 82V102Z", gold, "#582714", 1.4),
        path("M61 54L77 71L79 89ZM93 45L99 55L100 76L94 68Z", "#7a3418"),
        path("M66 64L74 71L76 80ZM95 53L99 66L94 61Z", "#ffeaaa"),
        path("M71 94Q74 66 88 81Q92 72 105 80L112 89Q90 92 71 94Z", "#d08a35", "#ffdc90", 1.3),
        path("M52 28L61 39L52 50L43 39ZM86 18L94 29L86 39L78 29Z", gold, "#461f09", 1.4),
        path("M52 33L56 39L52 44L48 39ZM86 22L90 29L86 35L82 29Z", jewel),
        glint(49,34,5), glint(84,25,4),
      ]),
      path("M127 12L142 39L135 63C145 45 162 52 153 66Q148 56 136 76L143 86H111L118 76Q106 56 101 66C92 52 109 45 119 63L112 39Z", gold, "#603318", 1.8),
      path("M127 24L134 40L127 57L120 40Z", jewel, "#ffe7a2", 1.7),
      path("M127 26L128 36L122 41Z", "#ffe4bf"),
      path("M68 87Q127 70 186 87L181 112Q127 98 73 112Z", gold, "#52280c", 1.7),
      path("M72 91Q127 77 182 91L180 105Q127 92 74 105Z", "#5d2d12", "#fff1af", 1.8),
      ...[80,95,110,144,159,174].map(cx=>s("circle", { cx, cy:89+Math.pow((cx-127)/17,2), r:3.5, fill:gold, stroke:"#502709" })),
      path("M127 70L144 89L127 108L110 89Z", gold, "#4d250c", 2),
      path("M127 77L138 89L127 100L116 89Z", jewel, "#fff3b8", 1.4),
      path("M127 79L124 87L118 89Z", "#fff0bd"),
      glint(124,79,8), glint(75,86,4));
    device.append(crown);
  }
  device.append(path("M127 131L142 145L127 158L112 145Z", gold, "#402008", 1.3),
    path("M127 137L136 145L127 153L118 145Z", jewel), glint(122,141,5));
  const standard = c => h("span", { class: "sc-standard", "data-piece": c, "data-lowered": winner && winner !== c ? "1" : "" }, arms());
  return h("div", { class:"sc-honour", "aria-hidden":"true" }, hall, standard("w"), standard("b"), device);
}

// A small openwork quatrefoil binds the ends of the route ribbon to the stage.
function stud(orientation) {
  const stem = "M13 13Q2 11 4 6Q6 2 11 10Q9 1 13 1Q17 1 15 10Q20 2 22 6Q24 11 13 13";
  const body = s("svg", { viewBox: "0 0 26 26", fill: "#91552a", stroke: "#f9d188", "stroke-width": 1.25, focusable: "false" },
    s("path", { d: stem }), s("path", { d: stem, transform: "rotate(180 13 13)" }),
    s("rect", { x: 8, y: 8, width: 10, height: 10, fill: "#331011", transform: "rotate(45 13 13)" }),
    s("path", { d: "M13 8L18 13L13 18L8 13Z", fill: "#c4402f", stroke: "#180b07" }),
    s("path", { d: "M13 9L10 13L13 14Z", fill: "#ffe5ac", stroke: "none" }));
  return h("span", { class: "sc-stud sc-" + orientation, "aria-hidden": "true" }, body);
}

// Layered skyline at the foot of the scoresheet. Drawn only once for each game.
function citadel() {
  const svg = s("svg", { viewBox: "0 0 260 106", fill: "none", stroke: "currentColor", "stroke-width": 1, "stroke-linejoin": "round", focusable: "false" },
    s("circle", { cx: 137, cy: 52, r: 38, opacity: .35 }),
    s("circle", { cx: 137, cy: 52, r: 41, opacity: .18, "stroke-dasharray": "1 3" }),
    s("path", { d: "M3 83L25 66 34 68 60 38 68 49 77 51 94 68 135 33 165 56 192 33 213 61 222 57 257 84M26 76L59 42 54 56 64 53 67 67M191 38L181 59 195 50 211 71M119 31L101 26M73 32H116M50 28H82M159 38H179M165 34H202", opacity: .4 }),
    s("path", { d: "M49 89L77 71 87 69V53H83L91 32 99 53H95V62H102V40L109 24 116 40V47H123V32L132 10 141 32V48H147V39L153 25 160 39V60H166V53H162L170 32 178 53H174V70L190 74 213 90", fill: "#10161e" }),
    s("path", { d: "M132 10V1Q139 6 146 3L143 7 146 10 132 8M124 32H140M103 40H115M148 39H159M87 53H95M165 53H175M110 29L108 40M132 17L129 32M123 47H148M136 36V43M128 36V43M111 45V51M151 45V51M92 57V62M169 57V62M81 77V66H86V69H92V66H97V69H102V66H106V54H111V57H116V54H121V57H126V54H131V57H136V54H141V57H146V54H151V57H156V54H160V66H165V69H170V66H175V69H180V65H185V79M106 66V77M160 66V77M118 76V65M148 76V65M125 84V74Q125 68 133 64Q141 68 141 74V84M61 85L96 74 114 77 126 84M140 84L154 76 169 74 199 85M35 91H118M140 91H223M81 95H121M142 95H189M127 83L116 87 141 91 112 99", fill: "none" }),
    s("path", { d: "M83 73H105M107 61H160M161 73H184M87 78L71 85 94 80M178 78L188 84 168 80M111 71V65M155 71V65M132 35V43", opacity: .55 }),
    s("path", { d: "M65 15L67 19L71 20L67 21L65 25L64 21L60 20L64 19ZM210 21L212 26L216 27L212 28L210 32L209 28L205 27L209 26ZM25 47V51M23 49H27M236 42V46M234 44H238", fill: "currentColor", "stroke-width": .5 }));
  return h("div", { class: "sc-citadel", "aria-hidden": "true" }, svg);
}

function parseFen(fen) {
  const map = new Map();
  if (typeof fen !== "string") return map;
  const rows = fen.split(" ")[0].split("/");
  for (let i = 0; i < rows.length && i < 8; i++) {
    let f = 0;
    for (const ch of rows[i]) {
      if (ch >= "1" && ch <= "8") { f += Number(ch); continue; }
      const up = ch.toUpperCase();
      if (NAME[up] && f < 8) map.set("abcdefgh"[f] + (8 - i), { c: ch === up ? "w" : "b", t: up });
      f++;
    }
  }
  return map;
}
function normTargets(list) {
  const out = new Map();
  for (const e of list || []) {
    const sq = typeof e === "string" ? (e.length >= 4 ? e.slice(2, 4) : e) : e && e.to;
    if (typeof sq === "string") out.set(sq, out.get(sq) || !!(e && e.capture));
  }
  return out;
}
const human = (s) => String(s || "").replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
const claimLabel = (r) => { for (const [re, t] of CLAIM_TEXT) if (re.test(r)) return t; return human(r); };
const side = (c) => (c === "b" || c === "black" ? "b" : "w");

// Reconcile the full record with the current position instead of accumulating
// local capture events. Only the authority decides whether moves are legal.
// A new seat, an undo or a replacement line therefore needs no special reset.
const TROOPS = ["Q", "R", "B", "N", "P"];
const VALUE = { Q: 9, R: 5, B: 3, N: 3, P: 1, K: 0 };
function inventory(snapshot, history, board) {
  if (typeof snapshot?.fen !== "string" || !Array.isArray(history) || !history.length) return null;
  const log = snapshot.history;
  if (log && log !== history && (log.length !== history.length || history.some((san, i) => log[i] !== san))) return null;
  const fields = snapshot.fen.split(" ");
  if (fields.length !== 6 || !["w", "b"].includes(snapshot.turn) || fields[1] !== snapshot.turn) return null;
  const plies = (Number(fields[5]) - 1) * 2 + (snapshot.turn === "b" ? 1 : 0);
  if (history.length !== plies || snapshot.revision !== plies) return null;
  const seat = () => ({
    missing: { Q: 1, R: 2, B: 2, N: 2, P: 8 }, kings: 0, value: 0, captures: 0, promotionGain: 0,
  });
  const w = seat(), b = seat();
  for (const [i, san] of history.entries()) {
    // Our authority supplies SAN. Incomplete or unrelated historic positions
    // have no trustworthy capture list. Suppress the entire display for those.
    if (typeof san !== "string" || !/^(?:O-O(?:-O)?|(?:[KQRBN][a-h]?[1-8]?x?|[a-h]x)?[a-h][1-8](?:=[QRBN])?)[+#]?$/.test(san)) return null;
    const player = i % 2 ? b : w;
    if (san.includes("x")) player.captures++; // includes en passant
    const promotion = san.indexOf("=");
    if (promotion !== -1) {
      if (san[promotion - 1] !== (player === w ? "8" : "1") || player.missing.P === 0) return null;
      const piece = san[promotion + 1];
      player.missing.P--;
      player.missing[piece]++;
      player.promotionGain += VALUE[piece] - 1;
    }
  }
  if (!w.captures && !b.captures) return null;
  for (const { c, t } of board.values()) {
    const owner = c === "w" ? w : b;
    if (t === "K") owner.kings++;
    else if (--owner.missing[t] < 0) return null;
    owner.value += VALUE[t];
  }
  for (const player of [w, b]) {
    const opponent = player === w ? b : w;
    if (player.kings !== 1 || TROOPS.reduce((n, piece) => n + opponent.missing[piece], 0) !== player.captures) return null;
    player.taken = opponent.missing;
    player.ahead = Math.max(0, player.value - opponent.value);
    player.groups = TROOPS.filter(t => player.taken[t]);
    player.figures = player.groups.map(t => t.repeat(player.taken[t])).join("");
    player.summary = player.groups.map(t => player.taken[t] + " " + NAME[t] + (player.taken[t] > 1 ? "s" : "")).join(", ");
  }
  return { w, b, key: [w.figures, b.figures, w.value, b.value, w.promotionGain, b.promotionGain].join("/") };
}

function captureTable({ w, b }) {
  const heading = (text) => h("th", { scope: "col", text });
  const row = (text, ...cells) => h("tr", {}, h("th", { scope: "row", text }), ...cells);
  const count = (n, piece, color) => h("td", { "data-piece": color },
    n ? h("span", { class: "sc-count" }, h("span", { class: "sc-glyph", "data-piece": color }, engraved(piece)), String(n))
      : h("span", { class: "sc-dash", text: "—", "aria-label": "None" }));
  const body = TROOPS.filter(t => w.taken[t] || b.taken[t]).map(t =>
    row(human(NAME[t]), h("td", { text: VALUE[t] }), count(w.taken[t], t, "b"), count(b.taken[t], t, "w")));
  const total = (label, white, black) => h("tr", {}, h("th", { scope: "row", colspan: "2", text: label }),
    h("td", { text: String(white) }), h("td", { text: String(black) }));
  const bonus = n => n ? "+" + n : "—";
  const ahead = Math.abs(w.value - b.value);
  const summary = ahead ? (w.ahead ? "White" : "Black") + " leads by " + ahead + (ahead === 1 ? " material point" : " material points") : "Material is even";
  return h("table", { class: "sc-material" }, h("caption", { text: summary }),
    h("thead", {}, h("tr", {}, ...["Piece", "Value", "White took", "Black took"].map(heading))),
    h("tbody", {}, ...body),
    h("tfoot", {}, w.promotionGain || b.promotionGain ? total("Promotion gain", bonus(w.promotionGain), bonus(b.promotionGain)) : null,
      total("Board points", w.value, b.value)));
}

export function mountChessUI(root, handlers = {}) {
  const call = (name, ...args) => { const fn = handlers[name]; if (typeof fn === "function") fn(...args); };
  let model = {}, occ = new Map(), legal = new Map();
  // Comfort's motion and contrast overrides mask the
  // saved values without changing them, including while the menu is open.
  const suppressCinema = () => !!(model.reducedMotion || model.highContrast);
  const cinemaEnabled = () => model.cinematic !== false && !suppressCinema();
  const openingEnabled = () => model.openingEnabled !== false && !suppressCinema();
  const endingsEnabled = () => model.chessEndings !== false && !suppressCinema();
  const chosenScore = () => SCORES.find(item => item.id === model.chessScore) || SCORES[0];
  let sceneState = "loading", sceneMsg = "", view = "seat", camera = "seat", atMenu = false;
  let localSheet = null, sheetKey = "", dismissedResult = null, dismissedError = null;
  let orient = null, focusSq = "e2";
  let layout = "tall", gated = false, gateReturn = null, disposed = false;
  let ownsFullscreen = false, ownsLock = false, lockFailed = false;
  let acquiring = false, screenGen = 0, fsToken = null; // full-screen / orientation acquisition bookkeeping
  const squares = new Map();

  // ---------------------------------------------------------------- static DOM
  const canvas = h("canvas", { class: "sc-canvas", "aria-hidden": "true", tabindex: "-1" });
  const sub = h("span", { class: "sc-sub" });
  const conn = h("span", { class: "sc-conn", hidden: true }, h("i", {}), h("span", {}));
  const statusCopy = h("span", { class: "sc-status-copy" });
  const pill = h("div", { class: "sc-pill", role: "status", "aria-live": "polite" }, stud("left"), statusCopy, stud("right"));
  const banners = h("div", { class: "sc-banners" });
  const veil = h("div", { class: "sc-veil" });
  const grid = h("div", { class: "sc-grid", role: "group", "aria-label": "Chess board. Arrow keys move between squares, Enter selects." });
  const gridWrap = h("div", { class: "sc-board2d" }, grid);
  const frame = h("div", { class: "sc-frame", "aria-hidden": "true" }, h("i", { class: "sc-corner sc-c1" }), h("i", { class: "sc-corner sc-c2" }), h("i", { class: "sc-corner sc-c3" }), h("i", { class: "sc-corner sc-c4" }));
  const viewLbl = h("span", { class: "sc-lbl" });
  const viewBtn = h("button", { class: "sc-btn sc-view", type: "button", "data-act": "view" }, viewLbl);
  const curtain = h("div", { class: "sc-curtain", "aria-hidden": "true", hidden: true });
  const sheet = h("div", { class: "sc-sheet", role: "dialog", "aria-modal": "false", hidden: true });
  const mkPlayer = () => {
    const name = h("strong", { class: "sc-pname" }), role = h("span", { class: "sc-prole" });
    const cap = h("span", { class: "sc-cap", "aria-hidden": "true" }), lead = h("span", { class: "sc-lead", "aria-hidden": "true" });
    const taken = h("span", { class: "sc-taken", "aria-hidden": "true", hidden: true },
      h("span", { class: "sc-taken-label", text: "Taken" }), cap, h("i", { class: "sc-disclose" }));
    // A single target spanning the plate stays easy to tap in short landscape.
    const open = h("button", { class: "sc-trade-open", type: "button", "data-act": "material", hidden: true,
      "aria-haspopup": "dialog", title: "Show captures and material" });
    const row = h("div", { class: "sc-player", role: "group" }, arms(), h("span", { class: "sc-pid" }, name, role), taken, lead, open);
    return { row, name, role, taken, cap, lead, open };
  };
  let material = null, materialAnchor = null;
  const pTop = mkPlayer(), pBottom = mkPlayer();
  let scoreKey = "";
  const scoreList = h("ol", { class: "sc-score-list", role: "list", "aria-label": "Move history, White then Black", tabindex: "0" });
  const scoreTitle = h("div", { class: "sc-score-head" });
  const scoreNote = h("p", { class: "sc-score-note" });
  const route = h("div", { class: "sc-last-route", role: "img", hidden: true });
  // Twin gilt leaves either side of the selected piece's enamel badge.
  const frond = () => s("svg", { viewBox: "0 0 48 44", class: "sc-frond", fill: "none", "stroke-linejoin": "round", focusable: "false" },
    s("path", { d: "M45 18C27 21 16 11 2 5Q6 16 18 20L7 17Q12 25 25 27L16 28Q22 34 36 32L32 37Q40 37 45 33Z",
      fill: "#975b26", stroke: "#301907", "stroke-width": 2 }),
    s("path", { d: "M44 18C27 21 16 11 2 5Q8 14 20 18L12 14Q28 25 43 22ZM12 21Q16 26 40 26Q25 24 12 21M22 29Q28 33 41 30ZM34 36L43 33L38 36Z",
      fill: "#f3d28b" }),
    s("path", { d: "M2 5Q20 13 23 14T44 18M8 17L21 21M17 28L25 29", stroke: "#ffffd0" }),
    s("path", { d: "M43 15L37 9L31 15L37 21Z", fill: "#c18f4d", stroke: "#4b2208" }),
    s("path", { d: "M37 11L41 15L37 19L33 15Z", fill: "#8f211b", stroke: "#feca6d" }),
    s("path", { d: "M34 15L37 12L39 14Z", fill: "#ffeacc" }));
  const seal = h("span", { class: "sc-seal sc-glyph", "aria-hidden": "true" });
  const moveCount = h("span", { class: "sc-count" });
  const showMoves = h("button", { class: "sc-show-moves", type: "button", "data-act": "destinations",
    "aria-haspopup": "dialog", hidden: true },
    h("span", { class: "sc-order", "aria-hidden": "true" }, frond(), seal, frond()), moveCount,
    h("span", { class: "sc-show-label" }, "Show moves", icon("forward")));
  const score = h("div", { class: "sc-score" }, scoreTitle, citadel(), scoreNote, showMoves, route, scoreList);
  const drawLbl = h("span", { class: "sc-lbl", text: "Draw" });
  const btnGame = h("button", { class: "sc-btn sc-act", type: "button", "data-act": "setup" },
    stud("left"), icon("tower"), h("span", { class: "sc-lbl", text: "Game" }), stud("right"));
  const btnDraw = h("button", { class: "sc-btn sc-act", type: "button", "data-act": "draw" }, icon("scales"), drawLbl);
  const btnResult = h("button", { class: "sc-btn sc-act sc-verdict", type: "button", "data-act": "result", hidden: true,
    "aria-haspopup": "dialog" }, icon("crest"), h("span", { class: "sc-lbl", text: "View result" }));
  const btnResign = h("button", { class: "sc-btn sc-act sc-danger", type: "button", "data-act": "resign" }, icon("flag"), h("span", { class: "sc-lbl", text: "Resign" }));
  // Sound button. Hidden, and out of the tab order, unless the host says audio exists (model.audioAvailable === true).
  const btnSound = h("button", { class: "sc-btn sc-icon sc-sound", type: "button", "data-act": "sound", "aria-label": "Sound", "aria-pressed": "false", hidden: true },
    icon("soundOn", "sc-s-on"), icon("soundOff", "sc-s-off"));
  const top = h("header", { class: "sc-top" },
    h("button", { class: "sc-btn sc-icon", type: "button", "data-act": "exit", "aria-label": "Leave Shadow Chess" }, icon("back")),
    h("div", { class: "sc-title" }, icon("crest", "sc-crest"), h("span", { class: "sc-titletext" }, h("span", { class: "sc-name", text: "Shadow Chess" }), sub), h("i", { class: "sc-title-foot", "aria-hidden": "true" })),
    conn, btnSound);
  const skipBattle = h("button", { type: "button", class: "sc-skip-battle", "data-act": "skip-battle",
    "aria-label": "Skip battle", "aria-keyshortcuts": "Escape", title: "Skip battle (Esc)" }, "Skip", icon("forward"));
  const stage = h("main", { class: "sc-stage" }, canvas, gridWrap, frame, pill, banners, veil, viewBtn, curtain, sheet, skipBattle);
  const panel = h("aside", { class: "sc-panel", "aria-label": "Game controls" },
    h("div", { class: "sc-players" }, pTop.row, score, pBottom.row),
    h("div", { class: "sc-actions" }, btnGame, btnDraw, btnResign, btnResult));
  // Rotation gate. Hidden unless a phone is held upright.
  const gateState = h("p", { class: "sc-gate-state" });
  const gateHint = h("p", { class: "sc-gate-hint" });
  const gateLock = h("button", { class: "sc-btn sc-gold sc-wide", type: "button", "data-act": "fs-rotate", text: "Full screen, sideways", hidden: true });
  const gateCard = h("div", { class: "sc-gate-card", tabindex: "-1" },
    h("strong", { class: "sc-gate-name", text: "Shadow Chess" }),
    citadel(), gateArt(),
    h("h2", { class: "sc-gate-title", id: "sc-gate-title", text: "Turn your phone sideways" }),
    h("p", { class: "sc-gate-text", id: "sc-gate-text", text: "Rotate your phone to take your seat at the table." }),
    gateState, gateHint,
    h("div", { class: "sc-gate-actions" }, gateLock, h("button", { class: "sc-btn sc-wide", type: "button", "data-act": "exit", text: "Leave Shadow Chess" })));
  const gate = h("div", { class: "sc-gate", role: "dialog", "aria-modal": "true", "aria-labelledby": "sc-gate-title", "aria-describedby": "sc-gate-text", hidden: true }, gateCard);
  // Keep the host's opening layer inside this fullscreen element. It borrows
  // the canvas, but its own buttons and keys stay outside the game controls.
  const opening = h("div", { class: "sc-opening", hidden: true, tabindex: "-1" });
  let openingActive = false;
  const behind = [top, stage, panel];
  const el = h("div", { class: "sc", "data-view": "seat", "data-layout": "tall" }, top, stage, panel, opening, gate);
  for (const f of "abcdefgh") for (let r = 1; r <= 8; r++) {
    const sq = f + r;
    const b = h("button", { class: "sc-sq " + ((f.charCodeAt(0) - 97 + r - 1) % 2 === 0 ? "sc-dark" : "sc-light"), type: "button", "data-sq": sq, tabindex: "-1" });
    squares.set(sq, b);
  }
  root.append(el);

  // ---------------------------------------------------------------- helpers
  const viewer = () => side(model.viewerColor);
  const online = () => model.mode === "online";
  // model.pairing is authoritative. A missing matchLink says nothing about whether an opponent has joined.
  // model.connectionState: idle | connecting | connected | reconnecting | failed. When absent, the older
  // `connected === false` meaning (reconnecting) applies.
  const cstate = () => (online() ? model.connectionState || null : null);
  const failed = () => cstate() === "failed";         // the match never existed or could not be joined: nothing to wait for
  const connecting = () => cstate() === "connecting"; // first create / join / restore, no match yet
  const waiting = () => online() && model.pairing === "waiting" && !failed() && !connecting();
  const paired = () => online() && model.pairing === "paired";
  const result = () => (model.snapshot && model.snapshot.result) || null;
  const revealing = () => !!model.storyPending || el.dataset.battle === "1";
  const offline = () => { const c = cstate(); return c ? c === "reconnecting" : online() && model.connected === false; };
  const diff = () => DIFFS.find((d) => d.id === model.difficulty) || DIFFS[1];
  const claimTurn = () => model.snapshot?.turn === viewer() && !result() && !model.busy && !offline();
  const claims = () => claimTurn() && Array.isArray(model.snapshot.claimable) ? model.snapshot.claimable : [];
  const intended = () => claimTurn() && Array.isArray(model.snapshot.claimMoves) ? model.snapshot.claimMoves : [];
  const claimAvailable = () => !!(claims().length || intended().length);
  const moveKey = (m) => m.reason + ":" + m.uci;
  const promo = () => {
    const p = model.promotionChoices;
    if (!p || (Array.isArray(p) && !p.length)) return null;
    return Array.isArray(p) ? PROMO.filter((x) => p.includes(x[0])) : PROMO;
  };
  // Waiting for the second seat also locks the board: there is no game to move, draw or resign in yet.
  // The rotation gate is one more lock on top of the game's own; it never replaces or clears them.
  const canReplay = () => !online() && model.sceneReady === true && sceneState !== "error" && !suppressCinema();
  const canReplayEnding = () => model.canReplayEnding === true && !!result() && result().outcome !== "draw" && !suppressCinema() && !revealing();
  const inSetup = () => localSheet === "setup" || localSheet === "scores" || localSheet === "credits";
  const locked = () => openingActive || preparing() || !!localSheet || gated || offline() || waiting() || failed() || connecting() || !!result() || !!promo();
  // An alternate hit target for crowded positions. Only the host supplies moves
  // and decides whether a square tap is accepted, including on promotion.
  const canList = () => claimTurn() && !waiting() && !failed() && !connecting() && !promo() &&
    occ.get(model.selectedSquare)?.c === viewer() && legal.size > 0;
  const listKey = () => ["destinations", model.snapshot.fen, model.snapshot.revision, model.selectedSquare, ...legal.keys()].join(":");
  // Loading the room is not a request to play in 2D. Only a real failure
  // warrants a fallback. Preserve the intended camera across a retry.
  const effView = () => sceneState === "error" ? "flat" : view;
  const preparing = () => sceneState === "loading" && view !== "flat";
  // ---- sound. The two preferences belong to the app's shared Comfort settings: this UI shows model.gameMusic and
  // model.gameSfx and asks for changes through handlers.onAudioPreferences. It stores nothing and plays nothing.
  // Without model.audioAvailable === true there is no sound control anywhere and the interface is as it was.
  // The computer opponent is out of attempts (solo only). The controller sets model.engineFailed; handlers.onRetryEngine asks again.
  const engineStuck = () => !online() && model.engineFailed === true && !result();
  const audioOn = () => model.audioAvailable === true;
  const music = () => model.gameMusic === true;
  const sfx = () => model.gameSfx === true;
  const anySound = () => music() || sfx();
  // Sound is wanted but the browser would not start it. Never blocks play, and a tap on a sound control tries again.
  const audioFailed = () => audioOn() && anySound() && model.audioFailed === true;
  const audioWaiting = () => audioOn() && anySound() && !audioFailed() && model.audioUnlocked !== true;
  // What the sound button turns back on: the layers that were on last, for this visit only. Nothing is stored.
  let lastMix = { gameMusic: true, gameSfx: true };

  // ---------------------------------------------------------------- viewport: layout and rotation gate
  // This observes the viewport and the game's own box. It is not preference detection: motion and contrast come
  // only from the model.
  const mm = (q) => { try { return typeof matchMedia === "function" && matchMedia(q).matches; } catch (_) { return false; } };
  function isPhone(vw, vh) {
    const o = typeof handlers.deviceClass === "function" ? handlers.deviceClass() : handlers.deviceClass;
    if (o === "phone") return true;
    if (o === "desktop") return false;
    // Touch-first (the primary pointer is coarse) and small. A narrow desktop window has a fine pointer and is never
    // a phone; a touch laptop keeps its fine primary pointer; a tablet is too large on its short side.
    return mm("(pointer: coarse)") && Math.min(vw, vh) < PHONE_SHORT_SIDE;
  }
  const orientation = () => (typeof screen !== "undefined" && screen.orientation) || null;
  // The app mounts this UI inside an open shadow root. There, document.activeElement and document.fullscreenElement
  // are retargeted to the shadow host, so both are followed down through open shadow roots to the real element.
  function deepActive() {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a || null;
  }
  function deepFullscreen() {
    let f = document.fullscreenElement || null;
    while (f && f.shadowRoot && f.shadowRoot.fullscreenElement) f = f.shadowRoot.fullscreenElement;
    return f;
  }
  // True while the full screen in force is the one this game asked for. Once the game's element has been taken out
  // of the page it can no longer be found by walking, so the element the document reported at acquisition is used.
  const fullscreenIsOurs = () => deepFullscreen() === el || (!el.isConnected && !!fsToken && document.fullscreenElement === fsToken);
  const canLock = () => {
    const so = orientation();
    return !lockFailed && typeof el.requestFullscreen === "function" && document.fullscreenEnabled !== false && !!so && typeof so.lock === "function";
  };
  const quiet = (fn) => { try { const p = fn(); if (p && typeof p.catch === "function") p.catch(() => {}); } catch (_) { /* nothing to undo */ } };
  // Gives back only what this game took. Safe to call at any time and more than once. It also cancels an
  // acquisition that is still in flight: requestSideways() sees the changed generation and releases what arrives late.
  // `late` is passed only by requestSideways() for a full screen that resolved after the game had let go: this game
  // asked for it a moment ago while nothing else was full screen, so it is released without the identity check.
  function releaseScreen(late) {
    screenGen++;
    if (ownsLock) { ownsLock = false; const so = orientation(); if (so && typeof so.unlock === "function") quiet(() => so.unlock()); }
    if (ownsFullscreen) {
      ownsFullscreen = false;
      if (late || fullscreenIsOurs()) quiet(() => document.exitFullscreen());
    }
    fsToken = null;
  }
  // Runs inside the tap on "Full screen, sideways". Either step may be refused; then the button goes away and the
  // gate asks for a turn by hand. One acquisition at a time. After every await the game may have been left or
  // disposed: then nothing further is requested and whatever just arrived is handed straight back.
  async function requestSideways() {
    if (acquiring || disposed) return;
    acquiring = true;
    const gen = ++screenGen;
    const stale = () => disposed || gen !== screenGen;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen({ navigationUI: "hide" });
        ownsFullscreen = true;
        fsToken = document.fullscreenElement || null;
        if (stale()) { releaseScreen(true); return; }
      }
      const so = orientation();
      await so.lock("landscape");
      ownsLock = true;
      if (stale()) { releaseScreen(true); return; }
    } catch (_) {
      // Refused, or torn down under us. Only a live game records the refusal; either way nothing is kept.
      const live = !stale();
      if (live) lockFailed = true;
      releaseScreen(!live);
    } finally {
      acquiring = false;
    }
    if (!disposed) { measure(); render(); }
  }
  function onFullscreenChange() {
    // The browser drops an orientation lock by itself when full screen ends.
    if (ownsFullscreen && !acquiring && !fullscreenIsOurs()) { ownsFullscreen = false; ownsLock = false; fsToken = null; }
    onViewport();
  }
  const firstControl = (root) => root.querySelector("button:not(:disabled, [hidden]), a[href], [tabindex='0']:not([hidden])");
  const openingFocus = () => firstControl(opening) || opening;
  const gameFocus = () => (!sheet.hidden && firstControl(sheet)) || btnGame;
  function setOpening(on) {
    if (disposed || openingActive === !!on) return;
    const active = deepActive();
    const restore = !active || active === document.body || el.contains(active);
    openingActive = !!on;
    el.dataset.opening = openingActive ? "1" : "";
    opening.hidden = !openingActive || gated;
    if (gated) gateReturn = null;
    render();
    if (!gated && restore) (openingActive ? openingFocus() : gameFocus()).focus({ preventScroll: true });
    if (!openingActive && !scoreList.hidden) scoreList.scrollTop = scoreList.scrollHeight;
  }
  function setGate(on) {
    if (on === gated) return;
    gated = on;
    const active = deepActive();
    opening.hidden = !openingActive || gated;
    if (on) {
      gateReturn = active && el.contains(active) && !gate.contains(active) ? active : null;
      for (const n of behind) { n.setAttribute("inert", ""); n.setAttribute("aria-hidden", "true"); }
      gate.hidden = false;
      if (!active || active === document.body || el.contains(active)) gateCard.focus({ preventScroll: true });
    } else {
      const hadFocus = !!active && gate.contains(active);
      for (const n of behind) { n.removeAttribute("inert"); n.removeAttribute("aria-hidden"); }
      gate.hidden = true;
      if (hadFocus) {
        const back = gateReturn && gateReturn.isConnected && !gateReturn.disabled && !gateReturn.closest("[hidden]") ? gateReturn :
          openingActive ? openingFocus() : gameFocus();
        back.focus({ preventScroll: true });
      }
      gateReturn = null;
    }
    // The host pauses sound while the phone is upright and resumes it when the gate lifts. Told on every change,
    // including a gate that is up from the first moment. A host error here must not disturb the gate itself.
    try { call("onRotationRequired", gated); } catch (_) { /* the gate stands regardless */ }
  }
  function measure() {
    const vw = window.innerWidth || 0, vh = window.innerHeight || 0;
    const w = el.clientWidth || vw, ht = el.clientHeight || vh;
    const next = w > ht && ht < LAND_MAX_HEIGHT ? "land" : w >= WIDE_MIN_WIDTH ? "wide" : "tall";
    const gateOn = isPhone(vw, vh) && vh > vw;
    const changed = next !== layout || gateOn !== gated;
    layout = next;
    el.dataset.layout = next;
    setGate(gateOn);
    return changed;
  }
  function onViewport() {
    if (disposed) return;
    if (measure()) render();
    if (!scoreList.hidden) scoreList.scrollTop = scoreList.scrollHeight;
  }

  function layoutGrid() {
    const o = viewer();
    if (o === orient) return;
    orient = o;
    const files = o === "w" ? "abcdefgh" : "hgfedcba";
    const ranks = o === "w" ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
    for (const r of ranks) for (const f of files) {
      const b = squares.get(f + r);
      b.removeAttribute("data-file"); b.removeAttribute("data-rank");
      if (r === ranks[7]) b.setAttribute("data-file", f);
      if (f === files[0]) b.setAttribute("data-rank", r);
      grid.append(b);
    }
  }
  function drawOffer() {
    const d = model.drawOffer;
    if (!d) return null;
    if (d === "incoming" || d === "outgoing") return d;
    if (typeof d === "object") {
      if (d.incoming === true) return "incoming";
      const by = d.from || d.by || d.color;
      if (by) return side(by) === viewer() ? "outgoing" : "incoming";
    }
    return d === true ? "incoming" : "outgoing";
  }
  function statusText() {
    const s = model.snapshot, res = result(), me = viewer();
    if (res) {
      const head = res.outcome === "draw" ? "Draw" : (res.outcome === "white") === (me === "w") ? "You win" : (online() ? "Opponent wins" : diff().name + " wins");
      // One reason is rewritten: a resignation against a side that could never have given mate is a draw, and the
      // raw code read as "Resignation no possible mate". Every other reason is shown as before.
      const why = res.reason === "resignation-no-possible-mate" ? "Resignation, no mate possible" : human(res.reason);
      return head + (res.reason ? " · " + why : "");
    }
    if (engineStuck()) return diff().name + " could not move";
    if (failed()) return "Match unavailable";
    if (connecting()) return "Joining the match…";
    if (offline()) return STATUS_TEXT.reconnecting;
    if (waiting()) return "Waiting for an opponent to join…";
    if (!s) return STATUS_TEXT.loading;
    const st = typeof model.status === "string" ? model.status : "";
    if (STATUS_TEXT[st]) return st === "thinking" && !online() ? diff().name + " is thinking…" : STATUS_TEXT[st];
    if (/\s|[A-Z]/.test(st)) return st; // already human text from the coordinator
    const mine = s.turn === me;
    if (model.busy) return mine ? STATUS_TEXT.pending : online() ? STATUS_TEXT.thinking : diff().name + " is thinking…";
    const who = mine ? "Your move" : online() ? "Opponent to move" : diff().name + " to move";
    if (s.check) return "Check · " + who;
    if (drawOffer() === "incoming") return "Draw offered";
    if (drawOffer() === "outgoing") return "Draw offer sent";
    return who;
  }


  // ---------------------------------------------------------------- render
  // Record SAN from the authority. A reconnect can replace the entire line,
  // including its starting turn and full-move number. Never infer missing moves.
  function renderScore() {
    const s = model.snapshot, lm = model.lastMove || s?.lastMove;
    const selectedPiece = occ.get(model.selectedSquare);
    const focus = canList() ? human(NAME[selectedPiece.t]) + " · " + model.selectedSquare : "";
    showMoves.hidden = !focus;
    score.dataset.selected = focus ? "1" : "";
    if (focus) {
      if (seal.dataset.figure !== selectedPiece.t) {
        seal.dataset.figure = selectedPiece.t;
        seal.replaceChildren(engraved(selectedPiece.t));
      }
      seal.dataset.piece = selectedPiece.c;
      moveCount.textContent = legal.size + (legal.size === 1 ? " legal square" : " legal squares");
      showMoves.setAttribute("aria-label", "Show moves for " + focus + ", " + moveCount.textContent);
      showMoves.setAttribute("aria-expanded", String(localSheet === "destinations"));
    }
    const history = Array.isArray(model.history) ? model.history : [];
    const from = typeof lm === "string" ? lm.slice(0, 2) : lm?.from;
    const to = typeof lm === "string" ? lm.slice(2, 4) : lm?.to;
    const fallback = !history.length && squares.has(from) && squares.has(to);
    const line = fallback ? [from + "–" + to] : history;
    const head = focus || (fallback ? "Last move" : line.length ? "Moves" : online() ? "Online match" : "Solo game");
    if (scoreTitle.textContent !== head) scoreTitle.textContent = head;
    const open = failed() ? "Open Game to try again" : waiting() ? "Send an invite from Game" :
      connecting() || offline() || result() || !s ? statusText() :
      s.turn !== viewer() ? "Waiting for " + (online() ? "your opponent" : diff().name) :
      "Select a piece to begin";
    if (scoreNote.textContent !== open) scoreNote.textContent = open;
    const end = Math.max(1, Number(s?.fen?.split(" ")[5]) || 1);
    const start = (end - 1) * 2 + (s?.turn === "b" ? 1 : 0) - line.length;
    const arrival = history.length && squares.has(from) && squares.has(to) ? occ.get(to) : null;
    const id = [start, from, to, arrival?.c, arrival?.t, ...line].join("|");
    if (id === scoreKey) return;
    scoreKey = id;
    // SAN remains the permanent record. The two coordinates make it easy
    // to see the latest change if the player missed the animation.
    route.hidden = !arrival;
    if (arrival) {
      const take = String(history.at(-1)).includes("x");
      const role = (arrival.c === "w" ? "White " : "Black ") + NAME[arrival.t];
      route.setAttribute("aria-label", "Last move, " + from + " to " + to + (take ? ", capture" : "") + ". " + role + " on " + to);
      route.replaceChildren(h("span", { class: "sc-glyph", "data-piece": arrival.c }, engraved(arrival.t)),
        h("span", { text: from }), take ? h("i", { text: "×" }) : icon("forward"), h("span", { text: to }));
    }
    score.dataset.played = line.length ? "1" : "";
    scoreNote.hidden = !!line.length;
    scoreList.hidden = !line.length;
    const rows = [];
    for (let i = 0; i < line.length; i++) {
      const ply = Math.max(start, 0) + i, white = ply % 2 === 0;
      if (white || i === 0) rows.push(h("li", {}, h("span", { class: "sc-move-no", text: (1 + Math.floor(ply / 2)) + "." })));
      const entry = h("span", { class: white ? "sc-san-w" : "sc-san-b", text: line[i], "aria-current": i === line.length - 1 ? "true" : null });
      rows.at(-1).append(entry);
    }
    scoreList.replaceChildren(...rows);
    // Keep the most recent move visible without scrolling the board or the host.
    scoreList.scrollTop = scoreList.scrollHeight;
  }

  function renderGrid() {
    layoutGrid();
    const s = model.snapshot, sel = model.selectedSquare || null, lock = locked();
    const mover = sel ? occ.get(sel) : null;
    let king = null;
    if (s && s.check) for (const [sq, p] of occ) if (p.t === "K" && p.c === s.turn) king = sq;
    if (!squares.has(focusSq)) focusSq = "e2";
    const lm = model.lastMove;
    const last = typeof lm === "string" && /^[a-h][1-8][a-h][1-8]/.test(lm) ? { from: lm.slice(0, 2), to: lm.slice(2, 4) }
      : lm && squares.has(lm.from) && squares.has(lm.to) ? { from: lm.from, to: lm.to } : null;
    for (const [sq, b] of squares) {
      const p = occ.get(sq);
      const isLegal = legal.has(sq);
      const cap = isLegal && (legal.get(sq) || !!p || (mover && mover.t === "P" && sel[0] !== sq[0]));
      const figure = p?.t || "";
      if (b.dataset.figure !== figure) {
        b.dataset.figure = figure;
        if (figure) b.replaceChildren(engraved(figure));
        else b.replaceChildren();
      }
      b.dataset.piece = p ? p.c : "";
      // Last move (model.lastMove = { from, to } or a UCI string, or null): both squares carry "last", and the
      // square the piece left also carries "from". Added to the existing states, never in place of them.
      const isFrom = !!last && sq === last.from, isTo = !!last && sq === last.to;
      b.dataset.state = (sq === sel ? "sel " : "") + (isLegal ? (cap ? "cap " : "move ") : "") + (isFrom || isTo ? "last " : "") + (isFrom ? "from " : "") + (sq === king ? "check" : "");
      let label = sq + ", " + (p ? (p.c === "w" ? "white " : "black ") + NAME[p.t] : "empty");
      if (isTo) label += ", last move";
      else if (isFrom) label += ", last move started here";
      if (sq === sel) label += ", selected";
      if (isLegal) label += cap ? ", capture available" : ", legal move";
      if (sq === king) label += ", in check";
      b.setAttribute("aria-label", label);
      b.setAttribute("aria-pressed", sq === sel ? "true" : "false");
      if (lock) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
      b.tabIndex = sq === focusSq ? 0 : -1;
    }
  }
  // What the player reads for model.error. Raw exceptions, URLs and file names never reach the screen.
  //  - Scene-load errors (errorKind "scene", or text that is plainly about loading the 3D room) are not shown here at
  //    all: the stage notice already says the 3D room is unavailable and offers "Try 3D again".
  //  - Game and network errors stay visible whatever the 3D scene does. Readable messages from the coordinator
  //    (invalid invitation, storage failure, and so on) are shown as written; technical ones get plain words.
  const SCENE_ERR = /dynamically imported module|module script|importing a module|decoder|meshopt|\.glb|gltf|webgl|shader|babylon|could not load the castle|3d view/i;
  const TECH_ERR = /https?:\/\/|\bat\s+\S+:\d+|[A-Za-z]*Error\b:|failed to fetch|networkerror|load failed|undefined|null|\bNaN\b|unexpected token|json|\{|\}|<\/?[a-z]/i;
  // Machine codes from the game server (snake_case identifiers) are never shown as-is.
  const CODE_TEXT = {
    creation_limit: "You’ve reached the match limit. Resume an existing game or try again later.",
    creation_expired: "This invitation has expired. Start a new game to invite a friend.",
    match_unavailable: "You can no longer open this match. Check your account or start a new game.",
    self_join: "This is your own invitation. Send the link to your opponent.",
    invite_unavailable: "This invitation is no longer available. Ask your opponent for a new link.",
    invalid_invite: "This invitation link is not valid. Check the link, or ask your opponent for a new one.",
    creator_cannot_join: "This is your own invitation. Send the link to your opponent instead of opening it yourself.",
    match_waiting: "Your opponent has not joined yet.",
    invalid_creation_intent: "The match could not be created. Start a new game to try again.",
    invalid_creation_key: "The match could not be created. Start a new game to try again.",
    invalid_redemption_intent: "This invitation could not be opened. Ask your opponent for a new link.",
    invalid_redemption_key: "This invitation could not be opened. Ask your opponent for a new link.",
  };
  const GENERIC_ERR = "Something went wrong. Please try again.";
  function errorText(raw) {
    if (!raw) return "";
    const kind = model.errorKind || null;
    const code = raw.trim();
    // A known code is a game error by definition, so it is shown even if it was labelled otherwise.
    if (Object.prototype.hasOwnProperty.call(CODE_TEXT, code)) return CODE_TEXT[code];
    if (kind !== "scene" && /^[a-z][a-z0-9]*(?:[_-][a-z0-9]+)+$/.test(code)) return GENERIC_ERR; // unrecognised machine code
    if (kind === "scene" || (kind === null && SCENE_ERR.test(raw))) return "";
    if (/failed to fetch|networkerror|load failed|timed? ?out|offline/i.test(raw)) return "The connection dropped. Check your network and try again.";
    if (raw.length > 160 || TECH_ERR.test(raw)) return GENERIC_ERR;
    return raw;
  }
  function renderBanners() {
    const items = [];
    if (offline()) items.push(h("div", { class: "sc-banner sc-warn", role: "status" }, h("span", { text: "Connection lost. The board is locked until the game is restored." })));
    const err = model.error ? String(model.error.message || model.error) : "";
    // Solo, and the computer opponent has failed to produce a move after the controller's own retry. One notice with
    // one action, in place of the general error banner (which would only repeat the engine's message with a Dismiss
    // that fixes nothing). It is the opponent's turn, so the notice covers no square the player could use.
    if (engineStuck()) items.push(h("div", { class: "sc-banner sc-warn sc-engine", role: "alert" },
      h("span", { text: diff().name + " could not make a move. Your game is safe." }),
      h("button", { class: "sc-btn sc-small sc-gold", type: "button", "data-act": "retry-engine", text: "Try again" })));
    const shown = engineStuck() || model.errorKind === "engine" ? "" : errorText(err);
    if (shown && err !== dismissedError) items.push(h("div", { class: "sc-banner sc-err", role: "alert" }, h("span", { text: shown }), h("button", { class: "sc-btn sc-small", type: "button", "data-act": "dismiss-error", text: "Dismiss" })));
    if (!err) dismissedError = null;
    // A failed create or join is terminal. Say what to do next; never "reconnecting" and never "waiting".
    if (failed() && model.canResumeMatch) items.push(h("div", { class: "sc-banner sc-warn", role: "status" },
      h("span", { text: "Your previous game is saved." }),
      h("button", { class: "sc-btn sc-small sc-gold", type: "button", "data-act": "mode", "data-id": "online", text: "Resume game" })));
    else if (failed()) items.push(h("div", { class: "sc-banner sc-warn", role: "status" },
      h("span", { text: shown ? "This match cannot be played. Start a new game or switch to Solo." : "This match could not be opened. Start a new game or switch to Solo." }),
      h("button", { class: "sc-btn sc-small sc-gold", type: "button", "data-act": "setup", text: "Game options" })));
    // Draw notices live in the turn ribbon and the rail, leaving every square playable.
    const key = items.map((i) => i.textContent).join("|");
    if (banners.dataset.key !== key) {
      // If the control that had keyboard focus is about to go (Try again, Dismiss, Accept draw), focus moves to the
      // next notice's control, or to Game. It is never left on nothing.
      const held = banners.contains(deepActive());
      banners.dataset.key = key;
      banners.replaceChildren(...items);
      if (held && !gated) (banners.querySelector("button") || btnGame).focus({ preventScroll: true });
    }
  }
  function renderVeil() {
    const key = preparing() ? "loading" : sceneState === "error" ? "error" : "none";
    if (veil.dataset.key === key) return;
    veil.dataset.key = key;
    veil.hidden = key === "none";
    el.dataset.veil = key === "error" ? "1" : ""; // let the flat board make room for Retry
    if (key === "loading") veil.replaceChildren(loadingScreen());
    else if (key === "error") veil.replaceChildren(
      h("span", { text: "The 3D room is unavailable. You are playing on the flat board." }),
      h("button", { class: "sc-btn sc-small", type: "button", "data-act": "retry", text: "Try 3D again" }));
    else veil.replaceChildren();
  }
  function renderGate() {
    el.dataset.gate = gated ? "1" : "";
    canvas.dataset.scPaused = gated ? "1" : ""; // scene.js stops drawing while the gate covers it
    if (!gated) return;
    const text = statusText();
    if (gateState.textContent !== text) gateState.textContent = text;
    const hint = lockFailed
      ? "Rotate your phone by hand. If nothing happens, switch off rotation lock."
      : "If the screen does not turn, switch off rotation lock in your phone's settings.";
    if (gateHint.textContent !== hint) gateHint.textContent = hint;
    gateLock.hidden = !canLock();
    // One acquisition at a time; a second tap does nothing. Not `disabled`: that would drop keyboard focus out of the gate.
    if (acquiring) gateLock.setAttribute("aria-disabled", "true"); else gateLock.removeAttribute("aria-disabled");
  }
  function sheetSpec() {
    const p = promo(), res = result(), rev = model.snapshot ? model.snapshot.revision : 0;
    if (localSheet === "menu") return { kind: "menu", key: ["menu", effView(), sceneState, !!res, rev, model.difficulty].join(":") };
    if (p) return { kind: "promotion", key: "promotion:" + p.map((x) => x[0]).join("") };
    if (localSheet === "resign") return { kind: "resign", key: "resign" };
    if (localSheet === "claim") return { kind: "claim", key: ["claim", rev, online(), drawOffer(), claims().join(","), ...intended().map(moveKey)].join("|") };
    if (localSheet === "material" && material) return { kind: "material", key: "material:" + material.key };
    if (localSheet === "destinations" && canList()) return { kind: "destinations", key: listKey() };
    if (localSheet === "credits") return { kind: "credits", key: "credits" };
    if (localSheet === "scores" && audioOn()) return { kind: "scores", key: ["scores", chosenScore().id, music(), audioFailed(), audioWaiting()].join(":") };
    if (inSetup()) return { kind: "setup", key: ["setup", atMenu, effView(), sceneState, canReplay(), suppressCinema(), cinemaEnabled(), openingEnabled(), endingsEnabled(), chosenScore().id, model.mode, model.difficulty, model.pairing || "", model.matchLink || "", cstate(), !!res,
      audioOn() ? "a" + (music() ? 1 : 0) + (sfx() ? 1 : 0) + (audioFailed() ? "f" : audioWaiting() ? "w" : "") : ""].join(":") };
    if (res && !revealing() && dismissedResult !== rev) return { kind: "result", key: ["result", rev, statusText(), res.outcome, viewer(), model.snapshot.fen, canReplayEnding()].join(":") };
    return null;
  }
  function renderSheet() {
    const spec = sheetSpec();
    const key = spec ? spec.key : "";
    if (key === sheetKey) return;
    curtain.hidden = !spec;
    for (const node of [gridWrap, viewBtn, veil, banners]) node.toggleAttribute("inert", !!spec);
    const prevKind = sheetKey.split(":")[0];
    sheetKey = key;
    if (!spec) {
      const closing = sheet.contains(deepActive());
      sheet.hidden = true; sheet.replaceChildren();
      if (closing && !gated) {
        const back = prevKind === "destinations" && !showMoves.hidden ? showMoves :
          prevKind === "result" && !btnResult.hidden ? btnResult :
          prevKind === "material" && materialAnchor && !materialAnchor.hidden ? materialAnchor :
          prevKind === "resign" ? btnResign : prevKind === "claim" ? btnDraw : btnGame;
        (back.disabled ? btnGame : back).focus({ preventScroll: true });
      }
      return;
    }
    const title = (t) => h("h2", { class: "sc-sheet-title", id: "sc-sheet-title", text: t });
    const row = (...k) => h("div", { class: "sc-row" }, ...k);
    const btn = (text, act, cls, extra) => h("button", Object.assign({ class: "sc-btn " + (cls || ""), type: "button", "data-act": act, text }, extra || {}));
    const sw = (id, emblem, name, note, on, act = "audio", disabled = false) => h("button", {
      class: "sc-btn sc-switch", type: "button", role: "switch", "aria-checked": String(on),
      "aria-label": name, "aria-describedby": "sc-note-" + id, "data-act": act, "data-id": id, disabled
    }, icon(emblem), h("span", { class: "sc-switch-text" },
      act === "cinema" ? h("strong", {}, h("b", { class: "sc-long-label", text: "Cinematic " }), "battles") : h("strong", { text: name }),
      h("span", { id: "sc-note-" + id, text: disabled ? "Off in Comfort" : note })),
    h("i", { class: "sc-knob", "aria-hidden": "true" }));
    const cameraOptions = () => h("div", { class: "sc-seg sc-camera-options", role: "group", "aria-label": "Board view" },
      ...VIEWS.map(([id, label]) => btn(label, "camera", "", { "data-id": id,
        "aria-pressed": String(effView() === id), disabled: sceneState === "error" && id !== "flat" })));
    let kids = [];
    if (spec.kind === "menu") {
      const continuing = !result() && model.snapshot.revision > 0;
      kids = [title("Shadow Chess"),
        btn(continuing ? "Continue game" : "Play computer", "play-solo", "sc-gold"),
        btn("Play online", "play-online"),
        cameraOptions(),
        btn("Settings", "settings", "sc-menu-settings")];
      if (sceneState === "error") kids.push(btn("3D unavailable · Retry", "retry"));
    } else if (spec.kind === "promotion") {
      const c = viewer();
      kids = [title("Promote your pawn"), h("div", { class: "sc-promo" }, ...promo().map(([id, t, name]) =>
        h("button", { class: "sc-btn sc-promo-btn", type: "button", "data-act": "promote", "data-id": id, "aria-label": "Promote to " + name.toLowerCase() },
          h("span", { class: "sc-glyph", "data-piece": c, "aria-hidden": "true" }, engraved(t)), h("span", { text: name }))))];
      if (typeof handlers.onCancelPromotion === "function") kids.push(row(btn("Cancel", "cancel-promotion")));
    } else if (spec.kind === "destinations") {
      const from = model.selectedSquare, type = occ.get(from).t;
      const options = [...legal.keys()].sort().map(to => {
        const target = occ.get(to);
        const enPassant = !target && type === "P" && from[0] !== to[0];
        const promotion = type === "P" && /[18]$/.test(to);
        const castle = type === "K" && Math.abs(from.charCodeAt(0) - to.charCodeAt(0)) === 2;
        const label = castle ? "Castle" : enPassant ? "En passant" : promotion && target ? "Take & promote" :
          promotion ? "Promote" : target ? "Take " + NAME[target.t] : "Move";
        return h("button", { type: "button", class: "sc-btn sc-destination", "data-act": "destination",
          "data-id": to, "data-take": target || enPassant ? "1" : "",
          "aria-label": to + ", " + label + (promotion && target ? ", capture " + NAME[target.t] : "") },
          h("strong", { text: to }), label === "Move" ? null : h("span", { text: label }));
      });
      const heading = title(human(NAME[type]) + " on " + from);
      // Enter that opened the sheet must not also submit the first move.
      heading.tabIndex = -1;
      kids = [heading,
        h("p", { class: "sc-note", text: "Choose a square to move there" }),
        h("div", { class: "sc-destinations", role: "group", "aria-label": "Choose a destination" }, ...options),
        row(btn("Back to the board", "close"))];
    } else if (spec.kind === "material") {
      kids = [title("Captured pieces"), captureTable(material), row(btn("Back to the board", "close"))];
    } else if (spec.kind === "resign") {
      kids = [title("Resign this game?"), h("p", { class: "sc-note", text: "Your opponent will be awarded the win." }), row(btn("Keep playing", "close"), btn("Resign", "confirm-resign", "sc-danger"))];
    } else if (spec.kind === "claim") {
      kids = [title(drawOffer() === "incoming" ? "Draw offer" : "Draw")];
      if (drawOffer() === "incoming") {
        kids.push(h("p", { class: "sc-note", text: "Your opponent offers a draw. Play a move to decline." }),
          btn("Accept draw", "accept-draw", "sc-gold sc-wide"));
      }
      for (const r of claims()) kids.push(btn("Claim draw: " + claimLabel(r), "claim", "sc-gold sc-wide", { "data-id": r }));
      const available = intended();
      if (available.length) {
        // A single native picker stays usable even when every quiet move qualifies.
        const select = h("select", { class: "sc-intent", "aria-label": "Intended move", "aria-describedby": "sc-intent-help" },
          h("option", { text: "Choose a move", value: "", disabled: true, selected: true }));
        const groups = new Map();
        for (const m of available) {
          if (!groups.has(m.reason)) {
            const group = h("optgroup", { label: claimLabel(m.reason) });
            select.append(group);
            groups.set(m.reason, group);
          }
          groups.get(m.reason).append(h("option", { value: moveKey(m), text: m.san }));
        }
        const submit = btn("Claim with move", "claim-move", "sc-gold", { disabled: true });
        select.addEventListener("change", () => { submit.disabled = !select.value; });
        kids.push(h("p", { id: "sc-intent-help", class: "sc-note", text: "Declare a move that would allow a draw. The board stays as it is." }),
          h("div", { class: "sc-intent-row" }, select, submit));
      }
      if (online() && !drawOffer()) kids.push(btn("Offer a draw to your opponent", "offer-draw", "sc-wide"));
      kids.push(row(btn("Back to the board", "close")));
    } else if (spec.kind === "setup") {
      const seg = h("div", { class: "sc-seg", role: "group", "aria-label": "Game mode" },
        btn("Solo", "mode", "", { "data-id": "solo", "aria-pressed": String(!online()) }),
        btn("Online", "mode", "", { "data-id": "online", "aria-pressed": String(online()) }));
      kids = [title(atMenu ? "Settings" : "Game"), h("div", { class: "sc-mode-view" }, seg, cameraOptions())];
      if (online() && model.canReturnToMatch) kids.push(btn("Return to previous match", "previous-match", "sc-wide"));
      if (!online()) {
        kids.push(h("div", { class: "sc-diffs", role: "group", "aria-label": "Opponent strength" }, ...DIFFS.map((d, i) =>
          h("button", { class: "sc-btn sc-diff", type: "button", "data-act": "difficulty", "data-id": d.id, "aria-pressed": String(d.id === diff().id) },
            h("span", { class: "sc-rank-man", "data-piece": d.id === diff().id ? "b" : "w", "aria-hidden": "true" }, engraved(["P", "N", "R", "K"][i])),
            h("span", { class: "sc-rank", "aria-hidden": "true" }, ...DIFFS.map((_, n) => h("i", { class: n <= i ? "sc-lit" : "" }))),
            h("strong", { text: d.name }), h("span", { class: "sc-level", text: d.note })))));
      } else if (paired()) {
        kids.push(h("p", { class: "sc-note", text: result() ? "This match is complete." : "Finish or resign this match before starting a new online game." }));
      } else if (waiting() && model.matchLink) {
        // The invite is only offered while the second seat is empty.
        kids.push(h("p", { class: "sc-note", text: "Share privately. Your friend can sign in to ShadoChat and join within 24 hours of game creation." }), h("input", { class: "sc-link", readonly: true, value: model.matchLink, "aria-label": "Invite link" }), btn("Copy link", "copy-link", "sc-wide"));
      } else if (waiting()) {
        kids.push(h("p", { class: "sc-note", text: "Waiting for your friend. Replacing the link cancels the previous invitation." }), btn("Replace invite link", "replace-invite", "sc-wide"));
      } else {
        kids.push(h("p", { class: "sc-note", text: "Two players, one board." }));
      }
      kids.push(h("div", { class: "sc-sound-set", role: "group", "aria-label": "Effects" },
        sw("cinematic", "crest", "Cinematic battles", "Captures & special moves", cinemaEnabled(), "cinema", suppressCinema()),
        sw("openingEnabled", "play", "Opening film", "Before the menu", openingEnabled(), "opening", suppressCinema()),
        sw("chessEndings", "flag", "Ending film", "Victory & defeat", endingsEnabled(), "endings", suppressCinema()),
        audioOn() ? sw("gameMusic", "notes", "Music", music() ? "During play" : "Turn on to listen", music()) : null,
        audioOn() ? h("button", { class: "sc-btn sc-switch sc-score-picker", type: "button", "data-act": "score-picker",
          "aria-label": "Choose music score, " + chosenScore().name, "aria-haspopup": "dialog" },
        h("span", { class: "sc-switch-text" }, h("strong", { text: "Score" }), h("span", { text: chosenScore().name })),
        icon("forward")) : null,
        audioOn() ? sw("gameSfx", "hearth", "Room sounds", "Moves, fire & rain", sfx()) : null));
      if (audioOn()) {
        if (audioFailed()) kids.push(h("div", { class: "sc-audio-note sc-audio-failed", role: "status" }, h("span", { text: "Sound could not start. The game is not affected." }), btn("Try sound again", "sound-retry", "sc-small")));
        else if (audioWaiting()) kids.push(h("p", { class: "sc-note sc-audio-note", role: "status", text: "Sound starts with your next tap or key press." }));
      }
      kids.push(row(btn(atMenu ? "Back to menu" : "Back to the board", "close"), failed() && model.canResumeMatch ? btn("Resume game", "mode", "sc-gold", { "data-id": "online" }) :
        connecting() || (paired() && !result()) ? null : btn("New game", "new-game", "sc-gold")));
      // Credits: a small quiet button in the corner of the title band, so it adds no height to the sheet. It is last
      // in the DOM on purpose: the sheet still opens with focus on its first control, and Credits is the last Tab stop.
      if (canReplay()) kids.push(btn("Replay opening", "replay", "sc-credits-btn sc-replay"));
      kids.push(btn("Credits", "credits", "sc-credits-btn"));
    } else if (spec.kind === "scores") {
      const choices = SCORES.map(item => {
        const radio = h("input", { type: "radio", name: "sc-music-score", value: item.id, checked: chosenScore() === item,
          "data-act": "score", "data-id": item.id });
        radio.addEventListener("change", () => {
          if (radio.checked && localSheet === "scores" && !gated && audioOn()) call("onCinemaPreferences", { chessScore: item.id });
        });
        return h("label", { class: "sc-score-choice" }, radio, scoreSeal(item.seal), h("strong", { text: item.name }),
          h("i", { class: "sc-score-mark", "aria-hidden": "true" }));
      });
      kids = [title("Music for the board"),
        h("div", { class: "sc-score-choices", role: "radiogroup", "aria-label": "Music score" }, ...choices),
        row(sw("gameMusic", "notes", "Music", music() ? "During play" : "Turn on to listen", music()),
          btn("Back to Game", "score-back", "sc-gold"))];
      if (audioFailed()) kids.push(btn("Try sound again", "sound-retry", "sc-small"));
    } else if (spec.kind === "credits") {
      // The filmed fire in the hearth is adapted from a share-alike work. The credit is stated here in full, and the
      // complete notice (source, licence address, list of changes) is a plain-text file on this site. The link opens
      // in a new tab so the game stays as it is, and the new page gets no handle on this one.
      kids = [title("Credits"),
        h("p", { class: "sc-credit" }, h("strong", { text: "Hearth fire footage" }),
          h("span", { text: "Adapted from “Fire looped 1” by Frank Vincentz, looping adaptation by Jahobr. Licensed CC BY-SA 3.0. The adapted footage is shared under the same licence." })),
        h("a", { class: "sc-btn sc-wide sc-credit-link", href: CREDIT_NOTICE_URL, target: "_blank", rel: "noopener noreferrer", text: "Full notice and licence (opens in a new tab)" }),
        h("p", { class: "sc-credit" }, h("strong", { text: "Computer opponent" }),
          h("span", { text: "Stockfish.js 19.0.1 Lite by the Stockfish and Stockfish.js contributors. The engine runs in a separate worker under the GNU GPL v3." })),
        row(
          h("a", { class: "sc-btn sc-credit-link", href: "/games/shadow-chess/engine/COPYING.txt", target: "_blank", rel: "noopener noreferrer", text: "GNU GPL v3" }),
          h("a", { class: "sc-btn sc-credit-link", href: "/games/shadow-chess/engine/source/stockfish-js-v19.0.1.zip", download: true, text: "Source code (ZIP)" }),
          h("a", { class: "sc-btn sc-credit-link", href: "/games/shadow-chess/engine/source/nn-61e7af4bb97d.nnue", download: true, text: "Network (NNUE)" })),
        h("a", { class: "sc-btn sc-wide sc-credit-link", href: "/games/shadow-chess/engine/chess-js-BSD-2-Clause.txt", target: "_blank", rel: "noopener noreferrer", text: "Chess rules · chess.js licence" }),
        row(btn("Back", "credits-back"))];
    } else if (spec.kind === "result") {
      const outcome = result().outcome;
      const verdict = outcome === "draw" ? "draw" : side(outcome) === viewer() ? "win" : "loss";
      const [name, reason] = statusText().split(" · ");
      const heading = title(name);
      heading.setAttribute("aria-label", statusText());
      if (reason) heading.append(h("span", { class: "sc-reason", text: reason }));
      const last = (model.history ?? model.snapshot.history)?.at(-1);
      const move = model.lastMove || model.snapshot.lastMove;
      const from = typeof move === "string" ? move.slice(0, 2) : move?.from;
      const to = typeof move === "string" ? move.slice(2, 4) : move?.to;
      const piece = squares.has(from) && squares.has(to) && occ.get(to);
      const lastMove = last || piece ? h("p", { class: "sc-coda" },
        h("span", { class: "sc-coda-label", text: "Last move" }),
        piece ? h("span", { class: "sc-glyph", "data-piece": piece.c, "aria-hidden": "true" }, engraved(piece.t)) : null,
        last ? h("strong", { text: last }) : null,
        piece ? h("span", { class: "sc-route-text", text: from + " → " + to }) : null) : null;
      sheet.dataset.verdict = verdict;
      kids = [illuminations(outcome, verdict), heading, lastMove, row(btn("View the board", "dismiss-result"),
        canReplayEnding() ? btn("Replay ending", "replay-ending") : null,
        btn("New game", "new-game", "sc-gold"))].filter(Boolean);
    }
    // A sheet that is rebuilt in place (a switch flipped, a strength chosen) keeps focus on the same control.
    const had = deepActive();
    const keep = had && sheet.contains(had) && had.dataset && had.dataset.act ? [had.dataset.act, had.dataset.id || ""] : null;
    sheet.replaceChildren(...kids);
    sheet.setAttribute("aria-labelledby", "sc-sheet-title");
    sheet.dataset.kind = spec.kind;
    sheet.hidden = false;
    if (spec.kind !== prevKind && !gated) {
      sheet.scrollTop = 0;
      // Coming back from Credits, focus returns to the Credits button it was opened from.
      const first = (prevKind === "credits" && spec.kind === "setup" && sheet.querySelector('[data-act="credits"]')) ||
        (prevKind === "scores" && spec.kind === "setup" && sheet.querySelector('[data-act="score-picker"]')) ||
        (spec.kind === "scores" && sheet.querySelector('input:checked')) ||
        (spec.kind === "destinations" && sheet.querySelector(".sc-sheet-title")) || sheet.querySelector("button:not(:disabled),select");
      if (first) first.focus({ preventScroll: prevKind !== "scores" });
    }
    else if (keep && !gated) {
      const same = [...sheet.querySelectorAll("[data-act]")].find((b) => b.dataset.act === keep[0] && (b.dataset.id || "") === keep[1]) ||
        (keep[0] === "sound-retry" ? sheet.querySelector('[data-act="audio"]') : null);
      // Comfort may have switched off or hidden the control under the keyboard cursor.
      const next = same && !same.disabled ? same : sheet.querySelector("button:not(:disabled)");
      if (next) next.focus({ preventScroll: true });
    }
  }
  function render() {
    const s = model.snapshot;
    el.dataset.view = effView();
    el.dataset.preparing = preparing() ? "1" : "";
    el.dataset.menu = atMenu && !openingActive ? "1" : "";
    el.dataset.hc = model.highContrast ? "1" : "";
    el.dataset.rm = model.reducedMotion ? "1" : "";
    el.dataset.cinema = cinemaEnabled() ? "1" : "";

    canvas.dataset.scLocked = locked() ? "1" : "";
    sub.textContent = waiting() ? "Online · waiting for opponent" : paired() ? "Online · opponent joined" : online() ? "Online match" : "Solo · " + diff().name;
    if (failed()) sub.textContent = "Online · match unavailable";
    else if (connecting()) sub.textContent = "Online · connecting";
    conn.hidden = !online();
    conn.dataset.on = model.connected === false ? "0" : "1";
    conn.lastChild.textContent = model.connected === false ? "Offline" : "Connected";
    if (cstate()) {   // precise wording when the controller reports the state
      const c = cstate();
      conn.dataset.on = c === "connected" ? "1" : "0";
      conn.lastChild.textContent = { connected: "Connected", connecting: "Connecting", reconnecting: "Reconnecting", failed: "Not connected", idle: "" }[c] || "";
      conn.hidden = !online() || c === "idle";
    }
    const text = statusText();
    pill.hidden = !!result() && (revealing() || dismissedResult !== s.revision);
    if (statusCopy.textContent !== text) statusCopy.textContent = text;
    pill.dataset.mine = s?.turn === viewer() && !model.busy && !offline() && !waiting() && !failed() && !connecting() && !result() ? "1" : "";
    btnGame.setAttribute("aria-expanded", String(inSetup()));
    pill.dataset.tone = result() ? "over" : engineStuck() ? "warn" : s && s.check ? "check" : offline() || failed() ? "warn" : "";
    const me = viewer(), them = me === "w" ? "b" : "w";
    const over = !!result();
    btnDraw.hidden = btnResign.hidden = over;
    const firstReveal = over && !revealing() && btnResult.hidden;
    btnResult.hidden = !over || revealing();
    btnResult.setAttribute("aria-expanded", String(over && !localSheet && !revealing() && dismissedResult !== s.revision));
    const fill = (P, color, name) => {
      const toMove = !!s && !over && !failed() && !connecting() && !waiting() && !offline() && s.turn === color;
      const colour = color === "w" ? "White" : "Black";
      const seat = material?.[color];
      const ahead = seat?.ahead || 0;
      const figures = seat?.figures || "";
      P.row.dataset.piece = color;
      P.row.dataset.turn = toMove ? "1" : "";
      P.name.textContent = name;
      P.role.textContent = colour + (toMove ? " · to move" : "");
      P.cap.dataset.piece = color === "w" ? "b" : "w";
      if (P.cap.dataset.figures !== figures) {
        P.cap.dataset.figures = figures;
        P.taken.dataset.groups = String(seat?.groups.length || 0);
        P.cap.replaceChildren(...(seat?.groups || []).map(t => {
          const count = seat.taken[t];
          return h("span", { class: "sc-trophy", "data-type": t, "data-count": count },
            engraved(t), count > 1 ? h("b", { text: String(count) }) : null);
        }));
      }
      P.lead.textContent = ahead > 0 ? "+" + ahead : "";
      P.row.dataset.ahead = ahead ? "1" : "";
      P.row.dataset.long = name.length >= 7 ? "1" : "";
      P.taken.hidden = !figures;
      P.open.hidden = !figures && !ahead;
      P.open.disabled = !!promo() || (over && dismissedResult !== s?.revision);
      const label = name + ", " + colour + (toMove ? ", to move" : "") +
        (seat?.summary ? ". Captured " + seat.summary : "") + (ahead > 0 ? ". Ahead by " + ahead + (ahead === 1 ? " point" : " points") : "");
      P.row.setAttribute("aria-label", label);
      P.open.setAttribute("aria-label", "Show captures and material. " + label);
      P.open.setAttribute("aria-expanded", String(localSheet === "material"));
    };
    fill(pTop, them, failed() ? "No opponent" : waiting() ? "Seat open" : online() ? "Opponent" : diff().name);
    fill(pBottom, me, "You");
    const wait = waiting() || failed() || connecting(); // no match to draw or resign in
    btnResign.disabled = over || !s || wait;
    btnResign.title = wait ? "Available once an opponent has joined" : "";
    const offer = !over && !wait && online() ? drawOffer() : null;
    const canDraw = !over && !wait && !offline() && !model.busy && (claimAvailable() || (online() && offer !== "outgoing"));
    btnDraw.dataset.incoming = offer === "incoming" ? "1" : "";
    btnDraw.disabled = !canDraw;
    drawLbl.textContent = over || wait ? "Draw" : offer === "incoming" ? "Draw offer" : claimAvailable() ? "Claim draw" : offer ? "Offered" : online() ? "Offer draw" : "Draw";
    btnDraw.title = wait ? "Available once an opponent has joined" : canDraw ? "" : offer ? "Your draw offer awaits a reply" : "No draw can be claimed right now";
    if (wait && (localSheet === "resign" || localSheet === "claim")) localSheet = null;
    // Sound button: one name ("Sound"), pressed when any layer is on. The crossed-out icon, not colour, shows "off".
    btnSound.hidden = !audioOn();
    if (audioOn()) {
      if (anySound()) lastMix = { gameMusic: music(), gameSfx: sfx() };
      const st = !anySound() ? "off" : audioFailed() ? "failed" : audioWaiting() ? "wait" : "on";
      btnSound.dataset.state = st;
      btnSound.setAttribute("aria-pressed", String(anySound()));
      const label = st === "failed" ? "Sound. It could not start. Activate to try again" : st === "wait" ? "Sound. Starts with your next tap or key press" : "Sound";
      if (btnSound.getAttribute("aria-label") !== label) btnSound.setAttribute("aria-label", label);
      btnSound.title = st === "failed" ? "Sound could not start. Tap to try again." : st === "off" ? "Sound is off" : st === "wait" ? "Sound starts with your next tap" : "Sound is on";
    }
    const target = effView() === "flat" ? "3D" : "2D";
    viewLbl.textContent = target;
    viewBtn.title = "Switch to " + target;
    viewBtn.setAttribute("aria-label", "Change view. " + viewBtn.title);
    viewBtn.hidden = sceneState === "error";
    renderScore(); renderGrid(); renderBanners(); renderVeil();
    // The returning View result button shortens the move list. Align it once,
    // then leave the player's scroll position alone during review.
    if (firstReveal && !scoreList.hidden) scoreList.scrollTop = scoreList.scrollHeight;
    if (!openingActive) renderSheet();
    renderGate();
  }

  // ---------------------------------------------------------------- events
  const sendView = (v) => canvas.dispatchEvent(new CustomEvent("shadowchess:view", { detail: { view: v } }));
  function chooseView(v) {
    if (!VIEWS.some(([id]) => id === v)) return;
    view = v;
    if (v !== "flat") { camera = v; sendView(v); }
  }
  function leaveMenu() {
    atMenu = false;
    call("onPlay");
  }
  function onClick(ev) {
    if (ev.composedPath().includes(opening) || (openingActive && !top.contains(ev.target) && !gate.contains(ev.target))) return;
    const sqBtn = ev.target.closest("[data-sq]");
    if (sqBtn && el.contains(sqBtn)) {
      if (gated) return;
      focusSq = sqBtn.dataset.sq;
      if (!locked()) call("onSquare", focusSq);
      renderGrid();
      return;
    }
    if (ev.target === curtain) {
      dismissSheet();
      return;
    }
    const t = ev.target.closest("[data-act]");
    if (!t || !el.contains(t) || t.disabled) return;
    // While the gate is up, only the gate's own buttons act, whatever a browser without `inert` lets through.
    if (gated && !gate.contains(t)) return;
    const id = t.dataset.id;
    switch (t.dataset.act) {
      case "skip-battle": canvas.dispatchEvent(new CustomEvent("shadowchess:skip")); break;
      case "exit": releaseScreen(); call("onExit"); break;
      case "fs-rotate": if (canLock() && !acquiring) void requestSideways(); break;
      // Sound. Every one of these runs inside the player's own tap or key press, which is the gesture a browser
      // needs before it will play anything. The host does the playing, and the model comes back with the new state.
      case "sound":
        if (!audioOn()) break;
        if (audioFailed()) call("onAudioPreferences", { gameMusic: music(), gameSfx: sfx() });           // same choice, new attempt
        else if (anySound()) call("onAudioPreferences", { gameMusic: false, gameSfx: false });
        else call("onAudioPreferences", { gameMusic: lastMix.gameMusic, gameSfx: lastMix.gameSfx });
        break;
      case "cinema": if (!suppressCinema()) call("onCinemaPreferences", { cinematic: !cinemaEnabled() }); break;
      case "opening": if (!suppressCinema()) call("onCinemaPreferences", { openingEnabled: !openingEnabled() }); break;
      case "endings": if (!suppressCinema()) call("onCinemaPreferences", { chessEndings: !endingsEnabled() }); break;
      case "score-picker": if (audioOn()) localSheet = "scores"; break;
      case "score-back": localSheet = "setup"; break;
      case "sound-retry": if (audioOn()) call("onAudioPreferences", { gameMusic: music(), gameSfx: sfx() }); break;
      case "audio": if (audioOn() && (id === "gameMusic" || id === "gameSfx")) call("onAudioPreferences", { [id]: !(model[id] === true) }); break;
      case "setup": localSheet = inSetup() ? null : "setup"; break;
      case "destinations":
        if (localSheet === "destinations") localSheet = null;
        else if (!locked() && canList()) localSheet = "destinations";
        break;
      case "destination":
        if (localSheet !== "destinations" || !canList() || sheetKey !== listKey() || !legal.has(id)) return;
        localSheet = null;
        focusSq = id;
        call("onSquare", id);
        break;
      case "replay":
        if (localSheet !== "setup" || !canReplay()) return;
        localSheet = null;
        render();
        canvas.dispatchEvent(new CustomEvent("shadowchess:replay"));
        return;
      case "replay-ending":
        if (sheet.hidden || sheet.dataset.kind !== "result" || !canReplayEnding()) return;
        dismissedResult = model.snapshot.revision;
        render();
        canvas.dispatchEvent(new CustomEvent("shadowchess:replay-ending"));
        // The film owns the stage until setOpening(false) returns to the result.
        if (openingActive) dismissedResult = null;
        return;
      case "material":
        if (!material || promo()) return;
        materialAnchor = t;
        localSheet = localSheet === "material" ? null : "material";
        break;
      case "credits": localSheet = "credits"; break;
      case "credits-back": localSheet = "setup"; break;
      case "resign": localSheet = "resign"; break;
      case "confirm-resign": localSheet = null; call("onResign"); break;
      case "draw": if (claimAvailable() || drawOffer() === "incoming") localSheet = "claim"; else if (online() && !drawOffer()) call("onOfferDraw"); break;
      case "claim": if (claims().includes(id)) { localSheet = null; call("onClaimDraw", id); } break;
      case "claim-move": {
        const choice = sheet.querySelector(".sc-intent")?.value;
        const declared = intended().find((m) => moveKey(m) === choice);
        if (declared) { localSheet = null; call("onClaimDraw", declared.reason, declared.uci); }
        break;
      }
      case "offer-draw": localSheet = null; call("onOfferDraw"); break;
      case "accept-draw": localSheet = null; if (drawOffer() === "incoming") call("onAcceptDraw"); break;
      case "retry-engine": if (engineStuck()) call("onRetryEngine"); break;
      case "settings": localSheet = "setup"; break;
      case "play-solo":
        localSheet = null;
        if (result()) call("onNewGame");
        leaveMenu();
        break;
      case "play-online":
        localSheet = "setup";
        call("onMode", "online");
        leaveMenu();
        break;
      case "mode":
        call("onMode", id);
        if (atMenu && id === "online") leaveMenu();
        break;
      case "previous-match": localSheet = null; call("onReturnToMatch"); break;
      case "difficulty": call("onDifficulty", id); break;
      case "new-game": localSheet = null; dismissedResult = model.snapshot ? model.snapshot.revision : 0; call("onNewGame"); if (atMenu) leaveMenu(); break;
      case "promote": call("onPromotion", id); break;
      case "cancel-promotion": call("onCancelPromotion"); break;
      case "dismiss-result": dismissedResult = model.snapshot ? model.snapshot.revision : 0; break;
      case "result":
        if (result() && !revealing()) {
          localSheet = null;
          dismissedResult = null;
        }
        break;
      case "dismiss-error": dismissedError = model.error ? String(model.error.message || model.error) : null; break;
      case "close": localSheet = atMenu ? "menu" : null; break;
      case "retry": canvas.dispatchEvent(new CustomEvent("shadowchess:retry")); break;
      case "replace-invite": call("onReplaceInvitation"); break;
      case "copy-link": {
        if (!model.matchLink) break;
        const manual = () => {
          if (!t.isConnected) return;
          const input = sheet.querySelector(".sc-link");
          if (input) { input.focus(); input.select(); t.textContent = "Copy selected link manually"; }
        };
        try {
          if (navigator.clipboard) navigator.clipboard.writeText(model.matchLink).then(() => { t.textContent = "Copied"; }, manual);
          else manual();
        } catch { manual(); }
        break;
      }
      case "camera": chooseView(id); break;
      case "view": chooseView(view === "flat" ? camera : "flat"); break;
      default: return;
    }
    if (!disposed) render();
  }
  function dismissSheet() {
    if (promo()) call("onCancelPromotion");
    else if (localSheet === "credits" || localSheet === "scores") localSheet = "setup";
    else if (atMenu) localSheet = "menu";
    else if (localSheet) localSheet = null;
    else if (result()) dismissedResult = model.snapshot?.revision;
    if (!disposed) render();
  }
  function onKey(ev) {
    if (!gated && el.dataset.battle === "1" && ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      canvas.dispatchEvent(new CustomEvent("shadowchess:skip"));
      return;
    }
    if (ev.composedPath().includes(opening) || (openingActive && !gated)) return;
    if (gated) {
      // Modal: Tab stays inside the gate, and no other key reaches the game underneath.
      if (ev.key === "Tab") {
        const stops = [...gate.querySelectorAll("button")].filter((b) => !b.hidden && !b.disabled);
        if (!stops.length) { ev.preventDefault(); return; }
        const i = stops.indexOf(deepActive()); // the real focused button, also inside a shadow root
        const next = ev.shiftKey ? (i <= 0 ? stops.length - 1 : i - 1) : (i < 0 || i === stops.length - 1 ? 0 : i + 1);
        ev.preventDefault();
        stops[next].focus({ preventScroll: true });
      }
      return;
    }
    if (ev.key === "Escape" && !sheet.hidden) {
      ev.preventDefault();
      dismissSheet();
      return;
    }
    const b = ev.target.closest && ev.target.closest("[data-sq]");
    if (!b) return;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[ev.key];
    if (!step) return;
    const order = [...grid.children];
    const i = order.indexOf(b);
    if (Math.abs(step) === 1 && Math.floor((i + step) / 8) !== Math.floor(i / 8)) { ev.preventDefault(); return; }
    const next = order[i + step];
    ev.preventDefault();
    if (!next) return;
    focusSq = next.dataset.sq;
    for (const x of order) x.tabIndex = x === next ? 0 : -1;
    next.focus({ preventScroll: true });
  }
  // Second guard for browsers without `inert`: focus that lands behind the gate is brought back to it.
  function onFocusIn(ev) {
    if (gated && !gate.contains(ev.target)) gateCard.focus({ preventScroll: true });
  }
  function onScene(ev) {
    const d = ev.detail || {};
    sceneState = d.state || sceneState;
    sceneMsg = d.message || "";
    render();
  }
  // The scene reports the camera it is actually using (it switches to Overhead by itself under high contrast, and
  // back to Seat view when contrast is restored). The label follows it. A player who chose the flat board stays there.
  function onSceneView(ev) {
    const v = ev.detail && ev.detail.view;
    if ((v !== "seat" && v !== "top") || view === "flat" || view === v) return;
    view = camera = v;
    render();
  }
  canvas.addEventListener("shadowchess:viewchange", onSceneView);
  // A close-up hides the focused rails and browser focus otherwise falls out
  // of the game. Hand it to Skip so Escape still works from inside this root.
  let battleReturn = null;
  const battleFocus = new MutationObserver(() => {
    // The presentation timer may expire while the camera is still returning
    // on a slow device. Reveal the sheet only after the actual close-up ends.
    if (result() && !model.storyPending) render();
    if (gated || openingActive) return;
    const active = deepActive();
    if (el.dataset.battle === "1") {
      if (active === skipBattle || (active && active !== document.body && !el.contains(active))) return;
      battleReturn = active && el.contains(active) ? active : null;
      skipBattle.focus({ preventScroll: true });
    } else {
      if (active === skipBattle) {
        const back = battleReturn?.isConnected && !battleReturn.disabled && !battleReturn.hidden && sheet.hidden ?
          battleReturn : gameFocus();
        back.focus({ preventScroll: true });
      }
      battleReturn = null;
    }
  });
  battleFocus.observe(el, { attributes: true, attributeFilter: ["data-battle"] });
  el.addEventListener("click", onClick);
  el.addEventListener("keydown", onKey);
  el.addEventListener("focusin", onFocusIn);
  canvas.addEventListener("shadowchess:scene", onScene);
  window.addEventListener("resize", onViewport);
  window.addEventListener("orientationchange", onViewport);
  document.addEventListener("fullscreenchange", onFullscreenChange);
  const vv = window.visualViewport || null;
  if (vv) vv.addEventListener("resize", onViewport);
  const so0 = orientation();
  if (so0 && typeof so0.addEventListener === "function") so0.addEventListener("change", onViewport);
  let ro = null;
  if (typeof ResizeObserver === "function") { ro = new ResizeObserver(onViewport); ro.observe(el); }
  measure();
  render();

  return {
    canvas, opening, setOpening,
    showMenu() {
      if (disposed) return;
      atMenu = true;
      localSheet = "menu";
      render();
    },
    update(next) {
      if (disposed) return;
      model = next || {};
      if (model.errorKind === "scene" && !model.sceneReady && sceneState === "loading") sceneState = "error";
      // A new match can finish on the very same ply as the previous one.
      if (!result()) dismissedResult = null;
      occ = parseFen(model.snapshot && model.snapshot.fen);
      material = waiting() || failed() || connecting() ? null :
        inventory(model.snapshot, model.history ?? model.snapshot?.history, occ);
      if (localSheet === "material" && (!material || promo() || (result() && dismissedResult !== model.snapshot?.revision))) localSheet = null;
      legal = normTargets(model.legalTargets);
      if (localSheet === "destinations" && (!canList() || sheetKey !== listKey())) localSheet = null;
      if (localSheet === "claim" && !claimAvailable() && (drawOffer() !== "incoming" || result() || offline() || model.busy)) localSheet = null;
      if (localSheet === "resign" && result()) localSheet = null;
      if (localSheet === "scores" && !audioOn()) localSheet = "setup";
      render();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      battleFocus.disconnect();
      releaseScreen();
      el.removeEventListener("click", onClick);
      el.removeEventListener("keydown", onKey);
      el.removeEventListener("focusin", onFocusIn);
      canvas.removeEventListener("shadowchess:scene", onScene);
      canvas.removeEventListener("shadowchess:viewchange", onSceneView);
      window.removeEventListener("resize", onViewport);
      window.removeEventListener("orientationchange", onViewport);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      if (vv) vv.removeEventListener("resize", onViewport);
      if (so0 && typeof so0.removeEventListener === "function") so0.removeEventListener("change", onViewport);
      if (ro) ro.disconnect();
      el.remove();
    },
  };
}
