// The site host's command (docs/site-host.md): `npm run site-host -- <word> ...`.
//
//   deploy <ssh host> [...]     sets the site host up, or brings it up to date (deploy.ts says the options)
//   round-login <ssh host>      signs the rounds' Codex in (deploy.ts)
//   status [<ssh host>]         what the visits' gate says is deployed (the settings' siteHost.visits unless named)
//   save-login <site>           the vault: seals a site's login (the owner, in his own terminal; logins.ts)
//   local-key                   prepares this machine's bridge key pair
//   reseal-logins <ssh host> --key <public key file> <site> ...
//                               sends only new seals for named local logins, leaving the class site behind
//   receive-logins <site> ...   the destination half of reseal-logins, reading the seals on standard input
//   remove-login <site>         takes a site's login away (the owner, in his own terminal)
//   logins                      each login, where it is typed, which jobs it is handed to, its uses
//   login-log                   the vault's trail, and whether its chain holds
//   sign-in <site> [--look]     a first sign-in: the bridge signs in with the site's login on its sign-in page, and says
//                               how it ended; with --look, only what the page asks: no login handed over, nothing typed
//
// Each says what it does as it runs; a failure is one line, ERROR first, and exit 1.

import "../onPinnedNode.ts";
import "../onSettings.ts";
import { parseArgs } from "node:util";
import { Effect } from "effect";
import { runMain } from "../effectRuntime.ts";
import { settings } from "../settings.ts";
import { ALIAS, deploy, roundLogin, status } from "./deploy.ts";
import { loginLogCommand, loginsCommand, removeLoginCommand, saveLoginCommand, signInCommand } from "./logins.ts";
import { prepareLocalKey, receiveLogins, resealLogins } from "./reseal.ts";
import { readResolvers } from "./resolvers.ts";

const USAGE = `usage: npm run site-host -- deploy <ssh host> [--resolvers <address,address>] [--key <public key file>] [--signed-in-key <public key file>] [--from <address>]
       npm run site-host -- local-key | reseal-logins <ssh host> --key <new public key file> <site> ...
       npm run site-host -- round-login <ssh host> | status [<ssh host>]
       npm run site-host -- save-login <site> | remove-login <site> | logins | login-log | sign-in <site> [--look]`;

const { positionals, values } = parseArgs({ allowPositionals: true, options: { resolvers: { type: "string" }, key: { type: "string" }, "signed-in-key": { type: "string" }, from: { type: "string" }, look: { type: "boolean" } } });
const [command, argument] = positionals;

function usage(): never {
  console.error(USAGE);
  process.exit(2);
}

const host = (named: string | undefined) => (named && ALIAS.test(named) ? named : usage());
const site = () => argument ?? usage();

const program = (): Effect.Effect<unknown, { message: string }> => {
  switch (command) {
    case "deploy": {
      const resolvers = values.resolvers === undefined ? null : readResolvers(values.resolvers);
      if (resolvers && "problem" in resolvers) {
        console.error(`site host: ${resolvers.problem}`);
        process.exit(2);
      }
      return deploy(host(argument), resolvers?.addresses ?? null, values.key ?? null, values["signed-in-key"] ?? null, values.from ?? null);
    }
    case "round-login":
      return roundLogin(host(argument));
    case "status":
      return status(host(argument ?? settings().siteHost.visits ?? undefined));
    case "local-key":
      return prepareLocalKey;
    case "reseal-logins":
      return resealLogins(host(argument), values.key ?? usage(), positionals.slice(2));
    case "receive-logins":
      return receiveLogins(positionals.slice(1));
    case "save-login":
      return saveLoginCommand(site());
    case "remove-login":
      return removeLoginCommand(site());
    case "logins":
      return loginsCommand;
    case "login-log":
      return loginLogCommand;
    case "sign-in":
      return signInCommand(site(), values.look === true);
    default:
      return usage();
  }
};

await runMain(
  Effect.suspend(program).pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        console.error(`ERROR ${error.message}`);
        process.exitCode = 1;
      }),
    ),
  ),
);
