import { runConnector } from "life-archive/sdk/connector.ts";
import { audibleExport } from "./read.ts";

await runConnector(audibleExport);
