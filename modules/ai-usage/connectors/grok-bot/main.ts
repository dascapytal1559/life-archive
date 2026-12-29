import { runConnector } from "life-archive/sdk/connector.ts";
import { grokBot } from "./read.ts";

await runConnector(grokBot);
