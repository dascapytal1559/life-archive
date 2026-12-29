// The made-up garden's rain gauge as the host runs it, in a process of its own (rain.ts; sdk/connector.ts's runConnector).

import { runConnector } from "../../../sdk/connector.ts";
import { rain } from "./rain.ts";

await runConnector(rain);
