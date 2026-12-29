// What the Modules page and the archive's server say to each other (GET /life-archive/api/modules, server/modules/
// listAnswer.ts): every installed module as the running server has it (on, switched off, broken with what happened and
// what to do, or not loaded in a start without modules), joined with what is on disk now (its name, what it tracks, its
// version, where it came from), and the difference between the two, said per module as a restart waiting. Answered
// whether or not the archive opened. The console reads it as it opens too, for the mark on the Modules entry in the menu
// (console/modulesAttention.ts). Facts about the code installed here, nothing of the archive's data.
//
// Not MODULES_API (wire.ts: /life-archive/api/m, under which each module's own routes answer).

import { API_BASE } from "./wire.ts";

export const MODULE_LIST_API = `${API_BASE}/modules`;

/** A module as the running server has it: running, switched off, broken, or not loaded (the server was started without modules). */
export type ModuleState = "on" | "off" | "broken" | "not-loaded";

/** What needs the owner, the most pressing first: something broken or stopped, only a restart waiting, or nothing. */
export type ModulesAttention = "broken" | "restart" | "none";

/** One thing about a module that needs the owner. */
export interface ModuleNeeds {
  /** Why it is listed: it broke as the server started, its work stopped since, or it changed since the server started. */
  kind: "broken" | "stopped" | "changed";
  /** What happened, in a plain sentence. */
  says: string;
  /** What to do, in a plain sentence. */
  todo: string;
  /** The technical reason, when there is one beside the sentence. */
  detail?: string;
  /** When it happened, an ISO instant, for what happened at a moment (work that stopped); the page says it in the archive's zone. */
  at?: string;
}

/** One installed module. */
export interface ModuleRow {
  id: string;
  /** Its name as a person says it; its id as a name when it states none. */
  name: string;
  /** What it keeps, in a sentence, when it says. */
  tracks: string | null;
  /** The version its package.json states, when it states one. */
  version: string | null;
  /** As the running server has it. */
  state: ModuleState;
  /** A few words more for a state about to change ("off after a restart"), or null. */
  pending: string | null;
  /** Where its code is: in the checkout's modules/, or in a folder of its own kept beside the checkout. */
  from: { kind: "checkout" } | { kind: "beside"; folder: string };
  /** What needs the owner about it, the most pressing first; empty when nothing does. */
  needs: readonly ModuleNeeds[];
}

export interface ModulesAnswer {
  /** This life archive's SDK version. */
  sdk: string;
  /** When the server started, an ISO instant. */
  started: string;
  /**
   * Set when the server was started without modules: since when it was asked for, why, when that was said, and the
   * sentences the page shows across its top (what this is, and how to bring the modules back).
   */
  coreOnly: { since: string; why: string | null; says: string; todo: string } | null;
  attention: ModulesAttention;
  /** What needs the owner that is no one module's: the settings that could not be read now. Each counts as broken in `attention`. Empty when all reads. */
  problems: readonly ModuleNeeds[];
  /** Every installed module: those that need the owner first, then those on, then those off, each by name. */
  modules: readonly ModuleRow[];
}
