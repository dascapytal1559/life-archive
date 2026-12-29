import { runConnector } from "life-archive/sdk/connector.ts";
import { jellyfin } from "./read.ts";

await runConnector(jellyfin);
