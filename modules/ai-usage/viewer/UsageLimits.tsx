// The AI usage page's Limits (UsageView.tsx), drawn as T3 Code's Limits view draws its own (its UsageLimits.tsx): a part
// for each provider in T3's order, saying when it was last read; in it a row for each weekly window, the share of it
// left (the accounts' together) and a bar for each account, as full as what is left of its week, the used part hatched,
// a mark where an even pace through the week would stand, and how long until it resets. T3 names a provider's accounts
// Claude1, Claude2… as its settings list them; the archive knows them by their instance, so it numbers them in the
// order T3's limits log lists them, each one's email on its bar's note. Under each row, folded, what only the archive
// keeps: each account's weeks before this one, this week's curve over theirs and how high each went.

import { Disclosure, LOCALE } from "life-archive/sdk/viewer.ts";
import type { UsageLimitAccount, UsageLimitWeek, UsageLimitWindow } from "../wire.ts";
import { agoText, limitProviderColour, limitProviderName, limitProviderRank, untilText, WEEK_MS, weekText } from "./usageFormat.ts";

/** An account's reading of one window, as a row draws it. */
interface Reading {
  name: string;
  email: string;
  window: UsageLimitWindow;
  week: UsageLimitWeek;
  /** Its share used now: its latest reading, or none once its week has reset. */
  used: number;
  /** Whether its week ended with no reading since. */
  reset: boolean;
}

export function UsageLimits({ accounts, now }: { accounts: readonly UsageLimitAccount[]; now: number }) {
  const providers = [...new Set(accounts.map((a) => a.provider))].sort((a, b) => limitProviderRank(a) - limitProviderRank(b) || a.localeCompare(b));
  const parts = providers
    .map((provider) => {
      const own = accounts.filter((a) => a.provider === provider);
      const named = own.map((account, i) => ({ account, name: own.length > 1 ? `${limitProviderName(provider)}${i + 1}` : "" }));
      const windows = [...new Set(own.flatMap((a) => a.windows.filter((w) => w.weeks.length > 0).map((w) => w.window)))];
      const rows = windows.map((key) =>
        named.flatMap(({ account, name }): Reading[] => {
          const window = account.windows.find((w) => w.window === key && w.weeks.length > 0);
          if (!window) return [];
          const week = window.weeks.at(-1)!;
          const reset = now >= week.end;
          return [{ name, email: account.account || account.instance, window, week, used: reset ? 0 : Math.min(100, week.points.at(-1)?.[1] ?? 0), reset }];
        }),
      );
      return { provider, rows, lastAt: Math.max(...own.map((a) => a.lastAt)) };
    })
    .filter((part) => part.rows.length > 0);
  if (parts.length === 0) {
    return <p className="usage__none">No limit readings yet: T3 logs them as it refreshes limits, and the archive files them each night.</p>;
  }
  return (
    <div className="usage__limits">
      {parts.map(({ provider, rows, lastAt }) => (
        <section key={provider} className="usage__provider" aria-label={limitProviderName(provider)}>
          <header className="usage__provider-head">
            <h2>
              <i style={{ background: limitProviderColour(provider) }} />
              {limitProviderName(provider)}
            </h2>
            <span>Updated {agoText(now - lastAt)}</span>
          </header>
          {rows.map((readings) => (
            <LimitRow key={readings[0].window.window} provider={provider} readings={readings} now={now} />
          ))}
        </section>
      ))}
    </div>
  );
}

/** The providers whose window's bar is filled in their own colour, by the limits log's names. */
const LIMIT_FILLS: Readonly<Record<string, string>> = {
  codex: "var(--au-limit-codex)",
  claudeAgent: "var(--au-limit-claude)",
  grok: "var(--au-limit-grok)",
  antigravity: "var(--au-limit-antigravity)",
};

