// Who was at a hangout or on a call, in Add event's form (EventForm.tsx): chips on the With line, and under it a box to
// add someone by typing their name (the seam's Finder: the matches a list to arrow through, a pick putting them on and
// emptying the box, the focus staying in it). The With line is one Tab stop, the arrows along its buttons (the seam's
// Stops): each chip's × takes its person off, the focus going on to the chip beside it, or to the box once nobody is
// left. On a call each chip also says what the call was on with them (CallPersonChip), and its ▾ opens the choices
// under the line (CallOnChoices: one Tab stop too, on the one chosen), which a choice or Escape closes, the focus going
// back to the ▾.

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Finder, Stop, Stops, useRefocus } from "life-archive/sdk/page.ts";
import { MANUAL_CALL_APPS, type AccountSummary, type GroupPerson } from "./archive.ts";
import { archiveApi } from "./archiveApi.ts";
import { callPlatformName, carriesCalls } from "./calls.ts";
import { callOnOf, usualCallOn, type CallOn, type CallPick } from "./eventDrafts.ts";
import { joinCandidates, useNames } from "./names.ts";
import { Name } from "./PersonParts.tsx";
import { useArchive } from "./useArchive.ts";

/** The class of a chip's ×, by which the focus finds the chip beside one taken off (no look of its own). */
const OFF = "catch-up-form__off";

/**
 * Who was there: chips beside "With", each with × to take them off, and a box below to add someone by typing their
 * name (archived people too, after the rest). `chip` draws each chip instead (a call's say what it was on with them),
 * handed what takes its person off; `under` sits under the With line (a call chip's choices), `onAdd` puts someone on
 * in place of `setPeople`, and `children` sit beside the box (the hangout's "+ others").
 */
