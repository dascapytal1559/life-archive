// The door for a service one module offers and another asks for (sdk/server.ts hands it on; docs/modules.md, "The
// seams"): `serviceKey` makes a module's service tag by its key. Effect knows a service by its key string alone
// (Context.Service: "the string key is the runtime identity of the service"), so the offerer declares the service, its
// shape and its tag, in its own files, and the asker, which imports only the SDK and its own files, keeps its own copy
// of the shape and makes the same tag with the same key: the two are one service. The offerer provides it through its
// `services` Layer; the asker asks for it optionally (Effect.serviceOption) at request time, so it lives without the
// offerer. The shipped set's tests hold the asker's copy to the offerer's (shipped/modules/<asker>/services.test.ts).
//
// The core names no such service and knows none of their shapes: it builds whatever the modules offer into one Layer
// (loader.ts's moduleServices) and nothing more. Every key is under the archive's name, `life-archive/<Name>`, as the
// core's own services are (docs/effect.md, "Services and Layers"), so a module's never takes another's slot by chance.

import { Context } from "effect";

/** The form of a module's service key: the archive's name, a slash, the service's ("life-archive/GardenHarvest"). */
export type ServiceKey = `life-archive/${string}`;

/**
 * A module's service tag, class-style as docs/effect.md declares a service, by its key:
 *
 *   export class GardenHarvest extends serviceKey<GardenHarvest, { readonly picked: Effect.Effect<readonly Picked[]> }>()("life-archive/GardenHarvest") {}
 *
 * (the made-up module's, server/fixtures/garden/services.ts). The tag's type carries its key and shape, so an asker's
 * copy and the offerer's are the same type while they agree.
 */
export const serviceKey =
  <Self, Shape>() =>
  <const Key extends ServiceKey>(key: Key): Context.ServiceClass<Self, Key, Shape> =>
    Context.Service<Self, Shape>()(key);
