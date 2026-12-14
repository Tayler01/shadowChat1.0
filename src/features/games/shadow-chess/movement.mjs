// One wall clock for ceramic movement, sound and the earliest solo reply.
export function travelMs(from, to) {
  const distance = Math.hypot(from.charCodeAt(0) - to.charCodeAt(0), from.charCodeAt(1) - to.charCodeAt(1));
  return Math.min(710, Math.round(405 + 60 * distance));
}

// The clash, riposte and fall share a single skippable presentation clock.
export const CAPTURE_MS = 5600;
export const CAPTURE_RETURN_MS = 1300;
export const SPECIAL_RETURN_MS = 700;
export const CLASH_FRACTION = .333;
export const COUNTER_FRACTION = .44;
export const STRIKE_FRACTION = .68;
export const RELIC_TOUCH_FRACTION = .778;
export const RELIC_BOUNCE_FRACTION = .816;
export const RELIC_TOPPLE_FRACTION = .864;
export const RELIC_ROCK_FRACTION = .889;
export const RELIC_REST_FRACTION = .907;
export const PROMOTION_MS = 1900;
export const CASTLE_MS = 1500;

// Keep the exchange, shatter and first ring contacts on the original clock.
// Once the last bounce is over, blend into slow motion for the final settling
// gesture. The camera has its own real-time dolly, so it never eases twice.
export function storyPhase(kind, elapsedMs) {
  const capture = kind === 'capture';
  const core = capture ? CAPTURE_MS : kind === 'castle' ? CASTLE_MS : PROMOTION_MS;
  const duration = core + (capture ? CAPTURE_RETURN_MS : SPECIAL_RETURN_MS);
  if (elapsedMs >= duration) return 1;
  const start = core * (capture ? RELIC_ROCK_FRACTION : .79);
  if (elapsedMs <= start) return Math.max(0, elapsedMs / core);
  const blend = capture ? 196 : 136;
  const t = elapsedMs - start;
  // Integral of smoothstep from full speed to the new constant speed.
  const speed = (core - start - blend / 2) / (duration - start - blend / 2);
  const u = Math.min(1, t / blend);
  const coast = blend * u * (1 - u * u * (1 - u / 2));
  return (start + t * speed + coast * (1 - speed)) / core;
}

export const capturePhase = elapsedMs => storyPhase('capture', elapsedMs);

// Both local chess and the authoritative service supply the move's SAN.
// A big reveal always needs the last confirmed move. No event on reconnect.
export function moveStory(state, cinematic) {
  const {lastMove:move}=state;
  if(!move)return {kind:'quiet',ms:0};
  if(cinematic){
    const san=state.history?.at(-1)||'';
    if(san.includes('x'))return {kind:'capture',ms:CAPTURE_MS + CAPTURE_RETURN_MS};
    if(san.includes('='))return {kind:'promotion',ms:PROMOTION_MS + SPECIAL_RETURN_MS};
    if(san.startsWith('O-O'))return {kind:'castle',ms:CASTLE_MS + SPECIAL_RETURN_MS};
  }
  return {kind:'quiet',ms:travelMs(move.from,move.to)};
}
