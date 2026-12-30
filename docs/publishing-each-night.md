# Publishing each night

One command publishes what has landed, once a night: `npm run -s night` (`tools/night/night.ts`). The captain's words:
"just our nightly push to github after privacy check, and keeping the demo page up to date with our live modules".

```sh
npm run -s night               # check, build, publish, deploy
npm run -s night -- --check    # the privacy check alone, at the commit checked out
npm run -s night -- --dry-run  # everything up to where something would first leave the computer
npm run -s night -- install    # makes it a job of the owner's own Mac (--dry-run prints it; uninstall removes it)
```

The night's review runs first: it reads what landed on `main` since the branch `nightly-reviewed`, runs the whole suite
(`npm run typecheck` and `npm run test:all`, running.md's "Tests") and fixes what it finds. The command is then run at the
commit it ended on, in the owner's own checkout, whose archive holds the private names and whose sign-ins deploy the sites.

Run it from that checkout, not a fresh clone: a clone lacks the owner's private modules, which git does not track. The
check reads each module's names by that module's own code, so it refuses while the archive holds the data of a module the
checkout does not have. A module kept outside the checkout is named, by its folder, in `LIFE_ARCHIVE_MODULES_BESIDE` in the
checkout's `.env.local` or the environment the command runs in, several with a colon between them; the command also
checks each against the commit it is run at, and says which would not run without holding the publish.

## The night's job

Once there is a public repository, the night runs as one launchd agent of its owner's, `local.life-archive-night`, which
does all the steps below in one process: what it publishes is what it has just checked. It has no time of its own.
Whoever reviews the night starts it, with the checkout at the commit they ended on, and waits for it to end, since
`kickstart` returns at once. These lines say how this run ended, and stop with an error, saying neither, when the job
cannot be started or looked at: what the log and launchd say then is an earlier run's.

```sh
(
  set -e
  night=gui/$(id -u)/local.life-archive-night
  log=~/Library/Logs/LifeArchive/night.log
  before=$(cat "$log" 2>/dev/null | wc -l)
  launchctl kickstart "$night"
  until echo "$job" | grep -q 'state = not running'; do sleep 5; job=$(launchctl print "$night"); done
  echo "$job" | grep 'last exit code'
  tail -n +$((before + 1)) "$log" | tail -1
)
```

It went only when the exit code is 0 and the last line begins `night at` and the first 12 characters of the
reviewed commit's id. Any other code is the step that failed (below), which the last line names; a failure is also a
notification on the Mac.

So this one job holds both permissions, to push to the public repository and to deploy the demos, and whoever starts it
needs neither. On Linux, which has no launchd, run the command from cron or by hand.

`LIFE_ARCHIVE_PUBLIC_KEY` in `.env.local` names the private key it pushes with. ssh is then given that key alone, with no
ssh settings and no agent, and an address that is not an ssh one is refused, so it can never fall back to a sign-in that
reaches more. Give it a deploy key of the public repository: GitHub then lets it into that repository and no other. It
has no passphrase, as nobody is there to type one, so keep it readable by its owner alone. Unset, the job pushes as the
owner's own ssh settings say, with a sign-in that can usually write to every repository they have.

## Its steps

Each must pass before the next, and the first that fails ends the run:

| Step | What it does | Refuses when | Exit |
| --- | --- | --- | --- |
| checkout | reads which commit is checked out | a file is changed or new and not committed, `main` does not hold the commit, or it is older than `nightly-reviewed` or beside it | 3 |
| check | the privacy check (below) | there is any finding, or the real archive's names could not be read | 5 |
| build | builds the public demo and each tracked module's own site (its `demo-site.json`), checks each and walks it in a browser (demo.md's "The deployed demos") | a demo's own step fails, with that step's exit code there | 3, 4 or 5 |
| publish | where a remote named `public` exists, adds one commit to its `main` (below) | the push fails, there is no commit there yet, the last one is not by this command's author, or git would push elsewhere than it reads | 7 |
| deploy | deploys each demo site | a deploy fails | 6 |
| mark | moves `nightly-reviewed` to the commit | git cannot move it, as when a worktree has it checked out | 8 |

It exits 0 when it is done and 2 for arguments it does not take, a flag written without the `--` before it among them. What the steps say goes to standard error, and one line
to standard output, how it ended, for the scheduled run to report.

**Nothing leaves the computer until every check and every build has passed**, so a refusal leaves the public repository
and both sites at their last good version. When the publish or a deploy fails, the line says what had already left, and
`nightly-reviewed` stays where it was; run again, the command finishes the night, adding no second commit for the same
files. It holds up no merge and no push to the private copy, and it is no git hook.

## The privacy check

`tools/night/check.ts` reads every file of the commit from git, not from the folder, so what is checked is byte for byte
what would be published. Each file is held to the one check of whole files (`server/privacyScan/files.ts`), which the
demos' own check shares, with the names of the archives the checkout names, as each module's `guardNames.ts` gives them
(`server/privacyScan/names.ts`). Two files kept by hand in the archive's folder add to them: `guard/private-terms.json`
(`{"terms": [...]}`), the private words no shape would show, such as host names and first names, each found however
cased; and `guard/allow.json` (`{"multi": [...]}`), phrases that match a name and are no person. A finding is:

- a real person's name or account, a real group chat's title or a private term, in a file's text, its path, or the text a
  picture carries;
- the shape of a phone number, an email address, a chat id, a machine's or tailnet's name, an IP address or a street
  address that is not plainly made up;
