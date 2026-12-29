// The owner's orders reach a worktree git made with its hooks off. Source: the ask that every agent's worktree hold them
// from its first turn, after a post-checkout hook that linked them never ran in most worktrees.

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { REPO } from "../server/dataHome.ts";
import { gitEnvironment } from "./gitEnvironment.ts";
import { linkLocalOrders } from "./localOrders.ts";

let work: string;
let main: string;
let tree: string;

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=pond-keeper", "-c", "user.email=keeper@example.invalid", ...args], { cwd, env: gitEnvironment(), encoding: "utf8" });

beforeEach(() => {
  work = realpathSync(mkdtempSync(join(tmpdir(), "life-archive-local-orders-")));
  main = join(work, "main");
  tree = join(work, "tree");
  git(work, "init", "-q", main);
  copyFileSync(join(REPO, ".gitignore"), join(main, ".gitignore"));
  git(main, "add", ".gitignore");
  git(main, "commit", "-q", "-m", "A start");
  git(main, "worktree", "add", "-q", tree);
});
afterEach(() => rmSync(work, { recursive: true, force: true }));

it("links a worktree to its main checkout's orders under both names, and git sees no change", () => {
  writeFileSync(join(main, "AGENTS.local.md"), "The first orders.\n");
  expect(linkLocalOrders(tree)).toBe(true);
  // Rewritten after: a worktree follows the orders as they stand, where a copy would go stale.
  writeFileSync(join(main, "AGENTS.local.md"), "Rewritten orders.\n");
  expect(readFileSync(join(tree, "AGENTS.local.md"), "utf8")).toBe("Rewritten orders.\n");
  expect(readFileSync(join(tree, "CLAUDE.local.md"), "utf8")).toBe("Rewritten orders.\n");
  expect(git(tree, "status", "--porcelain")).toBe("");
});

it("leaves orders a worktree holds of its own as they are", () => {
  writeFileSync(join(main, "AGENTS.local.md"), "The main checkout's.\n");
  writeFileSync(join(tree, "AGENTS.local.md"), "The worktree's own.\n");
  expect(linkLocalOrders(tree)).toBe(true);
  expect(readFileSync(join(tree, "AGENTS.local.md"), "utf8")).toBe("The worktree's own.\n");
});

it("says there are none, and links nothing, where the main checkout has none", () => {
  expect(linkLocalOrders(tree)).toBe(false);
  expect(existsSync(join(tree, "CLAUDE.local.md"))).toBe(false);
});
