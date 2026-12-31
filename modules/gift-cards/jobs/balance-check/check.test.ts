// One check of one card on a page: typed once, ticked once, pressed once, never again after a
// refusal, and nothing typed where the page is not the one the recipe knows. The page is a stand-in that records what it
// was told; the numbers are made up.

import type { PageDriver, RobotBox } from "life-archive/sdk/server.ts";
import { expect, it } from "vitest";
import { type CheckTools, checkCard } from "./check.ts";
import { recipeFor } from "./recipes.ts";

const COLES = recipeFor("coles")!;
const TYPED = { number: "00001234591043217", pin: "5501" };
const ADDRESS = "https://www.giftcards.com.au/CheckBalance";
const FORM = "Enter your Card Number and PIN\nCard Number (17 digits)\nPIN (4 digits)\nCheck card balance";

interface Script {
  place?: string;
  boxes?: string[];
  buttons?: string[];
  /** What the page says before the button is pressed. */
  text?: string;
  robot?: (RobotBox | Error)[];
  answer?: string;
  pressFails?: string;
}

function standIn(script: Script) {
  const calls: string[] = [];
  const robot = [...(script.robot ?? ["unticked", "unticked", "ticked"])];
  let pressed = false;
  let closed = false;
  const page: PageDriver = {
    targetId: "made-up",
    place: () => script.place ?? ADDRESS,
    where: async () => ({ address: script.place ?? ADDRESS, domain: "" }),
    open: async (url) => void calls.push(`open ${url}`),
    shown: async () => ({ boxes: script.boxes ?? [COLES.numberLabel, COLES.pinLabel], buttons: script.buttons ?? [COLES.button] }),
    type: async (label, text) => void calls.push(`type ${label}=${text}`),
    press: async (name) => {
      calls.push(`press ${name}`);
      if (script.pressFails) throw new Error(script.pressFails);
      pressed = true;
    },
    text: async () => (pressed ? `${FORM}\n${script.answer ?? ""}` : (script.text ?? FORM)),
    robotBox: async () => {
      // The driver asks the browser, so its answer is a turn away, and a tab closed meanwhile has no frame to find a box in.
      await new Promise((done) => setImmediate(done));
      if (closed) return "none";
      const box = robot.length > 1 ? robot.shift()! : robot[0]!;
      if (box instanceof Error) throw box;
      return box;
    },
    front: async () => void calls.push("front"),
    close: async () => {
      closed = true;
      calls.push("close");
    },
  };
  return { page, calls };
}

function tools(page: PageDriver, over: Partial<CheckTools> = {}): CheckTools & { ticks: number; shown: string[]; logs: string[] } {
  let clock = Date.parse("2026-12-18T09:00:00Z");
  const made = {
    page,
    alone: async () => true,
    tick: async () => {
      made.ticks++;
      return "ticked";
    },
    sleep: async (ms: number) => void (clock += ms),
    now: () => clock,
    askPuzzle: null,
    show: (words: string) => void made.shown.push(words),
    log: (line: string) => void made.logs.push(line),
    ticks: 0,
    shown: [] as string[],
    logs: [] as string[],
    ...over,
  };
  return made;
}

it("types the number and PIN into their boxes once, ticks once, presses once and reads the balance and expiry", async () => {
  const { page, calls } = standIn({ answer: "Available balance: $42.50\nExpiry date: 20/01/2029" });
  const t = tools(page);
  expect(await checkCard(COLES, TYPED, t)).toMatchObject({ outcome: "ok", balanceCents: 4250, expires: "2029-01-20" });
  expect(calls).toEqual([`open ${ADDRESS}`, "type Card Number (17 digits)=00001234591043217", "type PIN (4 digits)=5501", "press Check card balance", "close"]);
  expect(t.ticks).toBe(1);
});

it("never presses again after a refusal, and says so without the number or PIN", async () => {
  const { page, calls } = standIn({ answer: "The card number or PIN is invalid." });
  const done = await checkCard(COLES, TYPED, tools(page));
  expect(done).toMatchObject({ outcome: "rejected" });
  expect(calls.filter((call) => call.startsWith("press"))).toHaveLength(1);
  expect(JSON.stringify(done)).not.toMatch(/\d{4}/);
});

it("types nothing where the page is not the recipe's exact origin and path", async () => {
  for (const place of ["https://www.giftcards.com.au/Elsewhere", "https://giftcards.com.au/CheckBalance", "https://www.giftcards.com.au.example/CheckBalance"]) {
    const { page, calls } = standIn({ place });
    expect(await checkCard(COLES, TYPED, tools(page)), place).toMatchObject({ outcome: "site-changed" });
    expect(calls.filter((call) => /^(type|press)/.test(call)), place).toEqual([]);
  }
});

it("waits for the robot box to load after the form before ruling it out", async () => {
  const { page, calls } = standIn({ robot: ["none", "none", "unticked", "unticked", "ticked"], answer: "Available balance: $42.50" });
  expect(await checkCard(COLES, TYPED, tools(page))).toMatchObject({ outcome: "ok" });
  expect(calls.filter((call) => call.startsWith("type"))).toHaveLength(2);
});

