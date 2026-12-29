// The privacy policy (server/privacy/policy.ts) as text, for docs/privacy.md: what anyone reads the policy in, written
// by `npm run docs` (docs.ts) and held to the policy by docs.test.ts (the written file, by
// shipped/tools/docs/docs.test.ts). The modules' lines (sdk/server.ts's ModulePrivacy) are written into the tiers with
// the core's (policy.ts's privacyWith). The policy and its enforcement are the core's; only its rendering as a
// document is a tool.

import type { ModulePrivacy } from "../../sdk/server.ts";
import { FORK_PRIVACY, privacyWith, REPO_PRIVACY, type OpenTier, type PrivacyLayer, type RepoLayer } from "../../server/privacy/policy.ts";

/** The whole policy, its three tiers in order and then the repository layers, as Markdown, the modules' lines among the tiers. */
export function privacyMarkdown(modules: readonly ModulePrivacy[]): string {
  const tiers = privacyWith(modules);
  const lines = [
    "# Privacy",
    "",
    "The captain's privacy policy, in three tiers: sensitive, his messages with other people, the pictures of his camera roll, and secrets, which no outside model or agent reads unless he approves; personal, what identifies or locates a person, which agents read directly and nothing public holds; and open to public, everything else and the default for every kind of data, which agents read directly and which needs no privacy step to be public, but for what is held back, his own writing and his medical records and results. After the tiers, what a repository may hold, the life archive's and, apart, his public forks'.",
    "",
    "The sensitive tier holds only what the captain names in it, and nothing joins it by inference or caution. The personal tier holds what a stranger could use to identify or find him or someone in his life, and no place short of a street address but, for now, the coordinates of someone else's home. Any agent holding a key he made reads the personal and open-to-public tiers directly, with no approval, no reason asked and no second model in between, and a build, a brief or a review adds no restriction toward models that this policy does not name. \"Open to public\" names the third tier alone: something called open only to say it is not sensitive is personal.",
    "",
    "Written from `server/privacy/policy.ts` by `npm run docs`, with each module's lines (`modules/<id>/server/privacy.ts`); change the policy there, never here.",
    "",
    ...layer(tiers.sensitive),
    ...layer(tiers.personal),
    ...openTier(tiers.open),
    ...repoLayer(REPO_PRIVACY),
    ...repoLayer(FORK_PRIVACY),
  ];
  return `${lines.join("\n").trimEnd()}\n`;
}

function layer(layer: PrivacyLayer, holds = "It holds:"): string[] {
  return [
    `## ${layer.title}`,
    "",
    layer.summary,
    "",
    ...(layer.holds?.length ? [holds, "", ...layer.holds.map((item) => `- ${item}`), ""] : []),
    `**Rule.** ${layer.rule}`,
    "",
    ...(layer.guards.length ? ["What holds to it:", "", ...layer.guards.map((item) => `- ${item}`), ""] : []),
  ];
}

/** The open-to-public tier: what is held back first (content to the repository layers), then the rest of it. */
function openTier(tier: OpenTier): string[] {
  const [head, blank, summary, after, ...rest] = layer(tier, "And the rest of it, the index of what happened:");
  return [head!, blank!, summary!, after!, "Held back from anything public unless he picks a piece, his own writing and his medical records and results (content to the repository layers, which no commit holds):", "", ...tier.heldBack.map((item) => `- ${item}`), "", ...rest];
}

function repoLayer(repo: RepoLayer): string[] {
  const [head, ...rest] = layer({ ...repo, guards: [] });
  return [
    head,
    ...rest,
    "Never:",
    "",
    ...repo.never.map(({ kind, what }) => `- ${what} (\`${kind}\`)`),
    "",
    "Fine:",
    "",
    ...repo.fine.map((item) => `- ${item}`),
    "",
    ...(repo.guards.length ? ["What holds to it:", "", ...repo.guards.map((item) => `- ${item}`), ""] : []),
  ];
}
