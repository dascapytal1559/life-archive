// The reward register's check (rewards.ts): on made-up files, on a made-up checkout, whose first-party module keeps
// its own list, and on this repository, whose lists are empty.

import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FIRST_PARTY_FILE, firstPartyText } from "../../server/modules/installed.ts";
import { countsRewards, moduleRewardProblems, overshoots, repositoryRewardProblems, REWARDS_FILE, rewardProblems, rewardUsesIn } from "./rewards.ts";

const check = (files: Record<string, string>, list: unknown = []) => rewardProblems(new Map(Object.entries(files)), list);

// A made-up reward: a habit's tick that bounces in, in its sheet and its script.
const SHEET = `.meadow-tick[data-done] {\n  animation: tick-in var(--c-dur-reward) var(--c-ease-reward);\n}\n@keyframes tick-in { from { scale: var(--c-reward-from); } }`;
const SCRIPT = `export const done = () => feel("reward", event);`;
const NAMED = {
  file: "modules/meadow/viewer/tick.css",
  action: "ticking off today's habit",
  approved: "2026-12-01",
  words: "the tick is a reward",
  uses: ["--c-dur-reward", "--c-ease-reward", "--c-reward-from"],
};

describe("a use of the reward register", () => {
  it("is a reward token named in a sheet or a script, and the feel kind as a literal", () => {
    expect(rewardUsesIn("modules/meadow/viewer/tick.css", SHEET)).toEqual([
      { line: 2, text: "--c-dur-reward" },
      { line: 2, text: "--c-ease-reward" },
      { line: 4, text: "--c-reward-from" },
    ]);
    expect(rewardUsesIn("viewer/Tick.tsx", SCRIPT)).toEqual([{ line: 1, text: '"reward"' }]);
    expect(rewardUsesIn("viewer/Tick.tsx", `const kind: Feel = done ? 'reward' : \`choose\`;\nel.style.setProperty("--c-ease-reward", "");`)).toEqual([
      { line: 1, text: "'reward'" },
      { line: 2, text: "--c-ease-reward" },
    ]);
    // A skin's own token made from a reward one spreads it, so it is a use too.
    expect(rewardUsesIn("viewer/skin/console.tokens.css", `:root { --c-pop-ease: var(--c-ease-reward); }`)).toEqual([{ line: 1, text: "--c-ease-reward" }]);
  });

  it("is not a skin setting a reward token's value, a comment, a word in a sentence, or a token that only holds the letters", () => {
    expect(rewardUsesIn("viewer/skin/console.tokens.css", `:root {\n  /* --c-ease-reward is a spring */\n  --c-ease-reward: linear(0, 1);\n  --c-dur-reward: 0.5s; --c-reward-from: 0.6;\n}`)).toEqual([]);
    expect(rewardUsesIn("viewer/Tick.tsx", `// feel("reward") one day\nconst caption = "Rewarding calm"; const r = "rewards"; const s = "--c-rewarded";`)).toEqual([]);
    expect(rewardUsesIn("viewer/tick.css", `/* var(--c-ease-reward) */ .x { transition: scale var(--c-dur-release) var(--c-ease-release); }`)).toEqual([]);
  });

  it("is code: a comment that names the register after code, in a script or a sheet, is none", () => {
    // A trailing `//` comment, after code and after a string that holds slashes of its own.
    expect(rewardUsesIn("viewer/Tick.tsx", `done(); // feel("reward") one day\nconst url = "https://x"; // var(--c-ease-reward)`)).toEqual([]);
    expect(rewardUsesIn("modules/meadow/page/index.html", `<script>\n  done(); // cubic-bezier(0.34, 1.56, 0.64, 1) one day\n</script>`)).toEqual([]);
    // Block comments anywhere on a line, JSX's among them, and a page's.
    expect(rewardUsesIn("viewer/Tick.tsx", `done(/* feel("reward") */);\n<p>{/* var(--c-ease-reward) */}</p>\n/*\n  --c-dur-reward\n*/`)).toEqual([]);
    expect(rewardUsesIn("modules/meadow/page/index.html", `<p>calm</p><!-- feel("reward") -->`)).toEqual([]);
    // A sheet's comments after a declaration, and across lines.
    expect(rewardUsesIn("viewer/tick.css", `.x { scale: 1; /* var(--c-reward-from) */ }\n/*\n  cubic-bezier(0.34, 1.56, 0.64, 1)\n*/`)).toEqual([]);
    // A sheet's comment marks in a string open none, so the code after them is read.
    expect(rewardUsesIn("viewer/tick.css", `.x::before { content: "/*"; }\n.y { scale: var(--c-reward-from); } /* */`)).toEqual([{ line: 2, text: "--c-reward-from" }]);
    // Slashes in JSX's text are words, after a tag and after an expression in it; a `//` after code in a component is still a comment.
    expect(rewardUsesIn("viewer/Tick.tsx", `<p>a // b {feel("reward")}</p>`)).toEqual([{ line: 1, text: '"reward"' }]);
    expect(rewardUsesIn("viewer/Tick.tsx", `<p>\n  {n} a // b {feel("reward")}\n</p>`)).toEqual([{ line: 2, text: '"reward"' }]);
    expect(rewardUsesIn("viewer/Tick.tsx", `const f = () => done(); // feel("reward") one day\nif (a > b) { go(); } // feel("reward")`)).toEqual([]);
    // JSX's text holding a bracket or a semicolon before its slashes is not taken for code: the use after them stands.
    expect(rewardUsesIn("viewer/Tick.tsx", `<p>Note (see // above) {feel("reward")}</p>`)).toEqual([{ line: 1, text: '"reward"' }]);
    expect(rewardUsesIn("viewer/Tick.tsx", `<p>first; then // more {feel("reward")}</p>`)).toEqual([{ line: 1, text: '"reward"' }]);
    // A page's text is read so too, outside its scripts.
    expect(rewardUsesIn("modules/meadow/page/index.html", `<p>1 // 2</p><i style="transition-timing-function: cubic-bezier(0.34, 1.56, 0.64, 1)"></i>`)).toEqual([{ line: 1, text: "cubic-bezier(…), an overshoot" }]);
    // Slashes in a string, a template or a link in a page's text open no comment: what follows them is still code.
    expect(rewardUsesIn("viewer/Tick.tsx", `const a = "a // b"; feel("reward");\nconst b = \`a // b\`; feel("reward");\n<a>https://x</a> feel("reward");`)).toEqual([
      { line: 1, text: '"reward"' },
      { line: 2, text: '"reward"' },
      { line: 3, text: '"reward"' },
    ]);
    expect(rewardUsesIn("viewer/Tick.tsx", `const s = " // feel('reward')";`)).toEqual([{ line: 1, text: "'reward'" }]);
  });

  it("is read in every kind of code file but a test and the register's own definition", () => {
    for (const path of ["viewer/Tick.tsx", "viewer/tick.css", "modules/meadow/viewer/tick.ts", "modules/garden/page/index.html", "viewer/skin/console.tokens.css"]) expect(countsRewards(path), path).toBe(true);
    for (const path of ["viewer/Tick.test.tsx", "viewer/ui/feel.ts", "docs/skins.md", "feel-rewards.json"]) expect(countsRewards(path), path).toBe(false);
  });
});

