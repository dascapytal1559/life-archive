// The Modules page as the console's registry takes it (console/registry.ts): its one view, under the Modules aspect
// (console/modulesPaths.ts), a page of the core's at the foot of the menu. ModulesView.tsx draws it.

import { MODULES_ASPECT } from "../console/modulesPaths.ts";
import type { View } from "../console/registry.ts";
import { ModulesView } from "./ModulesView.tsx";

export const MODULES_VIEW: View = {
  key: "modules",
  label: "Modules",
  aspects: [MODULES_ASPECT],
  section: "all",
  blurb: "Every module this archive has: on, off or broken, its version, what it keeps and where it came from, with what happened and what to do for any that needs you.",
  component: () => <ModulesView />,
};

/** The Modules page's views: the one. */
export function modulesViews(): View[] {
  return [MODULES_VIEW];
}
