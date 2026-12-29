// The logbook's lines of the privacy policy (sdk/server.ts's ModulePrivacy; the core's policy is server/privacy/policy.ts,
// and docs/privacy.md is them all): all of it open; an entry's note is the owner's own writing, held back from anything
// public and in no commit; what it was (its label, as a calendar titles an event), when, and who logged it are open, as
// the calendar's titles are; but a medical report's label and symptoms are held back as its note is, since they are what
// his body felt and no calendar shows them.

import type { ModulePrivacy } from "life-archive/sdk/server.ts";

export const LOGBOOK_PRIVACY: ModulePrivacy = {
  heldBack: [
    "the notes on the logbook's entries (the logbook module: `modules/logbook/logbook.sqlite`'s `entry.note`, the entries as they were before each edit, `entry_edit.before_json`, and the owner's words an agent passed asking for an entry or an edit, `entry.why` and `entry_edit.why`), an entry deleted on the Events page before erasing came (18 November 2026) among them, kept aside for its undo until `npm run archive -- logbook-kept-aside --apply` erases it: the owner's own words, kept in the logbook alone, never pushed to the calendar",
    "the logbook's medical reports whole (the logbook module: `modules/logbook/logbook.sqlite`'s entries of kind `medical_reporting`): their label (`entry.what`) and their episodes (`entry.episodes`: his symptoms, and when each was in his words) as well as their notes, and all of it as it was before each edit: on no page and in no calendar row, answered only by the logbook's own tools at the agents' door",
  ],
  guards: [
    "the logbook's writes and its calendar rows carry an entry's facts and whether it has a note, never the note; a note is read only by `logbook_read` (open to every key at the agents' door), by the entry's drawer on the Events pages when the owner asks (`Show the note`), by its note's editor there, and by the day reconcile (`modules/reconcile/`) through the module's service (`LogbookEntries`), whose questions to the archive's AI, which may be a cloud model, carry the notes of that day's logged meals; the page's reads and the reconcile's are kept in the trail of content reads; the record of the Events page's edits keeps an entry's facts, never its note; `logbook_remove` and a Delete on the Events page erase an entry for good, its words and the logbook's own record of its edits with it, their bytes overwritten, keeping only a trace that it was (`erased_entry`: its number, when it was, who logged it when, and when it was erased), and the calendar's forget blanks what the record of edits kept of it, overwritten too, leaving there only a mark that each edit was; `logbook_remove` answers the entry's number, day and time, never what it was, so the erase writes no word of it into the agent's transcript",
    "a medical report never has a calendar row, so the Events pages, `calendar_day`, the day reconcile and the public demo have nothing of it; `logbook_read` answers it to every key by its kind, its days and words searched for, and the door's call log keeps the days and that words were given, never the words; the note's route (`Show the note`) and the service for the other modules answer none",
  ],
  open: [
    "the logbook's entries but their notes, and but a medical report's label and episodes: what kind of entry each is (a plain one, a coffee, a meal or a medical report), what each was in a few words (a label, as a calendar titles an event), its day, time and end, who logged it and when, and who edited it when; the trace of an entry erased (`erased_entry`); on the Events pages and in calendar_day as any calendar title is",
  ],
};
