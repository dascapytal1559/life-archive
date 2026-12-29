// A made-up Google Calendar on this computer, for the connector's tests and the tools that add events: never Google. It
// answers the token exchange and the three reads the connector makes (api.ts), each event list a page at a time, with a
// sync token on its last page that asks only for what changed after it; a sync or page token it no longer takes answers
// 410, as Google's does; and an event added (by the id it is given, 409 when that id is taken, and read back by it) or
// deleted, when the sign-in holds the events scope. Its calendars and
// events are made up, and the tests change them as Google's would change.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { GoogleCalendar, GoogleEvent } from "../connectors/google-calendar/api.ts";

export interface FakeGoogle {
  url: string;
  tokenUrl: string;
  /** The account's own address, its primary calendar's id. */
  address: string;
  calendars: GoogleCalendar[];
  /** Each calendar's events, by its id; each change the tests make is a new version, which a sync token reads from. */
  events: Map<string, Array<GoogleEvent & { version: number }>>;
  /** Changes an event (or adds it) at a new version. */
  put(calendar: string, event: GoogleEvent): void;
  /** Makes every sync and page token given so far one Google no longer takes. */
  expireTokens(): void;
  /** What was asked of the event lists, in order: each its calendar, and whether by page or sync token. */
  asked: Array<{ calendar: string; pageToken: string | null; syncToken: string | null; fields: string | null }>;
  /** The scope the token exchange is to say it granted. */
  grants: string;
  /** The events added through it, by Google's id: each its calendar, the event as given, and what the request said of telling others. */
  added: Map<string, { calendar: string; event: Record<string, unknown>; sendUpdates: string | null }>;
  /** Each request that was no read, in order: its method and path. */
  writes: string[];
  /** How many of the next events added it makes but answers 503 for, as though the answer were lost on the way. */
  lostAdds: number;
  /** How many of the next deletions it does but answers 503 for, as though the answer were lost on the way. */
  lost: number;
  /** How many of the writes after those whose answers it loses it refuses with 403 (Google's forbidden), doing nothing. */
  refusedWrites: number;
  /** How many of the next reads of one event it answers 404 for, though the event is there. */
  readBackFails: number;
  /** How many of the next new access tokens it answers 503 for, Google's token endpoint failing. */
  tokenFails: number;
  /** How many of the next new access tokens it answers with no token in them. */
  tokenBlank: number;
  /** How many requests it was asked, of any kind. */
  requests: number;
  close(): Promise<void>;
}

