// Imported first by what makes testing data (testing-data.ts): the folder it makes is the archive's folder its process
// names (dataHome.ts), whatever the environment or .env.local name, so it runs in a checkout that names none, and
// nothing it reaches as it loads or writes finds another. A module of its own, as imports are evaluated before the
// importing file's first line.

import { resolve } from "node:path";

const target = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
if (target) process.env.LIFE_ARCHIVE_DATA = resolve(target);
