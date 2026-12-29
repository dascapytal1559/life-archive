// The seam's three rules and its ratchet of hand-written widget roles (seam.ts): on made-up files, on a made-up
// checkout, whose first-party module keeps its own list, and on this repository.

import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FIRST_PARTY_FILE, firstPartyText } from "../../server/modules/installed.ts";
import { countsRoles, importsOf, moduleSeamProblems, repositoryRoleProblems, repositorySeamProblems, ROLES_FILE, seamProblems, selectorsOf, widgetRoleCounts, widgetRoleProblems, widgetRolesIn, withoutComments } from "./seam.ts";

// The library's name, put together here so this file's own text imports nothing of it.
const LIBRARY = ["@ui", "sdk"].join("-");
const check = (files: Record<string, string>) => seamProblems(new Map(Object.entries(files)));

describe("what a file imports", () => {
  it("is each from, bare import and import()", () => {
    const code = `import { a } from "./a.ts";\nimport type { B } from '../b.ts';\nimport "./c.css";\nconst d = await import("./d.tsx");\nexport { e } from "pkg/e";`;
    expect(importsOf(code)).toEqual(["./a.ts", "../b.ts", "./c.css", "./d.tsx", "pkg/e"]);
  });
});

describe("a sheet's selectors", () => {
  it("are each rule's, an at-rule's words and a keyframe's steps left out", () => {
    const css = `/* .gone { } */
@layer ui-sdk;
[data-part="pick-list"],
[data-part="menu"] :is(a, button) { color: var(--c-text); }
@media (max-width: 899px) {
  .loose { margin: 0; }
}
@keyframes rise { from { opacity: 0 } 50% { opacity: 1 } }`;
    expect(selectorsOf(css)).toEqual([
      { line: 3, selector: '[data-part="pick-list"]' },
      { line: 3, selector: '[data-part="menu"] :is(a, button)' },
      { line: 6, selector: ".loose" },
    ]);
  });
});

describe("the seam", () => {
  it("alone imports the library", () => {
    const control = `import { Select } from "${LIBRARY}/react/select";\nimport "./pick.css";`;
    expect(check({ "viewer/ui/pick.tsx": control })).toEqual([]);
    const [problem, ...rest] = check({ "viewer/FilterBar.tsx": control });
    expect(rest).toEqual([]);
    expect(problem).toContain(`viewer/FilterBar.tsx imports ${LIBRARY}/react/select`);
    expect(problem).toContain("only the seam (viewer/ui/) imports the library");
    expect(check({ "modules/meadow/viewer/MeadowView.tsx": `const { Menu } = await import("${LIBRARY}/react/menu");` })).toHaveLength(1);
  });

  it("imports nothing of a page's", () => {
    expect(check({ "viewer/ui/pick.tsx": `import { popup } from "./popup.ts";\nimport { useState } from "react";\nimport "./testing/setup.ts";` })).toEqual([]);
    const [problem] = check({ "viewer/ui/pick.tsx": `import { countText } from "../format.ts";` });
    expect(problem).toContain("viewer/ui/pick.tsx imports ../format.ts");
    expect(problem).toContain("imports nothing of a page's");
  });

  it("styles named parts alone", () => {
    expect(check({ "viewer/ui/pick.css": `[data-part="pick-trigger"]:hover, :is([data-part="pick-list"], [data-part="menu"])[data-open] { color: var(--c-text); }` })).toEqual([]);
    const [problem, ...rest] = check({ "viewer/ui/pick.css": `[data-part="pick-list"] { margin: 0; }\nbutton { font: inherit; }` });
    expect(rest).toEqual([]);
    expect(problem).toContain("viewer/ui/pick.css:2 styles `button`");
    // A page's own sheet is not the seam's.
    expect(check({ "viewer/viewer.css": "button { font: inherit; }" })).toEqual([]);
  });

  it("styles a part by the last of a selector's compounds, never an element a part holds", () => {
    const sheet = (selector: string) => check({ "viewer/ui/menu.css": `${selector} { color: var(--c-text); }` });
    for (const selector of [
      '[data-part][data-slot="links"][data-dragging] :is([data-part="link"], [data-part="link-haptic"])',
      '[data-part="link-haptic"] > [data-part="link-haptic-switch"]',
      ':where([data-side="bottom"]) > [data-part="sheet-header"]',
      ':where([data-part][data-dialog]:has(> [data-part="command-body"]))',
      '[data-part="chips-list"][data-modality="keyboard"] [data-part="chips-option"][data-highlighted]',
      // What a page marks for a touch area is the seam's to style, as a part is (touch.css).
      '[data-touch="rare"]',
      ':where([data-part][data-slot="button"], [data-touch="common"], [data-touch="rare"]):where(:not(:disabled))::before',
    ]) {
      expect(sheet(selector), selector).toEqual([]);
    }
    for (const selector of [
      'div:not([data-part="x"])',
      'body:has([data-part="menu"])',
      '[data-part="x"] ~ main',
      '[data-part="x"] + button',
      '[data-part="x"] .page-row',
      ':is(main, [data-part="menu"])',
      ':where(main) > button',
      '[data-part][data-slot="links"][data-dragging] *',
      '[data-part="menu-item"] [data-part="menu-check"] > svg',
      '[data-part="confirm-text"] > p',
      '[data-part="link-haptic"] input',
      ':is([data-part="menu"] svg)',
      '[data-partner="x"]',
      '[data-touchy="x"]',
      '[data-touch="rare"] > span',
      '[data-part="menu"] [data-parts]',
    ]) {
      const [problem, ...rest] = sheet(selector);
      expect(rest, selector).toEqual([]);
      expect(problem, selector).toContain(`viewer/ui/menu.css:1 styles \`${selector}\``);
    }
  });

  it("reads the imports of every kind of code file, not of TypeScript alone", () => {
    for (const path of ["viewer/page.js", "viewer/page.mjs", "viewer/index.html"]) {
      const [problem, ...rest] = check({ [path]: `import { Select } from "${LIBRARY}/react/select";` });
      expect(rest, path).toEqual([]);
      expect(problem, path).toContain(`${path} imports ${LIBRARY}/react/select`);
    }
    expect(check({ "viewer/ui/pick.js": `import { countText } from "../format.ts";` })).toHaveLength(1);
  });
});

