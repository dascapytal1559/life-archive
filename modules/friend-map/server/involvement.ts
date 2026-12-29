// Involvement (InvolvedPerson in ../contract.ts): how involved each person at a hangout or on a call the captain logged
// was, from 0 to 100, 100 unless he says. Closeness and every count of time together with someone take their part of
// it (../catchUps.ts, involved): someone at 10 counts a tenth of what they would at 100. The hangout or call itself
// keeps its whole length, and every imported call is at 100. Kept on each one's row (catch_up_person.involvement,
// manual_call.involvement); this checks it as given, by the page, the CLI (--involvement <person>=10) and the agents'
// door.

import { InvalidInputError } from "life-archive/sdk/server.ts";
import { INVOLVEMENT_FULL } from "../catchUps.ts";

/** An involvement as given: a whole number from 0 to 100, or text such as "10" or "10%". */
export function normalizeInvolvement(value: unknown): number {
  const text = typeof value === "string" ? /^\s*(\d+)\s*%?\s*$/.exec(value)?.[1] : undefined;
  const number = text === undefined ? value : Number(text);
  if (!Number.isInteger(number) || (number as number) < 0 || (number as number) > INVOLVEMENT_FULL) {
    throw new InvalidInputError(`an involvement is a whole number from 0 to ${INVOLVEMENT_FULL} (${INVOLVEMENT_FULL} unless said)`);
  }
  return number as number;
}

/**
 * The involvements the CLI's --involvement gives, each "<who>=<involvement>" (12=10, #12=10, or several at once:
 * 12=10,7=50), by who as given, checked; each who once.
 */
export function involvementFlags(values: readonly string[]): Map<string, number> {
  const given = new Map<string, number>();
  for (const part of values.flatMap((value) => value.split(","))) {
    const match = /^\s*(.+?)\s*=\s*(.+?)\s*$/.exec(part);
    if (!match) throw new InvalidInputError(`--involvement is <person>=<0 to ${INVOLVEMENT_FULL}>, such as 12=10`);
    const who = match[1].replace(/^#/, "");
    if (given.has(who)) throw new InvalidInputError(`--involvement gives ${match[1]} twice`);
    given.set(who, normalizeInvolvement(match[2]));
  }
  return given;
}

/**
 * The involvements given for `people` (by person number) from `given` (by person number as text), refusing any given
 * for someone not among them.
 */
export function involvementOf(given: ReadonlyMap<string, number>, people: readonly number[]): Map<number, number> {
  const stray = [...given.keys()].find((who) => !people.some((id) => String(id) === who));
  if (stray !== undefined) throw new InvalidInputError(`--involvement names ${stray}, who is not among the people given`);
  return new Map(people.flatMap((id) => (given.has(String(id)) ? [[id, given.get(String(id))!]] : [])));
}
