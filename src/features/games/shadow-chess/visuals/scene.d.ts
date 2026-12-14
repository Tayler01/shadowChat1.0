// Types for scene.js (Shadow Chess, Fable-owned visuals). Written without a compiler: unchecked.
// Round 5 integration adds: callbacks.onIntroComplete, callbacks.realFire, callbacks.realFireUrl, and three fields
// on getInfo(). Everything else describes the API as it already was.

export interface ChessSceneSnapshot {
  fen?: string;
  /** "w" | "b": whose move it is. Used with `check` to mark the king. */
  turn?: string;
  check?: boolean;
  [key: string]: unknown;
}

export type ChessSceneTarget = string | { to: string; capture?: boolean };
export type ChessSceneMove = string | { from: string; to: string };

export interface ChessSceneOptions {
  selectedSquare?: string | null;
  legalTargets?: ChessSceneTarget[];
  lastMove?: ChessSceneMove | null;
  /** "b" | "black" seats the viewer on Black's side. */
  viewerColor?: string;
  /** Shared Comfort preferences. */
  reducedMotion?: boolean;
  highContrast?: boolean;
}

export interface ChessSceneCallbacks {
  onSkip?: () => void;
  /** A square was tapped or clicked on the 3D board. Not called while canvas.dataset.scLocked === "1". */
  onSquare?: (square: string) => void;
  onReady?: (info: { tier: "low" | "medium" | "high"; pieces: number }) => void;
  onError?: (error: Error) => void;
  /**
   * Called once per scene, after onReady. Timing only.
   *  - With an opening shot: when it has run its time, or at once when the player's touch, click or wheel cuts it short.
   *  - With no opening shot (reduced motion, high contrast): immediately after onReady.
   *  - If the scene became ready behind the rotation gate: after the opening shot that plays when the gate lifts,
   *    or on the first frame after the gate lifts if no shot plays then.
   * Not called if the scene never becomes ready. A handler that throws is caught and logged.
   */
  onWindowView?: (pan: number, strength: number) => void;
  onLightning?: (seconds: number) => void;
  onHearthView?: (pan: number, strength: number) => void;
  onLand?: (square: string, pan?: number) => void;
  onIntroComplete?: () => void;
  /** A model address, or a function given the asset profile. Defaults to the desktop or phone edition of castle-vigil-v13. */
  glbUrl?: string | ((info: { profile: "phone" | "desktop" }) => string | null | undefined);
  /** false: no filmed-fire sheet; the rear hearth cards use the shader fire. Default: the sheet is used. */
  realFire?: boolean;
  /**
   * One address that replaces the built-in list of filmed-fire sheets. It is read with the round 6 layout.
   * Default (round 6): flame-r6b-real-fire-sheet.webp, with shader fallback if unavailable.
   */
  realFireUrl?: string;
}

export interface ChessSceneInfo {
  ready: boolean;
  /** True during the hidden render pass before the room is shown. */
  warming?: boolean;
  /** Null while loading. False if the first draw reached its time or frame limit. */
  firstFrameComplete?: boolean | null;
  tier: "low" | "medium" | "high" | null;
  assetProfile?: "phone" | "desktop";
  glbUrl?: string;
  view?: "seat" | "top";
  pieces?: number;
  dpr?: number;
  uniformBlockCap?: number | null;
  lightBudget?: number;
  lights?: string[];
  maxLightsPerMaterial?: number;
  /** The flame module's own report (see flame-runtime.d.ts, FlameRuntime.info), or null when the old cards are showing. */
  flames?: {
    version: string; candles: number; hearth: boolean; hearthCards: number; drawCalls: number; emberOverlay: boolean;
    reducedMotion: boolean; highContrast: boolean; clock: number; lights: number;
    realFire: "off" | "loading" | "real" | "fallback"; realFireReason: string; realFireSheet: string;
  } | null;
  /** Empty when all is well. Otherwise why the filmed fire is on its shader fallback, or why the old cards are back. */
  flameNote?: string;
  /** True once onIntroComplete has been signalled. */
  introComplete?: boolean;
}

export interface ChessScene {
  update(snapshot: ChessSceneSnapshot | null | undefined, options?: ChessSceneOptions): void;
  resize(): void;
  setFilmTime(seconds: number): void;
  endFilm(): void;
  impactPan?(square?: string | null): number | undefined;
  getInfo(): ChessSceneInfo;
  dispose(): void;
}

/**
 * Canvas side-channel (CustomEvents on the canvas, and two data attributes):
 *   scene -> ui : "shadowchess:scene"      detail { state: "loading" | "ready" | "error", message, tier }
 *   scene -> ui : "shadowchess:viewchange" detail { view: "seat" | "top", auto: boolean }
 *   ui -> scene : "shadowchess:view"       detail { view: "seat" | "top" | "reset" }
 *   ui -> scene : "shadowchess:retry"
 *   ui -> scene : canvas.dataset.scLocked === "1"  taps are not reported
 *   ui -> scene : canvas.dataset.scPaused === "1"  nothing is drawn (rotation gate)
 */
export declare function createChessScene(canvas: HTMLCanvasElement, callbacks?: ChessSceneCallbacks): Promise<ChessScene>;
