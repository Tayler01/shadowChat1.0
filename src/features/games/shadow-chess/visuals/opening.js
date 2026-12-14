// Shadow Chess prologue. The camera belongs to the scene. This layer owns
// the soundtrack, its clock, captions and presentation inside the fullscreen UI.
const LENGTH = 21;
const ENDING_LENGTH = 9;
const MIX_LEVEL = .8;
const TITLE_IN = 17.73, TITLE_OUT = 20.0;
const CUTS = [2.9, 6.9, 9.08, 11.8, 17.62];
const TRACKS = [
  ["gameMusic", "/games/shadow-chess/prologue/score.mp3"],
  ["gameSfx", "/games/shadow-chess/prologue/room.mp3"],
];
const CAPTIONS = [
  [.15, 1.95, "", "[Bell, rain and distant thunder]"],
  [2, 3.98, "Queen", "I buried that knight…"],
  [4.58, 6.71, "Queen", "a hundred winters ago."],
  [7.2, 8.815, "King", "Then tell me…"],
  [9.18, 11.95, "King", "whose hooves are on the bridge?"],
  [12.12, 13.58, "", "[Wings unfurl]"],
  [13.66, 15.78, "", "[Metal clashes twice]"],
  [16.13, 17.68, "", "[Ceramic shatters. A signet ring strikes the board.]"],
  [18.535, 19.85, "Queen", "Your move."],
];
const smooth = (x) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
const empty = () => {};

// A separate, short effects layer. Each oak leaf hangs on its own pivot.
// The pins strain in uneven steps, then the far stop takes the weight.
// Both original stems and the gate share the same playback clock.
export function gateSounds(ctx) {
  const rate = ctx.sampleRate;
  const gate = ctx.createBuffer(2, Math.round(2.9 * rate), rate);
  for (const side of [0, 1]) {
    const out = gate.getChannelData(side);
    function ring(at, hz, gain, loss) {
      const start = Math.round(rate * at);
      const end = Math.min(out.length, start + Math.ceil(rate * 7 / loss));
      const angle = 2 * Math.PI * hz / rate, decay = Math.exp(-loss / rate);
      const a = 2 * decay * Math.cos(angle), b = decay * decay;
      let x = 0, y = -gain * Math.sin(angle) / decay;
      for (let i = start; i < end; i++) {
        const next = a * x - b * y;
        out[i] += x * Math.min(1, (end - i - 1) / (.012 * rate));
        y = x;
        x = next;
      }
    }
    const lift = .73 + side * .004;
    ring(lift, 142, .086, 24);
    ring(lift + .013, 637, .026, 47);
    ring(lift + .031, 1591, .014, 29);
    ring(lift + .087, 431, .023, 33);
    let seed = 4173 + side, rough = 0, body = 0;
    for (let i = 0; i < 1.191 * rate; i++) {
      const t = i / rate;
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      rough += .29 * (seed / 2147483648 - 1 - rough);
      body += .039 * (rough - body);
      const catchWeight = Math.max(0, 1 - Math.abs(t - .021) / .021);
      const drag = Math.max(0, 1 - ((t - .61) / .58) ** 2);
      out[Math.round(lift * rate) + i] += rough * (.338 * catchWeight + .06 * drag) + body * .34 * drag;
    }
    for (const leaf of [0, 1]) {
      const near = side === leaf;
      const level = near ? .059 : .026;
      const start = 1.04 + .046 * leaf + (near ? 0 : .007);
      for (let i = 0; i < 25; i++) {
        const u = i / 24, pressure = 1 - u * u;
        const t = start + .87 * u + .006 * Math.sin(9.3 * i);
        ring(t, 84 + 17 * leaf + 27 * u, level * pressure, 18);
        ring(t + .006, 219 + 41 * leaf - 39 * u, level * .48 * pressure, 27);
      }
      // Keep the stop low beneath the Queen's first line.
      const stop = 2.64 + .027 * leaf + (near ? 0 : .006);
      ring(stop, 108, level * .61, 24);
      ring(stop + .005, 283, level * .26, 39);
    }
    // The raven crosses the bell from the right. A low pressure pulse
    // arrives before the trailing feathers. Leave the Queen's line clear.
    for (const [at, pan, strength] of [[1.28, .62, .58], [1.57, .36, 1], [1.86, .08, .83]]) {
      const level = strength * Math.sqrt(.5 * (1 + (side ? pan : -pan)));
      let air = 0, low = 0;
      const center = Math.round((at + (side ? 0 : .00056 * pan)) * rate);
      const span = Math.round(rate * .084);
      for (let i = -span; i < span * 1.5; i++) {
        const u = i / span;
        const down = Math.max(0, 1 - u * u);
        const edge = Math.max(0, 1 - ((u - .33) / .57) ** 2);
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        air += .25 * (seed / 2147483648 - 1 - air);
        low += .021 * (air - low);
        out[center + i] += level * (.56 * low * down * down + .113 * (air - low) * edge);
      }
      ring(at, 116 + 11 * pan, level * .036, 41);
    }
  }
  return gate;
}

function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = "sc-film-" + cls;
  if (text) n.textContent = text;
  return n;
}
function control(label, act) {
  const n = node("button", act, label);
  n.type = "button";
  n.dataset.act = act;
  if (act === "skip-intro") {
    n.setAttribute("aria-keyshortcuts", "Escape");
    n.title = "Skip opening (Esc)";
  }
  return n;
}
function wordmark() {
  const title = node("h1", "mark");
  title.append(node("span", "shadow", "Shadow"), document.createTextNode(" "), node("span", "chess", "Chess"));
  return title;
}