describe("the widget roles a page writes by hand", () => {
  it("are each role= of a widget, written in any quotes or picked in braces", () => {
    const code = `<div role="menu"><button role='menuitemcheckbox' /><i role={"tooltip"} /><p role={open ? "dialog" : undefined} /><b role="switch checkbox" /><q role="alertdialog" /></div>`;
    expect(widgetRolesIn(code)).toEqual(["menu", "menuitemcheckbox", "tooltip", "dialog", "switch", "alertdialog"]);
  });

  it("are not roles that say what a thing is, nor a selector's, a property's or a comment's", () => {
    const code = `// <div role="menu">
{/* <div role="dialog"> */}
<span role="status" /><ul role="list"><li role="listitem" /></ul><a role="row" /><section role="region" />
target.closest("[role=dialog], [role=menu]"); el.querySelector('[role="tab"]'); if (file.role === "tab" || file.role !== "menu") {}
const turn = { role: "prompt", text }; el.setAttribute("role", "status"); el.setAttribute("aria-label", "menu");
<div role={undefined} />`;
    expect(widgetRolesIn(code)).toEqual([]);
  });

  it("are each written in props spread on an element, or kept to spread", () => {
    const code = `const props = { role: "menuitem", tabIndex: -1 };
<div {...{ role: "tab" }} /><p {...{ "role": open ? "dialog" : "region" }} />
interface Item { role?: "radio" }`;
    expect(widgetRolesIn(code)).toEqual(["menuitem", "tab", "dialog", "radio"]);
  });

  it("are each one a role written by a template with a hole or a call, read to the value's own closing brace", () => {
    expect(widgetRolesIn('<div role={`${kind}`} /><i role={f({ open })} /><p role={`tab`} />')).toEqual(["`${kind}`", "f({ open })", "tab"]);
    expect(widgetRolesIn('<div role={open ? `${kind}` : "menu"} />')).toEqual(["menu", 'open ? `${kind}` : "menu"']);
  });

  it("are each one a role spread on an element by its own name, not one read out of props", () => {
    expect(widgetRolesIn("<div {...{ role }} /><p {...{ tabIndex, role }} />")).toEqual(["role", "role"]);
    expect(widgetRolesIn("const { role } = props; const pick = ({ role }) => role; const kept = { role: props.role };")).toEqual([]);
  });

  it("are found past a string, a template or a regular expression that holds a comment's marks", () => {
    const code = `const pages = import.meta.glob("../modules/*/viewer.tsx");
<div role="menu" />
const glob = \`../m/*/\${"x"}\`; <b role="tab" />
const ends = /a\\/*/; <i role="dialog" /> const close = "*/";
<p>Don't</p> <s role="switch" />
{/* <q role="slider" /> */}`;
    expect(widgetRolesIn(code)).toEqual(["menu", "tab", "dialog", "switch"]);
  });

  it("are each a script sets on an element", () => {
    const code = `el.setAttribute("role", "listbox");\nrow.setAttribute('role', open ? "option" : "presentation");\nbox.role = "slider";`;
    expect(widgetRolesIn(code)).toEqual(["listbox", "option", "slider"]);
  });

  it("are each one a role written by an expression with no literal, as the check cannot tell which it gives", () => {
    expect(widgetRolesIn(`<div role={kind} /><i role={props.role} />`)).toEqual(["kind", "props.role"]);
    expect(widgetRolesIn(`el.setAttribute("role", ROLES[kind]);`)).toEqual(["ROLES[kind]"]);
    // An object's or an element's role may be any data's: only the widget roles it names are counted.
    expect(widgetRolesIn(`const turn = { role: message.role }; item.role = next;`)).toEqual([]);
  });

  it("are counted in the viewer's, the modules' viewers' and the modules' own pages' code alone", () => {
    const counted = [
      "viewer/VolumeChart.tsx",
      "viewer/wire.ts",
      "viewer/index.html",
      "modules/garden/page/src/archive.ts",
      "viewer/console/calendar/Kinds.tsx",
      "modules/meadow/viewer/MeadowView.tsx",
      "modules/pond/viewer/playback/Playback.tsx",
      "modules/garden/page/src/App.tsx",
      "modules/garden/page/src/demos/HidePanel.tsx",
    ];
    for (const path of counted) expect(countsRoles(path), path).toBe(true);
    for (const path of ["viewer/ui/menu.tsx", "viewer/ui/grid.ts", "viewer/ui/testing/page.tsx", "viewer/FieldEditor.test.tsx", "viewer/format.test.ts", "viewer/viewer.css", "modules/garden/page/src/App.test.tsx", "modules/meadow/server/view.tsx", "modules/meadow/server/store.ts", "server/page.tsx"]) {
      expect(countsRoles(path), path).toBe(false);
    }
    const counts = widgetRoleCounts(new Map([["viewer/A.tsx", `<div role="menu" />`], ["viewer/ui/menu.tsx", `<div role="menu" />`], ["viewer/B.tsx", "<div />"], ["viewer/c.ts", `el.setAttribute("role", "tab");`]]));
    expect([...counts]).toEqual([["viewer/A.tsx", 1], ["viewer/B.tsx", 0], ["viewer/c.ts", 1]]);
  });

  it("are held to the ratchet: none added, ceilings lowered, the list left at none", () => {
    const check = (counts: Record<string, number>, baseline: Record<string, number>) => widgetRoleProblems({ counts: new Map(Object.entries(counts)), baseline });
    expect(check({ "viewer/A.tsx": 2, "viewer/B.tsx": 0 }, { "viewer/A.tsx": 2 })).toEqual([]);
    const [added] = check({ "viewer/B.tsx": 1 }, {});
    expect(added).toContain("viewer/B.tsx writes 1 widget role by hand");
    expect(added).toContain("a control of the seam");
    expect(check({ "viewer/A.tsx": 3 }, { "viewer/A.tsx": 2 })[0]).toContain("over its ceiling of 2 in widget-roles.json");
    expect(check({ "viewer/A.tsx": 1 }, { "viewer/A.tsx": 2 })[0]).toContain("lower its ceiling in widget-roles.json from 2 to 1");
    expect(check({ "viewer/A.tsx": 0 }, { "viewer/A.tsx": 2 })[0]).toContain("writes no widget role by hand now: remove it from widget-roles.json");
    expect(check({}, { "viewer/Gone.tsx": 1 })[0]).toContain("viewer/Gone.tsx is no longer a component the ratchet counts");
  });
});