function LimitRow({ provider, readings, now }: { provider: string; readings: Reading[]; now: number }) {
  const left = readings.reduce((n, r) => n + (100 - r.used), 0) / readings.length;
  const fill = LIMIT_FILLS[provider] ?? "var(--au-limit-other)";
  return (
    <div className="usage__limit">
      <div className="usage__limit-now">
        <span>{readings[0].window.label}</span>
        <b>
          {Math.round(left)}%<small> left</small>
        </b>
      </div>
      <div className="usage__tracks">
        {readings.map((r) => {
          const pace = r.reset ? null : Math.max(0, Math.min(100, ((r.week.end - now) / WEEK_MS) * 100));
          const until = r.reset ? "reset" : untilText(r.week.end - now);
          return (
            <div key={r.email} className="usage__track" title={`${r.name ? `${r.name}, ` : ""}${r.email}: ${Math.round(100 - r.used)}% left; ${r.reset ? `reset ${new Date(r.week.end).toLocaleDateString(LOCALE, { day: "numeric", month: "short" })}, not read since` : `resets in ${until}`}`}>
              <i className="usage__track-left" style={{ width: `${100 - r.used}%`, background: fill }} />
              {pace !== null && <i className="usage__pace" style={{ left: `${pace}%` }} />}
              <span className="usage__track-name">
                {r.name && <span>{r.name}</span>}
                {readings.length > 1 && <b>{Math.round(100 - r.used)}%</b>}
              </span>
              <span className="usage__track-reset">↻ {until}</span>
            </div>
          );
        })}
      </div>
      <Disclosure label="Week by week" className="usage__history">
        <div className="usage__weeks">
          {readings.map((r) => (
            <WeekCurves key={r.email} reading={r} now={now} />
          ))}
        </div>
      </Disclosure>
    </div>
  );
}

/** The curve's box, in its own units: a week across, 100% up. */
const BOX = { width: 700, height: 160 };

/** One account's weeks: this week's curve over the weeks before it, and how high each went. */
function WeekCurves({ reading, now }: { reading: Reading; now: number }) {
  const { window } = reading;
  const current = window.weeks.at(-1)!;
  const past = window.weeks.slice(0, -1);
  const points = (week: UsageLimitWeek) =>
    week.points.map(([t, pct]) => `${((t / WEEK_MS) * BOX.width).toFixed(1)},${(BOX.height - (Math.min(pct, 100) / 100) * BOX.height).toFixed(1)}`).join(" ");
  const running = now < current.end;
  return (
    <figure className="usage__curves">
      <figcaption>
        {reading.name || reading.email} <small>{reading.name ? reading.email : ""}</small>
      </figcaption>
      <svg
        className="usage__curve"
        viewBox={`0 0 ${BOX.width} ${BOX.height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${window.label}: ${running ? "this week" : "the latest week"}, ${weekText(current.start, current.end)}, reached ${Math.round(current.peak)}%; ${past.map((w) => `${weekText(w.start, w.end)} reached ${Math.round(w.peak)}%`).join("; ")}`}
      >
        {[25, 50, 75].map((pct) => (
          <line key={pct} className="usage__grid-line" x1={0} x2={BOX.width} y1={BOX.height - (pct / 100) * BOX.height} y2={BOX.height - (pct / 100) * BOX.height} />
        ))}
        {[1, 2, 3, 4, 5, 6].map((d) => (
          <line key={d} className="usage__grid-line" x1={(d / 7) * BOX.width} x2={(d / 7) * BOX.width} y1={0} y2={BOX.height} />
        ))}
        {past.map((week) => (
          <polyline key={week.start} className="usage__past" points={points(week)} />
        ))}
        <polyline className="usage__current" points={points(current)} />
      </svg>
      <ol className="usage__peaks" aria-label="How high each week went">
        {window.weeks.map((week) => (
          <li key={week.start} title={`${weekText(week.start, week.end)}: ${Math.round(week.peak)}% at the most`} className={week === current ? "usage__peak--current" : undefined}>
            <i style={{ height: `${Math.min(100, week.peak)}%` }} />
            <small>{Math.round(week.peak)}%</small>
          </li>
        ))}
      </ol>
    </figure>
  );
}