function cover() {
  const screen = node("section", "cover");
  screen.setAttribute("aria-label", "Shadow Chess");
  const plate = node("div", "plate");
  const enter = control("Enter the hall", "enter-hall");
  const skip = control("Skip to board", "skip-intro");
  plate.append(node("i", "crown"), wordmark(), node("i", "scroll"), enter, skip);
  screen.append(plate);
  return screen;
}
function projection() {
  const screen = node("section", "projection");
  screen.setAttribute("aria-label", "Shadow Chess opening film");
  const fade = node("div", "fade");
  const reveal = node("div", "reveal");
  reveal.append(node("i", "crown"), wordmark(), node("i", "scroll"));
  const controls = node("div", "controls");
  const cc = control("CC", "captions");
  cc.setAttribute("role", "switch");
  cc.setAttribute("aria-label", "Closed captions");
  cc.title = "Closed captions";
  controls.append(cc, control("Skip", "skip-intro"));
  const cue = node("div", "caption");
  cue.setAttribute("aria-live", "polite");
  cue.setAttribute("aria-atomic", "true");
  const speaker = node("strong", "speaker");
  const speech = node("span", "line");
  const rhythm = node("span", "sound");
  cue.append(speaker, speech, rhythm);
  const loading = node("span", "loading", "Entering the hall…");
  loading.setAttribute("role", "status");
  const progress = node("i", "time");
  screen.append(fade, reveal, controls, cue, loading, progress);
  return { screen, fade, reveal, cc, cue, speaker, speech, rhythm, loading, progress };
}

function caption(p, t, enabled) {
  const row = enabled && CAPTIONS.find(([begin, end]) => t >= begin && t < end);
  const beat = enabled && t >= 8.95 && t < 12.12;
  if (beat !== p.beat) { p.beat = beat; p.rhythm.textContent = beat ? "[Hoofbeats approach]" : ""; }
  if (row === p.line) return;
  p.line = row;
  p.speaker.textContent = row ? row[2] : "";
  p.speech.textContent = row ? row[3] : "";
}
function paint(p, t, enabled) {
  let shade = Math.max(1 - smooth(t / .65), smooth((t - 20) / .88));
  for (const cut of CUTS) shade = Math.max(shade, .48 * smooth(1 - Math.abs(t - cut) / .18));
  const showing = t >= TITLE_IN && t < TITLE_OUT;
  if (showing) {
    const pos = (t - TITLE_IN) / (TITLE_OUT - TITLE_IN);
    const opacity = smooth(pos / .24) * smooth((1 - pos) / .2);
    p.reveal.style.opacity = opacity;
    p.reveal.style.transform = "scale(" + (.97 + .052 * smooth(pos)) + ")";
    p.reveal.style.setProperty("--seal", smooth(pos / .38).toFixed(3));
    p.reveal.style.setProperty("--spark", (1 - smooth(Math.abs(pos - .35) / .18)).toFixed(3));
    p.reveal.style.setProperty("--gleam", (160 - 218 * pos) + "%");
    shade = Math.max(shade, .46 * opacity);
  } else if (p.reveal.style.opacity) {
    p.reveal.style.opacity = "";
  }
  p.fade.style.opacity = shade.toFixed(3);
  p.progress.style.transform = "scaleX(" + (t / LENGTH).toFixed(5) + ")";
  caption(p, t, enabled);
}

// A short scored title over the actual board. Both cuts share the same
// cover, rotation gate, Escape handling and foreground playback clock.
function endingProjection({ won, winner, reason }) {
  const screen = node("section", "projection");
  const verdict = won ? "Victory" : "Defeat";
  screen.setAttribute("aria-label", verdict + " film");
  const fade = node("div", "fade");
  fade.style.opacity = "0";
  const controls = node("div", "controls");
  const skip = control("Skip", "skip-intro");
  skip.setAttribute("aria-label", "Skip ending");
  skip.title = "Skip ending (Esc)";
  controls.append(skip);
  const reveal = node("div", "verdict");
  reveal.dataset.won = won ? "1" : "0";
  const mark = node("h1", "mark");
  mark.append(node("span", "word", verdict));
  const side = winner === "white" ? "White" : "Black";
  const line = side + " wins" + (reason === "checkmate" ? " by checkmate" : reason === "resignation" ? " by resignation" : "");
  reveal.append(mark, node("div", "verdict-line", line));
  const progress = node("i", "time");
  screen.append(fade, reveal, controls, progress);
  return { screen, fade, reveal, progress };
}
function paintEnding(p, t) {
  // Cut to the tableau under the outgoing board's black frame.
  const enter = smooth(t / .2) * (1 - smooth((t - .31) / .49));
  p.fade.style.opacity = Math.max(enter, smooth((t - 8.54) / .43)).toFixed(3);
  const at = smooth((t - 6.26) / .61);
  p.reveal.style.opacity = (at * (1 - smooth((t - 8.35) / .4))).toFixed(3);
  p.reveal.style.transform = "translateY(" + ((1 - at) * 9).toFixed(2) + "px)";
  p.reveal.style.setProperty("--gleam", (140 - 206 * smooth((t - 6.46) / 1.98)) + "%");
  if (t >= 6.26) {
    const spread = smooth((t - 6.4) / .84);
    p.reveal.style.setProperty("--spread", spread.toFixed(3));
    p.reveal.style.setProperty("--inscription", smooth((t - 6.61) / .58).toFixed(3));
  }
  p.progress.style.transform = "scaleX(" + (t / ENDING_LENGTH).toFixed(5) + ")";
}

function stopSources(s) {
  for (const { source, gain } of s.voices) {
    try { source.stop(); } catch { /* already ended */ }
    source.disconnect();
    gain.disconnect();
  }
  s.voices.length = 0;
}
function silence(s) {
  stopSources(s);
  if (s.audio && s.audio.state !== "closed") void s.audio.close().catch(empty);
  s.audio = null;
  s.tracks.length = 0;
}
function phaseTime(s) {
  const wall = performance.now() / 1000;
  if (s.audio) {
    const t = s.audio.currentTime;
    // A cold audio device may report running before the first render quantum.
    // The sound clock starts only after the exterior is ready. A stalled
    // clock must still hand off to silent playback.
    const healthy = s.lastTime !== t || (s.elapsed === 0 ? wall < s.deadline : wall - s.lastTick < .65);
    if (s.audio.state === "running" && healthy) {
      if (s.lastTime !== t) { s.lastTime = t; s.lastTick = wall; }
      return Math.max(s.elapsed, t - s.audioZero);
    }
    // OS interruptions and an audio clock that never advances must not
    // leave a silent, frozen prologue. Continue from the last painted frame.
    silence(s);
    s.wallZero = wall - s.elapsed;
  }
  return Math.max(s.elapsed, wall - s.wallZero);
}

