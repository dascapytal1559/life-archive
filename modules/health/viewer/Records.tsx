// The Medical record page's Records tab: what the archive keeps that is no lab result, each a card holding the console's
// table (the SDK's Card and Table), newest first: what the immunisations protect against and how fresh each is
// (Protection.tsx), the vaccines given (each disease by its everyday name too: "Pertussis (whooping cough)"), the
// medicines prescribed and dispensed, and Medicare's services (MBS items, with what each cost where a claims statement
// says) and medicines supplied under the PBS. A row's date says, to the pointer resting on it, which files it was read
// from. A row read only from someone's transcription of a portal, never from the platform's own print, carries a
// Transcribed tag, and its card says which file that is and why. Everything comes from the server
// (../server/judge.ts's recordsOf), from by-hand.json; this only draws it.

import { Card, Table, type Column } from "life-archive/sdk/viewer.ts";
import type { HealthRecords } from "../wire.ts";
import { dayText } from "./format.ts";
import { Protection, Under } from "./Protection.tsx";
import { diseaseText } from "./freshness.ts";

/** A file's own name, without its folders. */
const fileName = (source: string) => source.split("/").at(-1)!;

/** Dollars as a statement prints them: "$43.90". */
const dollars = (n: number) => `$${n.toFixed(2)}`;

/** A track of a records table: so many of its twelve parts. Every table's date is two, so the dates sit on one line down the page. */
const parts = (n: number) => `minmax(0, ${n}fr)`;
const IMMUNISATIONS: readonly Column[] = [{ label: "Given", width: parts(2) }, { label: "Against", width: parts(5) }, { label: "Vaccine", width: parts(5) }];
const MEDICINES: readonly Column[] = [{ label: "Date", width: parts(2) }, { label: "Medicine", width: parts(4) }, { label: "Directions", width: parts(4) }, { label: "Supply", width: parts(2) }];
const SERVICES: readonly Column[] = [{ label: "Date", width: parts(2) }, { label: "Item", width: parts(2) }, { label: "Service", width: parts(5) }, { label: "Fee, benefit, gap", width: parts(3) }];
const PBS: readonly Column[] = [
  { label: "Supplied", width: parts(2) },
  { label: "Medicine", width: parts(4) },
  { label: "Form and strength", width: parts(3) },
  { label: "Quantity", width: parts(1.5) },
  { label: "Repeats", width: parts(1.5) },
];

/** A row's date, its first cell: the day, what is said under it, the Transcribed tag, and to a resting pointer the files the row was read from. */
function When({ day, under, row }: { day: string; under?: string; row: { transcribed: boolean; sources: readonly string[] } }) {
  return (
    <span title={row.sources.join("\n")}>
      {dayText(day)}
      {row.transcribed && <Transcribed />}
      {under && <Under>{under}</Under>}
    </span>
  );
}

export function Records({ records, today }: { records: HealthRecords; today: string }) {
  const { immunisations, protection, medicines, services, pbs, transcriptions } = records;
  if (immunisations.length + medicines.length + services.length + pbs.length === 0) {
    return <p className="health__none">No immunisations, medicines or Medicare records yet: they are transcribed in the medical record's by-hand.json.</p>;
  }
  const note = (rows: ReadonlyArray<{ transcribed: boolean }>) =>
    rows.some((r) => r.transcribed) && (
      <div className="records__note">
        {transcriptions.map((t) => (
          <p key={t.file}>
            <Transcribed /> Read only from {fileName(t.file)}: {t.why} Every other row was read from the platform's own print.
          </p>
        ))}
      </div>
    );
  return (
    <>
      {protection.length > 0 && (
        <Card flush title="What I'm protected against" aside={protection.length}>
          <Protection rows={protection} today={today} />
        </Card>
      )}
      {immunisations.length > 0 && (
        <Card flush title="Immunisations" aside={immunisations.length}>
          {note(immunisations)}
          <Table
            label="Immunisations, newest first"
            columns={IMMUNISATIONS}
            rows={immunisations.map((r, i) => ({
              key: String(i),
              cells: [<When day={r.date} row={r} />, <span title={`Printed: ${r.against}`}>{r.diseases.map(diseaseText).join(", ")}</span>, r.vaccine],
            }))}
          />
        </Card>
      )}
      {medicines.length > 0 && (
        <Card flush title="Medicines prescribed and dispensed" aside={medicines.length}>
          {note(medicines)}
          <Table
            label="Medicines prescribed and dispensed, newest first"
            columns={MEDICINES}
            rows={medicines.map((r, i) => ({
              key: String(i),
              cells: [
                <When day={r.date} under={r.record === "prescribed" ? "Prescribed" : "Dispensed"} row={r} />,
                <>
                  {r.medicine}
                  {r.brand && <Under>{r.brand}</Under>}
                </>,
                r.directions ?? "—",
                r.supply ?? "—",
              ],
            }))}
          />
        </Card>
      )}
      {services.length > 0 && (
        <Card flush title="Medicare services (MBS)" aside={services.length}>
          {note(services)}
          <Table
            label="Medicare services, newest first"
            columns={SERVICES}
            rows={services.map((r, i) => ({
              key: String(i),
              cells: [
                <When day={r.date} row={r} />,
                r.item,
                <>
                  {r.description}
                  {r.provider && <Under>{r.provider}</Under>}
                </>,
                r.fee ? (
                  <>
                    {dollars(r.fee.charged)}, {dollars(r.fee.benefit)}, {dollars(r.fee.gap)}
                    <Under>{r.fee.paid}</Under>
                  </>
                ) : (
                  "—"
                ),
              ],
            }))}
          />
        </Card>
      )}
      {pbs.length > 0 && (
        <Card flush title="Medicines supplied under the PBS" aside={pbs.length}>
          {note(pbs)}
          <Table
            label="Medicines supplied under the PBS, newest first"
            columns={PBS}
            rows={pbs.map((r, i) => ({
              key: String(i),
              cells: [
                <When day={r.supplied} under={`prescribed ${dayText(r.prescribed)}`} row={r} />,
                <>
                  {r.medicine}
                  <Under>
                    {r.brand} · PBS {r.code}
                  </Under>
                </>,
                r.form,
                r.quantity,
                r.repeats,
              ],
            }))}
          />
        </Card>
      )}
    </>
  );
}

function Transcribed() {
  return <span className="tag tag--transcribed">Transcribed</span>;
}
