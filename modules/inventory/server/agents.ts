// The inventory's tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/; docs/agents.md):
//
//   inventory_add      write  files what the owner told of his things in one message: items (what each is, its brand
//                             and model when he says them, its domain, whether he has it, wants it or once had it, and
//                             his words of it, verbatim) and taste notes (how he buys, in his words); all kept with when
//                             he told them
//   inventory_update   write  corrects an item in place, keeping its number (marking it gone among it), and adds his
//                             further words of it; answers what changed and the call that puts it back
//   inventory_remove   write  erases an item (its words, corrections and picture with it) or one saying, for good, on
//                             his word alone
//   inventory_list     facts  the items, of a domain or all, of a status or all, each with his words
//   inventory_profile  facts  everything to read before recommending: his items grouped by domain and status, his
//                             setups (what plugs into what, and where each thing stands), and his taste
//   inventory_setup    write  sets a setup from one message: its things, what each plugs into by what cable, and where
//                             each stands on the desk (setupTools.ts)
//   inventory_picture, inventory_picture_remove
//                      write  an item's picture, from a web address or his email, and its taking away (pictureTools.ts)
//
// The writes need `write:inventory`; the reads, like all of the inventory (open), are open to every key. Nothing here
// recommends or looks anything up: the inventory is what he told, and an agent recommending reads it first.

import { Clock, defineTool, Effect, Schema, toldAtOf, ToolRefused, type ModuleAgents, type ModuleStore } from "life-archive/sdk/server.ts";
import { AtField, domainOf, IntoField, itemAnswerWith, ownerOf, OwnerField, refusing, saidAnswer, SetupField, setupFactsOf, shortOf, Told, updateCall, ViaField, wordsOf } from "./door.ts";
import { removePictureFile } from "./pictures.ts";
import { pictureTools } from "./pictureTools.ts";
import { setupTools, setupsAnswer } from "./setupTools.ts";
import { isSomeoneElses } from "../wire.ts";
import { changedFields, factsOf, Inventory, InventoryRefused, MOST, NO_SETUP, sameThing, STATUSES, type Item, type ItemFacts, type Status } from "./store.ts";

const StatusField = Schema.Literals(STATUSES).annotate({ description: "owned: he has it (or, with an owner named, they have it); wanted: after one; gone: had it and no longer does (sold, broken, given away)." });

const Domain = Schema.String.annotate({ description: "The domain it belongs to, a short free word, lower-case: kitchen, car, tech, outdoors, home, apparel... Reuse one inventory_profile lists before making a new one." });

const NewItem = Schema.Struct({
  what: Schema.String.annotate({ description: `What it is, in a few plain words, without its brand: "rice cooker", "frying pan", "car" (at most ${MOST.what} characters).` }),
  brand: Schema.optionalKey(Schema.String.annotate({ description: "Its brand (or maker), when he says it." })),
  model: Schema.optionalKey(Schema.String.annotate({ description: "Its model, with its year or size when he says them, when he says it." })),
  domain: Domain,
  status: Schema.optionalKey(StatusField),
  owner: Schema.optionalKey(OwnerField),
  words: Schema.optionalKey(Schema.String.annotate({ description: `His own words about it, exactly as he gave them, never your own or a summary: the part of his message about this item (at most ${MOST.words} characters). Leave it out when he said nothing beyond naming it.` })),
  setup: Schema.optionalKey(SetupField),
  into: Schema.optionalKey(IntoField),
  via: Schema.optionalKey(ViaField),
  at: Schema.optionalKey(AtField),
});

