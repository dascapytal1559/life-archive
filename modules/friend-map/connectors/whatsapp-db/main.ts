import { runConnector } from "life-archive/sdk/connector.ts";
import { whatsappDb } from "./read.ts";

await runConnector(whatsappDb);
