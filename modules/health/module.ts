// Health's server half (sdk/server.ts's defineModule): the Medical record page's route, its tools at the archive's MCP door
// (server/agents.ts: the medical record read and searched, what the owner measured himself logged, and the documents he
// hands an agent filed with their results and treatments: server/filing.ts), the runs transcribed by hand offered to
// the Fitness page (RunsByHand), its made-up results for the testing data, and its lines of the privacy policy. It has
// no database: its records are files in its folder of the archive's (server/store.ts); the nights in bed are the sleep
// module's. The core finds this file by its place (server/modules/loader.ts) and loads it while the module is on. Its
// page half is viewer.tsx, its command cli.ts (`npm run module -- health`); README.md says what the module is.

import { defineModule, Layer } from "life-archive/sdk/server.ts";
import { writeMadeUpHealth } from "./fixtures/health.ts";
import { healthAgents } from "./server/agents.ts";
import { healthRoute } from "./server/http.ts";
import { HEALTH_PRIVACY } from "./server/privacy.ts";
import { healthDir, runsByHand } from "./server/store.ts";
import { RunsByHand } from "./services.ts";
import { HEALTH, HEALTH_API } from "./wire.ts";

export default defineModule({
  id: HEALTH,
  // Refused as it loads while its records are still at their place from before (store.ts's healthDir).
  routes: ({ folder }) => (healthDir(folder), healthRoute(folder)),
  services: ({ folder }) => Layer.succeed(RunsByHand, { runs: runsByHand(folder) }),
  agents: (context) => healthAgents(context),
  fixtures: {
    what: "made-up health results",
    write: (dataDir) => writeMadeUpHealth(dataDir),
  },
  privacy: HEALTH_PRIVACY,
  // The static demo keeps the Medical record page's answer (docs/demo.md).
  demo: { record: (recorder) => recorder.json(HEALTH_API) },
});