describe("an overshoot", () => {
  it("is a curve that goes past its place, in a sheet or a script, whatever token holds it", () => {
    expect(overshoots("cubic-bezier", "0.34, 1.56, 0.64, 1")).toBe(true);
    expect(overshoots("cubic-bezier", ".6,-0.28,.74,.05")).toBe(true);
    expect(overshoots("linear", "0, 1.2 40%, 1")).toBe(true);
    expect(overshoots("cubic-bezier", "0.2, 0.8, 0.2, 1")).toBe(false);
    expect(overshoots("cubic-bezier", "0.22, 1, 0.36, 1")).toBe(false);
    expect(overshoots("linear", "0, 0.5 30%, 1")).toBe(false);
    expect(rewardUsesIn("viewer/skin/console.tokens.css", `:root { --c-ease-pop: cubic-bezier(0.34, 1.56, 0.64, 1); }`)).toEqual([{ line: 1, text: "cubic-bezier(…), an overshoot" }]);
    expect(rewardUsesIn("viewer/Tick.tsx", `el.animate(frames, { easing: "linear(0, 1.2, 1)" });`)).toEqual([{ line: 1, text: "linear(…), an overshoot" }]);
  });

  it("is the reward tokens' own value in a skin, and nothing else there", () => {
    expect(rewardUsesIn("viewer/skin/console.tokens.css", `:root {\n  --c-ease-reward: linear(0, 1.2 20%, 1);\n  --c-ease-settle: cubic-bezier(0.2, 0.8, 0.2, 1);\n}`)).toEqual([]);
    expect(rewardUsesIn("viewer/tick.css", `.x { --c-ease-reward: linear(0, 1.2 20%, 1); }`)).toEqual([{ line: 1, text: "--c-ease-reward" }, { line: 1, text: "linear(…), an overshoot" }]);
  });

  it("anywhere off the list fails with the rule", () => {
    const [problem] = check({ "viewer/tick.css": `.tick { transition: scale 0.3s cubic-bezier(0.34, 1.56, 0.64, 1); }` });
    expect(problem).toContain("viewer/tick.css uses the reward register at line 1 (cubic-bezier(…), an overshoot)");
    expect(problem).toContain("an overshoot, a squash and stretch: anything exaggerated");
  });
});

