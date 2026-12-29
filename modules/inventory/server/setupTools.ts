// The inventory's tool for his setups at the archive's MCP door (agents.ts hands it on):
//
//   inventory_setup  write  sets one setup from one message, all or nothing: its things, each with what it plugs into
//                           there by what cable and where it stands on the desk, and his words of the setup as a whole;
//                           a thing it held that is not listed leaves it, and how it is drawn (its size, its view and
//                           its place in the Setups tab's order). Answers the calls that put back each setup it touched
//
// It needs `write:inventory`, as the inventory's other writes do; inventory_profile reads every setup (setupsAnswer),
// and inventory_add and inventory_update set one thing's place in a setup.

import { Clock, defineTool, Effect, Schema, toldAtOf, type AgentTool } from "life-archive/sdk/server.ts";
import { AtField, IntoField, refusing, saidAnswer, setupFactsOf, setupOf, thingAnswer, Told, ViaField, wordsOf } from "./door.ts";
import { SETUP_SIZE, SETUP_VIEWS, type SetupLook } from "../wire.ts";
import { InventoryRefused, MOST, NO_SETUP, type Inventory, type Item, type LookChange, type SetupThing } from "./store.ts";

/** Every setup as the tools answer it: its things, what each plugs into by what and where it stands, his words of it, and how it is drawn. */
export const setupsAnswer = (inventory: Inventory) =>
  inventory.setups().map((one) => ({ setup: one.setup, things: one.items.map(thingAnswer), said: one.said.map(saidAnswer), size: one.size, view: one.view, order: one.order }));

/**
 * The call that sets setup `setup` back to `items`, each with every link said (none as none), so it puts back exactly
 * what was; with `look`, what the call changed of how it is drawn, as it was.
 */
const setupCall = (setup: string, items: readonly Item[], look: LookChange = {}): string =>
  `inventory_setup with ${JSON.stringify({ setup, things: items.map((item) => ({ item: item.id, into: item.into, via: item.via ?? "", at: item.at })), ...look })}`;

/** What of `before` differs in `after`, as `before` had it: the fields an undo sets back. */
const lookWas = (before: SetupLook, after: SetupLook): LookChange =>
  Object.fromEntries((["size", "view", "order"] as const).filter((key) => before[key] !== after[key]).map((key) => [key, before[key]]));

const Thing = Schema.Struct({
  item: Schema.Number.annotate({ description: "The item's number, as inventory_add or inventory_list answered it." }),
  into: Schema.optionalKey(IntoField),
  via: Schema.optionalKey(ViaField),
  at: Schema.optionalKey(AtField),
});

