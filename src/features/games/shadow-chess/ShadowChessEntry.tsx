import { useState } from "react";

// The picker has its own title artwork. Keep the unlettered Cycles portrait
// behind the live status and retry buttons during launch.
const PICKER_IMAGE = "/games/shadow-chess/picker-royal-v1.webp";
const LAUNCH_IMAGE = "/games/shadow-chess/last-light.webp?r10";

// `reducedMotion` comes from the app's shared Comfort preferences. When it is true no animation classes are
// emitted at all; the motion-reduce: variants remain as a second guard for the OS setting.
export function ShadowChessPickerCard({
  onClick,
  reducedMotion = false,
}: {
  onClick: () => void;
  reducedMotion?: boolean;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const imageMotion = reducedMotion
    ? ""
    : " transition-transform duration-500 ease-out group-hover:scale-[1.025] motion-reduce:transition-none motion-reduce:group-hover:scale-100";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Open Shadow Chess"
      aria-description="Solo against the computer or online with a friend"
      className="group relative block h-[8.25rem] w-full shrink-0 overflow-hidden rounded-[2rem] border border-[#d4a94a]/40 bg-[#0b0b10] text-left shadow-[0_18px_40px_-18px_rgba(0,0,0,0.9)] transition-colors duration-200 hover:border-[#d4a94a] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d4a94a] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0b10] md:h-40"
    >
      {imageFailed ? (
        <span className="block text-center font-serif text-xl text-[#fae2aa]">Shadow Chess</span>
      ) : (
        <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
          {/* Extend only the ambient colours into the extra space on wide screens. */}
          <span
            className="absolute -inset-8 bg-cover bg-center"
            style={{ backgroundImage: `url(${PICKER_IMAGE})`, filter: "blur(22px) brightness(.4)" }}
          />
          <img
            src={PICKER_IMAGE}
            alt=""
            width={1152}
            height={384}
            decoding="async"
            onError={() => setImageFailed(true)}
            className={"relative h-auto max-h-full w-auto max-w-full" + imageMotion}
            style={{ maskImage: "linear-gradient(to right, transparent, black 7%, black 95%, transparent), linear-gradient(to bottom, transparent, black 4%, black 96%, transparent)", maskComposite: "intersect" }}
          />
        </span>
      )}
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
      style={{ backgroundImage: `linear-gradient(#0608118f, #080b12ef), url(${LAUNCH_IMAGE})` }}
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