- a file that should never be there or cannot be read: a database, an archive, a `.env` file, a link that leads out of
  the repository or to nothing, a repository kept inside this one;
- a picture nobody has said they looked at (below).

Each is printed as its file, line, column and rule, never the text found.

To settle one, change the line: made-up data takes a plainly made-up value (an address at `example.com`, a street called
Example Street, a number set aside for fiction). An address only a service sends from, which code has to name, is let
through whole by `server/privacyScan/scan.ts`: GitHub's and Discord's noreply, and nobody else's there. A phrase that is
a product's or a shop's and no person's goes in the archive's own `guard/allow.json`, by the captain or firstmate, never
in this repository, which would publish it.

**Pictures.** A picture's pixels cannot be searched for a name, so a person opens each one. `tools/night/pictures.json` keeps
those someone has looked at, each by the SHA-256 of its bytes with where it is and what it shows. A new picture, or one that
changed, is a finding until it is opened and its line added; the finding gives the hash.

## The public commit

The public repository is the remote named `public`; until there is one, the step says so and publishes nothing. Its
commit is made with `git commit-tree` from the very tree that was checked, its parent the last public commit, so the
public repository holds none of this one's messages, authors, dates, branches or older files. It is dated by the day
alone, in UTC, as a time zone would say where its owner lives, and is by an address nobody can hold. The push is never
forced, and one onto a commit by any other author is refused, since nothing else is meant to push there. That catches an
accident, not someone who means to: an author is only what a commit says of itself.

## Setting up the public repository

Done once, before the first night that publishes. Nothing but this command is meant to push there.

1. **It starts under a name the private repository has never had.** An address saved for the private one, in a clone or a
   job, would otherwise push unchecked code where anyone can read it. If it is to have the private one's name in the end,
   it takes it between steps 6 and 7 ("Taking the private one's name", below).
2. **It is made empty**, with no README, licence or `.gitignore` of the host's, since the first public commit has no
   parent.
3. **Its rules let `main` only move forward**, with nobody let past them, the owner included: no other branch and no tag
   can be made, and `main` can be neither forced nor deleted. They guard every push but the first. An empty repository
   has no `main` to move forward, so it takes whatever comes first as its `main`, the private one with its whole history
   included; steps 5 to 7 keep its address out of the checkout until the first public commit is there. From then on the
   private `main`, which shares no commit with it, is refused. The rules do not know this command from any other push: a
   commit made on top of the public one would be taken, and the next night refuses to add to it only when its author is
   not this command's (above). So who may push there is what keeps it.
4. **What invites others' input is off**: issues, pull requests, the wiki, projects, discussions and Actions. Anyone can
   still read it, copy it and fork it, and comment on a commit, which GitHub gives no switch for.
5. **The first push is its owner's own**, run once, and cannot be taken back: what was public may have been copied. A
   fresh copy of the commit has first been followed through README.md's "Try it on made-up data" and SETUP.md's step 2 on
   a computer that never held the archive. The command names the commit by its whole id, checks its files again and pushes
   only to a repository with no `main`; run again, it takes that very first commit for done and sends nothing. It asks
   nothing, and saves no remote.

   ```sh
   npm run -s night -- --first <its address> --commit <the commit's whole id>
   ```

6. **What arrived is looked at, as anyone can**: at its https address, from an empty folder that is its own home, with
   none of the owner's or the checkout's settings and no sign-in. It stops at the first read that fails.

   ```sh
   (
     set -e
     seen=$(mktemp -d)
     trap 'rm -rf "$seen"' EXIT
     nobody() { env -i PATH="$PATH" HOME="$seen" GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0 git -C "$seen" "$@"; }
     nobody init -q
     nobody ls-remote https://github.com/<owner>/<name>.git
     nobody fetch -q https://github.com/<owner>/<name>.git main
     nobody log --format='%P|%T|%ae' FETCH_HEAD
   )
   ```

   It lists `main` and nothing else but `HEAD`, then one commit: nothing before its first `|` (no parent), then its tree,
   then `night@life-archive.invalid`. The tree is the one `git rev-parse '<the commit checked>^{tree}'` prints in the
   private checkout.

7. **Only then is the remote saved and the job installed**, under the name it keeps, if the nights are to publish:
   `git remote add public <its address>` in the checkout the night runs from, then `npm run -s night -- install` there.
   `origin` stays the private one.

### Taking the private one's name

Between steps 6 and 7, once the first public commit is there to refuse the private `main` (step 3). After a rename the
host sends the old address on to the renamed repository, until another takes the name; until then a read or a push that
works does not show which address is saved.

1. Rename the private repository.
2. Change its address in every clone, and wherever a job or another computer keeps it. Then ask, in each clone, whether
   git would still read or push there, its rewrites applied, or has it saved. Each line must say 0, with no error. They
   print no address, since any that is saved, another repository's too, can hold a password.

   ```sh
   old='<owner>/<its old name>(\.git)?/?([. ]|$)'
   count() { grep -ciE "$old" || true; }
   for remote in $(git remote); do
     echo "$remote: $({ git remote get-url --all "$remote"; git remote get-url --push --all "$remote"; } | count)"
   done
   echo "settings: $(git config --get-regexp '^(remote\..*url|url\..*)$' | count)"
   ```

3. Give the public repository the name.
4. See that each is where it should be: `git ls-remote <the private one's new address> main` gives the private `main`'s
   commit, before and after the next push there, and step 6's read of the public one gives its first commit. If either
   is anything else, stop before step 7.
