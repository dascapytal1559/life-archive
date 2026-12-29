// The inventory's tools for its items' pictures at the archive's MCP door (agents.ts hands them on):
//
//   inventory_picture         write  gives an item its picture, in place of any it had, from one of three sources:
//                                    downloaded once from a web address (the maker's own product photo); an image of a
//                                    message of his email (mail_images lists them); or a photo he sent the calling
//                                    agent, by its number (entry_photos_list lists them). The archive keeps its own
//                                    copy, its bytes as they were handed over, with where it came from; the page never
//                                    asks the maker's site
//   inventory_picture_remove  write  takes an item's picture away, its file with it unless another item shows it
//
// Both need `write:inventory`, as the inventory's other writes do. A picture from his email is asked of the mail service
// with the archive's own key (the SDK's mailAxi), whose log keeps the read; one he sent an agent is read through the
// attached photos module's service (services.ts), which keeps the read in the trail of content reads as the calling
// agent's. Each is refused, saying so, where there is no key or the module is off. Each tool answers the call that
// undoes it.

import { type AgentTool, Clock, defineTool, Effect, type Mail, mailAxi, Option, Schema, ToolRefused, UnavailableError } from "life-archive/sdk/server.ts";
import { AttachedPhotoFiles } from "../services.ts";
import { downloadPicture, keepPicture, pictureAddress, removePictureFile } from "./pictures.ts";
import { InventoryRefused, sourceWords, type Inventory, type Picture, type PictureSource } from "./store.ts";

const Whole = Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0));

/** The tool's arguments that name `source`. */
const sourceArguments = (source: PictureSource): Record<string, string | number> =>
  "url" in source ? { url: source.url } : "mail" in source ? { mail: source.mail, image: source.image } : { attached_photo: source.attached };

/** The call that gives item `item` the picture from `source` again. */
const setCall = (item: number, source: PictureSource): string => `inventory_picture with ${JSON.stringify({ item, ...sourceArguments(source) })}`;

/** What inventory_picture is asked for, but the item. */
interface Asked {
  url?: string;
  mail?: number;
  image?: number;
  attached_photo?: number;
}

/** The one source `asked` names, said as the refusal says them. */
const ONE_SOURCE = "give one source: a `url`, a `mail` message and its `image`, or an `attached_photo` he sent you";

/** A picture as the tools answer it: where it came from, its type and size. */
export const pictureAnswer = (picture: Picture) => ({ from: sourceWords(picture.source), type: picture.type, bytes: picture.bytes });

/** `work`'s InventoryRefused as a refusal told after `nothing`; anything else as the inventory unavailable. */
const refusing = <A, R>(work: Effect.Effect<A, InventoryRefused | Error, R>, nothing: string): Effect.Effect<A, ToolRefused | UnavailableError, R> =>
  work.pipe(
    Effect.mapError((error) =>
      error instanceof InventoryRefused ? new ToolRefused({ message: `${nothing}: ${error.message}` }) : new UnavailableError(`the picture could not be kept: ${error.message}`),
    ),
  );

