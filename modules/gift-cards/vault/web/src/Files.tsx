import { api, type CardDetail } from "./api.ts";

/** The card's pictures and PDFs, such as its voucher, each opened whole in a tab of its own. */
export function Files({ card }: { card: CardDetail }) {
  if (card.attachments.length === 0) return null;
  return (
    <section className="panel">
      <h2>Attachments</h2>
      <ul className="rows files">
        {card.attachments.map((file) => (
          <li key={file.id}>
            <a className="file" href={api.fileUrl(file.sha256)} target="_blank" rel="noreferrer">
              <span className="file__kind" aria-hidden="true">{kind(file.type)}</span>
              {file.name}
            </a>
            <span className="note file__size">{size(file.size)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const kind = (type: string) => (type === "application/pdf" ? "PDF" : type.startsWith("image/") ? "Picture" : "File");

function size(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
