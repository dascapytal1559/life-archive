import type { ConnectorManifest } from "life-archive/sdk/connector.ts";

export const manifest: ConnectorManifest = {
  id: "eight-sleep",
  label: "Eight Sleep's connector",
  platform: "eight-sleep",
  cadence: { everyMs: 2 * 3_600_000, settingHours: "pollEveryHours" },
  sourceKind: "live",
  capabilities: { history: true, sync: true, send: false },
  needs: [],
  description:
    "The owner's latest nights from Eight Sleep's own connector in ChatGPT, read through the Codex CLI signed in on this computer, " +
    "no model asked: every two hours, and every ten minutes while he is in bed for the night, so it is in soon after he gets up. Each session is a night for the sleep module, with when he went to bed, " +
    "fell asleep, woke and got up, its stages, snoring and breathing rate; an export's fuller copy takes its place",
  defaultSource: "https://chatgpt.com/",
};
