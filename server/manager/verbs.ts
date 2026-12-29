// What the module manager's command takes as its first word (`npm run modules -- <verb>`; cli.ts), as a list of its own
// with nothing imported, so the other command of nearly the same name can read it without loading the manager:
// `npm run module -- <id>` (server/moduleCommand.ts) runs one module's own command, and says the manager's name when it
// is given one of these words in place of a module's id. cli.test.ts holds the list to what the manager answers.

export const MANAGER_VERBS = ["list", "check", "on", "off", "new", "core-only"] as const;

/** Whether `word` is one of the manager's verbs. */
export const isManagerVerb = (word: string | undefined): boolean => (MANAGER_VERBS as readonly (string | undefined)[]).includes(word);
