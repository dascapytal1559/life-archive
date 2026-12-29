// Health's lines of the privacy policy (sdk/server.ts's ModulePrivacy; the core's policy is server/privacy/policy.ts,
// and docs/privacy.md is them all): all of it open; health results and records are his medical records, held back from
// anything public and in no commit, by the captain's word (docs/features.md's "Health"), and so is every copy that
// holds them; what the import says of its files, and the authority on range, are not. The nights in bed are the sleep module's (its own privacy.ts).

import type { ModulePrivacy } from "life-archive/sdk/server.ts";

export const HEALTH_PRIVACY: ModulePrivacy = {
  heldBack: [
    "the health results and records (the health module): the lab reports and the portals' pages in their exports (`platform-exports/everlab/` and `platform-exports/my-health-record/` in the archive's folder), the documents an agent filed for the owner (`platform-exports/health-documents/`: a clinic's sheets, letters, photos of dosing sheets), what the import read from them (`modules/health/imported.json`: every result of every report it reads), what was transcribed by hand (`modules/health/by-hand.json`: results, the physical assessment, runs, treatments, immunisations, medicines and Medicare's claims), what the owner measured himself and an agent logged (`modules/health/measured.json`: each test's value, day and time), what an agent transcribed from the documents it filed and the treatments it recorded (`modules/health/filed.json`: each result's value, its notes and readings marked uncertain, each document's notes), and the Medical record page's one answer (`/life-archive/api/m/health`), every result judged",
  ],
  guards: [
    "the Medical record page's answer: its route refuses another site's page and any write, and the door's Host guard and the tailnet's ACL decide who may ask; `npm run module -- health import` says what each file gave and which it could not read, never a result",
  ],
  open: [
    "which health exports the import read, left to the hand or could not read, and when (`modules/health/imported.json`'s list of files and `importedAt`); and the one authority on range (`npm run module -- health ranges`: each test's source and bands, with the labs' printed intervals chosen in `modules/health/lab-intervals.json`), which is no one's result, though the labs it names and their reports' dates are the owner's own and stay in the archive's folder",
  ],
};