export function createOpening(ui, { onStart = empty, onFrame = empty, onFinish = empty, onEndingCue = empty, openingReady = () => true, comfort: initial = {} } = {}) {
  const host = ui.opening;
  const root = host.closest(".sc");
  const style = node("style");
  style.textContent = STYLES;
  let current = null, disposed = false, enabled = true, pageAway = false, closeTail = null;
  let comfort = { ...initial }, captions = true;
  const forbidden = () => !!(comfort.reducedMotion || comfort.highContrast);
  const canPlay = () => enabled && !host.hidden && !document.hidden && !pageAway;
  const policy = (key) => comfort[key] === true;

  // Return control on the same frame. Give an interrupted note a short
  // audio-clock release before closing the private opening context.
  function release(s) {
    const audio = s.audio;
    if (!s.running || !s.elapsed || !s.voices.length || audio?.state !== "running") { silence(s); return; }
    try {
      const now = audio.currentTime;
      for (const { source, gain } of s.voices) {
        const level = gain.gain;
        level.cancelScheduledValues(now);
        level.setValueAtTime(level.value, now);
        level.linearRampToValueAtTime(0, now + .014);
        source.stop(now + .016);
      }
      const close = () => {
        if (closeTail !== close) return;
        clearTimeout(timer);
        closeTail = null;
        silence(s);
      };
      const timer = setTimeout(close, 46);
      closeTail = close;
    } catch { silence(s); }
  }
  function finish(skipped = false, unavailable = false) {
    const s = current;
    if (!s) return;
    current = null;
    window.cancelAnimationFrame(s.raf);
    clearTimeout(s.timeout);
    s.abort.abort();
    if (skipped) release(s);
    else silence(s);
    delete root.dataset.holdBoard;
    // The final frame is fully dark. Carry that same exposure over the
    // resize and the first board render, then bring up the room lights.
    // Skip, rotation and accessibility changes stay immediate.
    if (!disposed && !forbidden() && s.elapsed >= (s.ending ? ENDING_LENGTH : LENGTH)) {
      root.dataset.filmReturn = s.ending ? "ending" : "opening";
    }
    host.replaceChildren();
    ui.setOpening(false);
    if (!disposed) onFinish(s.ending, unavailable);
  }

  function tick(s) {
    if (s !== current || !s.running) return;
    if (!canPlay()) { sync(); return; }
    const length = s.ending ? ENDING_LENGTH : LENGTH;
    s.elapsed = Math.min(length, phaseTime(s));
    if (s.ending) {
      paintEnding(s.p, s.elapsed);
      if (s.elapsed >= .2) {
        if (root.dataset.holdBoard) delete root.dataset.holdBoard;
        onFrame(s.elapsed, s.ending);
      }
    } else {
      if (!s.p.loading.hidden && (s.elapsed > 0 || !s.audio)) s.p.loading.hidden = true;
      paint(s.p, s.elapsed, captions);
      onFrame(s.elapsed);
    }
    if (current !== s || !s.running) return;
    if (s.elapsed >= length) finish();
    else s.raf = window.requestAnimationFrame(() => tick(s));
  }

  // Schedule every stem against one audio clock. A resumed film creates new
  // one-shot sources at the saved offset. It never starts a second full mix.
  function play(s) {
    if (s !== current || s.running || !s.ready || !canPlay()) return;
    s.wallZero = performance.now() / 1000 - s.elapsed;
    if (s.audio && s.tracks.length && s.audio.state === "running") {
      try {
        const when = s.audio.currentTime + .035;
        for (const { key, buffer } of s.tracks) {
          if (s.elapsed >= buffer.duration) continue;
          const source = s.audio.createBufferSource(), gain = s.audio.createGain();
          s.voices.push({ key, source, gain });
          gain.gain.value = policy(key) ? MIX_LEVEL : 0;
          source.buffer = buffer;
          source.connect(gain);
          gain.connect(s.audio.destination);
          source.start(when, s.elapsed);
        }
        s.audioZero = when - s.elapsed;
        s.lastTime = null;
      } catch { silence(s); }
    } else silence(s);
    s.running = true;
    if (s.ending) onEndingCue(s.ending, s.elapsed);
    tick(s);
  }

  function sync() {
    if (!enabled || document.hidden || pageAway) closeTail?.();
    const s = current;
    if (!s || !s.p) return;
    if (!canPlay()) {
      s.checkedAt = null;
      if (!s.running) return;
      s.running = false;
      window.cancelAnimationFrame(s.raf);
      if (s.ending) onEndingCue(null);
      stopSources(s);
      return;
    }
    if (s.ready && !s.running) play(s);
  }

  function startFilm(s) {
    if (s !== current || s.p) return;
    s.exteriorLeft = 6500;
    s.checkedAt = null;
    s.p = projection();
    s.p.cc.setAttribute("aria-checked", String(captions));
    host.replaceChildren(style, s.p.screen);
    if (!host.hidden) host.focus({ preventScroll: true });
    // The AudioContext is only created from Enter the hall, or Game > Replay
    // opening. A visit to the title, a muted player or an unsupported browser
    // never needs permission to start sound.
    function checkExterior() {
      if (s !== current || s.ready) return;
      // The audio timeout and a cold GPU are independent. Count only
      // visible landscape time and keep the loading screen skippable.
      if (!openingReady()) {
        const now = performance.now(), active = canPlay();
        if (active && s.checkedAt !== null) s.exteriorLeft -= now - s.checkedAt;
        s.checkedAt = active ? now : null;
        if (s.exteriorLeft <= 0) { finish(false, true); return; }
        if (s.exteriorLeft < 4800 && !s.waiting) {
          s.waiting = true;
          s.p.loading.textContent = "Preparing the castle…";
        }
        s.raf = window.requestAnimationFrame(checkExterior);
        return;
      }
      s.deadline = performance.now() / 1000 + .65;
      s.ready = true;
      sync();
    }
    function ready() {
      if (s !== current || s.abort.signal.aborted) return;
      clearTimeout(s.timeout);
      s.abort.abort();
      checkExterior();
    }
    onFrame(0);
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio || !TRACKS.some(([key]) => policy(key))) { ready(); return; }
    try {
      const ctx = new Audio();
      s.audio = ctx;
      const armed = ctx.state === "running" ? Promise.resolve() : ctx.resume();
      s.timeout = setTimeout(ready, 3000);
      const load = async ([key, url]) => {
        const response = await fetch(url, { signal: s.abort.signal });
        if (!response.ok) return;
        const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
        if (current !== s || s.abort.signal.aborted) return;
        s.tracks.push({ key, buffer });
        if (key === "gameSfx") s.tracks.push({ key, buffer: gateSounds(ctx) });
      };
      void Promise.all([armed, ...TRACKS.map((track) => load(track).catch(empty))]).then(ready, ready);
    } catch { ready(); }
  }

  function show(replay = false, ending = null) {
    if (disposed || current) return;
    closeTail?.();
    if (forbidden()) { onFinish(); return; }
    const s = current = {
      elapsed: 0, ready: false, running: false, audio: null, tracks: [], voices: [],
      p: null, ending, timeout: 0, raf: 0, abort: new AbortController(),
    };
    delete root.dataset.filmReturn;
    if (ending) {
      // Keep the seat's exact aspect ratio until the projection is opaque.
      root.dataset.holdBoard = "1";
      s.p = endingProjection(ending);
      host.replaceChildren(style, s.p.screen);
    } else if (!replay) host.replaceChildren(style, cover());
    ui.setOpening(true);
    onStart(ending);
    if (ending) { s.ready = true; sync(); }
    else if (replay) startFilm(s);
  }
  function setActive(active) {
    enabled = !!active;
    sync();
  }
  function setComfort(value) {
    comfort = { ...value };
    if (!policy("gameSfx") || !policy("gameMusic")) closeTail?.();
    if (forbidden()) delete root.dataset.filmReturn;
    if (!current) return;
    if (forbidden()) { finish(); return; }
    for (const { key, gain } of current.voices) gain.gain.value = policy(key) ? MIX_LEVEL : 0;
  }
  function press(ev) {
    const s = current;
    if (!s || host.hidden) return;
    const action = ev.target.closest("[data-act]")?.dataset.act;
    if (action === "skip-intro") finish(true);
    else if (action === "enter-hall") startFilm(s);
    else if (action === "captions" && s.p && !s.ending) {
      captions = !captions;
      s.p.cc.setAttribute("aria-checked", String(captions));
      caption(s.p, s.elapsed, captions);
    }
  }
  function key(ev) {
    if (!current || host.hidden || ev.key !== "Escape" || ev.defaultPrevented) return;
    ev.preventDefault();
    ev.stopPropagation();
    finish(true);
  }
  function hidePage() { pageAway = true; sync(); }
  function showPage() { pageAway = false; sync(); }
  function clearReturn(event) {
    if (event.target === root && event.animationName === "sc-return-to-hall") delete root.dataset.filmReturn;
  }
  const observer = new MutationObserver(sync);
  observer.observe(host, { attributes: true, attributeFilter: ["hidden"] });
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("pagehide", hidePage);
  window.addEventListener("pageshow", showPage);
  root.addEventListener("keydown", key, true);
  root.addEventListener("animationend", clearReturn);
  root.addEventListener("animationcancel", clearReturn);
  host.addEventListener("click", press);
  function dispose() {
    if (disposed) return;
    disposed = true;
    closeTail?.();
    observer.disconnect();
    document.removeEventListener("visibilitychange", sync);
    window.removeEventListener("pagehide", hidePage);
    window.removeEventListener("pageshow", showPage);
    root.removeEventListener("keydown", key, true);
    root.removeEventListener("animationend", clearReturn);
    root.removeEventListener("animationcancel", clearReturn);
    host.removeEventListener("click", press);
    finish();
  }
  return {
    show, setComfort, setActive, get active() { return !!current; },
    get ending() { return !!current?.ending; },
    stopEnding() { if (current?.ending) finish(); }, dispose
  };
}