/** The inventory's tools, over its database. */
export function inventoryAgents({ db, folder }: ModuleStore): ModuleAgents {
  const inventory = new Inventory(db);
  const itemAnswer = itemAnswerWith(inventory);
  return {
    about:
      "The owner's inventory and taste: the things he owns (his car, his kitchen pans, his rice cooker), wants or once had, each with its brand and model when he said them, its domain (kitchen, car, tech...), his own words about it and its picture, his setups (the things that work together, his desk: what plugs into what, by which cable, and where each stands) and his taste in his own words (how he buys). Agents file what he tells (inventory_add, inventory_update, inventory_setup) and give each thing its picture (inventory_picture: the maker's own product photo by its web address, or a photo from his email); before recommending him anything, read inventory_profile and match what he already has and how he buys. Nothing here recommends.",
    tools: [
      defineTool({
        name: "inventory_add",
        title: "File inventory and taste",
        description:
          `Files what the owner told you of his inventory in one message: \`items\`, the things he has (or wants, or once had), each \`what\` it is in a few words, its \`brand\` and \`model\` when he says them, its \`domain\` (a short free word, lower-case: reuse those inventory_profile lists), its \`status\` (owned, the default; wanted; gone), its \`owner\` when he says it is one person's alone (his partner's car; left out otherwise) and his \`words\` about it, verbatim, and when he says it is part of a setup (his desk), its \`setup\`, the item it plugs into there (\`into\`, one filed before), by what cable (\`via\`) and where it stands (\`at\`; inventory_setup files a whole setup at once); and \`taste\`, his notes on how he buys or what he likes ("splurge on things I touch every day"), each verbatim. Every one is kept with when he told it (\`told\`, his message's arrival; left out, now). An item already kept (the same what, brand and model, not gone) is refused, naming its number: add his further words with inventory_update, or give \`anyway\` for a second one. All or nothing. Answers each item's and note's number; inventory_remove takes one out, on his word.`,
        access: "write",
        input: {
          items: Schema.optionalKey(Schema.Array(NewItem).annotate({ description: "The things he told of, each its own." })),
          taste: Schema.optionalKey(Schema.Array(Schema.String).annotate({ description: `His taste notes, each exactly as he said it (at most ${MOST.words} characters each).` })),
          told: Schema.optionalKey(Told),
          anyway: Schema.optionalKey(Schema.Boolean.annotate({ description: "True to file an item though one the same is kept or listed before it in this message (he has two)." })),
        },
        scope: ({ items, taste }) => ({
          op: "inventory_add",
          items: items?.length ?? 0,
          taste: taste?.length ?? 0,
          ...(items?.length ? { domains: [...new Set(items.map((one) => one.domain.trim().toLowerCase()))].join(",") } : {}),
        }),
        run: (input, call) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const nothing = "nothing filed";
            const filed = yield* refusing(() => {
              const toldAt = toldAtOf(input.told, now);
              const items = (input.items ?? []).map((one, i) => {
                const what = shortOf(one.what, "what");
                if (what === null) throw new InventoryRefused(`item ${i + 1} says nothing of what it is`);
                return {
                  what,
                  brand: shortOf(one.brand, "brand"),
                  model: shortOf(one.model, "model"),
                  domain: domainOf(one.domain),
                  status: (one.status ?? "owned") as Status,
                  owner: ownerOf(one.owner),
                  ...setupFactsOf(NO_SETUP, one),
                  words: wordsOf(one.words, `item ${i + 1}'s words`),
                };
              });
              const taste = (input.taste ?? []).map((words, i) => wordsOf(words, `taste note ${i + 1}`)).filter((words): words is string => words !== null);
              if (items.length === 0 && taste.length === 0) throw new InventoryRefused("give items, taste notes or both");
              if (input.anyway !== true) {
                items.forEach((one, i) => {
                  const same = inventory.same(one);
                  if (same !== null) throw new InventoryRefused(`item ${same.id} is already ${JSON.stringify([same.brand, same.model, same.what].filter(Boolean).join(" "))} (${same.status}): add his further words with inventory_update, or give anyway for a second one`);
                  // The same rule against the items before it in this message, a gone one not counting, as with those kept.
                  const first = items.findIndex((before, j) => j < i && before.status !== "gone" && sameThing(before, one));
                  if (first !== -1) throw new InventoryRefused(`items ${first + 1} and ${i + 1} of this message are the same ${JSON.stringify([items[first]!.brand, items[first]!.model, items[first]!.what].filter(Boolean).join(" "))}: file it once, or give anyway for two`);
                });
              }
              return inventory.add(items, taste, { by: call.agent, now, toldAt });
            }, nothing);
            return {
              filed: { items: filed.items.map(itemAnswer), taste: filed.taste.map(saidAnswer) },
              undo: [...filed.items.map((item) => `inventory_remove with item ${item.id}`), ...filed.taste.map((note) => `inventory_remove with said ${note.id}`)].join("; ") + " (on his word only)",
            };
          }),
      }),
      defineTool({
        name: "inventory_update",
        title: "Correct an inventory item",
        description:
          "Corrects an item of his inventory, by the number inventory_add or inventory_list answered, keeping that number: give only what changes (`what`, `brand`, `model`, `domain`, `status`, `owner`; an empty `brand`, `model` or `owner` clears it). Mark one he no longer has with `status` gone (sold, broken, given away), one he now has with owned. `owner` says whose alone it is (someone else's by their name, which takes it out of his own in inventory_profile, or \"me\" for his), \"\" that it is no one person's: not said, or owned together. Its place in a setup: `setup` (empty takes it out, its cable and places with it; another moves it there), `into` (null for nothing), `via` (empty for none) and `at` (null for not placed); inventory_setup sets a whole setup at once. `words` adds his further words about it, verbatim, kept beside what he said before (nothing he said is ever rewritten). Each is kept with when he told it (`told`; left out, now). Answers the item as it is now, what changed, and the call that puts its facts back.",
        access: "write",
        input: {
          item: Schema.Number.annotate({ description: "The item's number." }),
          what: Schema.optionalKey(Schema.String.annotate({ description: "What it is, in a few plain words." })),
          brand: Schema.optionalKey(Schema.String.annotate({ description: "Its brand; \"\" for none." })),
          model: Schema.optionalKey(Schema.String.annotate({ description: "Its model; \"\" for none." })),
          domain: Schema.optionalKey(Domain),
          status: Schema.optionalKey(StatusField),
          owner: Schema.optionalKey(OwnerField.annotate({ description: 'The one person who owns it: their name as he calls them, or "me" for his alone; "" for no one person (not said, or owned together).' })),
          setup: Schema.optionalKey(SetupField.annotate({ description: 'The setup it is in, a short lower-case word ("desk"); "" takes it out of its setup.' })),
          into: Schema.optionalKey(IntoField),
          via: Schema.optionalKey(ViaField.annotate({ description: 'The cable or link it plugs in by ("USB", "Bluetooth"); "" for none.' })),
          at: Schema.optionalKey(AtField),
          words: Schema.optionalKey(Schema.String.annotate({ description: "His further words about it, exactly as he gave them (why it went, what he thinks of it now)." })),
          told: Schema.optionalKey(Told),
          why: Schema.optionalKey(Schema.String.annotate({ description: "His own words asking for the change, kept with it." })),
        },
        scope: ({ item, ...asked }) => ({
          op: "inventory_update",
          item,
          fields: (["what", "brand", "model", "domain", "status", "owner", "setup", "into", "via", "at", "words"] as const).filter((key) => asked[key] !== undefined).join(","),
          ...(asked.status === undefined ? {} : { status: asked.status }),
        }),
        run: (input, call) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const nothing = "nothing changed";
            const done = yield* refusing(() => {
              const before = inventory.item(input.item);
              if (before === null) throw new InventoryRefused(`there is no inventory item ${input.item}`);
              const toldAt = toldAtOf(input.told, now);
              const what = input.what === undefined ? before.what : shortOf(input.what, "what");
              if (what === null) throw new InventoryRefused("what it is cannot be cleared");
              const facts: ItemFacts = {
                what,
                brand: input.brand === undefined ? before.brand : shortOf(input.brand, "brand"),
                model: input.model === undefined ? before.model : shortOf(input.model, "model"),
                domain: input.domain === undefined ? before.domain : domainOf(input.domain),
                status: input.status ?? before.status,
                owner: input.owner === undefined ? before.owner : ownerOf(input.owner),
                ...setupFactsOf(before, input),
              };
              const words = wordsOf(input.words, "words");
              const why = wordsOf(input.why, "why");
              if (changedFields(before, facts).length === 0 && words === null) throw new InventoryRefused("give what changes (what, brand, model, domain, status, owner, setup, into, via, at) or his further words");
              return inventory.update(input.item, facts, words, { by: call.agent, now, toldAt, why })!;
            }, nothing);
            const added = addedSayings(done.before, done.after);
            const undo = [
              ...(done.changed.length === 0 ? [] : [updateCall(done.after.id, Object.fromEntries(done.changed.map((key) => [key, factsOf(done.before)[key]])))]),
              ...added.map((said) => `inventory_remove with said ${said} (on his word only)`),
            ];
            return { item: itemAnswer(done.after), changed: [...done.changed, ...(added.length > 0 ? ["words"] : [])], ...(undo.length === 0 ? {} : { undo: undo.join("; ") }) };
          }),
      }),
      defineTool({
        name: "inventory_remove",
        title: "Erase an inventory item or saying",
        description:
          "Erases for good, only on the owner's word (\"take that off\", \"I never had that\"): an `item` by its number, with every word he said of it, its corrections and its picture; or one `said` by its number (a taste note, his words of a setup, or one saying of an item filed wrong). Nothing puts it back. What plugged into an erased item plugs into nothing after, each a correction. An item he no longer has is not removed: inventory_update marks it gone, so his inventory keeps its history. Answers the number erased.",
        access: "write",
        input: {
          item: Schema.optionalKey(Schema.Number.annotate({ description: "The item's number." })),
          said: Schema.optionalKey(Schema.Number.annotate({ description: "A saying's number (a taste note's, or one of an item's)." })),
        },
        scope: ({ item, said }) => ({ op: "inventory_remove", ...(item === undefined ? {} : { item }), ...(said === undefined ? {} : { said }) }),
        run: ({ item, said }, call) =>
          Effect.gen(function* () {
            if ((item === undefined) === (said === undefined)) return yield* new ToolRefused({ message: "nothing erased: give an item's number or a saying's (said), one of the two" });
            const now = yield* Clock.currentTimeMillis;
            const picture = item === undefined ? null : inventory.picture(item);
            const erased = yield* refusing(() => inventory.remove(item !== undefined ? { item } : { said: said! }, { by: call.agent, now, toldAt: now }), "nothing erased");
            if (erased === null) return yield* new ToolRefused({ message: `nothing erased: there is no inventory ${item !== undefined ? `item ${item}` : `saying ${said}`}` });
            // Its picture's file goes with it, unless another item shows the same file.
            if (picture !== null && !inventory.pictureInUse(picture.file)) yield* Effect.promise(() => removePictureFile(folder, picture.file));
            if (!("unplugged" in erased)) return { erased };
            // What plugged into it plugs into nothing now: said, so the agent can tell him.
            return { erased: { item: erased.item }, ...(erased.unplugged.length === 0 ? {} : { unplugged: erased.unplugged }) };
          }),
      }),
      defineTool({
        name: "inventory_list",
        title: "List his inventory",
        description: "The items of his inventory, by domain then in the order filed: of one `domain` or all, of one `status` (owned, wanted, gone) or all; each with its number, brand, model, status, its owner when it names one (a person's name: theirs, not his, whatever its status; \"me\": his alone; no owner: his, or owned together), when he told it, its setup, what it plugs into by what and where it stands when it is in one, and every word he said of it. Also the domains kept, with how many items each holds.",
        access: "facts",
        input: {
          domain: Schema.optionalKey(Schema.String.annotate({ description: "A domain, as inventory_profile lists them." })),
          status: Schema.optionalKey(StatusField),
        },
        run: ({ domain, status }) =>
          Effect.gen(function* () {
            const asked = yield* refusing(() => (domain === undefined ? undefined : domainOf(domain)), "nothing listed");
            const items = inventory.items({ ...(asked === undefined ? {} : { domain: asked }), ...(status === undefined ? {} : { status }) });
            return { items: items.map(itemAnswer), domains: inventory.domains() };
          }),
      }),
      defineTool({
        name: "inventory_profile",
        title: "His inventory and taste, before recommending",
        description:
          "Everything to read before recommending him something (a knife, a jacket, a new car, a cable for his desk): his items grouped by domain, what he owns, wants and once had in each, and apart from them the others' (things someone else owns, each with its `owner`: never his, so never match or count them as his), with their brands, models and his words; his setups, each thing in one with what it plugs into by what cable and where it stands, and his words of each; and his taste notes, how he buys, in his words, with when he told each. Give `domain` to narrow the items to one (his setups and taste notes are always whole). Match what he owns and how he buys; his words win over a guess.",
        access: "facts",
        input: { domain: Schema.optionalKey(Schema.String.annotate({ description: "One domain alone, as this lists them." })) },
        run: ({ domain }) =>
          Effect.gen(function* () {
            const asked = yield* refusing(() => (domain === undefined ? undefined : domainOf(domain)), "nothing read");
            const items = inventory.items(asked === undefined ? {} : { domain: asked });
            const domains = [...new Set(items.map((item) => item.domain))].map((name) => {
              const of = items.filter((item) => item.domain === name);
              const by = (status: Status) => of.filter((item) => item.status === status && !isSomeoneElses(item)).map(itemAnswer);
              return { domain: name, owned: by("owned"), wanted: by("wanted"), gone: by("gone"), others: of.filter(isSomeoneElses).map(itemAnswer) };
            });
            return {
              domains,
              setups: setupsAnswer(inventory),
              taste: inventory.taste().map(saidAnswer),
              counts: inventory.count(),
              ...(asked !== undefined && domains.length === 0 ? { none: `no item in ${asked}; the domains kept: ${inventory.domains().map((d) => d.domain).join(", ") || "none yet"}` } : {}),
              reading: "owned is his inventory as it stands: match its level and its brands; wanted is what he is after; gone is what he no longer has (his words may say why); others are someone else's (owner says whose), never his: they say only what is around him. Of his, owner 'me' is his alone, and no owner is his or owned together. His taste notes are how he buys, in his words. What he said is verbatim and dated: a later word wins over an earlier one.",
            };
          }),
      }),
      ...setupTools(inventory),
      ...pictureTools(inventory, folder),
    ],
  };

  /** The sayings `after` has that `before` had not: the words an update added. */
  function addedSayings(before: Item, after: Item): number[] {
    const had = new Set(before.said.map((one) => one.id));
    return after.said.filter((one) => !had.has(one.id)).map((one) => one.id);
  }
}
