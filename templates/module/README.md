# Sample

A module of this life archive, made by `npm run modules -- new` from its template (`templates/module/`). As made, it keeps a few made-up entries, each what it was, its day, its time and how many, and shows them as cards on the Events calendar, as rows of its table in Events' Tables, and on a tab of its own on Events. Every line of it is meant to be changed into what this module is to track. `docs/writing-a-module.md` is the page on writing one.

It is private: git ignores `modules/sample/`, so none of it is committed, and it is on at every start of the archive's server, as every private module is (`docs/modules.md`'s "Private modules").

## Its files

- `package.json`: its manifest: its name and what it tracks, its version, the range of the SDK it runs on, no page of its own in the menu (`"pages": []`), and `npm run demo` (`life-archive-module demo`, the life archive's command for a module's folder).
- `wire.ts`: its id and its name, which both halves share.
- `module.ts`: its server half: everything it declares to the core.
- `server/entries.ts`: its database (one table and its migration), each entry as a row of the calendar, and its table.
- `calendarKind.ts`: its kind on the Events calendar, which both halves declare.
- `fixtures/entries.ts`: its made-up entries, for its test and `npm run testing-data`.
- `viewer.tsx`: its page half: its tab on Events, and its kind on the calendar again.
- `viewer/SampleView.tsx`: its tab.
- `demo.ts`: its part of a demo; a module with a table needs one, so a demo built with it has its table's rows.
- `module.test.ts`: its test: it loads, its made-up entries reach the calendar and its table, and every name of it holds its id.
- `tsconfig.json`: its compiler settings: the SDK's, over its own folder, for when it is kept in a folder of its own.
- `vitest.config.ts`: its test settings: the SDK's, made from its own folder, so its tests run there as they do in the checkout.
- `.gitignore`: what git leaves out of its folder once it is a repository of its own: what an install leaves there.
- `.node-version`: the Node it is written on: the life archive's, when it was made.
- `README.md`: what it is, its files, what to change first and how to try it: this page, which is to say what the module is once it is one.

## What to change first

1. **What an entry is.** The `entry` table and `Entry` in `server/entries.ts`, then what of one reaches the calendar (`entryRow`'s `facts`), the table's columns and its `source`, the card in `calendarKind.ts`, and the made-up entries in `fixtures/entries.ts`. Until real data is in it, change the first migration freely and make the testing data again; after, add a migration at the end and never change one.
2. **Its words.** `description` and `tracks` in `package.json`, the kind's `one` and `many`, and its privacy lines in `module.ts` (`docs/privacy.md`: what of it, if anything, only local models may read).
3. **A way in for real entries**: a connector, a tool at the agents' door, a route its tab writes to, or a command (`npm run module -- sample`); `docs/modules.md`'s "What a module declares" has each.
4. **Its tab**, `viewer/SampleView.tsx`; or take the view out of `viewer.tsx` if it needs none.

Every name of it that another module could meet (a table's kind, a kind of row, a database's file, a tool) starts with its id, as its test holds: of two modules that claim the same table, calendar kind or tool name, the later one is refused (server/modules/claims.ts), so a copy made from this one would not load beside it.

## Trying it

```sh
npm run modules -- check sample   # it says it runs here, and it compiles
npx vitest run modules/sample      # its test
npm run testing-data -- /tmp/life-archive-sample
LIFE_ARCHIVE_DATA=/tmp/life-archive-sample LIFE_ARCHIVE_URL=http://127.0.0.1:4651 npm start
```

Then its tab is at http://127.0.0.1:4651/life-archive/events/sample, its chip and cards on the Events calendar, and its table in Tables.