/** The setup tool, over the inventory. */
export function setupTools(inventory: Inventory): AgentTool[] {
  return [
    defineTool({
      name: "inventory_setup",
      title: "File a setup",
      description:
        'Sets one of his setups from his words, all or nothing: the things he owns that work together (his desk: a laptop docked, a screen and speakers on the dock, a keyboard, a mouse, a mic). `setup` is its name (a short lower-case word: desk; reuse one inventory_profile lists). `things` is every thing in it, in the order he gives them (a list draws them in that order), each an `item` already filed (file what is not with inventory_add first, in the same turn), the item it plugs into there (`into`; the one at the top, his laptop, plugs into nothing), by what cable or link (`via`, as he names it or as it is: "Thunderbolt 5", "USB", "Bluetooth"; ask him once for one he did not name), and where it stands on the desk (`at`, a place for each of it, a pair of speakers two, from his words of where it stands; left out until he says, and he may drag it there on his Inventory page). A thing not in `things` leaves the setup, so list them all; an empty list takes every thing out. A field left out of a thing already in this setup is kept (a place he dragged it to among them); null clears `into` or `at`, "" clears `via`. `words` keeps his words of the setup as a whole, verbatim. `size` is how big its surface is drawn on his page when arranged, as a share of the width of a desk, when he says it is smaller than his desk (a coffee counter); `view` whether it is drawn arranged as a desk or as a list of tiles (a list unless he says); `order` its place on the page; each left out is kept. Each thing changed is kept as a correction. Answers the setup as it is, what changed of each thing, whether its order changed, and the calls that put it back.',
      access: "write",
      input: {
        setup: Schema.String.annotate({ description: `The setup's name, a short free word, lower-case: desk, studio, living room (at most ${MOST.setup} characters).` }),
        things: Schema.Array(Thing).annotate({ description: "Every thing in the setup, each once (a pair once, with its two places), in his order: his page lists them so." }),
        words: Schema.optionalKey(Schema.String.annotate({ description: `His own words of the setup as a whole, exactly as he gave them, never your own or a summary (at most ${MOST.words} characters).` })),
        told: Schema.optionalKey(Told),
        why: Schema.optionalKey(Schema.String.annotate({ description: "His own words asking for the change, kept with each thing's correction." })),
        view: Schema.optionalKey(
          Schema.Literals(SETUP_VIEWS).annotate({
            description: "How his Setups tab draws it: arranged, as its desk seen from his chair with each thing where it stands (his desk); or list, its things as tiles side by side, as every setup is unless he says otherwise. Left out keeps it.",
          }),
        ),
        order: Schema.optionalKey(
          Schema.NullOr(Schema.Number).annotate({
            description: "Its place in his Setups tab's order, a whole number from 1 (drawn first); setups with none come after, by name, then Miscellaneous (what he owns in no setup), and the Wish list (what he wants) always last. null takes its place away; left out keeps it.",
          }),
        ),
        size: Schema.optionalKey(
          Schema.Number.annotate({
            description: `How big the setup's surface is drawn, as a share of a desk's width: ${SETUP_SIZE.least} to ${SETUP_SIZE.whole} (${SETUP_SIZE.whole}, as wide as a desk, unless set; a counter half a desk's width is 0.5). Left out keeps it.`,
          }),
        ),
      },
      scope: ({ setup, things }) => ({ op: "inventory_setup", setup: setup.replace(/\s+/g, " ").trim().toLowerCase(), items: things.map((thing) => thing.item).join(",") }),
      run: (input, call) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          const done = yield* refusing(() => {
            const toldAt = toldAtOf(input.told, now);
            const setup = setupOf(input.setup);
            if (setup === null) throw new InventoryRefused("say the setup's name: desk, studio, living room");
            const things: SetupThing[] = input.things.map((thing) => {
              const before = inventory.item(thing.item);
              const { into, via, at } = setupFactsOf(before ?? NO_SETUP, { ...thing, setup });
              return { item: thing.item, into, via, at };
            });
            // The setups it touches as they were, for the calls that put them back: this one first, then each one a
            // listed thing leaves for it.
            const touched = [setup, ...new Set(things.map((thing) => inventory.item(thing.item)?.setup ?? null).filter((name): name is string => name !== null && name !== setup))];
            const kept = inventory.setups();
            const was = touched.map((name) => ({ name, items: kept.find((one) => one.setup === name)?.items ?? [] }));
            const set = inventory.setSetup(setup, things, wordsOf(input.words, "words"), { by: call.agent, now, toldAt, why: wordsOf(input.why, "why") }, lookChangeOf(input));
            return { setup, set, was };
          }, "nothing set");
          const after = inventory.setups().find((one) => one.setup === done.setup);
          // This setup (the first touched) is put back when a thing, its order or its look changed, the others a thing
          // left for it only when things changed; its look rides on its own call, its order on the order of its things.
          const lookBack = done.set.look === null ? {} : lookWas(done.set.look.before, done.set.look.after);
          const putBack = done.set.changes.length > 0 ? done.was : done.set.look !== null || done.set.reordered ? done.was.slice(0, 1) : [];
          const undo = [
            ...putBack.map(({ name, items }, i) => setupCall(name, items, i === 0 ? lookBack : {})),
            ...(done.set.said === null ? [] : [`inventory_remove with said ${done.set.said} (on his word only)`]),
          ];
          return {
            setup: { setup: done.setup, things: (after?.items ?? []).map(thingAnswer), ...inventory.setupLook(done.setup) },
            changed: done.set.changes.map(({ before, changed }) => ({ item: before.id, changed })),
            ...(done.set.look === null ? {} : { drawn: done.set.look }),
            ...(done.set.reordered ? { reordered: true } : {}),
            left: done.set.changes.filter(({ before, after }) => before.setup === done.setup && after.setup !== done.setup).map(({ before }) => before.id),
            ...(done.set.said === null ? {} : { said: done.set.said }),
            ...(undo.length === 0 ? {} : { undo: undo.join("; ") }),
          };
        }),
    }),
  ];
}

/** What a call sets of how its setup is drawn: each of size, view and order it gives. */
function lookChangeOf(input: { size?: number; view?: SetupLook["view"]; order?: number | null }): LookChange {
  return {
    ...(input.size === undefined ? {} : { size: input.size }),
    ...(input.view === undefined ? {} : { view: input.view }),
    ...(input.order === undefined ? {} : { order: input.order }),
  };
}
