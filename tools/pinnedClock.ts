// A made-up process's clock set to a given instant: imported first (node --import, through NODE_OPTIONS so the
// processes it starts are set too) by what the Safari lane starts (shipped/tools/browser/check.ts: the testing data's
// generator and the archive's server over it), so the made-up week they make and show is the same whatever day the lane
// runs on. The clock starts at the instant named and runs on from there at the real one's pace, so every wait and
// timeout is as long as it says. Without the variable, importing this changes nothing.

/** The variable naming the instant (an ISO date and time) a process's clock starts at. */
export const PINNED_CLOCK = "LIFE_ARCHIVE_PINNED_CLOCK";

/** The environment that starts a node process, and each it starts, with its clock at `at`. */
export const pinnedClockEnv = (at: string): Record<string, string> => ({
  [PINNED_CLOCK]: at,
  NODE_OPTIONS: `--import=${import.meta.url}`,
});

const at = process.env[PINNED_CLOCK];
if (at !== undefined) {
  const RealDate = Date;
  const shift = RealDate.parse(at) - RealDate.now();
  if (Number.isNaN(shift)) throw new Error(`${PINNED_CLOCK} is not an instant: ${JSON.stringify(at)}`);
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
