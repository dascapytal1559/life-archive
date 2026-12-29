import { runConnector } from "life-archive/sdk/connector.ts";
import { discordDesktopLog } from "./read.ts";

await runConnector(discordDesktopLog);
