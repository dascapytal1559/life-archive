// One check of one card on a site's page, from the opened page to what it ended as. In order: the page
// opened and its form found on the exact origin and path; every program but this one shown not to be connected to the
// browser; the number and the PIN typed once; the robot box ticked once; the button pressed once; the answer read; the
// page closed, which clears what was typed. It never tries again after a refusal, never answers a puzzle, and says
// nothing that holds a number or a PIN: what it reports is its own fixed words, and what it logs of the page itself is
// read only while nothing has been typed into it.

import type { PageDriver, RobotBox } from "life-archive/sdk/server.ts";
import { type Answer, freshLines, readAnswer, withoutDigits } from "./answer.ts";
import { addressOf, type Recipe } from "./recipes.ts";

export type Outcome =
  | { readonly outcome: "ok"; readonly balanceCents: number; readonly expires: string | null; readonly words: string }
  | { readonly outcome: "rejected" | "needs-you" | "blocked" | "site-changed" | "error"; readonly words: string };

export interface CheckTools {
  readonly page: PageDriver;
  /** True while no program but this one is connected to the browser's DevTools (the fence). */
  readonly alone: () => Promise<boolean>;
  /** The robot box ticked, once: its words, or it throws words (tick.ts). */
  readonly tick: () => Promise<string>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  /**
   * A puzzle asked of the person who asked for this check, on their phone or at the browser's window, until `solved`
   * or PUZZLE_WAIT_MS: whether they solved it. Null when no one asked for it a moment ago: a puzzle then ends the check.
   */
  readonly askPuzzle: ((solved: () => Promise<boolean>) => Promise<boolean>) | null;
  /** Where the redacted answer page's words are shown to whoever ran the check by hand. */
  readonly show?: (words: string) => void;
  readonly log: (line: string) => void;
}

/** How long the robot box may take to appear after the form does. */
export const ROBOT_WAIT_MS = 15_000;
export const FORM_WAIT_MS = 60_000;
export const ANSWER_WAIT_MS = 45_000;
export const PUZZLE_WAIT_MS = 10 * 60_000;
const LOOK_MS = 1_000;

const stopped = (outcome: Exclude<Outcome["outcome"], "ok">, words: string): Outcome => ({ outcome, words });

/** `look` asked every second until it answers something or `ms` have passed. */
async function until<T>(tools: Pick<CheckTools, "sleep" | "now">, ms: number, look: () => Promise<T | null>): Promise<T | null> {
  const end = tools.now() + ms;
  for (;;) {
    const found = await look();
    if (found !== null || tools.now() >= end) return found;
    await tools.sleep(LOOK_MS);
  }
}

type Shown = Awaited<ReturnType<PageDriver["shown"]>>;

/** What a page shows, for the log: where it is, its text boxes and buttons by name, and its robot box. */
export const pageLine = (place: string, shown: Shown, robot: RobotBox | "unread"): string =>
  `at ${place}; text boxes: ${JSON.stringify(shown.boxes)}; buttons: ${JSON.stringify(shown.buttons)}; robot box: ${robot}`;

const BLOCK_PAGE = /access denied|request blocked|unusual (?:traffic|activity)|temporarily blocked/i;

