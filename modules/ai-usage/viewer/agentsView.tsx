// The AI usage kind on the Events calendar, its page half (sdk/viewer.ts's CalendarKindView; the shared half is
// ../calendarKind.ts, the look agents.css): the AI usage row over the week's lanes, each day's tokens (the prompts he sent the AI
// in its hover, and in the row itself on a day with no tokens counted), a summary that opens the day, never at a time (agents.css wraps it to two lines in a narrow column). viewer.tsx declares it as the module's `calendar`.

import { longDateText, WeekSum, type CalendarKindView } from "life-archive/sdk/viewer.ts";
import { AGENTS, agentsText, agentsTitle } from "../calendarKind.ts";
import "./agents.css";

export const AGENTS_VIEW: CalendarKindView = {
  ...AGENTS,
  weekRow: {
    label: "AI usage",
    title: "Your AI usage each day: the tokens the AI processed, or the prompts you sent on a day with no tokens counted",
    height: 30,
    cell: ({ day, loading, rows, openDay }) => {
      const words = loading ? "" : agentsText(rows);
      if (!words) return null;
      return (
        <WeekSum stop={`${day}:agents`} className={`cal-agents__sum cal-card--${AGENTS.kind}`} icon={AGENTS.icon} title={`${agentsTitle(rows)}: open the day`} label={`${longDateText(day)}: ${words}. Open the day.`} onOpen={openDay}>
          {words}
        </WeekSum>
      );
    },
  },
};
