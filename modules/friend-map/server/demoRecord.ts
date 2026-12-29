// Friend map's part of the static demo's build (module.ts's `demo`; the core's docs/demo.md): what friend-map's page
// asks of its routes and the demo keeps, asked of the archive's server over the made-up testing data. The page's reads
// of the contract the demo serves (its page demo's DEMO_CAPABILITIES), exactly those its client asks
// (page/src/archiveHttp.ts), for everyone and everything in the made-up archive: the map, every person's panel (their
// summary, group chats, calls, hangouts and Events chart, scored with the page's settings), every group chat, the Time
// river, the People list's proposals and the change log; and the page's own settings. Nothing the page no longer asks
// (the Table's scores and the Calendar's months and days, which left the page on 10 November 2026 for the Events page's
// own), nor what the demo never asks (a tag's people, which only No name except… asks, and the demo offers no
// picking): a demo walked in a browser (tools/demo/walk.ts) says of any question it has no answer for. A person's messages,
// a chat's and a day's are not kept: the demo reads them in the page (../demo.ts). Nothing here is ever asked of a real
// archive.

import type { PeopleListing, PersonGroup } from "../contract.ts";
import type { ChangesetInfo } from "life-archive/sdk/wire.ts";
import type { DemoRecorder } from "life-archive/sdk/server.ts";
import { closenessSettings, type Settings } from "../page/src/settings.ts";
import { PAGE_PATH } from "./page/savedSettingsPlugin.ts";

const API = `${PAGE_PATH}/api`;
const ARCHIVE = `${API}/archive`;

/** The page's query string for `params` (archiveHttp.ts's), leaving out empty ones. */
const query = (params: Record<string, string | number>) => {
  const search = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)])).toString();
  return search ? `?${search}` : "";
};

/** Asks `recorder` what friend-map's page asks of the made-up archive (see the top). */
export async function recordFriendMap(recorder: DemoRecorder): Promise<void> {
  const ask = <T>(path: string) => recorder.json<T>(path);
  const { settings } = await ask<{ settings: Settings }>(`${API}/settings`);
  await Promise.all([ask(`${API}/view-settings`), ask(`${API}/me`)]);
  const closeness = query({ ...closenessSettings(settings) });
  await ask(`${ARCHIVE}/contract`);
  const listing = await ask<PeopleListing>(`${ARCHIVE}/people`);
  await Promise.all([
    ask(`${ARCHIVE}/tags`), ask(`${ARCHIVE}/relationships`), ask(`${ARCHIVE}/locations`), ask(`${ARCHIVE}/calls`),
    ask(`${ARCHIVE}/catch-ups`), ask(`${ARCHIVE}/message-apps`), ask(`${ARCHIVE}/merge-proposals`),
  ]);
  const groups = new Set<number>();
  await Promise.all(listing.people.map(async ({ id }) => {
    const [, theirs] = await Promise.all([
      ask(`${ARCHIVE}/people/${id}`),
      ask<PersonGroup[]>(`${ARCHIVE}/people/${id}/groups`),
      ask(`${ARCHIVE}/people/${id}/calls`),
      ask(`${ARCHIVE}/catch-ups${query({ person: id })}`),
      ask(`${API}/archive/people/${id}/activity${closeness}`),
    ]);
    for (const group of theirs) groups.add(group.id);
  }));
  await Promise.all([...groups].map((id) => ask(`${ARCHIVE}/groups/${id}`)));
  // The change log as its panel lists it (ChangesPanel's LISTED), and each change it lists.
  const changes = await ask<ChangesetInfo[]>(`${ARCHIVE}/changes${query({ limit: 40 })}`);
  await Promise.all(changes.map((change) => ask(`${ARCHIVE}/changes/${change.id}`)));
}
