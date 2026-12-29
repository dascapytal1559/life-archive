import { runConnector } from "life-archive/sdk/connector.ts";
import { letterboxdExport } from "./read.ts";

await runConnector(letterboxdExport);
