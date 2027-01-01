import { runConnector } from "life-archive/sdk/connector.ts";
import { audiobookshelf } from "./read.ts";

await runConnector(audiobookshelf);