describe("code without its comments", () => {
  it("blanks each comment, line for line, and nothing in a string, a template or a regular expression", () => {
    const code = 'a /* x */ b\n  // c\nconst s = "/* not */"; `t ${"/*"} // kept` /* gone */\n<!-- h -->\nconst url = "https://x"; const r = /\\/*/;';
    const expected = 'a         b\n      \nconst s = "/* not */"; `t ${"/*"} // kept`           \n          \nconst url = "https://x"; const r = /\\/*/;';
    expect(withoutComments(code)).toBe(expected);
  });
});

describe("a checkout's hand-written widget roles", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "life-archive-seam-"));
    execFileSync("git", ["init", "-q"], { cwd: root });
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("are judged by their owner's list: the core's by the root's, a first-party module's by the one in its own folder, at the root and in its folder alike", async () => {
    const list = (entries: Record<string, number>) => `${JSON.stringify(entries)}\n`;
    const pond = join(root, "modules/pond");
    const inFolder = () => moduleSeamProblems("pond", pond, ["viewer/Reeds.tsx"]);
    await mkdir(join(root, "viewer"));
    await mkdir(join(pond, "viewer"), { recursive: true });
    // The pond is first-party, and here; the shed is first-party, and not: nothing of it is judged.
    await writeFile(join(root, FIRST_PARTY_FILE), firstPartyText(["pond", "shed"]));
    await writeFile(join(root, "viewer/Menu.tsx"), `<div role="menu" />`);
    await writeFile(join(pond, "viewer/Reeds.tsx"), `<div role="tab" />`);
    await writeFile(join(root, ROLES_FILE), list({ "viewer/Menu.tsx": 1 }));
    await writeFile(join(pond, ROLES_FILE), list({ "viewer/Reeds.tsx": 1 }));
    expect(repositoryRoleProblems(root)).toEqual([]);
    expect(inFolder()).toEqual([]);

    // A role more than its own list allows is said at the root by the file's path in the checkout and by the module's list, and in its folder by its own paths.
    await writeFile(join(pond, "viewer/Reeds.tsx"), `<div role="tablist"><i role="tab" /></div>`);
    expect(repositoryRoleProblems(root)).toEqual([expect.stringMatching(new RegExp(`^modules/pond/viewer/Reeds\\.tsx writes 2 widget roles by hand, over its ceiling of 1 in modules/pond/${ROLES_FILE} `))]);
    expect(inFolder()).toEqual([expect.stringMatching(new RegExp(`^viewer/Reeds\\.tsx writes 2 widget roles by hand, over its ceiling of 1 in ${ROLES_FILE} `))]);

    // The root's list holds the core's alone: a module's file named there is no component of the core's, and excuses nothing of the module's, which has no list of its own.
    await writeFile(join(root, ROLES_FILE), list({ "viewer/Menu.tsx": 1, "modules/pond/viewer/Reeds.tsx": 2 }));
    await rm(join(pond, ROLES_FILE));
    expect(repositoryRoleProblems(root)).toEqual([
      `modules/pond/viewer/Reeds.tsx is no longer a component the ratchet counts: remove it from ${ROLES_FILE}.`,
      expect.stringMatching(/^modules\/pond\/viewer\/Reeds\.tsx writes 2 widget roles by hand: use, or add, a control of the seam/),
    ]);
    expect(inFolder()).toEqual([expect.stringMatching(/^viewer\/Reeds\.tsx writes 2 widget roles by hand: /)]);
  });
});

describe("this repository", () => {
  it("reaches the library through the seam alone", () => {
    expect(repositorySeamProblems()).toEqual([]);
  });

  it("writes no more widget roles by hand than each owner's widget-roles.json allows", () => {
    expect(repositoryRoleProblems()).toEqual([]);
  });
});
