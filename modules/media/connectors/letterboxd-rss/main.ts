import { runConnector } from "life-archive/sdk/connector.ts";
import { letterboxdRss } from "./read.ts";

await runConnector(letterboxdRss);
