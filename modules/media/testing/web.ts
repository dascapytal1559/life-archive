// A made-up web for the media module's tests: the answers Wikidata, Wikipedia, TMDB, Open Library and Audible's catalog
// give, in their own shapes, for made-up films and books alone, and a small PNG for any picture. It keeps every URL and
// header it was asked with, so a test can hold a lookup to what it asked (a token in a header, never in the query).

import { posterPng } from "../fixtures/media.ts";
import { LookupFailed, type Web } from "../server/lookup/web.ts";

export interface Asked {
  url: URL;
  headers: Record<string, string>;
}

/** The made-up Wikidata entities: two films of one title (2023's and 1999's), and their directors. */
const ENTITIES: Record<string, unknown> = {
  Q900001: {
    labels: { en: { value: "Quiet harbour" } },
    descriptions: { en: { value: "2023 film by Ida Quill" } },
    sitelinks: { enwiki: { title: "Quiet harbour (film)" } },
    claims: {
      P577: [{ mainsnak: { datavalue: { value: { time: "+2023-03-01T00:00:00Z" } } } }],
      P57: [{ mainsnak: { datavalue: { value: { id: "Q900101" } } } }],
      P2047: [{ mainsnak: { datavalue: { value: { amount: "+104" } } } }],
      P4947: [{ mainsnak: { datavalue: { value: "900001" } } }],
      P345: [{ mainsnak: { datavalue: { value: "tt9000001" } } }],
      P6127: [{ mainsnak: { datavalue: { value: "quiet-harbour" } } }],
    },
  },
  Q900002: {
    labels: { mul: { value: "Quiet harbour" } },
    claims: { P577: [{ mainsnak: { datavalue: { value: { time: "+1999-01-01T00:00:00Z" } } } }], P4947: [{ mainsnak: { datavalue: { value: "900002" } } }] },
  },
  Q900101: { labels: { en: { value: "Ida Quill" } } },
};

/** A made-up web; `down` makes every host it names fail as a refusing source does (HTTP 429). */
export function madeUpWeb({ down = [] as string[] } = {}): Web & { asked: Asked[] } {
  const asked: Asked[] = [];
  const answer = (raw: string, headers: Record<string, string>): unknown => {
    const url = new URL(raw);
    asked.push({ url, headers });
    if (down.includes(url.host)) throw new LookupFailed(`${url.host} answered HTTP 429`);
    const q = url.searchParams;
    if (url.host === "www.wikidata.org") {
      if (q.get("list") === "search") return { query: { search: q.get("srsearch")!.toLowerCase().startsWith("quiet harbour") ? [{ title: "Q900002" }, { title: "Q900001" }] : [] } };
      const ids = q.get("ids")!.split("|");
      return { entities: Object.fromEntries(ids.filter((id) => id in ENTITIES).map((id) => [id, ENTITIES[id]])) };
    }
    if (url.host === "en.wikipedia.org") return { query: { pages: { "1": { thumbnail: { source: "https://upload.example.org/quiet-harbour.png?width=500" } } } } };
    if (url.host === "api.themoviedb.org") {
      if (url.pathname === "/3/search/movie") return { results: q.get("query")!.toLowerCase() === "quiet harbour" ? [{ id: 900001 }] : [] };
      return {
        id: 900001, title: "Quiet harbour", release_date: "2023-03-01", runtime: 104, poster_path: "/quiet.png",
        credits: { crew: [{ job: "Director", name: "Ida Quill" }, { job: "Editor", name: "Nora Kettle" }] },
        external_ids: { imdb_id: "tt9000001", wikidata_id: "Q900001" },
      };
    }
    if (url.host === "openlibrary.org") {
      const title = q.get("title")!.toLowerCase();
      return title === "the long way to the lighthouse"
        ? { docs: [{ key: "/works/OL900002W", title: "The long way to the lighthouse", author_name: ["Selma Hand"], first_publish_year: 2021, number_of_pages_median: 412, cover_i: 900002, isbn: ["1234567890", "9780000000002"] }] }
        : { docs: [] };
    }
    if (url.host === "api.audible.com") {
      const product = (asin: string, narrator: string, minutes: number) => ({
        asin, title: "The long way to the lighthouse", authors: [{ name: "Selma Hand" }], narrators: [{ name: narrator }], runtime_length_min: minutes,
        format_type: "unabridged", publisher_name: "Audiohouse", language: "english", release_date: "2021-04-02", content_delivery_type: "SinglePartBook",
        product_images: { "500": `https://images.example.org/${asin}.jpg` },
      });
      if (url.pathname.endsWith("/B0MADEUP02")) return { product: product("B0MADEUP02", "Kim Near", 790) };
      return { products: [product("B0MADEUP01", "Dee Quiet", 812), { asin: "B0PODCAST1", title: "A podcast", content_delivery_type: "Podcast" }, product("B0MADEUP02", "Kim Near", 790)] };
    }
    throw new LookupFailed(`${url.host} is not in the made-up web`);
  };
  return {
    asked,
    json: async (url, headers = {}) => answer(url, headers),
    file: async (url) => {
      const parsed = new URL(url);
      asked.push({ url: parsed, headers: {} });
      if (down.includes(parsed.host)) throw new LookupFailed(`${parsed.host} answered HTTP 429`);
      return { bytes: posterPng(4, 6, [10, 20, 30], [200, 100, 50], [255, 255, 255]), type: url.endsWith(".jpg") ? "image/jpeg" : "image/png" };
    },
  };
}
