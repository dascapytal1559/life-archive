// npm run archive -- <command>: the archive from the terminal, for the captain and for agents (command.ts says what it
// answers). This is its entry: the pinned Node, the archive's folder --data names and the archive's settings, before
// anything else loads (onPinnedNode.ts, onDataFlag.ts, onSettings.ts); then the command, whose status the process ends
// with once what it printed is out (never process.exit, which can cut a pipe's last output short on macOS).

import "../onPinnedNode.ts";
import "../onDataFlag.ts";
import "../onSettings.ts";
import { refuseKeptByNpm } from "../trialFlags.ts";
import { archiveCommand } from "./command.ts";

refuseKeptByNpm("archive");
process.exitCode = await archiveCommand(process.argv.slice(2));