describe("the approved list", () => {
  it("lets no control use the register while it is empty, and says the rule and how a reward is added", () => {
    const [problem, ...rest] = check({ "modules/meadow/viewer/tick.css": SHEET });
    expect(rest).toEqual([]);
    expect(problem).toContain("modules/meadow/viewer/tick.css uses the reward register at line 2 (--c-dur-reward), line 2 (--c-ease-reward), line 4 (--c-reward-from)");
    expect(problem).toContain("feel-rewards.json names no reward there");
    expect(problem).toContain("bouncy on rewarding actions, which by definition should be used sparingly");
    expect(problem).toContain("only when the owner names this action one, in his own words");
    expect(problem).toContain('add {"file", "action", "approved", "words", "uses"} for it to feel-rewards.json');
    expect(problem).toContain("A use added to an entry needs his word as a new entry does");
    // The uses to write are said, so an approved reward goes in as one copy.
    expect(problem).toContain('Its uses, as an entry writes them: ["--c-dur-reward","--c-ease-reward","--c-reward-from"].');
    expect(check({ "viewer/Tick.tsx": SCRIPT })[0]).toContain('viewer/Tick.tsx uses the reward register at line 1 ("reward")');
  });

  it("lets a file it names make the uses it lists, and no other file", () => {
    expect(check({ "modules/meadow/viewer/tick.css": SHEET }, [NAMED])).toEqual([]);
    const [problem, ...rest] = check({ "modules/meadow/viewer/tick.css": SHEET, "viewer/Tick.tsx": SCRIPT }, [NAMED]);
    expect(rest).toEqual([]);
    expect(problem).toContain("viewer/Tick.tsx uses the reward register");
  });

  it("refuses a second bounce in a file it approves for one, and names its line", () => {
    const [problem, ...rest] = check({ "modules/meadow/viewer/tick.css": `${SHEET}\n.meadow-row:hover { transition: scale 0.3s cubic-bezier(0.34, 1.56, 0.64, 1); }` }, [NAMED]);
    expect(rest).toEqual([]);
    expect(problem).toContain("modules/meadow/viewer/tick.css uses the reward register beyond what feel-rewards.json approves there: cubic-bezier(…), an overshoot once (line 5) where its entries approve it nowhere");
    expect(problem).toContain("A use added to an entry needs his word as a new entry does");
  });

  it("refuses a second use of a token it approves once", () => {
    const [problem, ...rest] = check({ "modules/meadow/viewer/tick.css": `${SHEET}\n.meadow-row:hover { transition: scale var(--c-dur-reward) var(--c-ease-release); }` }, [NAMED]);
    expect(rest).toEqual([]);
    expect(problem).toContain("beyond what feel-rewards.json approves there: --c-dur-reward twice (line 2, 5) where its entries approve it once");
    // The same use listed twice is two: listed so, both pass.
    expect(check({ "modules/meadow/viewer/tick.css": `${SHEET}\n.meadow-row:hover { transition: scale var(--c-dur-reward) var(--c-ease-release); }` }, [{ ...NAMED, uses: [...NAMED.uses, "--c-dur-reward"] }])).toEqual([]);
  });

  it("asks for an entry to be trimmed when its file makes a use fewer times than it lists", () => {
    const trimmed = SHEET.replace(" var(--c-dur-reward)", " 0.4s");
    expect(check({ "modules/meadow/viewer/tick.css": trimmed }, [NAMED])).toEqual([
      `modules/meadow/viewer/tick.css makes --c-dur-reward nowhere now, and feel-rewards.json lists it once there: take one out of the "uses" of its entry for "ticking off today's habit".`,
    ]);
    expect(check({ "modules/meadow/viewer/tick.css": SHEET }, [{ ...NAMED, uses: [...NAMED.uses, "--c-reward-from", "--c-reward-from"] }])).toEqual([
      `modules/meadow/viewer/tick.css makes --c-reward-from once now, and feel-rewards.json lists it 3 times there: take 2 out of the "uses" of its entry for "ticking off today's habit".`,
    ]);
  });

  it("counts the uses of every entry for a file together", () => {
    const sheet = `${SHEET}\n.meadow-streak[data-new] { animation: glow var(--c-dur-reward); }`;
    const streak = { ...NAMED, action: "a streak's new best", uses: ["--c-dur-reward"] };
    expect(check({ "modules/meadow/viewer/tick.css": sheet }, [NAMED, streak])).toEqual([]);
    expect(check({ "modules/meadow/viewer/tick.css": SHEET }, [NAMED, streak])[0]).toContain(`take one out of the "uses" of its entry for "ticking off today's habit" or "a streak's new best"`);
  });

  it("drops a reward whose file no longer uses the register", () => {
    expect(check({ "modules/meadow/viewer/tick.css": ".meadow-tick { scale: 1; }" }, [NAMED])).toEqual([
      "feel-rewards.json names a reward in modules/meadow/viewer/tick.css (ticking off today's habit), which uses the reward register nowhere now: remove its entry.",
    ]);
  });

  it("holds each entry to its file, action, day, the owner's words and its uses", () => {
    expect(check({}, {})[0]).toContain("feel-rewards.json is not a list");
    expect(check({}, [{ file: "viewer/tick.css", action: "a tick" }])[0]).toContain("entry 1, lacks approved, words, uses");
    const { uses: _uses, ...unused } = NAMED;
    for (const entry of [unused, { ...NAMED, uses: [] }, { ...NAMED, uses: "--c-dur-reward" }, { ...NAMED, uses: [" "] }]) {
      expect(check({ "modules/meadow/viewer/tick.css": SHEET }, [entry]), JSON.stringify(entry)).toEqual([expect.stringContaining("feel-rewards.json, entry 1, lacks uses")]);
    }
    expect(check({}, [{ ...NAMED, words: " " }])[0]).toContain("entry 1, lacks words");
    expect(check({}, [{ ...NAMED, approved: "1 December" }])[0]).toContain('says it was approved on "1 December"');
    // February has no 31st, nor 2026 a 29th: a day the calendar does not have is no day.
    for (const approved of ["2026-02-31", "2026-02-29", "2026-13-01"]) expect(check({}, [{ ...NAMED, approved }])[0], approved).toContain(`says it was approved on "${approved}"`);
    expect(check({}, [{ ...NAMED, approved: "2028-02-29" }]).join("\n")).not.toContain("says it was approved on");
  });

  it("holds a file once per action", () => {
    const again = { ...NAMED, action: " Ticking off  today's habit", uses: ["--c-reward-from"] };
    expect(check({ "modules/meadow/viewer/tick.css": SHEET }, [{ ...NAMED, uses: NAMED.uses.slice(0, 2) }, again])).toEqual([
      "feel-rewards.json, entry 2, names the same file and action as entry 1 (modules/meadow/viewer/tick.css,  Ticking off  today's habit): a file once per action, with every use the action makes there in that one entry.",
    ]);
    // The same action in another file is another entry.
    expect(check({ "modules/meadow/viewer/tick.css": SHEET, "viewer/Tick.tsx": SCRIPT }, [NAMED, { ...NAMED, file: "viewer/Tick.tsx", uses: ['"reward"'] }])).toEqual([]);
  });
});

