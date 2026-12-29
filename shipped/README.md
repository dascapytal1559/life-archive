# The modules this repository ships, taken together

Tests of the set as it ships: what holds only when the core and the real modules under `modules/` are side by side.
The menu in the order its owner sees it, a fresh install's pages, the registry's lines, the demo built from the real
modules, a table that reads two modules' data.

They are neither the core's nor one module's:

- **The core's tests** (`server/`, `src/`, `viewer/`, `sdk/`, `tools/`) name no module. They take the made-up
  module (`server/fixtures/garden/`) as their example, and pass with nothing under `modules/` (`npm run core-alone`,
  which leaves this folder out). `tools/checks/coreNames.ts` fails when a core file names a module.
- **A module's tests** (`modules/<id>/`) are about that module, and reach the core through `sdk/` alone. They pass
  with the core and that one module installed and no other (`npm run module-alone -- <id>`).
- **A test here** may name any module this repository ships and import from the core and from them. A file sits at
  the path its subject has in the core (`shipped/viewer/console/registry.test.ts` beside the console's registry), or
  under `shipped/modules/<id>/` when its subject is two modules meeting (a service one offers and another asks for,
  held to one shape; a script of one that runs another's job).

`npm test` runs them with the rest. A copy of the core alone (`npm run core-alone`) leaves this folder out, as it leaves out `modules/`.

They are a compiler project of their own (`tsconfig.json` here, which extends the root's): the root's project is the
core and the modules that are in the checkout, and leaves this folder out, since a test here imports the modules' own
files and cannot compile where one is absent. `npm run typecheck` checks the root's always and this one where every
first-party module is in `modules/`; where one is not, it says in one line that this folder was not checked and which
modules are absent (`tools/checks/typecheck.ts`).

The modules are the first-party ones, those the root's `.gitignore` names (`!/modules/<id>/`). A test that holds
every one of them takes the list from `firstPartyModules()` (`server/modules/installed.ts`).

The Safari lane lives here too (`tools/browser/`, `npm run check-browsers`; docs/browsers.md): it drives the shipped
modules' pages in Chrome's engine and Safari's, so it names them. The night's review runs it; `npm test` runs only its
rules' and probe's tests (`rules.test.ts`, `probe.test.ts`). Beside it, `seam.config.ts` plays the shared controls'
tests in both engines (`npm run test:browsers`), the night's too.
