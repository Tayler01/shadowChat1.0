// Types for the Shadow Chess candle, hearth and ember renderer.
// Babylon types are described structurally so this file imports nothing.

export declare const FLAME_RUNTIME_VERSION: "r13";
export declare const MAX_CANDLES: 16;

export interface Vec3Like { x: number; y: number; z: number; }

/** A Babylon light the host already owns. The module reads `intensity`, `diffuse` and `position`, and writes `intensity` and `diffuse`. */
export interface FlameLight {
  intensity: number;
  diffuse: { r: number; g: number; b: number; set(r: number, g: number, b: number): unknown };
  position: Vec3Like;
}

/** Babylon classes from the host's own build (@babylonjs/core 9.x). The module imports nothing itself. */
export interface FlameDeps {
  Vector3: unknown;        // '@babylonjs/core/Maths/math.vector.js'      (already in babylon-runtime.js)
  Color3?: unknown;        // no longer used by the module. Optional, accepted and ignored
  ShaderMaterial: unknown; // '@babylonjs/core/Materials/shaderMaterial.js'   provided by babylon-runtime.js
  Mesh: unknown;           // '@babylonjs/core/Meshes/mesh.js'                provided by babylon-runtime.js
  VertexData: unknown;     // '@babylonjs/core/Meshes/mesh.vertexData.js'     provided by babylon-runtime.js
  /** Only needed when `realFire.url` is used: '@babylonjs/core/Materials/Textures/texture.js'. Not needed if the host hands in `realFire.texture`. */
  Texture?: unknown;
}

/** A filmed-fire sheet for the seven hearth cards. Values come from the sheet's .json (`layout`). */
export interface RealFireSettings {
  /** A local URL the host has already resolved. The module never builds a URL and never touches the network on its own account. */
  url?: string;
  /** Or a texture the host loaded itself. It is used and never disposed by the module. */
  texture?: unknown;
  cols: number;
  rows: number;
  /** Frames in the sheet, at most cols x rows. */
  frames: number;
  /** Stored frames per second. Neighbouring frames are cross-faded. */
  fps: number;
  /** Width over height of what one cell shows. Default 1. */
  cellAspect?: number;
  /** Called once when the sheet is on the cards, so a host that has stopped drawing can draw again. */
  onReady?: () => void;
  /**
   * Round 6. An ordered list of sheets, each with its own layout. They are tried in turn and the first that loads is
   * used. onError("SC_FX_RealFire", reason) is reported once, only after every one has failed. When `sources` is
   * given, the single-sheet fields above (url, texture, cols, rows, frames, fps, cellAspect) are ignored.
   */
  sources?: Array<{ url?: string; texture?: unknown; cols: number; rows: number; frames: number; fps: number; cellAspect?: number }>;
}

export interface FlameLights {
  /** The existing hearth point light. Its intensity and colour at the moment it is handed over are taken as its base. */
  hearth?: FlameLight | null;
  /** Existing candle and wall torch lights. Each follows the flicker of the nearest wick. */
  candles?: FlameLight[];
}

export interface FlameOptions {
  /** World-space wick tips. At most 16 are used. */
  wicks?: Vec3Like[];
  /** The fire's foot (world space) and the horizontal direction from the fire into the room. `scale` defaults to 1. */
  hearth?: { base: Vec3Like; toward?: Vec3Like; scale?: number } | null;
  lights?: FlameLights;
  /**
   * Optional. Without it, while it loads, and if it fails to load, the hearth cards use the shader fire (the fallback).
   * A failure is reported once through onError("SC_FX_RealFire", reason) and in info().realFire.
   */
  realFire?: RealFireSettings | null;
  reducedMotion?: boolean;
  highContrast?: boolean;
  /** Called if a flame shader fails to compile. The module never throws for this. */
  onError?: (shaderName: string, errors: unknown) => void;
}

export interface EmberOptions {
  /** Default /^Room_Architecture/. */
  meshName?: RegExp;
  /** Default "SC3_Architecture". */
  materialName?: string;
  /** Half-size of the box round the fire's foot, metres. Default { x: 0.45, y: 0.3, z: 0.4 }. Nothing outside it can change. */
  halfSize?: Vec3Like;
}

/** Round 4 correction: the magenta decision is made per texel in the overlay's shader. No atlas read-back, no per-triangle vote. */
export interface EmberReport {
  applied: boolean;
  reason: string;
  method: "per-texel overlay shader";
  /** Triangles copied into the overlay (any corner inside the box). Most of them draw nothing: only magenta texels are replaced. */
  meshes: { name: string; trianglesInBox: number }[];
  trianglesInBox: number;
  texture: { name: string } | null;
}

export interface FlameRuntime {
  readonly version: "r13";
  /**
   * Call once per frame before scene.render(). Advances the flames, writes shader uniforms and the handed-in lights.
   * Returns true while the flames are animating (keep drawing) and false when they are still (reduced motion, or disposed).
   * Under reduced motion it does nothing unless something changed since the last call.
   */
  tick(dtSeconds: number): boolean;
  /** One still frame, lights at base level, and tick() returns false. */
  setReducedMotion(on: boolean): void;
  /** Flames keep moving at steady brightness; no light is modulated, so the board cannot change brightness. */
  setHighContrast(on: boolean): void;
  /** Replace the lights. The previous ones are put back to their base values first. */
  setLights(lights: FlameLights | null): void;
  /** Forces the next tick() to write uniforms even under reduced motion (after a resize, context restore, etc.). */
  invalidate(): void;
  /** Opt-in. Adds one overlay mesh over the magenta ember texels of the hearth model. Edits nothing that exists. */
  correctEmbers(options?: EmberOptions): Promise<EmberReport>;
  signals(): { hearth: number; candles: number[] };
  info(): { version: string; candles: number; hearth: boolean; hearthCards: number; drawCalls: number; emberOverlay: boolean;
            reducedMotion: boolean; highContrast: boolean; clock: number; lights: number;
            /** off = not asked for. loading = shader shown meanwhile. real = footage on the hearth cards. fallback = shader, see realFireReason. */
            realFire: "off" | "loading" | "real" | "fallback"; realFireReason: string;
            /** File name of the sheet in use, or "" (shader fire, or a host-supplied texture). */
            realFireSheet: string };
  /** Removes every mesh and material the module created and puts the lights back to their base values. Idempotent. */
  dispose(): void;
}

export declare function createFlameRuntime(deps: FlameDeps, scene: unknown, options?: FlameOptions): FlameRuntime;
/** The shared flicker signal, about 1.0. Exposed for tests. */
export declare function flicker(timeSeconds: number, seed: number): number;
