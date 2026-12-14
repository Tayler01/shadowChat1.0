// The launch portrait is a Cycles render of the room's original Tripo knight and king.
const PICKER_IMAGE = "/games/shadow-chess/last-light.webp?r10";

// `reducedMotion` comes from the app's shared Comfort preferences. When it is true no animation classes are
// emitted at all; the motion-reduce: variants remain as a second guard for the OS setting.
export function ShadowChessPickerCard({
  onClick,
  reducedMotion = false,
}: {
  onClick: () => void;
  reducedMotion?: boolean;
}) {
  const imageMotion = reducedMotion
    ? ""
    : " transition-transform duration-500 ease-out group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:scale-100";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Open Shadow Chess"
      className="group relative block h-[8.25rem] w-full shrink-0 overflow-hidden rounded-[2rem] border border-[#d4a94a]/40 bg-[#0b0b10] text-left shadow-[0_18px_40px_-18px_rgba(0,0,0,0.9)] transition-colors duration-200 hover:border-[#d4a94a] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d4a94a] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0b10] md:h-40"
    >
      {/* Decorative: the accessible name comes from aria-label. If the image is missing, the obsidian base still reads. */}
      <span
        aria-hidden="true"
        className={"absolute inset-y-0 right-0 w-full max-w-[60rem] bg-cover bg-[position:67%_33%]" + imageMotion}
        style={{ backgroundImage: `url(${PICKER_IMAGE})` }}
      />
      <span
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-[#0b0b10] via-[#0b0b10]/35 to-transparent"
      />
      <span
        aria-hidden="true"
        className="absolute inset-x-6 bottom-0 h-px bg-gradient-to-r from-transparent via-[#d4a94a]/70 to-transparent"
      />
      <span aria-hidden="true" className="relative flex h-full flex-col justify-center gap-1 px-6 md:px-8">
        <span className="text-[0.65rem] font-semibold uppercase tracking-[0.28em] text-[#d4a94a]/80">
          Strategy
        </span>
        <span className="font-serif text-xl font-semibold leading-tight tracking-wide text-[#fae2aa] sm:text-3xl">
          Shadow Chess
        </span>
        <span className="max-w-[15rem] text-sm leading-snug text-[#efe7d6]/80 md:max-w-xs">
          Solo or two players
        </span>
      </span>
    </button>
  );
}

export function ShadowChessLoading({
  error,
  onRetry,
  onExit,
  reducedMotion = false,
}: {
  error?: string;
  onRetry: () => void;
  onExit: () => void;
  reducedMotion?: boolean;
}) {
  const failed = Boolean(error);
  const flameMotion = reducedMotion ? "" : " animate-pulse motion-reduce:animate-none";
  const button =
    "min-h-[44px] rounded-xl border px-5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d4a94a] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0b10]";
  return (
    <div
      className="flex h-full w-full flex-col items-center justify-center gap-4 overflow-auto bg-[#080b12] bg-cover bg-center px-6 text-center text-[#efe7d6]"
      style={{ backgroundImage: `linear-gradient(#0608118f, #080b12ef), url(${PICKER_IMAGE})` }}
    >
      <svg aria-hidden="true" width="132" height="22" viewBox="0 0 132 22" className={"shrink-0 text-[#eac77c]" + flameMotion}>
        <path stroke="currentColor" fill="none" d="M1 11h47m36 0h47M58 11l8-10 8 10-8 10z"/>
        <path fill="currentColor" d="M47 11l4-3 4 3-4 3zm30 0 4-3 4 3-4 3zm-15 0 4-5 4 5-4 5z"/>
      </svg>

      {failed ? (
        <div role="alert" className="flex max-w-sm flex-col gap-2">
          <h2 className="font-serif text-xl text-[#e9c97a]">Shadow Chess could not start</h2>
          <p className="break-words text-sm text-[#efe7d6]/80">{error}</p>
        </div>
      ) : (
        <div role="status" aria-live="polite" className="flex max-w-sm flex-col gap-2">
          <h2 className="font-serif text-3xl tracking-wider text-[#fae2aa]">Shadow Chess</h2>
          <p className="text-sm text-[#efe7d6]/80">Lighting the candles and setting the board…</p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-3">
        {failed && (
          <button
            type="button"
            onClick={onRetry}
            className={`${button} border-[#d4a94a] bg-[#d4a94a] text-[#1a1305] hover:bg-[#e3bd66]`}
          >
            Retry
          </button>
        )}
        <button
          type="button"
          onClick={onExit}
          className={`${button} border-[#d4a94a]/40 bg-white/5 text-[#efe7d6] hover:bg-[#d4a94a]/15`}
        >
          Exit
        </button>
      </div>
    </div>
  );
}
