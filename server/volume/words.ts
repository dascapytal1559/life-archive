// What the locked archive's page and its notice say, in one place, so both name the same things.

import { envSetting } from "../dataHome.ts";

/** What waits, as the owner calls it: LIFE_ARCHIVE_WAITING. It is no key of settings.json, which is on the locked volume. */
const waiting = (): string => envSetting("LIFE_ARCHIVE_WAITING") ?? "The backup, the exports and your agents";

/** The one line that says what a locked archive means. */
export const waitingLine = (): string => `${waiting()} wait until you unlock. Nothing is lost.`;
