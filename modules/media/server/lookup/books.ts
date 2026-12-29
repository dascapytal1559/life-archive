// A book, found by its title (and author, when given), and its audiobook editions. The book is the work as Open Library
// keeps it (keyless, open data): its title, authors, the year it first came out, its pages (the median of its
// editions), a cover and an ISBN. An audiobook is an edition of it from Audible's public catalog
// (api.audible.com/1.0/catalog/products: what Audible's own apps ask, with no sign-in; undocumented, so nothing promises
// it stays): its narrators, length, abridged or not, publisher, language, cover and ASIN, the key a listening is kept by,
// since one book has audiobooks of different lengths and casts. Google Books is not asked: its keyless quota is shared
// and was spent both times the probe tried, and Open Library had every title.

import { listOf, numberOf, objectOf, textOf, withQuery, type Web } from "./web.ts";

export interface BookFound {
  title: string;
  authors: string[];
  year: number | null;
  pages: number | null;
  cover: string | null;
  ids: { openLibrary: string | null; isbn: string | null };
}

export interface AudiobookFound {
  asin: string;
  title: string;
  authors: string[];
  narrators: string[];
  lengthMinutes: number | null;
  /** unabridged or abridged, in Audible's word. */
  version: string | null;
  publisher: string | null;
  language: string | null;
  /** YYYY-MM-DD. */
  released: string | null;
  cover: string | null;
}

const OPEN_LIBRARY = "https://openlibrary.org/search.json";
const AUDIBLE = "https://api.audible.com/1.0/catalog/products";
const AUDIBLE_GROUPS = "contributors,product_attrs,product_desc,media";

/** The book Open Library has of that title (and author); null when it has none. */
export async function findBook(web: Web, title: string, author: string | null): Promise<BookFound | null> {
  const answer = await web.json(
    withQuery(OPEN_LIBRARY, { title, author: author ?? undefined, limit: 1, fields: "key,title,author_name,first_publish_year,isbn,cover_i,number_of_pages_median" }),
  );
  const doc = listOf(answer, "docs")[0];
  if (doc === undefined) return null;
  const cover = numberOf(doc, "cover_i");
  const isbns = listOf(doc, "isbn").filter((isbn): isbn is string => typeof isbn === "string");
  return {
    title: textOf(doc, "title") ?? title,
    authors: listOf(doc, "author_name").filter((name): name is string => typeof name === "string"),
    year: numberOf(doc, "first_publish_year"),
    pages: numberOf(doc, "number_of_pages_median"),
    cover: cover === null ? null : `https://covers.openlibrary.org/b/id/${cover}-L.jpg`,
    ids: { openLibrary: textOf(doc, "key"), isbn: isbns.find((isbn) => isbn.length === 13) ?? isbns[0] ?? null },
  };
}

const names = (product: unknown, key: string) => listOf(product, key).map((person) => textOf(person, "name")).filter((name): name is string => name !== null);

/** One of Audible's products as an edition; null for one that is no audiobook (a podcast, say). */
function audiobookOf(product: unknown): AudiobookFound | null {
  const asin = textOf(product, "asin");
  const delivery = textOf(product, "content_delivery_type");
  if (asin === null || (delivery !== null && delivery !== "SinglePartBook" && delivery !== "MultiPartBook")) return null;
  return {
    asin,
    title: textOf(product, "title") ?? asin,
    authors: names(product, "authors"),
    narrators: names(product, "narrators"),
    lengthMinutes: numberOf(product, "runtime_length_min"),
    version: textOf(product, "format_type"),
    publisher: textOf(product, "publisher_name"),
    language: textOf(product, "language"),
    released: textOf(product, "release_date"),
    cover: textOf(objectOf(product, "product_images"), "500"),
  };
}

/** Audible's audiobooks of that title (and author), the most relevant first, at most `most`. */
export async function audiobookEditions(web: Web, title: string, author: string | null, most = 5): Promise<AudiobookFound[]> {
  const answer = await web.json(
    withQuery(AUDIBLE, { title, author: author ?? undefined, num_results: 10, products_sort_by: "Relevance", response_groups: AUDIBLE_GROUPS, image_sizes: 500 }),
  );
  return listOf(answer, "products").flatMap((product) => audiobookOf(product) ?? []).slice(0, most);
}

/** The audiobook Audible keeps under `asin`; null when it has none. */
export async function audiobookByAsin(web: Web, asin: string): Promise<AudiobookFound | null> {
  const answer = await web.json(withQuery(`${AUDIBLE}/${encodeURIComponent(asin)}`, { response_groups: AUDIBLE_GROUPS, image_sizes: 500 }));
  return audiobookOf(objectOf(answer, "product"));
}
