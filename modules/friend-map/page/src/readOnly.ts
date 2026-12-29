// Whether the page can change anything. The app's page can, unless its backend
// takes no edits, as the life archive's demo's does not (demoMode.ts): then its
// person panel shows what an editor would edit (name, aliases,
// tags, location, note, reaching out, accounts) as plain text, with no button,
// box or switch to change it. The app's entry (src/main.tsx) wraps
// everything in the provider, from the backend's handshake;
// the pieces of the person panel (PersonParts.tsx, PersonFields.tsx,
// PeoplePanel.tsx) ask useReadOnly.

import { createContext, useContext } from "react";

export const ReadOnly = createContext(false);

export function useReadOnly(): boolean {
  return useContext(ReadOnly);
}
