import { runConnector } from "life-archive/sdk/connector.ts";
import { discordPackage } from "./read.ts";

await runConnector(discordPackage);