// A check on 27 December 2026 met the site's bot check, which holds a visit at the form's own address on a page with no
// box and no button. It was called a changed form, which sent its owner to a recipe that was right, and nothing said
// what the page had been.
it("logs what the page showed when it stops before typing, and calls only a form that did appear a changed one", async () => {
  const cases: [string, Script, string, string][] = [
    ["held at the bot check", { boxes: [], buttons: [], text: "", robot: ["none"] }, "error",
      "at https://www.giftcards.com.au/CheckBalance; text boxes: []; buttons: []; robot box: none"],
    ["boxes under other names", { boxes: ["Gift card number", "Access code"], buttons: ["Check balance"], robot: ["unticked"] }, "site-changed",
      'at https://www.giftcards.com.au/CheckBalance; text boxes: ["Gift card number","Access code"]; buttons: ["Check balance"]; robot box: unticked'],
    ["a box lost", { boxes: [COLES.numberLabel], robot: ["puzzle"] }, "site-changed",
      `at https://www.giftcards.com.au/CheckBalance; text boxes: ["${COLES.numberLabel}"]; buttons: ["Check card balance"]; robot box: puzzle`],
    ["the button alone, its boxes no longer text boxes", { boxes: [], robot: ["unticked"] }, "site-changed",
      'at https://www.giftcards.com.au/CheckBalance; text boxes: []; buttons: ["Check card balance"]; robot box: unticked'],
    ["no robot box", { robot: ["none"] }, "site-changed",
      `at https://www.giftcards.com.au/CheckBalance; text boxes: ["${COLES.numberLabel}","${COLES.pinLabel}"]; buttons: ["Check card balance"]; robot box: none`],
    ["sent elsewhere", { place: "https://www.giftcards.com.au/Maintenance", boxes: [], buttons: [], text: "We will be back soon", robot: ["none"] }, "site-changed",
      "at https://www.giftcards.com.au/Maintenance; text boxes: []; buttons: []; robot box: none"],
    ["a block, its robot box unreadable", { boxes: [], buttons: [], text: "Access denied", robot: [new Error("frame was detached")] }, "blocked",
      "at https://www.giftcards.com.au/CheckBalance; text boxes: []; buttons: []; robot box: unread"],
    ["a card number in a button's name", { boxes: ["Gift card number"], buttons: ["Use card 6280 0000 1234 5910 4321"], robot: ["none"] }, "site-changed",
      'at https://www.giftcards.com.au/CheckBalance; text boxes: ["Gift card number"]; buttons: ["Use card …"]; robot box: none'],
  ];
  for (const [what, script, outcome, line] of cases) {
    const { page, calls } = standIn(script);
    const t = tools(page);
    expect(await checkCard(COLES, TYPED, t), what).toMatchObject({ outcome });
    expect(t.logs.at(-1), what).toContain(line);
    expect(calls.filter((call) => /^(type|press)/.test(call)), what).toEqual([]);
  }
});

it("types nothing, and says so, when another program is connected to the browser", async () => {
  const { page, calls } = standIn({});
  expect(await checkCard(COLES, TYPED, tools(page, { alone: async () => false }))).toMatchObject({ outcome: "error" });
  expect(calls.filter((call) => call.startsWith("type"))).toEqual([]);
});

it("leaves a puzzle to the person who asked in the last 15 minutes, and else says it needs them, without pressing", async () => {
  const puzzle = async () => {
    throw new Error("a puzzle is up at https://www.giftcards.com.au/CheckBalance: it is the owner's to solve.");
  };
  const nobody = standIn({});
  expect(await checkCard(COLES, TYPED, tools(nobody.page, { tick: puzzle }))).toMatchObject({ outcome: "needs-you" });
  expect(nobody.calls).not.toContain("front");

  const solved = standIn({ robot: ["unticked", "puzzle", "puzzle", "ticked"], answer: "Balance: $10.00" });
  expect(await checkCard(COLES, TYPED, tools(solved.page, {
    tick: puzzle,
    askPuzzle: async (isSolved) => {
      while (!(await isSolved()));
      return true;
    },
  }))).toMatchObject({ outcome: "ok", balanceCents: 1000 });
  expect(solved.calls.filter((call) => call === "front" || call.startsWith("press"))).toEqual(["front", "press Check card balance"]);

  const unsolved = standIn({ robot: ["unticked", "puzzle"] });
  expect(await checkCard(COLES, TYPED, tools(unsolved.page, { tick: puzzle, askPuzzle: async (isSolved) => isSolved() }))).toMatchObject({ outcome: "needs-you" });
  expect(unsolved.calls.filter((call) => call.startsWith("press"))).toEqual([]);
});

it("shows the answer page's words with the number and PIN taken out, and keeps neither in an error's words", async () => {
  const shown = standIn({ answer: "Balance: $5.00\nCard 00001234591043217 PIN 5501" });
  const t = tools(shown.page);
  await checkCard(COLES, TYPED, t);
  expect(t.shown.join("\n")).not.toMatch(/\d{4}/);

  const broken = standIn({ pressFails: "locator.click: timed out typing 00001234591043217 with PIN 5501" });
  const done = await checkCard(COLES, TYPED, tools(broken.page));
  expect(done.outcome).toBe("error");
  expect(JSON.stringify(done)).not.toContain("0000123");
  expect(broken.calls.filter((call) => call.startsWith("press"))).toHaveLength(1);
});

it("calls a page of other words site-changed, and no answer in time a system error", async () => {
  expect(await checkCard(COLES, TYPED, tools(standIn({ answer: "Welcome back" }).page))).toMatchObject({ outcome: "site-changed" });
  expect(await checkCard(COLES, TYPED, tools(standIn({ answer: "" }).page))).toMatchObject({ outcome: "error" });
  expect(await checkCard(COLES, TYPED, tools(standIn({ answer: "Access denied. Request blocked." }).page))).toMatchObject({ outcome: "blocked" });
});
