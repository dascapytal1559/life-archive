// The SDK's version: what a module is written against (sdk/, the only files of the core's a module imports), handed on
// to modules by sdk/server.ts. It is kept here, in a file that imports nothing, so what reads a module's manifest
// (server/modules/installed.ts) or lists the modules need not load the SDK to know it.

/**
 * The SDK's version, raised by hand (docs/modules.md's "The SDK's version" says when): its major at a breaking change,
 * its minor when a name is added or a shape only grows, its patch otherwise. Nothing derives or checks the step. A
 * module's manifest says the range it runs on (its package.json's `lifeArchive.sdk`), most often the lowest version it
 * was written for (`>=5.7.0`); one this version is outside, or written for another major, is refused with a plain
 * message (server/modules/judged.ts, which the loader asks before it imports the module).
 */
export const SDK_VERSION = "5.54.0";

/**
 * The name a module imports the SDK by (`life-archive/sdk/server.ts`), from 1.20.0: the root package's own name, whose
 * `exports` open the SDK's files and nothing else of the core, and which npm links into the checkout's node_modules
 * (the root lists itself, `"life-archive": "file:."`), so the same line reads in a module under modules/ and in one
 * kept in a folder of its own beside a checkout. The path a module under modules/ wrote before it
 * (`../../sdk/server.ts`) stays good. sdk/sdk.test.ts holds the name and the `exports` to this.
 */
export const SDK_NAME = "life-archive";

/**
 * The file of the checkout a specifier names by the SDK's name, from the checkout's root
 * (`life-archive/sdk/server.ts` is `sdk/server.ts`); null for any other specifier, a relative one and a package's
 * among them. What reads a module's imports as text reads both spellings through this.
 */
export const namedFile = (specifier: string): string | null => (specifier.startsWith(`${SDK_NAME}/`) ? specifier.slice(SDK_NAME.length + 1) : null);

/**
 * The SDK's major, the first number of SDK_VERSION. A module named it in its definition (`sdk`) until 5.7.0, which
 * marked it on its way out: its range says what it was written for. It goes at contract 6.
 */
export const SDK_MAJOR = 5;
