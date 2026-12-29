// The call-history-messenger connector's process (../apps.ts): messenger's calls from the phone's call history.
import { runConnector } from "life-archive/sdk/connector.ts";
import { CALLING_APPS } from "../apps.ts";
import { appCallsConnector } from "../read.ts";

await runConnector(appCallsConnector(CALLING_APPS.find((app) => app.platform === "messenger")!));
