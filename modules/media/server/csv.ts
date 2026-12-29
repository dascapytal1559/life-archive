// Comma-separated values as Letterboxd and Amazon write them and Letterboxd's import reads them: a header row, fields
// quoted when they hold a comma, a quote or a line break, a quote inside one doubled. UTF-8, with a byte-order mark
// read past.

/** The rows of a CSV text, each a record by its header's names (a header named twice keeps its first column). */
export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && body[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...records] = rows.filter((r) => !(r.length === 1 && r[0] === ""));
  if (!header) return [];
  const names = header.map((name) => name.trim());
  return records.map((record) => {
    const out: Record<string, string> = {};
    names.forEach((name, i) => {
      if (!(name in out)) out[name] = record[i] ?? "";
    });
    return out;
  });
}

/** One field, quoted when it must be. */
const field = (value: string | number | null): string => {
  const text = value === null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** A CSV text of `rows` under `columns`, each row ending in CRLF. */
export function writeCsv(columns: readonly string[], rows: ReadonlyArray<Record<string, string | number | null>>): string {
  return [columns.map(field).join(","), ...rows.map((row) => columns.map((column) => field(row[column] ?? null)).join(","))].map((line) => `${line}\r\n`).join("");
}
