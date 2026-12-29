import { api } from "./api.ts";
import { useLoaded } from "./app.tsx";
import { moment, money } from "./format.ts";
import { Logo } from "./Logo.tsx";
import { linkTo } from "./router.ts";

export function ActivityPage() {
  const { data, error } = useLoaded(api.activity);
  const { data: logos } = useLoaded(api.logos);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (data === null) return <p className="note">Loading…</p>;
  return (
    <>
      <h1>Activity</h1>
      {data.length === 0 && <p className="note">Nothing has happened yet.</p>}
      <ul className="rows panel">
        {data.map((event, index) => (
          <li key={index}>
            <Logo merchant={event.merchant} logos={logos} size="small" />
            <span className="rows__words">
              <a {...linkTo(`cards/${event.card_id}`)}>{event.merchant}</a>: {event.what}
              {event.note && ` · ${event.note}`}
              <small className="note">{event.by}{event.via !== "web" && ` (${event.via})`} · {moment(event.at)}</small>
            </span>
            {event.delta_cents !== null && (
              <span className="mono">{(event.delta_cents > 0 ? "+" : "") + money(event.delta_cents, event.currency)}</span>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
