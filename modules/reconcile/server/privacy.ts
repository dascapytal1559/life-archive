// The day reconcile's lines of the privacy policy (sdk/server.ts's ModulePrivacy; the core's policy is
// server/privacy/policy.ts, and docs/privacy.md is them all).
//
// What it keeps is the index of his days: which photos of his library each event holds (by id, with when each was
// taken), what each event was filed or timed from, in words, its runs' counts, the conflicts it waits on with his
// answers, and his holding list (what he told an agent of his day, his own words). The events are ordinary events of his
// (his word of 1 December 2026), open; what it reads to find them is read through the modules that keep it, each read
// kept in the trail as the reconcile's: his journals (open, his own writing), his logged meals' notes, and the small
// pictures of his camera roll (sensitive, his word of 7 December 2026, which this Mac's own models read freely; never
// his Hidden album's, which the photos module's service never hands it). The pictures are looked at by this machine's
// own models alone, never by the archive's AI (his word of 6 December 2026); what they work out of a photo (a meal's
// dish, a photo's kind) is not sensitive, and is kept here as the rest.

import type { ModulePrivacy } from "life-archive/sdk/server.ts";

export const RECONCILE_PRIVACY: ModulePrivacy = {
  heldBack: [
    "his own words the day reconcile keeps (`modules/reconcile/reconcile.sqlite`): what he said of a meal or a plan, as a conflict keeps it to ask him (his journal's sentences, a logged meal's words), and his words with an answer; his holding list, what he told an agent of his day in his words exactly, until he takes it off or erases the event made of it; and the sources of an event in words where they quote him (\"his journal: miso salmon\"); answered to his own pages and to agents (`reconcile_day`, `reconcile_held`), held back from anything public",
  ],
  open: [
    "the events the day reconcile files or joins photos to, and their sources (`modules/reconcile/reconcile.sqlite`), ordinary events of his calendar by his word of 1 December 2026: which photos of his library each meal, workout, plan, hangout or call holds (each photo's id in Photos and when it was taken, how it joined), what timed an event (its first photo), what the data says of a plan (his location history, his photos, his sleep), the meals it made from his journal or his photos alone; each run's counts, what it read (which journals, whether it saw his photos) and why it did not finish; the photos he took out of an event's kind; answered to his pages (the Events page's Reconcile, an event's drawer) and to agents (`reconcile_day`)",
  ],
  guards: [
    "the day reconcile reads only through the owning modules' services, each read kept in the trail of content reads as the reconcile's: his journals (`JournalDays`), his logged entries' notes (`LogbookEntries`), the small pictures of his own photographs of the day (`PhotoPictures`: never one of his Hidden album, and not a screenshot or what a chat or social app saved, which it neither looks at nor attaches); it looks at the pictures on the archive's own machine alone, by the captain's word of 6 December 2026: SigLIP2 sorts them and Gemma 4 12B through llama.cpp's server on the loopback names a meal's dish and scores it against the meals he described (`modules/reconcile/server/look.ts`, `models.ts`), each picture handed over in memory (a process's stdin, the loopback), so none is written to a file; no picture goes to the archive's AI (`AiService`) or any other model off the machine, and where the local models are missing no photo is looked at, never one sent elsewhere instead; of what the models say of a picture it keeps only the dish of a meal it makes of photos alone, asked (\"Lunch: noodle soup?\"), and the server's log carries a run's counts alone",
    "its questions to the archive's AI (`AiService`, which may be a cloud model) hold his journals' words, his logged meals' labels and notes, and his plans; and, when his holding list holds anything of the day, what he told of it (his own words, open to any model as his journal is) with the day's events, each by its title, its kind, its time and the names of the people in it (personal, which any model may read too), so it can say which event each detail is about (`modules/reconcile/server/heldQuestion.ts`); never a picture, never a message of his, and never where he was",
    "for a plan whose place no name the plans module knows finds, it asks the archive's AI which words of the plan's title, location or his words on it name the one venue it was at (never a suburb or other area); the question holds the plan's title, day and location and his words on it, never a coordinate or time of where he was, a picture or a word of his messages; the plans module looks those words up on a map near where he was and keeps what it finds for that plan alone (its own privacy lines say what leaves the machine)",
    "it finds which plans were the same outing as a hangout he logged on this machine alone, by plain rules over times, places and the names of the hangout's people (the calendar's, through its `peopleNamed`; `modules/reconcile/server/outings.ts`): no model is asked, and no name leaves the machine; the plans module keeps each fold, with the hangout in a few words and why (its own privacy lines)",
    "it writes only through the owning modules' writes (the logbook's, the plans module's), each kept in that module's record of edits as the reconcile's for a reason in words and undone there, never over an edit of his made since its own last write, nor over another agent's but for a time read from his photos",
    "its commands are taken from this Mac's own command line alone (`modules/reconcile/server/http.ts`'s fromThisMac); its page's answers to the archive's own pages alone; a conflict is settled by his answer on his page, or by an agent holding a key granted `write:reconcile`, which his holding list is kept, changed and taken from through as well; the log of an agent's calls keeps an item's number and day, never his words",
    "a demo or a test shows only the made-up day (`modules/reconcile/fixtures/madeUpDay.ts`, over the photos module's painted stand-ins, with stand-ins for the AI)",
  ],
};
