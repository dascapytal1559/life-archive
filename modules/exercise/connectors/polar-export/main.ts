import { runConnector } from "life-archive/sdk/connector.ts";
import { polarExport } from "./read.ts";

await runConnector(polarExport);
