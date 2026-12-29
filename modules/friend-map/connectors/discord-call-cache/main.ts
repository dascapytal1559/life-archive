import { runConnector } from "life-archive/sdk/connector.ts";
import { discordCallCache } from "./read.ts";

await runConnector(discordCallCache);
