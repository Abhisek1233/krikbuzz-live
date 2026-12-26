/**
 * Semantic loading skeleton with aria-busy="true" to avoid layout shift.
 */
export function LoadingSkeleton() {
  return (
    <div className="skeleton space-y-4" aria-busy="true" aria-hidden="true">
      <div className="glass-scoreboard rounded-3xl p-5 space-y-4">
        <div className="flex justify-between">
          <div className="skel-bar h-6 w-40 rounded-lg bg-white/60" />
          <div className="skel-bar h-6 w-16 rounded-full bg-white/60" />
        </div>
        <div className="skel-bar h-14 w-48 rounded-xl bg-white/65" />
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="skel-bar h-10 rounded-2xl bg-white/60" />
          <div className="skel-bar h-10 rounded-2xl bg-white/60" />
        </div>
        <div className="flex gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skel-bar h-9 w-9 rounded-full bg-white/55" />
          ))}
        </div>
      </div>

      <div className="glass-panel rounded-3xl p-5 space-y-3">
        <div className="skel-bar h-9 w-full rounded-xl bg-sky/50" />
        <div className="skel-bar h-12 w-full rounded-xl bg-line/60" />
        <div className="skel-bar h-12 w-11/12 rounded-xl bg-line/60" />
        <div className="skel-bar h-12 w-full rounded-xl bg-line/60" />
      </div>
    </div>
  );
}
