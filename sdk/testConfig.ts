// The SDK for a module's own test settings: what its vitest.config.ts, at its folder's root, imports and nothing else
// of it may (sdk.test.ts holds that). A module kept in a folder of its own beside a checkout runs its tests from there
// by these two lines, on what they run on in the checkout (server/fixtures/testConfig.ts):
//
//   import { moduleTestConfig } from "life-archive/sdk/testConfig.ts";
//   export default moduleTestConfig(import.meta.dirname);
//
// The compiler's settings beside it are sdk/module.tsconfig.json, which a module's own tsconfig.json extends by the
// same name (`"extends": "life-archive/sdk/module.tsconfig.json"`), as the root's own does.

/**
 * A module's test settings, made from its folder: the core's own (the made-up addresses and settings, the setup file,
 * the workers and time-outs, one copy of each of the core's packages) with the module's tests. Handed whole to vitest
 * as the default export of the module's vitest.config.ts. It stops the run, saying what to do, where the folder is
 * not joined to this life archive or holds a copy of its own of one of the core's packages.
 */
export { moduleTestConfig } from "../server/fixtures/testConfig.ts";