const STYLES = `
/* The royal seal and illuminated divider are drawn for this title. */
.sc .sc-opening {
  --oc-crown: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20346%20106%22%20stroke-linejoin%3D%22round%22%20stroke-linecap%3D%22round%22%20fill%3D%22none%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22g%22%20x1%3D%22.18%22%20x2%3D%22.42%22%20y1%3D%220%22%20y2%3D%221%22%3E%3Cstop%20stop-color%3D%22%23844923%22%2F%3E%3Cstop%20offset%3D%22.14%22%20stop-color%3D%22%23ffe7a2%22%2F%3E%3Cstop%20offset%3D%22.32%22%20stop-color%3D%22%23a46c33%22%2F%3E%3Cstop%20offset%3D%22.55%22%20stop-color%3D%22%23ffedac%22%2F%3E%3Cstop%20offset%3D%22.76%22%20stop-color%3D%22%23bf8241%22%2F%3E%3Cstop%20offset%3D%22.9%22%20stop-color%3D%22%2372401a%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23efc071%22%2F%3E%3C%2FlinearGradient%3E%3ClinearGradient%20id%3D%22s%22%3E%3Cstop%20stop-color%3D%22%23704022%22%20stop-opacity%3D%220%22%2F%3E%3Cstop%20offset%3D%22.34%22%20stop-color%3D%22%23b87d3a%22%2F%3E%3Cstop%20offset%3D%22.8%22%20stop-color%3D%22%23fde6a1%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23a96936%22%2F%3E%3C%2FlinearGradient%3E%3CradialGradient%20id%3D%22ruby%22%20cx%3D%22.3%22%20cy%3D%22.12%22%20r%3D%22.9%22%3E%3Cstop%20stop-color%3D%22%23ffe6cc%22%2F%3E%3Cstop%20offset%3D%22.25%22%20stop-color%3D%22%23f56636%22%2F%3E%3Cstop%20offset%3D%22.69%22%20stop-color%3D%22%239d1823%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23420e0b%22%2F%3E%3C%2FradialGradient%3E%3Cg%20id%3D%22half%22%3E%3Cpath%20d%3D%22M0%2063.5H85L104%2061H132L104%2067H80L0%2065Z%22%20fill%3D%22url(%23s)%22%2F%3E%3Cpath%20d%3D%22M40%2064L53%2061L59%2064L53%2067ZM64%2064L70%2060L77%2064L70%2068Z%22%20fill%3D%22%23e4bf76%22%2F%3E%3Cpath%20d%3D%22M93%2061Q78%2063%2077%2052Q86%2041%2099%2056Q88%2049%2084%2053Q79%2060%2093%2061M112%2066Q95%2082%2088%2072Q88%2068%2099%2070Q91%2077%20112%2066M83%2071Q115%2071%20113%2042Q95%2046%2099%2056Q102%2050%20107%2052Q114%2056%20103%2065Z%22%20fill%3D%22url(%23g)%22%2F%3E%3Cpath%20d%3D%22M92%2054C76%2041%2064%2058%2082%2062L114%2062Q92%2060%2098%2043Q124%2063%20106%2069Q132%2061%20108%2040%22%20stroke%3D%22url(%23g)%22%20stroke-width%3D%221.25%22%2F%3E%3Cpath%20d%3D%22M173%2099C140%2091%20113%2067%20128%2033L135%2027L151%2079Z%22%20fill%3D%22%230f0907%22%20stroke%3D%22%23c89550%22%20stroke-width%3D%221.4%22%2F%3E%3Cpath%20d%3D%22M154%2083Q157%2097%20172%2099Q155%2091%20151%2094Q139%2090%20144%2082Q146%2082%20148%2088Q143%2075%20136%2074Q126%2068%20134%2061L143%2056L147%2075Z%22%20fill%3D%22url(%23g)%22%2F%3E%3Cpath%20d%3D%22M160%2077Q159%2057%20155%2048Q151%2044%20148%2043L143%2038L149%2036L148%2027L143%2033L138%2026L137%2033L129%2037L130%2039L117%2050L119%2055L127%2058L136%2052L141%2050Q139%2057%20131%2061Q120%2067%20129%2082L127%2076Q132%2087%20145%2091L141%2084L152%2087Z%22%20fill%3D%22url(%23g)%22%20stroke%3D%22%23381c0b%22%20stroke-width%3D%222%22%2F%3E%3Cpath%20d%3D%22M131%2041L138%2037L135%2041ZM121%2052L124%2049V53ZM126%2054L135%2048L141%2045L137%2050L129%2054L126%2057ZM144%2045Q146%2054%20132%2064Q126%2068%20131%2076Q132%2067%20142%2065Q137%2065%20137%2064Q147%2058%20144%2045M150%2038Q156%2042%20154%2052Q152%2045%20144%2042M146%2054Q151%2069%20134%2071Q133%2078%20146%2081Q141%2077%20142%2073Q152%2068%20146%2054%22%20fill%3D%22%2325150f%22%2F%3E%3Cpath%20d%3D%22M131%2037L137%2034L138%2029M120%2049L126%2044M144%2048Q144%2057%20130%2064M132%2075L138%2084%22%20stroke%3D%22%23fff0b4%22%20stroke-width%3D%221.45%22%2F%3E%3Cpath%20d%3D%22M135%2025Q122%2020%20122%2010Q118%2015%20120%2023Q123%2031%20131%2031ZM118%2033L112%2027L105%2029Q109%2040%20120%2038L125%2035Z%22%20fill%3D%22url(%23g)%22%2F%3E%3Cpath%20d%3D%22M145%2094L158%2087L173%20101L152%2095%22%20fill%3D%22%23e7bd72%22%2F%3E%3C%2Fg%3E%3C%2Fdefs%3E%3Cuse%20href%3D%22%23half%22%2F%3E%3Cuse%20href%3D%22%23half%22%20transform%3D%22translate(346)%20scale(-1%201)%22%2F%3E%3Cpath%20d%3D%22M135%2029L151%2026L173%2021L195%2026L211%2029L208%2062Q205%2082%20173%2098Q141%2082%20138%2062Z%22%20fill%3D%22url(%23g)%22%20stroke%3D%22%23170a04%22%20stroke-width%3D%222%22%2F%3E%3Cpath%20d%3D%22M141%2033L173%2026L205%2033L202%2061Q200%2077%20173%2091Q146%2077%20144%2061Z%22%20fill%3D%22%23201116%22%20stroke%3D%22%23fbe6a9%22%2F%3E%3Cpath%20d%3D%22M147%2037L173%2031L199%2037L197%2060Q195%2073%20173%2085Q151%2073%20149%2060Z%22%20fill%3D%22%2313131a%22%20stroke%3D%22%23b68b4f%22%2F%3E%3Cpath%20d%3D%22M173%2033V82Q193%2071%20195%2059L197%2039Z%22%20fill%3D%22%2335131a%22%2F%3E%3Cpath%20d%3D%22M170%2034H176V39H182V44H176V49Q185%2044%20189%2051L185%2057L182%2056L179%2063L182%2067H164L167%2063L164%2056L161%2057L157%2051Q161%2044%20170%2049V44H164V39H170ZM161%2070H185L186%2074H160Z%22%20fill%3D%22url(%23g)%22%20stroke%3D%22%23fce5ae%22%20stroke-width%3D%221.1%22%2F%3E%3Cpath%20d%3D%22M173%2048V61M166%2056L169%2060M180%2056L177%2060M167%2065H179%22%20stroke%3D%22%236e3e1e%22%20stroke-width%3D%221.4%22%2F%3E%3Cpath%20d%3D%22M148%2028L139%209L156%2019L154%207L165%2015L173%201L181%2015L192%207L190%2019L207%209L198%2028L173%2023Z%22%20fill%3D%22url(%23g)%22%20stroke%3D%22%233d1607%22%20stroke-width%3D%221.25%22%2F%3E%3Cpath%20d%3D%22M145%2016L151%2024L173%2020L195%2024L201%2016M161%2021L156%2011M185%2021L190%2011%22%20stroke%3D%22%23ffecbb%22%20stroke-width%3D%221.6%22%2F%3E%3Cpath%20d%3D%22M173%205L179%2014L173%2020L167%2014Z%22%20fill%3D%22url(%23ruby)%22%20stroke%3D%22%23ffe39b%22%2F%3E%3Cpath%20d%3D%22M169%2018L173%2014L177%2018L173%2020Z%22%20fill%3D%22%23ff9b68%22%20fill-opacity%3D%22.5%22%2F%3E%3C%2Fsvg%3E");
  --oc-scroll: url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20350%2031%22%20fill%3D%22none%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22g%22%3E%3Cstop%20stop-color%3D%22%23985e2a%22%20stop-opacity%3D%220%22%2F%3E%3Cstop%20offset%3D%22.63%22%20stop-color%3D%22%23c7944e%22%2F%3E%3Cstop%20offset%3D%22.85%22%20stop-color%3D%22%23ffeeb3%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23c28a42%22%2F%3E%3C%2FlinearGradient%3E%3Cg%20id%3D%22b%22%3E%3Cpath%20d%3D%22M0%2015H101L117%2013L145%2015L119%2017L111%2016H0Z%22%20fill%3D%22url(%23g)%22%2F%3E%3Cpath%20d%3D%22M98%2012L109%2015L98%2018L88%2015ZM131%2016Q149%203%20158%2010Q135%209%20141%2017Q142%2022%20149%2017Q146%2023%20143%2022Q132%2022%20131%2016M151%2015Q164%2011%20165%2016Q160%2021%20151%2015ZM145%2025Q154%2017%20163%2021L168%2029L159%2023L153%2024Z%22%20fill%3D%22%23c78c46%22%2F%3E%3Cpath%20d%3D%22M169%2019Q156%2014%20153%208Q145%200%20139%205Q137%209%20142%209Q144%206%20142%204Q151%206%20151%2012Q143%2017%20134%2017Q123%2018%20124%2023Q137%2023%20146%2019Q155%2015%20164%2021%22%20stroke%3D%22%23e6bb75%22%20stroke-width%3D%221.65%22%2F%3E%3C%2Fg%3E%3C%2Fdefs%3E%3Cuse%20href%3D%22%23b%22%2F%3E%3Cuse%20href%3D%22%23b%22%20transform%3D%22translate(350)%20scale(-1%201)%22%2F%3E%3Cpath%20d%3D%22M175%202L183%2015L175%2029L167%2015Z%22%20fill%3D%22%236e1216%22%20stroke%3D%22%23ffd287%22%20stroke-width%3D%222%22%2F%3E%3Cpath%20d%3D%22M175%206L170%2015L175%2012L179%2015Z%22%20fill%3D%22%23f79068%22%2F%3E%3C%2Fsvg%3E");
  --oc-letter: "Times New Roman", "Iowan Old Style", Georgia, serif;
  --oc-gold: linear-gradient(112deg, #784322 1%, #f6d594 10%, #bf8239 31%, #fcdfab 54%, #ad7031 76%, #f6c67d 84%, #80411b 96%);
  --oc-light: #ffeac0;
  --oc-edge: max(10px, 1.4cqw);
  container-type: size; isolation: isolate; outline: none; overflow: hidden;
  color: var(--oc-light);
}
.sc-opening .sc-film-cover, .sc-opening .sc-film-projection {
  position: absolute; inset: 0; overflow: hidden; margin: 0;
}
.sc-opening .sc-film-cover {
  background:
    linear-gradient(90deg, #090709ed, #090709bc 21%, #09060999 32%, #10070926 46%, transparent 61%),
    radial-gradient(ellipse 81% 92% at 61% 45%, transparent 45%, #0303078c 82%, #020206 100%),
    url("/games/shadow-chess/last-light.webp") 67% 37% / cover no-repeat,
    #100b0d;
}
.sc-opening .sc-film-cover::after {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  box-shadow: inset 0 -2px 0 #9f67294d, inset 0 2px 0 #f7c87629, inset 0 0 5cqw #0006;
}
.sc-opening .sc-film-plate {
  position: absolute; left: calc(1.2cqw + env(safe-area-inset-left, 0px)); top: 49%; transform: translateY(-50%);
  width: 36cqw; display: flex; flex-flow: column; align-items: center;
}
.sc-opening .sc-film-crown, .sc-opening .sc-film-scroll { display: block; flex: none; pointer-events: none; }
.sc-opening .sc-film-crown {
  width: min(23cqw, 52cqh); aspect-ratio: 346/106;
  background: var(--oc-crown) center / contain no-repeat;
  filter: drop-shadow(0 2px 2px #020104) drop-shadow(0 0 14px #c582322e);
}
.sc-opening .sc-film-mark {
  margin: min(1.8cqh, 1cqw) 0 0;
  font: 500 min(6.65cqw, 14.2cqh)/.96 var(--oc-letter);
  font-kerning: normal; text-transform: uppercase; white-space: nowrap;
  text-align: center; letter-spacing: .04em; color: #f4ca79;
  filter: drop-shadow(0 1px #64351b) drop-shadow(0 2px 1px #1b0d06) drop-shadow(0 4px 7px #000b);
}
.sc-opening .sc-film-mark span {
  background:
    linear-gradient(111deg, transparent 39%, #fff5c8c9 50%, transparent 61%) var(--gleam, 150%) 0 / 300% 100% no-repeat,
    linear-gradient(#864c23 4%, #ffeda9 14%, #ffffe6 26%, #f0c987 49%, #be8140 54%, #efc77e 75%, #ffecb6 87%, #875425 94%);
  -webkit-background-clip: text; background-clip: text; color: transparent;
  -webkit-text-stroke: .45px #fff5c06e;
}
.sc-opening .sc-film-plate .sc-film-mark span { display: block; }
.sc-opening .sc-film-plate .sc-film-chess {
  font-size: 1.09em; letter-spacing: .14em; padding-left: .13em; margin-top: -.02em;
}
.sc-opening .sc-film-scroll {
  width: min(25cqw,54cqh); aspect-ratio: 350/31;
  background: var(--oc-scroll) center / contain no-repeat;
  filter: drop-shadow(0 2px 2px #160a04);
}
.sc-opening .sc-film-plate .sc-film-scroll { margin: 1.65cqh 0 5.1cqh; }
.sc-opening button {
  font: 600 clamp(14px,1.55cqw,21px)/1.25 var(--sc-display); letter-spacing: .045em;
  appearance: none; -webkit-appearance: none; cursor: pointer; touch-action: manipulation;
  border: none; position: relative; min-width: 44px; min-height: 44px;
  background: transparent; border-radius: 3px; color: var(--oc-light);
}
.sc-opening button:focus-visible { outline: 3px solid #fff1a3; outline-offset: 4px; }
.sc-opening .sc-film-enter-hall {
  min-height: clamp(48px, 8.1cqh, 72px); width: clamp(184px, 24cqw, 345px);
  color: #28160b; font-variant-caps: small-caps; letter-spacing: .055em;
  font-size: clamp(16px, 2.1cqw, 28px);
  border: 2px solid transparent; border-radius: 4px;
  background:
    linear-gradient(167deg, #cc8b41, #ffe6a3 31%, #eec580 46%, #d09d50 74%, #ba7b3a) padding-box,
    var(--oc-gold) border-box;
  text-shadow: 0 1px #ffeec19e;
  box-shadow: inset 0 0 0 1px #291102, inset 0 0 0 3px #fff0c585, inset 0 0 0 4px #955d32ab,
    inset 0 1px 0 4px #ffecb597, 0 0 0 1px #221107, 0 2px 4px #060301, 0 0 19px #ef933038;
  transition: filter .22s ease;
}
.sc-opening .sc-film-enter-hall::before, .sc-opening .sc-film-enter-hall::after {
  position: absolute; top: 50%; content: ""; width: 7px; height: 7px;
  translate: 0 -50%; rotate: 45deg; border-radius: 2px;
  background: radial-gradient(circle at 68% 32%, #ffac81 8%, #9a2116 29%, #560b10 72%);
  box-shadow: 0 0 0 1px #432008, 0 0 0 2px #ffdb8e, 0 0 0 3px #875128;
}
.sc-opening .sc-film-enter-hall::before { left: 8%; }
.sc-opening .sc-film-enter-hall::after { right: 8%; }
.sc-opening .sc-film-enter-hall:hover { filter: brightness(1.08) drop-shadow(0 0 12px #eca85836); }
.sc-opening .sc-film-enter-hall:active { transform: translateY(1px); filter: brightness(.92); }
.sc-opening .sc-film-skip-intro {
  display: inline-flex; justify-content: center; align-items: center; gap: .75em;
  font-weight: 500; text-shadow: 0 1px 3px #100405;
}
.sc-opening .sc-film-skip-intro::after {
  content: ""; width: .48em; height: .48em; border: solid currentColor; rotate: 45deg; border-width: 1px 1px 0 0;
}
.sc-opening .sc-film-plate .sc-film-skip-intro { margin-top: max(3px, 1.15cqh); }
.sc-opening .sc-film-plate .sc-film-skip-intro:hover { color: #fff; text-decoration: underline; text-underline-offset: 5px; }

.sc-opening .sc-film-projection {
  background: linear-gradient(#000b, transparent 21%, transparent 74%, #000b),
    radial-gradient(ellipse at center, transparent 51%, #0b05066e 92%);
}
.sc-opening .sc-film-projection::before, .sc-opening .sc-film-projection::after {
  content: ""; position: absolute; inset-inline: 0; background: #050306;
  height: min(6.1cqh, 3cqw);
}
.sc-opening .sc-film-projection::before { top: 0; }
.sc-opening .sc-film-projection::after { bottom: 0; }
.sc-opening .sc-film-fade { position: absolute; inset: 0; background: #030205; opacity: 1; }
.sc-opening .sc-film-controls {
  position: absolute; top: calc(8px + env(safe-area-inset-top, 0px)); right: calc(var(--oc-edge) + env(safe-area-inset-right, 0px));
  display: flex; align-items: center; gap: 8px;
}
.sc-opening .sc-film-controls button {
  border: 1px solid #e8c98c91; border-radius: 4px;
  padding: 0 clamp(11px,1.15cqw,22px); background: #0b090dd4;
  box-shadow: inset 0 0 0 2px #0b090d, 0 1px 4px #0007;
  font-size: clamp(14px, 1.2cqw, 19px);
}
.sc-opening .sc-film-controls button:hover { color: #fffadc; border-color: currentColor; }
.sc-opening .sc-film-controls .sc-film-captions {
  font: 700 clamp(13px,1.15cqw,17px)/1 Georgia, serif; padding: 0 10px; letter-spacing: .045em;
}
.sc-opening .sc-film-captions[aria-checked="true"] { color: #ffeac0; border-color: #e6bb6d; }
.sc-opening .sc-film-captions[aria-checked="true"]::after {
  content: ""; display: block; position: absolute; height: 6px; bottom: 5px; left: 20%; right: 20%;
  background: linear-gradient(45deg, transparent 25%, #ffd98f 25% 75%, transparent 75%) center / 5px 5px no-repeat,
    linear-gradient(90deg, transparent,#fed081 22% 78%,transparent) center / 100% 1px no-repeat;
  filter: drop-shadow(0 0 3px #ffb251ac);
}
.sc-opening .sc-film-captions[aria-checked="false"] { text-decoration: line-through; color: #e4dac9; }
.sc-opening .sc-film-loading {
  position: absolute; inset: 42% 0 auto; text-align: center;
  font-size: clamp(17px,2.1cqw,28px); letter-spacing: .07em; font-style: italic;
}
.sc-opening .sc-film-caption {
  position: absolute; left: 50%; translate: -50% 0; bottom: max(8cqh, calc(12px + env(safe-area-inset-bottom, 0px)));
  display: flex; align-items: baseline; justify-content: center; gap: .8em; padding: .36em .86em;
  border-radius: 3px; max-width: 91%; width: max-content; text-align: center;
  font: 500 clamp(16px,2.3cqw,29px)/1.3 var(--oc-letter); color: #fff6e8;
  background: #08070be3; text-shadow: 0 1px 2px #000;
}
.sc-opening .sc-film-caption:has(.sc-film-line:empty):has(.sc-film-sound:empty) { opacity: 0; }
.sc-opening .sc-film-sound { font-size: .9em; font-style: italic; color: #f9eddd; }
.sc-opening .sc-film-sound:empty, .sc-opening .sc-film-line:empty { display: none; }
.sc-opening .sc-film-speaker {
  font: 600 .68em/1.3 var(--sc-display); color: #f0c781;
  text-transform: uppercase; letter-spacing: .13em;
}
.sc-opening .sc-film-speaker:empty { display: none; }
.sc-opening .sc-film-reveal {
  position: absolute; inset: 8% 0 14%; opacity: 0;
  display: flex; flex-direction: column; justify-content: center; align-items: center;
  gap: 1.35cqh; pointer-events: none;
}
.sc-opening .sc-film-reveal .sc-film-mark { font-size: min(9.4cqw, 15cqh); letter-spacing: .065em; margin: 0; }
.sc-opening .sc-film-reveal .sc-film-crown {
  width: min(29cqw, 59cqh); position: relative;
  transform: translateY(calc((1 - var(--seal, 1)) * 22%));
}
.sc-opening .sc-film-reveal .sc-film-crown::before {
  content: ""; position: absolute; inset: 6% 27% -13%; opacity: var(--spark, 0);
  background: radial-gradient(ellipse 5% 49%, #fff9ce, #ffd47444 29%, transparent 95%),
    radial-gradient(ellipse 49% 3%, #fff, #ffc46888 35%, transparent 96%),
    radial-gradient(ellipse 30% 40%, #ffd7829c, transparent);
}
.sc-opening .sc-film-reveal .sc-film-scroll {
  width: min(38cqw, 60cqh); clip-path: inset(0 calc((1 - var(--seal, 1)) * 50%));
}
.sc-opening .sc-film-verdict {
  position: absolute; inset: auto 0 0; text-align: center; opacity: 0;
  background: linear-gradient(transparent,#090508a6 43%,#070508f0 86%);
  padding: 10cqh 0 max(9cqh, env(safe-area-inset-bottom)); pointer-events: none;
}
.sc-opening .sc-film-verdict .sc-film-mark {
  font-size: min(12cqh,7.4cqw); margin: 0; letter-spacing: .105em; text-indent: .105em;
  display: flex; align-items: center; justify-content: center; gap: .28em;
}
/* A pair of engraved laurel branches follows the letters out from the middle.
   On the fallen side the leaves and the light point down to the board. */
.sc-opening .sc-film-verdict .sc-film-mark::before,
.sc-opening .sc-film-verdict .sc-film-mark::after {
  content: ""; width: 1.62em; height: .5em; transform-origin: right center;
  opacity: var(--spread, 0);
  transform: scaleX(var(--spread, 0)) scaleY(var(--turn, 1));
  background: linear-gradient(114deg,#a96c39,#f6d698 37%,#b47943 52%,#fff1b2 70%,#ac733a);
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 40'%3E%3Cpath d='M1 20Q27 28 50 23T103 20L115 14L127 20L115 26L103 21Q78 18 54 25T1 20M9 20Q28 21 42 24Q27 14 9 20M34 10Q45 24 58 22Q56 15 34 10M49 4Q56 16 72 20Q69 9 49 4M66 3Q73 15 88 19Q86 9 66 3M85 5Q88 16 103 20Q99 10 85 5M31 36Q49 35 57 24Q42 26 31 36M51 38Q67 34 72 22Q60 24 51 38M71 37Q86 30 89 20Q75 22 71 37M91 32Q101 30 105 21Q95 22 91 32'/%3E%3C/svg%3E") center / contain no-repeat;
}
.sc-opening .sc-film-verdict .sc-film-mark::after {
  transform-origin: left center;
  transform: scaleX(calc(-1 * var(--spread, 0))) scaleY(var(--turn, 1)) translateX(-100%);
}
.sc-opening .sc-film-verdict[data-won="0"] .sc-film-mark {
  --turn: -1;
  filter: saturate(.58) drop-shadow(0 2px 2px #100905) drop-shadow(0 0 14px #0d183c80);
}
.sc-opening .sc-film-verdict[data-won="0"] .sc-film-word {
  background-image: linear-gradient(111deg,transparent 39%, #fffde5e0 50%, transparent 61%),
    linear-gradient(#55576c 4%,#fff5d9 15%,#fff9ed 29%,#c1cada 50%,#8d8390 54%,#cfdae7 75%,#ffeacc 90%);
  -webkit-text-stroke-color: #ebf1ff88;
}
.sc-opening .sc-film-verdict-line {
  opacity: var(--inscription, 0); transform: translateY(calc((1 - var(--inscription, 0)) * 26%));
  display:flex; gap:.85em; align-items:center; justify-content:center;
  font: 500 clamp(12px,3.45cqh,22px)/1.3 var(--sc-display);
  text-transform: uppercase; letter-spacing: .14em; margin-top: 1.45cqh;
}
.sc-opening .sc-film-verdict-line::before, .sc-opening .sc-film-verdict-line::after {
  content:""; width:min(12cqw,19cqh); height:1px; background:linear-gradient(90deg,transparent,#e3bb78);
}
.sc-opening .sc-film-verdict-line::after { transform:rotate(180deg); }
.sc-opening .sc-film-time {
  position: absolute; height: 2px; bottom: 0; left: 0; right: 0; transform-origin: left center;
  transform: scaleX(0); background: linear-gradient(90deg,#a2753e,#ffda8c); z-index: 1;
}
@container (height < 340px) {
  .sc-opening .sc-film-plate { top: 52%; }
  .sc-opening .sc-film-plate .sc-film-crown { width: min(20cqw, 44cqh); }
  .sc-opening .sc-film-plate .sc-film-scroll { margin: 1cqh 0 3cqh; }
}
@container (1.3 <= aspect-ratio < 1.59) {
  .sc-opening .sc-film-cover { background-position: center, center, 76% 37%, center; }
  .sc-opening .sc-film-plate { left: env(safe-area-inset-left, 0px); width: 34cqw; }
  .sc-opening .sc-film-plate .sc-film-mark { font-size: 6.05cqw; }
}
@container (aspect-ratio < 1.3) {
  .sc-opening .sc-film-cover {
    background-position: center, center, 58% 35%, center;
  }
  .sc-opening .sc-film-plate { width: 40cqw; }
}
@container (height < 248px) {
  .sc-opening .sc-film-plate .sc-film-crown, .sc-opening .sc-film-plate .sc-film-scroll { display: none; }
  .sc-opening .sc-film-plate .sc-film-mark { margin: 0 0 5cqh; }
}
@media (forced-colors: active) {
  .sc-opening .sc-film-mark span { color: CanvasText; -webkit-text-stroke: 0; }
  .sc-opening button { border: 2px solid ButtonText; }
}
`;