/** The picture tools, over the inventory, the archive's folder `folder` and the owner's mail. */
export function pictureTools(inventory: Inventory, folder: string, mail: Mail = mailAxi()): AgentTool[] {
  /** The bytes `asked` names, and where they came from; refused when it names none or more than one. */
  const fetched = (item: number, asked: Asked, agent: string): Effect.Effect<{ bytes: Uint8Array; source: PictureSource; what: string }, InventoryRefused | Error> =>
    Effect.gen(function* () {
      const named = [asked.url !== undefined, asked.mail !== undefined || asked.image !== undefined, asked.attached_photo !== undefined].filter(Boolean).length;
      if (named !== 1) return yield* Effect.fail(new InventoryRefused(ONE_SOURCE));
      if (asked.url !== undefined) {
        const url = yield* Effect.try({ try: () => pictureAddress(asked.url!), catch: (error) => error as InventoryRefused });
        return { bytes: yield* downloadPicture(url), source: { url: url.href }, what: `the picture at ${url.href}` };
      }
      if (asked.attached_photo !== undefined) {
        const attached = yield* Effect.serviceOption(AttachedPhotoFiles);
        if (Option.isNone(attached)) return yield* Effect.fail(new InventoryRefused("the attached photos module is not on in this archive, so no picture can come from a photo he sent"));
        const file = yield* attached.value.original(asked.attached_photo, agent, `the picture of inventory item ${item}`).pipe(Effect.mapError((error) => new InventoryRefused(error.message)));
        return { bytes: file.content, source: { attached: asked.attached_photo, name: file.name }, what: `attached photo ${asked.attached_photo} (${file.name})` };
      }
      if (asked.mail === undefined || asked.image === undefined) return yield* Effect.fail(new InventoryRefused("a picture from his email needs both the message (`mail`) and the image in it (`image`), as mail_images lists them"));
      const file = yield* mail.image(asked.mail, asked.image).pipe(Effect.mapError((error) => (error.unanswered ? error : new InventoryRefused(error.message))));
      return { bytes: file.content, source: { mail: asked.mail, image: asked.image, name: file.name }, what: `image ${asked.image} of message ${asked.mail} (${file.name})` };
    });

  return [
    defineTool({
      name: "inventory_picture",
      title: "Give an inventory item its picture",
      description:
        "Gives an item of his inventory its picture, the one its tile on the Inventory page shows, in place of any it had, from one source of three: `url`, the image's own web address (prefer the maker's own product photo, from its official site; the image file itself, not the page it is on), which the archive downloads once and keeps; his email, `mail` (the message's number, as the mail service's mail_search gives it) and `image` (the image's number in it, as mail_images lists them), for a photo someone sent him; or `attached_photo`, a photo he sent you, by its number (as entry_photos_attach and entry_photos_list give it), kept as he sent it: his own photo of his own thing, the colour-accurate picture (only a photo he sent you; one he sent another agent is refused). A JPEG, PNG, WebP, GIF or AVIF, checked by its own bytes; anything else (a HEIC among them) is refused, saying why. The archive keeps its own copy, its bytes as they came, with where it came from; the page never asks the site again. Answers the picture kept and the call that undoes it.",
      access: "write",
      input: {
        item: Whole.annotate({ description: "The item's number, as inventory_add or inventory_list answered it." }),
        url: Schema.optionalKey(Schema.String.annotate({ description: "The image's own web address (https), best from the maker's own site." })),
        mail: Schema.optionalKey(Whole.annotate({ description: "The message of his email the image is in, by mail_search's number; with `image`." })),
        image: Schema.optionalKey(Whole.annotate({ description: "The image's number in that message, as mail_images lists them; with `mail`." })),
        attached_photo: Schema.optionalKey(Whole.annotate({ description: "A photo he sent you, by its number as entry_photos_attach and entry_photos_list give it." })),
      },
      scope: ({ item, url, mail, image, attached_photo }) => ({
        op: "inventory_picture",
        item,
        ...(url === undefined ? {} : { url }),
        ...(mail === undefined ? {} : { mail }),
        ...(image === undefined ? {} : { image }),
        ...(attached_photo === undefined ? {} : { attached_photo }),
      }),
      run: ({ item, ...asked }, call) =>
        refusing(
          Effect.gen(function* () {
            if (inventory.item(item) === null) return yield* Effect.fail(new InventoryRefused(`there is no inventory item ${item}`));
            const got = yield* fetched(item, asked, call.agent);
            const kept = yield* Effect.tryPromise({ try: () => keepPicture(folder, got.bytes, got.what), catch: (error) => error as InventoryRefused | Error });
            const now = yield* Clock.currentTimeMillis;
            const picture: Picture = { ...kept, source: got.source, setAt: now, setBy: call.agent };
            const had = yield* Effect.try({ try: () => inventory.setPicture(item, picture), catch: (error) => error as InventoryRefused | Error });
            if (had !== null && had.file !== kept.file && !inventory.pictureInUse(had.file)) yield* Effect.promise(() => removePictureFile(folder, had.file));
            return {
              item,
              picture: pictureAnswer(picture),
              ...(had === null ? {} : { replaced: pictureAnswer(had) }),
              undo: had === null ? `inventory_picture_remove with {"item":${item}}` : setCall(item, had.source),
            };
          }),
          "no picture given",
        ),
    }),
    defineTool({
      name: "inventory_picture_remove",
      title: "Take an inventory item's picture away",
      description: "Takes an item's picture away, so its tile shows none, its file with it unless another item shows the same picture. Answers the picture taken and the call that gives it back (inventory_picture, from where it came).",
      access: "write",
      input: { item: Whole.annotate({ description: "The item's number." }) },
      scope: ({ item }) => ({ op: "inventory_picture_remove", item }),
      run: ({ item }) =>
        Effect.gen(function* () {
          if (inventory.item(item) === null) return yield* new ToolRefused({ message: `nothing taken: there is no inventory item ${item}` });
          const had = inventory.clearPicture(item);
          if (had === null) return yield* new ToolRefused({ message: `nothing taken: item ${item} has no picture` });
          if (!inventory.pictureInUse(had.file)) yield* Effect.promise(() => removePictureFile(folder, had.file));
          return { item, removed: pictureAnswer(had), undo: setCall(item, had.source) };
        }),
    }),
  ] as AgentTool[];
}
