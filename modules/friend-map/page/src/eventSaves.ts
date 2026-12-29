// What Add event's form and the person's list of hangouts save: a hangout or a call you log added, changed, made the
// other kind or deleted, each as one change whose chip offers Undo (changeChip.ts), every view loading again after.
// Each says whether it took.

import type { CatchUp, CatchUpInput, ManualCallInput } from "./archive.ts";
import { addCall, addCatchUp, callToCatchUp, catchUpToCall, changeCall, changeCatchUp, deleteCall, deleteCatchUp } from "./changeChip.ts";
import { change } from "./PersonParts.tsx";

/** Adds a hangout, or changes hangout `id` to `input`: the chip offers Undo, and every view loads again. Whether it saved. */
export async function saveCatchUp(input: CatchUpInput, id?: number): Promise<boolean> {
  return (await change(() => (id === undefined ? addCatchUp(input) : changeCatchUp(id, input)))) !== undefined;
}

/** Deletes a hangout, as saveCatchUp saves one. Whether it is gone. */
export async function removeCatchUp(catchUp: CatchUp): Promise<boolean> {
  return (await change(() => deleteCatchUp(catchUp))) !== undefined;
}

/** Logs a call, or changes logged call `id` to `input`, as saveCatchUp saves a hangout. Whether it saved. */
export async function saveCall(input: ManualCallInput, id?: number): Promise<boolean> {
  return (await change(() => (id === undefined ? addCall(input) : changeCall(id, input)))) !== undefined;
}

/** Makes logged call `id` (its whole group) a hangout as `input` says, as one change, as saveCatchUp saves one. Whether it saved. */
export async function convertToCatchUp(id: number, input: CatchUpInput): Promise<boolean> {
  return (await change(() => callToCatchUp(id, input))) !== undefined;
}

/** Makes hangout `id` a logged call as `input` says, as one change, as saveCall saves one. Whether it saved. */
export async function convertToCall(id: number, input: ManualCallInput): Promise<boolean> {
  return (await change(() => catchUpToCall(id, input))) !== undefined;
}

/** Deletes logged call `call` (its whole group), as saveCatchUp saves a hangout. Whether it is gone. */
export async function removeCall(call: Parameters<typeof deleteCall>[0]): Promise<boolean> {
  return (await change(() => deleteCall(call))) !== undefined;
}