describe("a checkout's uses of the reward register", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "life-archive-rewards-"));
    execFileSync("git", ["init", "-q"], { cwd: root });
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("are judged by their owner's list: the core's by the root's, a first-party module's by the one in its own folder, at the root and in its folder alike", async () => {
    const list = (entries: readonly unknown[]) => `${JSON.stringify(entries)}\n`;
    const pond = join(root, "modules/pond");
    const inFolder = () => moduleRewardProblems("pond", pond, ["viewer/tick.css"]);
    await mkdir(join(root, "viewer"));
    await mkdir(join(pond, "viewer"), { recursive: true });
    // The pond is first-party, and here; the shed is first-party, and not: nothing of it is judged.
    await writeFile(join(root, FIRST_PARTY_FILE), firstPartyText(["pond", "shed"]));
    await writeFile(join(root, "viewer/Tick.tsx"), SCRIPT);
    await writeFile(join(pond, "viewer/tick.css"), SHEET);
    await writeFile(join(root, REWARDS_FILE), list([{ ...NAMED, file: "viewer/Tick.tsx", uses: ['"reward"'] }]));
    // The module's entry names its file from the module's own folder.
    await writeFile(join(pond, REWARDS_FILE), list([{ ...NAMED, file: "viewer/tick.css" }]));
    expect(repositoryRewardProblems(root)).toEqual([]);
    expect(inFolder()).toEqual([]);

    // A use its own list does not approve is said at the root by the file's path in the checkout and by the module's list, and in its folder by its own paths.
    await writeFile(join(pond, REWARDS_FILE), list([{ ...NAMED, file: "viewer/tick.css", uses: NAMED.uses.slice(0, 2) }]));
    expect(repositoryRewardProblems(root)).toEqual([expect.stringMatching(new RegExp(`^modules/pond/viewer/tick\\.css uses the reward register beyond what modules/pond/${REWARDS_FILE} approves there: --c-reward-from once .* for it to modules/pond/${REWARDS_FILE}, `))]);
    expect(inFolder()).toEqual([expect.stringMatching(new RegExp(`^viewer/tick\\.css uses the reward register beyond what ${REWARDS_FILE} approves there: --c-reward-from once .* for it to ${REWARDS_FILE}, `))]);

    // The root's list holds the core's alone: a reward it names in a module's file is in no file of the core's, and approves nothing of the module's, which has no list of its own.
    await writeFile(join(root, REWARDS_FILE), list([{ ...NAMED, file: "viewer/Tick.tsx", uses: ['"reward"'] }, { ...NAMED, file: "modules/pond/viewer/tick.css" }]));
    await rm(join(pond, REWARDS_FILE));
    expect(repositoryRewardProblems(root)).toEqual([
      `${REWARDS_FILE} names a reward in modules/pond/viewer/tick.css (ticking off today's habit), which uses the reward register nowhere now: remove its entry.`,
      expect.stringMatching(new RegExp(`^modules/pond/viewer/tick\\.css uses the reward register at line 2 .*, and modules/pond/${REWARDS_FILE} names no reward there\\. `)),
    ]);
    expect(inFolder()).toEqual([expect.stringMatching(new RegExp(`^viewer/tick\\.css uses the reward register at line 2 .*, and ${REWARDS_FILE} names no reward there\\. `))]);
  });
});

describe("this repository", () => {
  it("uses the reward register only where its owner's feel-rewards.json names a reward (nowhere yet)", () => {
    expect(repositoryRewardProblems()).toEqual([]);
  });
});
