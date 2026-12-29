// The lines over the table of the nights: what a flagged night is (ActivityNote), and, under a chart too, of starred heart rates and HRVs (format.ts's readingText): what a starred
// figure is and how it differs from the rest.

/** Over a table of both. */
export const TableNote = () => (
  <p className="sleep-note">* Eight Sleep's own nightly figure: its heart rate runs a little above the night's lowest, its HRV a little below RMSSD. No average mixes the two kinds.</p>
);

/** Over a table with a flagged night (../server/activity.ts). */
export const ActivityNote = () => (
  <p className="sleep-note">A marked night has messages you sent, prompts you typed or a workout while the tracker says you slept, so its times may be wrong.</p>
);

/** Under a chart of one, whose bars carry no star of their own: `since` is the day or month every bar from which is starred, null when the two kinds alternate. */
export const ChartNote = ({ differs, since }: { differs: string; since: string | null }) => (
  <p className="sleep-note">
    * {since === null ? "" : `From ${since}, `}Eight Sleep's own figure, {differs}.
  </p>
);
