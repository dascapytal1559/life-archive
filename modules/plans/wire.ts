// What both of the plans module's halves share: its id, which is its folder's name and the first word of every name of
// it that another module could meet (its database's file, its table, its kind on the calendar, its tools), its name as a
// person says it, and the routes a plan's drawer keeps his word through. Neither half imports the other's files: the
// server half's are no page's to load.
//
//   GET  PLANS_API/went?plan=              -> WentAnswer: whether he says he went to a plan
//   POST PLANS_API/went  { plan, went }    -> WentAnswer: keeps that he did, or did not, as he pressed it
//   POST PLANS_API/went/undo  { plan }     -> WentAnswer: takes his last press back: what he said before it stands again
//
// Every route answers the archive's own pages alone; agents keep his word at the archive's MCP door (plans_word).

import { moduleApi } from "life-archive/sdk/wire.ts";

/** Its id: its folder's name under modules/. */
export const PLANS = "plans";

/** Its name as a person says it: its table's and its chip's on the Events calendar. */
export const PLANS_NAME = "Plans";

export const PLANS_API = moduleApi(PLANS);

/** Whether he says he went to a plan, and where he said so: on its drawer (`page`), to an agent, or in his journal of a day. */
export interface WentFacts {
  readonly went: "yes" | "no" | null;
  readonly by: "page" | "agent" | "journal" | null;
  readonly journalDay: string | null;
}

/** Null for a plan he cannot say it of: one yet to begin, or no longer on his calendar. */
export interface WentAnswer {
  readonly said: WentFacts | null;
}

export const wentUrl = (plan: number): string => `${PLANS_API}/went?${new URLSearchParams({ plan: String(plan) }).toString()}`;

/** The number of the plan a row of the calendar is, by its key's nativeId there; null for a row that is no plan. */
export const planOfRow = (nativeId: string): number | null => {
  const id = Number(/^plan\/(\d+)$/.exec(nativeId)?.[1]);
  return Number.isInteger(id) ? id : null;
};