export function PeoplePicker({ people, setPeople, what, chip, under, onAdd, children }: {
  people: GroupPerson[];
  setPeople: (people: GroupPerson[]) => void;
  /** What they are at ("hangout", "call"), for the × button's label. */
  what: string;
  /** Draws `person`'s chip; its × calls `takeOff` with itself. */
  chip?: (person: GroupPerson, takeOff: (from: Element) => void) => ReactNode;
  under?: ReactNode;
  onAdd?: (person: GroupPerson) => void;
  children?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const names = useNames();
  const refocus = useRefocus();
  const picker = useRef<HTMLDivElement>(null);
  const withId = useId();
  // Everyone, to choose from: a big download, so only once a name is typed.
  const everyone = useArchive(() => archiveApi.people(), [], { enabled: query.trim() !== "" });
  const chosen = new Set(people.map((p) => p.id));
  const matches = joinCandidates(-1, (everyone.data?.people ?? []).filter((p) => !chosen.has(p.id) && !names.outside(p.id)), query);
  /**
   * Takes `person` off, from their ×: the focus goes to the × of the chip that takes its place, else the one before,
   * else (nobody left) to the box. Named here rather than left to the With line's own recovery, which would come after
   * the hook has handed the focus on.
   */
  const takeOff = (person: GroupPerson, from: Element) => {
    const index = people.findIndex((q) => q.id === person.id);
    refocus.after(() => {
      const offs = [...(picker.current?.querySelectorAll<HTMLElement>(`.${OFF}`) ?? [])];
      return offs[index] ?? offs[index - 1] ?? picker.current?.querySelector<HTMLElement>('[data-part="people-add-input"]');
    }, from);
    setPeople(people.filter((q) => q.id !== person.id));
  };
  return (
    <div className="catch-up-form__people" ref={picker}>
      <Stops className="catch-up-form__with" role="group" aria-labelledby={withId} arrows="row">
        <span id={withId}>With</span>
        {people.map((p) => chip ? chip(p, (from) => takeOff(p, from)) : (
          <span key={p.id} className="tag-chip tag-chip--alias">
            <Name text={names.label(p).primary} />
            <Stop stop={`off-${p.id}`} className={OFF} aria-label={`Take ${names.hidden ? "them" : names.label(p).primary} off this ${what}`} onClick={(e) => takeOff(p, e.currentTarget)}>×</Stop>
          </span>
        ))}
      </Stops>
      {under}
      <div className="catch-up-form__add">
        <Finder
          label={`Add someone who was ${what === "call" ? "on it" : "there"}`}
          placeholder="Add someone (type a name)"
          part="people-add"
          query={query}
          onQuery={setQuery}
          options={matches.map((match) => {
            const shown = names.hidden ? names.label(match).primary || "Name hidden" : [match.name, ...match.aliases].join(" / ");
            return {
              value: String(match.id),
              label: match.archived !== null ? `${shown}, archived` : shown,
              face: <>
                {names.hidden ? <Name text={names.label(match).primary} /> : shown}
                {match.archived !== null && <span className="muted">, archived</span>}
              </>,
            };
          })}
          notes={!everyone.data && query.trim() !== "" ? [everyone.error ?? "Loading everyone…"] : []}
          onPick={(id) => {
            const match = matches.find((m) => String(m.id) === id);
            if (!match) return;
            const person = { id: match.id, name: match.name, aliases: match.aliases };
            if (onAdd) onAdd(person);
            else setPeople([...people, person]);
            setQuery("");
          }}
        />
        {children}
      </div>
    </div>
  );
}

/**
 * Someone on a call, as a chip on the With line: their name, then what the call was on with them (its platform's
 * badge; "…" until chosen) with ▾, which opens what it may be on under the line (CallOnPanel, `panel` its id), and × to
 * take them off (`onRemove`, with the × pressed). Both are stops of the With line. With nothing chosen yet, it loads
 * their accounts and calls and puts the call on their usual one (`onUsual`, usualCallOn), so someone put on it is on
 * something at once. `toggleRef` is the ▾, where the focus comes back as its choices close.
 */
export function CallPersonChip({ pick, open, panel, onToggle, onUsual, onRemove, toggleRef }: {
  pick: CallPick;
  open: boolean;
  panel?: string;
  onToggle: () => void;
  onUsual: (on: CallOn) => void;
  onRemove: (from: Element) => void;
  toggleRef?: (element: HTMLElement | null) => void;
}) {
  const names = useNames();
  const unset = pick.on === null;
  const theirs = useArchive(() => Promise.all([archiveApi.person(pick.person.id), archiveApi.calls(pick.person.id)]), [pick.person.id], { enabled: unset });
  useEffect(() => {
    if (theirs.data && unset) onUsual(usualCallOn(theirs.data[0].accounts, theirs.data[1]));
  }, [theirs.data, unset]);
  const name = names.hidden ? "them" : names.label(pick.person).primary;
  const on = pick.on === null ? null : callPlatformName(pick.on.accountId === null ? pick.on.app : pick.on.platform);
  return (
    <span className={`tag-chip tag-chip--alias call-chip${open ? " call-chip--open" : ""}`}>
      <Name text={names.label(pick.person).primary} />
      <Stop
        stop={`on-${pick.person.id}`}
        ref={toggleRef}
        className="call-chip__on"
        aria-expanded={open}
        aria-controls={open ? panel : undefined}
        aria-label={`What the call was on with ${name}: ${on ?? "not chosen yet"}`}
        onClick={onToggle}
        onKeyDown={(e) => {
          // Escape on it while its choices are open closes them alone (the topmost thing), not the form.
          if (e.key !== "Escape" || !open) return;
          e.preventDefault();
          e.stopPropagation();
          onToggle();
        }}
      >
        <span className="platform-badge">{on ?? "…"}</span>
        <span aria-hidden="true">▾</span>
      </Stop>
      <Stop stop={`off-${pick.person.id}`} className={OFF} aria-label={`Take ${name} off this call`} onClick={(e) => onRemove(e.currentTarget)}>×</Stop>
    </span>
  );
}

/**
 * What a call may be on with someone whose chip is open, under the With line: their accounts that carry calls, or for
 * someone with none, the apps, loaded as it opens, with what it is on marked (someone just put on it on their usual
 * one already, so one tap on it confirms it). A choice closes it; so does Escape (`onClose`).
 */
export function CallOnPanel({ pick, id, onChoose, onClose }: { pick: CallPick; id?: string; onChoose: (on: CallOn) => void; onClose: () => void }) {
  const theirs = useArchive(() => archiveApi.person(pick.person.id), [pick.person.id]);
  const accounts = theirs.data?.accounts.filter((a) => carriesCalls(a.platform));
  return <CallOnChoices id={id} name={pick.person} accounts={accounts} on={pick.on} onChoose={onChoose} onClose={onClose} />;
}

/** The key of a choice among CallOnChoices' stops: an account's, or an app's for someone with none. */
const choiceKey = (on: CallOn): string => (on.accountId !== null ? `account-${on.accountId}` : `app-${on.app}`);

/**
 * The choices a call may be on with `name`: each of their `accounts` (those that carry calls) as its platform's chip
 * and its name ("FaceTime" for an iMessage one, which is how it calls), or with none, the apps; `on` marked (pressed).
 * One Tab stop, on the one marked, the arrows along them. Loading while `accounts` is undefined. Escape in it closes it
 * (`onClose`), the key going no further.
 */
function CallOnChoices({ id, name, accounts, on, onChoose, onClose }: {
  id?: string;
  name: GroupPerson;
  accounts: AccountSummary[] | undefined;
  on: CallOn | null;
  onChoose: (on: CallOn) => void;
  onClose: () => void;
}) {
  const names = useNames();
  const labelId = useId();
  return (
    <div
      className="call-on"
      id={id}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <span id={labelId}><Name text={names.label(name).primary} /> on</span>
      {accounts === undefined ? <span className="muted">Loading their accounts…</span> : (
        <Stops className="call-accounts" role="group" aria-labelledby={labelId} arrows="row" current={on === null ? undefined : choiceKey(on)}>
          {accounts.length > 0
            ? accounts.map((account) => {
              const shown = names.shown(account.displayName);
              return (
                <Stop
                  key={account.id}
                  stop={choiceKey({ accountId: account.id, platform: account.platform })}
                  aria-pressed={on?.accountId === account.id}
                  className="call-accounts__account"
                  title={shown || undefined}
                  onClick={() => onChoose(callOnOf(accounts, account.id))}
                >
                  <span className="platform-badge">{callPlatformName(account.platform)}</span>
                  <span className="call-accounts__name"><Name text={shown} /></span>
                </Stop>
              );
            })
            : MANUAL_CALL_APPS.map((app) => (
              <Stop
                key={app}
                stop={choiceKey({ accountId: null, app })}
                aria-pressed={on !== null && on.accountId === null && on.app === app}
                className="call-accounts__account"
                title="None of their accounts carries calls, so the call is on the app you say"
                onClick={() => onChoose({ accountId: null, app })}
              >
                <span className="platform-badge">{app === "other" ? "Other" : callPlatformName(app)}</span>
              </Stop>
            ))}
        </Stops>
      )}
    </div>
  );
}
