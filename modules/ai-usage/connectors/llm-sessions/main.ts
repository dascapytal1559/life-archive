import { runConnector } from "life-archive/sdk/connector.ts";
import { llmSessions } from "./read.ts";

await runConnector(llmSessions);