/** A fake Google holding `calendars` of `address`, their events `events`, `page` events to a page. */
export async function fakeGoogle(address: string, calendars: GoogleCalendar[], events: Record<string, GoogleEvent[]>, page = 2): Promise<FakeGoogle> {
  let version = 1;
  let epoch = 1;
  let made = 0;
  const held = new Map(Object.entries(events).map(([calendar, list]) => [calendar, list.map((event) => ({ ...event, version }))]));
  const fake: Omit<FakeGoogle, "url" | "tokenUrl" | "close"> = {
    address,
    calendars,
    events: held,
    asked: [],
    grants: "https://www.googleapis.com/auth/calendar.readonly",
    added: new Map(),
    writes: [],
    lost: 0,
    refusedWrites: 0,
    lostAdds: 0,
    readBackFails: 0,
    tokenFails: 0,
    tokenBlank: 0,
    requests: 0,
    put(calendar, event) {
      version++;
      const list = held.get(calendar) ?? [];
      held.set(calendar, [...list.filter((one) => one.id !== event.id), { ...event, version }]);
    },
    expireTokens() {
      epoch++;
    },
  };
  const json = (res: import("node:http").ServerResponse, status: number, body: unknown) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  const roles: Record<string, readonly string[]> = { owner: ["owner"], writer: ["owner", "writer"] };
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    fake.requests++;
    if (req.method === "POST" && url.pathname === "/token" && fake.tokenFails > 0) return fake.tokenFails--, json(res, 503, {});
    if (req.method === "POST" && url.pathname === "/token" && fake.tokenBlank > 0) return fake.tokenBlank--, json(res, 200, {});
    if (req.method === "POST" && url.pathname === "/token") return json(res, 200, { access_token: "made-up-access", expires_in: 3600, refresh_token: "1//made-up-refresh", scope: fake.grants });
    if (req.headers.authorization !== "Bearer made-up-access") return json(res, 401, { error: { status: "UNAUTHENTICATED" } });
    if (url.pathname === "/calendar/v3/calendars/primary") return json(res, 200, { id: address, summary: address });
    if (url.pathname === "/calendar/v3/users/me/calendarList") {
      const least = roles[url.searchParams.get("minAccessRole") ?? ""];
      return json(res, 200, { items: fake.calendars.filter((one) => !least || one.accessRole === undefined || least.includes(one.accessRole)) });
    }
    if (req.method !== "GET") {
      fake.writes.push(`${req.method} ${url.pathname}`);
      if (!fake.grants.split(" ").includes("https://www.googleapis.com/auth/calendar.events")) return json(res, 403, { error: { errors: [{ reason: "insufficientPermissions" }] } });
      if (fake.refusedWrites > 0 && fake.lostAdds === 0 && fake.lost === 0) return fake.refusedWrites--, json(res, 403, { error: { errors: [{ reason: "forbidden" }] } });
      const adding = /^\/calendar\/v3\/calendars\/([^/]+)\/events$/.exec(url.pathname);
      if (req.method === "POST" && adding) {
        let body = "";
        for await (const chunk of req) body += String(chunk);
        const calendar = decodeURIComponent(adding[1]!);
        const event = JSON.parse(body) as Record<string, unknown>;
        const id = typeof event.id === "string" ? event.id : `added${++made}`;
        if (fake.added.has(id)) return json(res, 409, { error: { errors: [{ reason: "duplicate" }] } });
        fake.added.set(id, { calendar, event, sendUpdates: url.searchParams.get("sendUpdates") });
        if (fake.lostAdds > 0) return fake.lostAdds--, json(res, 503, {});
        return json(res, 200, { id, htmlLink: `https://calendar.example.com/event?eid=${id}` });
      }
      const deleting = /^\/calendar\/v3\/calendars\/([^/]+)\/events\/([^/]+)$/.exec(url.pathname);
      if (req.method === "DELETE" && deleting) {
        const deleted = fake.added.delete(decodeURIComponent(deleting[2]!));
        if (deleted && fake.lost > 0) return fake.lost--, json(res, 503, {});
        return deleted ? void res.writeHead(204).end() : json(res, 410, { error: { errors: [{ reason: "deleted" }] } });
      }
      return json(res, 405, {});
    }
    const one = /^\/calendar\/v3\/calendars\/([^/]+)\/events\/([^/]+)$/.exec(url.pathname);
    if (one) {
      const id = decodeURIComponent(one[2]!);
      if (fake.readBackFails > 0) return fake.readBackFails--, json(res, 404, { error: { status: "NOT_FOUND" } });
      return fake.added.has(id) ? json(res, 200, { id, htmlLink: `https://calendar.example.com/event?eid=${id}` }) : json(res, 404, { error: { status: "NOT_FOUND" } });
    }
    const listing = /^\/calendar\/v3\/calendars\/([^/]+)\/events$/.exec(url.pathname);
    if (!listing) return json(res, 404, { error: { status: "NOT_FOUND" } });
    const calendar = decodeURIComponent(listing[1]);
    const pageToken = url.searchParams.get("pageToken");
    const syncToken = url.searchParams.get("syncToken");
    fake.asked.push({ calendar, pageToken, syncToken, fields: url.searchParams.get("fields") });
    // A sync token is "<epoch>:<version>"; a page token "<epoch>:<from version>:<offset>".
    const gone = () => json(res, 410, { error: { errors: [{ reason: "fullSyncRequired" }] } });
    let after = 0;
    if (syncToken) {
      const [given, at] = syncToken.split(":").map(Number);
      if (given !== epoch) return gone();
      after = at;
    }
    const [pageEpoch, from, offset] = pageToken ? pageToken.split(":").map(Number) : [epoch, after, 0];
    if (pageEpoch !== epoch) return gone();
    const changed = (held.get(calendar) ?? []).filter((event) => event.version > from).sort((a, b) => a.version - b.version || a.id.localeCompare(b.id));
    const items = changed.slice(offset, offset + page).map(({ version: _version, ...event }) => event);
    const more = offset + page < changed.length;
    return json(res, 200, { items, ...(more ? { nextPageToken: `${epoch}:${from}:${offset + page}` } : { nextSyncToken: `${epoch}:${version}` }) });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return Object.assign(fake, { url, tokenUrl: `${url}/token`, close: () => new Promise<void>((resolve) => server.close(() => resolve())) });
}
