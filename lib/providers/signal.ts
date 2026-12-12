/** A timeout signal that also fires when the caller's overall deadline (epoch ms) passes. */
export function within(ms: number, until = Infinity): AbortSignal {
  const own = AbortSignal.timeout(ms);
  if (!Number.isFinite(until)) return own;
  return AbortSignal.any([own, AbortSignal.timeout(Math.max(0, until - Date.now()))]);
}
