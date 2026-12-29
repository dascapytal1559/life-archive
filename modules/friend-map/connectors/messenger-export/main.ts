import { runConnector } from "life-archive/sdk/connector.ts";
import { messengerExport } from "./read.ts";

await runConnector(messengerExport);
