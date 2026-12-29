# The Linux run

The archive on Linux, checked by hand: Arch Linux on x64, in a throwaway container on the machine's own
Docker, on made-up data alone. One script, [tools/linux/run.sh](../tools/linux/run.sh), run by hand; nothing schedules it.

```sh
tools/linux/run.sh main [<out folder>]                        # this checkout's commit
```

## What it proves, and what it cannot

| It proves | How |
| --- | --- |
| The pinned Node installs and the code builds | Node from nodejs.org, checked against its published SHA-256; `npm ci`, `npm run typecheck` |
| The whole suite | every test file, the heavy ones among them (`npm run test:all`'s tests, through vitest's JSON report), and the browser lane (`npm run check-browsers`: Chrome's engine, as on any Linux) |
| A brand-new archive | SETUP.md's steps 3 to 6 on an empty folder: settings, a first start with the base alone, Friend Map and Rituals added, a second start, `check-data` |
| Imports from exports | each of Friend Map's export connectors (Messenger, Facebook, Instagram, X, Signal, Discord) fed the made-up export its tests use, put where a person puts a real one and unpacked there; `check-data` and `import-status` after |
| The server starts and every page answers | started as SETUP.md's systemd unit starts it (a bare environment, the pinned Node by its path, `server/main.ts`); every page the server names by curl and in headless Chrome (no answer of 400 or more, no console error, a screenshot of each); the addresses that must refuse (an unknown page, a foreign `Host`, the agents' door without a key); the agents' door with a key (`initialize`, the tools, `start_here`); the read-only commands; a stop on SIGTERM that leaves no `-wal` file |
| Arch's own paths | Arch's packages as an Arch desktop has them (a distribution's Node at `/usr/bin/node`, `shasum` in `/usr/bin/core_perl`), and every command run with the PATH a systemd service, cron and ssh give (no login shell, so no `/usr/bin/core_perl`); a file system that tells upper case from lower |
| What a scheduled job's install says on Linux | each install's answer: a sentence that refuses, as SETUP.md promises, or a crash |

It cannot prove, as a container has none of them: **systemd** running the server or a timer (systemd is installed but
not running; even its unit checker cannot judge the unit here, as under Rosetta it finds no program executable, and
the run says so), **the keyring** (the Secret Service), **desktop notifications**, and **Omarchy's own desktop** and
browser. Those wait for a real Linux machine, which the scheduled jobs' and secrets' move into the core needs anyway.
Nor does it prove arm64 Linux or another distribution.

On Apple silicon the container runs through Rosetta, as Arch's image is x64 alone. Rosetta leaves two marks a test can
see, neither of them Linux's: it writes its translation cache into each process's home (`~/.cache/rosetta`), so a test
that holds a home folder empty finds `.cache` there; and it puts `UV_USE_IO_URING` into every process's environment, so
a test of exactly what a child process is handed finds one key more. Any other failure seen there that the Mac does
not show is worth a second look on arm64 (an Ubuntu container) before it is called Linux's.

The container's clock is UTC, as a server's often is, and nothing tells the run another zone: a test that passes on a
machine in the testing data's own zone and fails here assumes the machine's zone (the `The machine's time zone` row
says which it was).

## How it runs

- **Only code goes in.** A git bundle of this checkout's HEAD, never a working folder: no `.env.local`, no untracked file and no archive can reach the container. It
  mounts nothing of the machine and publishes no port: the servers it starts answer inside the container alone. A
  checkout with changes not committed is run at its commit, and the results say so.
- **As a user, never root**, since root reads files their owner alone may and a test of that would pass for the wrong
  reason. Arch's packages: git, nodejs, restic (the backup's tests), poppler (the health PDFs), chromium (the libraries
  headless Chrome needs), lsof and which. pacman's own download sandbox is off, as under Rosetta it cannot install its
  seccomp filter and refuses to download at all; it guards pacman alone, in a throwaway box.
- **Its own things only.** It removes its container, and the image when it pulled it. It never stops Docker, and
  touches no other container, image, volume or port. `LINUX_RUN_KEEP=1` keeps the container for a look
  (`docker rm -f <its name>` after).
- **Heavy runs take turns.** The whole run waits its turn on the machine-wide heavy-run lock
  ([running.md](running.md)'s "Tests": `~/.local/state/heavy-test.lock` unless `HEAVY_TEST_LOCK` names another file
  or says `off`), as it keeps the machine's cores busy for most of an hour; nothing inside the container takes it again.
  Started through Infinitary's line for heavy runs, it never waits for the lock, as any heavy run there.
- `LINUX_RUN_QUICK=1` leaves out the suite and the browser lane: a few minutes, for a check of the run itself.
  `LINUX_RUN_IMAGE` and `LINUX_RUN_PLATFORM` choose another image (`archlinux:latest` and `linux/amd64` unless set).

## Reading what it says

The out folder (a new or empty one; a temporary one unless named) holds `results.md`, one row a step (pass, FAIL, or a
fact about the machine) with the log it wrote; `logs/`, every step's output; `suite.json`, vitest's report; `skipped.txt`, every test skipped, by name (one skipped for a program
the machine lacks says so there); `pages/`, a screenshot of each page; and `run.log`, all it printed. It exits 1 when
any row failed.

A test step is judged by vitest's report, not its exit, which the row says beside the counts.

A test that fails only here is one of five things: a Linux bug in the code; a test that assumes something of the
machine (a program at a path, its time zone, npm's cache); a setup a document does not name; time on a slower machine;
or Rosetta (above). The results name the file and the test, and the log says which.
