import { runConnector } from "life-archive/sdk/connector.ts";
import { wechatIos } from "./read.ts";

await runConnector(wechatIos);
