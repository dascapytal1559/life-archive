// Preload for rituals tests that spawn bin/ritual-view under a fixed clock (NODE_OPTIONS="--import=...").
// Starts at RITUAL_PINNED_CLOCK and advances at real speed so timeouts stay real.
const at = process.env.RITUAL_PINNED_CLOCK;
if (at !== undefined) {
  const RealDate = Date;
  const shift = RealDate.parse(at) - RealDate.now();
  if (Number.isNaN(shift)) throw new Error(`RITUAL_PINNED_CLOCK is not an instant: ${JSON.stringify(at)}`);
  const now = (): number => RealDate.now() + shift;
  function PinnedDate(this: unknown, ...args: unknown[]): unknown {
    if (new.target === undefined) return new RealDate(now()).toString();
    return Reflect.construct(RealDate, args.length === 0 ? [now()] : args, new.target);
  }
  Object.setPrototypeOf(PinnedDate, RealDate);
  PinnedDate.prototype = RealDate.prototype;
  PinnedDate.now = now;
  globalThis.Date = PinnedDate as unknown as DateConstructor;
}
