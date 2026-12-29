// The AI usage module's page half (sdk/viewer.ts's defineViewer): a page of its own, AI usage
// (/life-archive/ai-usage), by the captain's word of 19 November 2026, "By the way, AI usage should be its own
// module as well. Meaning it gets its own page." It holds one view, Usage (viewer/UsageView.tsx), the page's home and
// so no tabs: the LLM usage as T3 Code counts and prices it and how close each account came to its weekly limits,
// loaded when first opened. Its place in the rail is its manifest's (package.json's lifeArchive.pages). Usage was a tab
// of the core's Events page, after Sources, from 17 to 19 November 2026. Two things stay on Events, where they
// belong: the AI usage kind on its calendar (viewer/agentsView.tsx, its shared half ../calendarKind.ts, which module.ts
// declares too): its chip, fourth among the kinds, and its row over the week, the tokens the AI processed each day; and
// what stands behind an LLM row ("Show the conversation" in its drawer, viewer/Session.tsx): the session it is in, read
// a page at a time as he asks. Its tables (LLM, Prompts, Agent sessions, LLM tags) are its server half's, on Events'
// Tables, each with an icon there: LLM's the kind's, the other three's their own (`tableIcons`). The core's page finds
// this file by its place (viewer/modules.ts) and loads it only while the module is on: off, none of it is there.

import { createElement, lazy, Suspense } from "react";
import { defineViewer, type View } from "life-archive/sdk/viewer.ts";
import { AGENT_SESSIONS_ICON, AI_USAGE_ICON, LLM_TAGS_ICON, PROMPTS_ICON } from "./icons.ts";
import { AGENTS_VIEW } from "./viewer/agentsView.tsx";
import { Session } from "./viewer/Session.tsx";

const UsageView = lazy(() => import("./viewer/UsageView.tsx").then((module) => ({ default: module.UsageView })));

/** The module's page in the rail, its key the module's id. */
const AI_USAGE_ASPECT = "ai-usage";

/** Usage, the page's one view and its home: the LLM usage and the weekly limits, loaded when first opened. */
const USAGE_VIEW: View = {
  key: "ai-usage-usage",
  label: "Usage",
  aspects: [AI_USAGE_ASPECT],
  section: "usage",
  blurb: "The LLM usage, as T3 Code counts and prices it: tokens and cost a day by provider, the kinds of tokens, phone against computer and the models; and how close each account came to its weekly limits, week by week.",
  component: () => (
    <Suspense fallback={<p className="viewer__message">Loading…</p>}>
      <UsageView />
    </Suspense>
  ),
};

export default defineViewer({
  aspects: [
    {
      key: AI_USAGE_ASPECT, label: "AI usage", icon: AI_USAGE_ICON,
      blurb: "How much you use AI: tokens and cost a day by provider, the models, phone against computer, and how close each account came to its weekly limits.",
    },
  ],
  views: [USAGE_VIEW],
  calendar: [AGENTS_VIEW],
  content: [{ kind: "llm", label: "Show the conversation", open: ({ id, onClose }) => createElement(Session, { id, onClose }) }],
  // LLM takes its icon from its kind on the calendar; the other three tables have no kind there.
  tableIcons: { prompts: PROMPTS_ICON, "agent-sessions": AGENT_SESSIONS_ICON, "llm-tags": LLM_TAGS_ICON },
});
