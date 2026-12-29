// The AI usage module's tables of events (sdk/server.ts's `tabs`), in the order the Events page's Tables lists them, the
// same list for the server (module.ts) and the demo's page (demo.ts): the LLM table, over the calendar's rows the module
// pushed, then the LLM warehouse's three, over its own database. Each says its place among every module's tables
// itself (its `order`, 4 to 7: between friend map's hangouts and its people).

import type { Tab } from "life-archive/sdk/server.ts";
import { LLM } from "./llmTab.ts";
import { AGENT_SESSIONS, LLM_TAGS, PROMPTS } from "./warehouseTabs.ts";

export const AI_USAGE_TABS: readonly Tab[] = [LLM, PROMPTS, AGENT_SESSIONS, LLM_TAGS];
