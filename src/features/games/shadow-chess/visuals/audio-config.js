// The selected score and the close hearth have independent Comfort
// permissions. Leave headroom above the sustained music for ceramic attacks.
export const CHESS_AUDIO_MIX = Object.freeze({
  gameMusic: Object.freeze({ gain: 0.54, fadeSeconds: 2 }),
  gameSfx: Object.freeze({ gain: 0.32, fadeSeconds: 0.8 }),
});
