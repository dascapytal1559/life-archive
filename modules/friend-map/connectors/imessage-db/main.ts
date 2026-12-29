import { runConnector } from "life-archive/sdk/connector.ts";
import { imessageDb } from "./read.ts";

await runConnector(imessageDb);