export async function checkCard(recipe: Recipe, typed: { readonly number: string; readonly pin: string }, tools: CheckTools): Promise<Outcome> {
  const { page, log } = tools;
  const address = addressOf(recipe);
  const onForm = () => page.place() === address;
  const secrets = [typed.number, typed.pin];
  let shown: Shown = { boxes: [], buttons: [] };
  /** Awaited where it is returned: unawaited, the tab closes under the robot box's reading, which then says "none". */
  const stoppedAtForm = async (outcome: Exclude<Outcome["outcome"], "ok">, words: string): Promise<Outcome> => {
    // A robot box that cannot be read must not turn a block, which rests the site at once, into an error, which rests
    // it only at the second in a row.
    const robot = await page.robotBox().catch(() => "unread" as const);
    log(withoutDigits(`nothing typed: ${pageLine(page.place(), shown, robot)}`, secrets));
    return stopped(outcome, words);
  };
  try {
    log(`opening ${address}`);
    await page.open(address, FORM_WAIT_MS);
    // Akamai's check of a new visit holds the page back for about 15 seconds before the form is there.
    const form = await until(tools, FORM_WAIT_MS, async () => {
      shown = await page.shown();
      return onForm() && shown.boxes.includes(recipe.numberLabel) && shown.boxes.includes(recipe.pinLabel) && shown.buttons.includes(recipe.button) ? shown : null;
    });
    if (!form) {
      const text = await page.text();
      if (BLOCK_PAGE.test(text)) return await stoppedAtForm("blocked", `${recipe.site} blocked the page.`);
      if (!onForm()) return await stoppedAtForm("site-changed", `${recipe.site} sent the page somewhere the recipe does not know.`);
      // Akamai's holding page is at the form's own address with no box or button, so an empty page is a slow or held
      // visit and says nothing of the recipe.
      if (shown.boxes.length === 0 && !shown.buttons.includes(recipe.button)) return await stoppedAtForm("error", `${recipe.site}'s form did not appear in time.`);
      return await stoppedAtForm("site-changed", `${recipe.site}'s form is not the one the recipe knows.`);
    }
    // reCAPTCHA's frame loads after the form, so the box is waited for before a form without one is ruled out: that
    // form is not the one the recipe knows, and nothing is typed into it.
    const box = await until(tools, ROBOT_WAIT_MS, async () => ((await page.robotBox()) === "none" ? null : "here"));
    if (box === null) return await stoppedAtForm("site-changed", `${recipe.site} shows no robot box, which the recipe expects.`);
    const unsafe = async () => ((await tools.alone()) && onForm() ? null : stopped("error", "Another program was connected to the browser, or the page moved, so nothing more was typed."));
    let stop = await unsafe();
    if (stop) return stop;
    await page.type(recipe.numberLabel, typed.number);
    stop = await unsafe();
    if (stop) return stop;
    await page.type(recipe.pinLabel, typed.pin);

    const robot = await page.robotBox();
    if (robot === "none") return stopped("site-changed", `${recipe.site}'s robot box went away while the form was filled.`);
    if (robot === "unticked") {
      stop = await unsafe();
      if (stop) return stop;
      const ticked = await tools.tick().then(() => null, (error: Error) => error);
      if (ticked) {
        if (!/puzzle/i.test(ticked.message)) return stopped("site-changed", "The robot box could not be ticked.");
        const solved = await puzzle(tools, page);
        if (!solved) return stopped("needs-you", "The robot box asked for a puzzle, which only a person can solve.");
      }
    } else if (robot === "puzzle") {
      if (!(await puzzle(tools, page))) return stopped("needs-you", "The robot box asked for a puzzle, which only a person can solve.");
    }
    stop = await unsafe();
    if (stop) return stop;

    const before = await page.text();
    await page.press(recipe.button);
    log("pressed the button once");
    let words = "";
    const read = await until<Answer>(tools, ANSWER_WAIT_MS, async () => {
      words = freshLines(before, await page.text());
      const found = readAnswer(words);
      return found.kind === "unread" ? null : found;
    });
    const answer: Answer = read ?? { kind: "unread" };
    if (tools.show) tools.show(withoutDigits(words, secrets));
    switch (answer.kind) {
      case "balance":
        return { outcome: "ok", balanceCents: answer.cents, expires: answer.expires, words: `The balance was read from ${recipe.site}.` };
      case "refused":
        return stopped("rejected", `${recipe.site} did not accept the number or PIN.`);
      case "blocked":
        return stopped("blocked", `${recipe.site} blocked the check.`);
      default:
        return stopped(words === "" ? "error" : "site-changed", words === "" ? `${recipe.site} gave no answer in time.` : `${recipe.site}'s answer is not in a shape the recipe reads.`);
    }
  } catch (error) {
    return stopped("error", withoutDigits(`The check stopped: ${(error as Error).message}`, secrets).slice(0, 180));
  } finally {
    // The tab is closed whatever happened, which clears what was typed into it.
    await page.close().catch(() => {});
  }
}

/** The puzzle asked of whoever asked for the check, with the browser's window in front too; false when no one did, or no one solved it. */
async function puzzle(tools: CheckTools, page: PageDriver): Promise<boolean> {
  if (!tools.askPuzzle) return false;
  tools.log("a puzzle is up, and a person asked for this check a moment ago: it is sent to their phone, and the browser is in front");
  await page.front().catch(() => {});
  return tools.askPuzzle(async () => (await page.robotBox()) === "ticked");
}
