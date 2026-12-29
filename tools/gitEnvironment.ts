// The environment a tool runs git in on a repository of its own making (a copy of the core, a scratch repository, a
// release's local repository): none of git's own variables, which a hook exports (GIT_DIR, GIT_INDEX_FILE,
// GIT_WORK_TREE and the rest) and which would point the git it runs at the repository the hook is for, so that `git add`
// writes that repository's index or `git commit` commits onto its branch. Plain synchronous code (docs/effect.md).

/** `base` (this process's environment unless given) without any of git's own variables. */
export function withoutGitVariables(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(base).filter(([key]) => !key.startsWith("GIT_")));
}

/** That, with none of this machine's git settings (no system or user config), nothing to prompt on, and `extra`. */
export function gitEnvironment(extra: Record<string, string> = {}, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return {
    ...withoutGitVariables(base),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "false",
    SSH_ASKPASS: "false",
    GCM_INTERACTIVE: "never",
    ...extra,
  };
}
