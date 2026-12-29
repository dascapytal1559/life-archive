#!/bin/bash
# The Linux run (docs/linux-run.md): the archive on Arch Linux, x64, in a throwaway container on this machine's Docker,
# on made-up data alone. Run by hand, against this checkout's commit.
#
#   tools/linux/run.sh main [<out folder>]                    this checkout's HEAD
#
# It proves: the server starts and every page answers (curl, and headless Chrome for errors), the whole suite and the
# type check, a brand-new archive from SETUP.md's steps, imports from made-up exports, Arch's own paths and packages, and
# what each scheduled job's install says on Linux. It cannot prove systemd running the server or a timer, the keyring
# (Secret Service), desktop notifications, or Omarchy's desktop: a container has none of them (docs/linux-run.md).
#
# Only code goes into the container (git bundles: no checkout's untracked files, no .env.local, no archive), it
# publishes no port, and it mounts nothing of this machine. It never stops Docker or touches another container, image
# or volume: it removes its own container, and the image when it pulled it. The out folder (a new or empty one;
# a temporary one unless named) gets the results (results.md), every step's log and a screenshot of each page.
#
# Environment: LINUX_RUN_IMAGE (archlinux:latest), LINUX_RUN_PLATFORM (linux/amd64: Arch's image is x64 alone, so on
# Apple silicon it runs through Rosetta), LINUX_RUN_QUICK=1 leaves out the suite and the browser lane (a check of the
# run itself), LINUX_RUN_KEEP=1 keeps the container for a look (docker rm -f <its name> after). HEAVY_TEST_LOCK: the
# machine-wide lock heavy runs take turns on (docs/running.md's "Tests"): the whole run waits its turn on it (never in a
# place Infinitary's line gave it), as it keeps the machine's cores busy for most of an hour; ~/.local/state/heavy-test.lock unless it names another file, none when
# it says "off".
#
# Inside the container the same file is run twice more, as `inside-root` (packages and the user) and `inside`
# (everything else, as that user): those are the run's own steps, not for running by hand.
set -euo pipefail

NODE_VERSION=24.24.0 # .node-version's; the host part checks they agree
PORT=24651           # the container's own: nothing is published to this machine
UNIT_PATH=/usr/local/sbin:/usr/local/bin:/usr/bin # what a systemd user service, cron and ssh hand a command on Arch: no login shell, so no /usr/bin/core_perl

# ---------------------------------------------------------------------------------------------------------------------
# Inside the container, as root: Arch's packages, and the user the rest runs as (never root: root reads files their
# owner alone may, and a test of that would pass for the wrong reason).
# ---------------------------------------------------------------------------------------------------------------------
inside_root() {
  # git (with perl, so shasum is where Arch keeps it, /usr/bin/core_perl); Arch's own nodejs, as an Arch desktop has
  # one at /usr/bin/node; restic for the backup's tests; poppler's pdftotext for the health PDFs; chromium for the
  # libraries the browser lane's headless Chrome needs (and as a second Chrome); lsof, which tests use to find a holder.
  # pacman's own sandbox for its downloads is off: under Rosetta it cannot install its seccomp filter ("error
  # restricting syscalls via seccomp: 22") and refuses to download anything. It guards pacman alone, in a throwaway box.
  pacman -Syu --noconfirm --needed --disable-sandbox git nodejs restic poppler chromium lsof which >/work/out/logs/00-pacman.log 2>&1 || {
    tail -20 /work/out/logs/00-pacman.log
    return 1
  }
  useradd -m -u 1000 -s /bin/bash archie
  chown -R archie:archie /work
}

# ---------------------------------------------------------------------------------------------------------------------
# Inside the container, as the user: the run's steps. Each is said in results.md as pass, fail or a fact, with its log.
# ---------------------------------------------------------------------------------------------------------------------
OUT=/work/out
LOGS=$OUT/logs
RESULTS=$OUT/results.md
step_no=0
failures=0

# A row of results.md: `result` (pass, FAIL, fact), what was done, and what came of it.
row() {
  printf '| %s | %s | %s |\n' "$1" "$2" "${3//|/\\|}" >>"$RESULTS"
  printf '%-5s %s: %s\n' "$1" "$2" "$3"
  if [ "$1" = FAIL ]; then failures=$((failures + 1)); fi
}

# Runs `command...` with its output to a log of its own; sets `ran_status`, `ran_log` and `ran_seconds`.
ran() {
  step_no=$((step_no + 1))
  ran_log=$LOGS/$(printf '%02d' "$step_no")-$1.log
  shift
  local start=$SECONDS
  set +e
  "$@" >"$ran_log" 2>&1
  ran_status=$?
  set -e
  ran_seconds=$((SECONDS - start))
}

# A step whose exit status is its result: pass on 0, FAIL otherwise, with the log's last line.
check() {
  local what=$1 slug=$2
  shift 2
  ran "$slug" "$@"
  if [ "$ran_status" -eq 0 ]; then
    row pass "$what" "${ran_seconds} s; $(basename "$ran_log")"
  else
    row FAIL "$what" "exit $ran_status after ${ran_seconds} s: $(grep -v '^\s*$' "$ran_log" | tail -1 | cut -c1-300) ($(basename "$ran_log"))"
  fi
}

say() { printf '\n== %s\n' "$*"; }

inside() {
  export HOME=/home/archie
  export PATH=$HOME/node/bin:$UNIT_PATH
  export npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false
  # The run holds the machine's turn from outside the container (below): nothing in it takes one again.
  export HEAVY_TEST_LOCK=off
  unset MODELS_LOCK
  mkdir -p "$LOGS" "$OUT/pages"
  local repo=/work/life-archive
  {
    echo "# The Linux run"
    echo
    echo "$(cat /work/in/what.txt)"
    echo
    echo "| Result | Step | What came of it |"
    echo "| --- | --- | --- |"
  } >"$RESULTS"

  say "Arch, and what it gives a command"
  row fact "System" "$(. /etc/os-release && echo "$PRETTY_NAME"), kernel $(uname -r), $(uname -m), $(nproc) CPUs, $(awk '/MemTotal/ {printf "%.1f GB", $2 / 1048576}' /proc/meminfo)"
  row fact "PATH a service, cron or ssh gives" "$UNIT_PATH (no /usr/bin/core_perl: that is a login shell's)"
  row fact "A distribution's Node" "$(/usr/bin/node --version 2>/dev/null || echo none) at /usr/bin/node"
  row fact "shasum" "$(command -v shasum || echo "not on that PATH (it is $(ls /usr/bin/core_perl/shasum 2>/dev/null || echo nowhere))"); sha256sum: $(command -v sha256sum || echo none)"
  mkdir -p /tmp/case && touch /tmp/case/A /tmp/case/a
  row fact "File system" "$(stat -f -c %T /work) at /work; tells upper from lower case: $([ "$(ls /tmp/case | wc -l)" -eq 2 ] && echo yes || echo no)"
  row fact "systemd" "$(systemctl --version 2>/dev/null | head -1 || echo none) installed, not running (PID 1 is $(cat /proc/1/comm))"
  row fact "The machine's time zone" "$(date +%Z) ($(readlink /etc/localtime 2>/dev/null || echo "no /etc/localtime")): a process told no zone takes this one"

  say "Node $NODE_VERSION from nodejs.org, checked against its published SHA-256"
  local tarball=node-v$NODE_VERSION-linux-x64.tar.xz
  ran node-download bash -c "cd /tmp && curl -fsSLO https://nodejs.org/dist/v$NODE_VERSION/$tarball && curl -fsSLO https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt && grep ' $tarball\$' SHASUMS256.txt | sha256sum -c - && mkdir -p $HOME/node && tar -xJf $tarball -C $HOME/node --strip-components=1"
  if [ "$ran_status" -ne 0 ]; then
    row FAIL "Node $NODE_VERSION" "did not download or check: $(tail -1 "$ran_log")"
    return 1
  fi
  row pass "Node $NODE_VERSION" "$(node --version) at $HOME/node, its SHA-256 as SHASUMS256.txt says"

  say "The code, from the bundles"
  check "git clone" clone git clone -q /work/in/core.bundle "$repo"
  cd "$repo"
  [ "$(cat .node-version)" = "$NODE_VERSION" ] || row FAIL "The pinned Node" ".node-version says $(cat .node-version), the run fetched $NODE_VERSION"
  check "npm ci" npm-ci npm ci
  [ "$ran_status" -eq 0 ] || return 1

  say "The type check and the whole suite"
  check "npm run typecheck" typecheck npm run typecheck
  if [ "${LINUX_RUN_QUICK:-}" = 1 ]; then
    row fact "The suite" "left out (LINUX_RUN_QUICK=1)"
  else
    # The headless Chrome the suite's page tests and the browser lane drive, where the checkout has its driver.
    if [ -d node_modules/playwright-core ]; then
      check "npx playwright-core install chromium-headless-shell" playwright-install npx playwright-core install chromium-headless-shell
    fi
    suite
    browser_lane
  fi

  say "A brand-new archive (SETUP.md's steps 3 to 6), then its modules, then imports from exports"
  new_archive

  say "The testing data, served the way SETUP.md's systemd unit starts the server"
  served_testing_data
  job_installs
  unit_file

  echo
  echo "$failures step(s) failed. Results: $RESULTS"
}

# The whole suite: every test file, the heavy ones among them (npm run test:all's tests, without its checks in real
# browsers: the Safari check is run as its own step).
suite() {
  vitest_step "The whole suite (vitest run)" suite
}

# A run of vitest (`paths...` alone, or every test) with its own JSON report, judged by that report: a test that
# failed is a failure. Each failing file a row of its own.
vitest_step() {
  local what=$1 slug=$2
  shift 2
  ran "$slug" node node_modules/vitest/vitest.mjs run --passWithNoTests --reporter=default --reporter=json --outputFile.json="$OUT/$slug.json" "$@"
  local counts
  counts=$(node -e '
    const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const files = r.testResults;
    const failedFiles = files.filter((f) => f.status === "failed");
    console.log(`${files.length - failedFiles.length} of ${files.length} files pass; ${r.numPassedTests} tests pass, ${r.numFailedTests} fail, ${r.numPendingTests + r.numTodoTests} skipped`);
    for (const f of failedFiles) {
      const failing = f.assertionResults.filter((a) => a.status === "failed").map((a) => a.fullName);
      console.log(`FAILED ${f.name.replace(process.cwd() + "/", "")}: ${failing.length ? failing.join("; ") : (f.message || "the file did not run").split("\n")[0]}`);
    }' "$OUT/$slug.json" 2>&1) || counts="no report: $(tail -3 "$ran_log" | tr '\n' ' ')"
  local summary
  summary="$(head -1 <<<"$counts"); $((ran_seconds / 60)) min"
  if [ "$(tail -n +2 <<<"$counts" | grep -c .)" -eq 0 ] && grep -q ' files pass;' <<<"$counts"; then
    row pass "$what" "$summary ($(basename "$ran_log"))"
  else
    row FAIL "$what" "$summary ($(basename "$ran_log"))"
  fi
  tail -n +2 <<<"$counts" | while IFS= read -r line; do row FAIL "  a failing file" "${line#FAILED }"; done
  # Every test skipped, by name, for the report (a test skipped for a program the machine lacks says so there).
  node -e '
    const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    for (const f of r.testResults) for (const a of f.assertionResults) if (a.status === "skipped" || a.status === "pending") console.log(`${f.name.replace(process.cwd() + "/", "")}: ${a.fullName}`);
  ' "$OUT/$slug.json" >>"$OUT/skipped.txt" 2>/dev/null || true
}

# The repository's browser lane (npm run check-browsers): Chrome's engine alone on Linux.
browser_lane() {
  check "npm run check-browsers (Chrome's engine)" check-browsers npm run check-browsers
}

# A server of the run's own on `data`, started as SETUP.md's systemd unit starts it: a bare environment, the pinned
# Node by its path, server/main.ts, the checkout as its working folder. Sets `server_pid`; waits for it to answer.
start_server() {
  local data=$1 log=$2
  env -i HOME="$HOME" PATH="$UNIT_PATH" LIFE_ARCHIVE_DATA="$data" LIFE_ARCHIVE_URL="http://127.0.0.1:$PORT" \
    "$HOME/node/bin/node" server/main.ts >"$log" 2>&1 &
  server_pid=$!
  for _ in $(seq 180); do
    if curl -s -o /dev/null "http://127.0.0.1:$PORT/life-archive/api/settings"; then return 0; fi
    kill -0 "$server_pid" 2>/dev/null || return 1
    sleep 1
  done
  return 1
}

# Stops the server by its pid, on SIGTERM, and says whether it went in order: the port closed and no -wal file left.
stop_server() {
  local data=$1 what=$2
  kill -TERM "$server_pid" 2>/dev/null || true
  for _ in $(seq 60); do kill -0 "$server_pid" 2>/dev/null || break; sleep 1; done
  if kill -0 "$server_pid" 2>/dev/null; then
    kill -KILL "$server_pid" 2>/dev/null || true
    row FAIL "$what: stop on SIGTERM" "still running after 60 s; killed"
    return
  fi
  local wal
  wal=$(find "$data" -name '*-wal' 2>/dev/null | wc -l)
  if curl -s -o /dev/null "http://127.0.0.1:$PORT/"; then
    row FAIL "$what: stop on SIGTERM" "the port still answers"
  elif [ "$wal" -gt 0 ]; then
    row FAIL "$what: stop on SIGTERM" "$wal -wal file(s) left: $(find "$data" -name '*-wal' | sed "s|$data/||" | tr '\n' ' ')"
  else
    row pass "$what: stop on SIGTERM" "stopped, port closed, no -wal file left"
  fi
}

# The console's pages the server says it has: the core's (Events and its views, Modules), each module's in the menu,
# and each module's own framed page that answers under /life-archive/pages/<id>/.
pages_of() {
  local base=http://127.0.0.1:$PORT
  curl -s "$base/life-archive/api/settings" | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const settings = JSON.parse(s);
      const pages = ["/life-archive/events", "/life-archive/events/tables", "/life-archive/events/sources", "/life-archive/modules"];
      for (const [id, list] of Object.entries(settings.menuPages ?? {})) if (settings.modules[id]) for (const page of list) pages.push(`/life-archive/${page.key}`);
      for (const [id, on] of Object.entries(settings.modules)) if (on) pages.push(`/life-archive/pages/${id}/`);
      console.log(pages.join("\n"));
    });'
}

# Each page by curl: 200 for a page, and the console's shell. A module's framed page that answers 404 has none.
curl_pages() {
  local what=$1 answered=0 failed=()
  local base=http://127.0.0.1:$PORT
  pages=()
  while IFS= read -r path; do
    local code
    code=$(curl -s -o /dev/null -w '%{http_code}' "$base$path")
    if [[ $path == /life-archive/pages/* ]] && [ "$code" = 404 ]; then continue; fi
    pages+=("$path")
    if [ "$code" = 200 ]; then answered=$((answered + 1)); else failed+=("$path $code"); fi
  done < <(pages_of)
  if [ ${#failed[@]} -eq 0 ]; then
    row pass "$what: every page by curl" "${#pages[@]} pages, all 200: ${pages[*]}"
  else
    row FAIL "$what: every page by curl" "$answered of ${#pages[@]} answer 200; not: ${failed[*]}"
  fi
}

# Every page in headless Chrome (playwright-core's, the browser lane's own build): loaded, each request it makes
# answered under 400, and nothing said to the console as an error. A screenshot of each into the out folder.
walk_pages() {
  local what=$1 shots=$2
  mkdir -p /work/walker "$OUT/pages/$shots"
  if [ ! -d /work/walker/node_modules/playwright-core ]; then
    local version
    version=$(cat /work/in/playwright-core.version)
    (cd /work/walker && npm init -y >/dev/null && npm install --no-save "playwright-core@$version" >"$LOGS/walker-install.log" 2>&1 && npx playwright-core install chromium-headless-shell >>"$LOGS/walker-install.log" 2>&1) || {
      row FAIL "$what: every page in headless Chrome" "playwright-core $version or its Chrome did not install ($LOGS/walker-install.log)"
      return
    }
  fi
  cat >/work/walker/walk.mjs <<'WALK'
import { chromium } from "playwright-core";
const [base, shots, ...paths] = process.argv.slice(2);
const browser = await chromium.launch();
let bad = 0;
for (const path of paths) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const problems = [];
  page.on("console", (message) => { if (message.type() === "error") problems.push(`console: ${message.text().slice(0, 200)}`); });
  page.on("pageerror", (error) => problems.push(`page error: ${String(error).slice(0, 200)}`));
  page.on("response", (response) => { if (response.status() >= 400) problems.push(`${response.status()} ${response.url().replace(base, "")}`); });
  const started = Date.now();
  try {
    await page.goto(base + path, { waitUntil: "networkidle", timeout: 90_000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `${shots}/${path.replace(/^\/life-archive\/?/, "").replace(/[/?=&]+/g, "_").replace(/_$/, "") || "home"}.png` });
  } catch (error) {
    problems.push(`load: ${String(error).split("\n")[0]}`);
  }
  console.log(`${problems.length ? "BAD " : "ok  "}${path} (${Math.round((Date.now() - started) / 100) / 10} s)${problems.length ? ": " + problems.join(" | ") : ""}`);
  if (problems.length) bad++;
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
WALK
  ran "walk-$shots" node /work/walker/walk.mjs "http://127.0.0.1:$PORT" "$OUT/pages/$shots" "${pages[@]}"
  if [ "$ran_status" -eq 0 ]; then
    row pass "$what: every page in headless Chrome" "${#pages[@]} pages loaded, no answer of 400 or more, no console error; screenshots in pages/$shots ($(basename "$ran_log"))"
  else
    row FAIL "$what: every page in headless Chrome" "$(grep -c '^BAD' "$ran_log" || true) of ${#pages[@]} pages with a problem: $(grep '^BAD' "$ran_log" | cut -c5-200 | tr '\n' ';' | cut -c1-600) ($(basename "$ran_log"))"
  fi
}

# SETUP.md's steps 3 to 6 on an empty folder: settings, a first start (the base alone), two modules added, a second
# start; then imports from made-up exports into it (an archive of one's own, not a testing folder, which refuses them).
new_archive() {
  local data=/work/new-archive
  mkdir -p "$data"
  echo '{ "timeZone": "Europe/Berlin", "locale": "de-DE", "phoneCountry": "49" }' >"$data/settings.json"
  export LIFE_ARCHIVE_DATA=$data
  if start_server "$data" "$LOGS/new-archive-first-start.log"; then
    row pass "New archive: first start" "$(grep -m1 -i 'modules on\|running at' "$LOGS/new-archive-first-start.log" | cut -c1-200)"
    curl_pages "New archive, the base alone"
    stop_server "$data" "New archive, first start"
  else
    row FAIL "New archive: first start" "did not answer: $(tail -2 "$LOGS/new-archive-first-start.log" | tr '\n' ' ')"
    kill "$server_pid" 2>/dev/null || true
  fi

  for id in friend-map rituals; do check "npm run modules -- on $id" "on-$id" npm run modules -- on "$id"; done
  check "npm run modules -- list" modules-list npm run modules -- list
  check "npm run modules -- check" modules-check npm run modules -- check

  if start_server "$data" "$LOGS/new-archive-second-start.log"; then
    row pass "New archive: second start, Friend Map and Rituals added" "$(grep -m1 -i 'modules on' "$LOGS/new-archive-second-start.log" | cut -c1-200)"
    curl_pages "New archive with two modules"
    stop_server "$data" "New archive, second start"
  else
    row FAIL "New archive: second start" "did not answer: $(tail -2 "$LOGS/new-archive-second-start.log" | tr '\n' ' ')"
    kill "$server_pid" 2>/dev/null || true
  fi
  check "npm run check-data (new archive)" new-archive-check-data npm run check-data

  imports "$data"
  unset LIFE_ARCHIVE_DATA
}

# Imports from exports: each of Friend Map's export connectors, fed the made-up export its tests use, written where a
# person puts a real one (data/platform-exports/<platform>/<date>/) and unpacked there; then check-data and the status.
imports() {
  local data=$1
  cat >/work/write-exports.mjs <<'EXPORTS'
import { mkdir } from "node:fs/promises";
const [data] = process.argv.slice(2);
const at = (platform, day) => `${data}/platform-exports/${platform}/${day}`;
const { sampleMessengerExport } = await import(`${process.cwd()}/modules/friend-map/fixtures/exports.ts`);
const { unpackExport } = await import(`${process.cwd()}/modules/friend-map/server/platformExports.ts`);
const { writeDyiParts } = await import(`${process.cwd()}/modules/friend-map/fixtures/facebook-dyi.ts`);
const { writeInstagramExport } = await import(`${process.cwd()}/modules/friend-map/fixtures/instagram-dyi.ts`);
const { writeXArchiveFolder } = await import(`${process.cwd()}/modules/friend-map/fixtures/x-archive.ts`);
const { writeSignalExport } = await import(`${process.cwd()}/modules/friend-map/fixtures/signal-export.ts`);
const { writeDiscordPackageFolder } = await import(`${process.cwd()}/modules/friend-map/fixtures/discord-package.ts`);
const written = {
  "messenger-export": await sampleMessengerExport(data),
  "facebook-dyi": at("messenger", "2026-11-02"),
  "instagram-dyi": at("instagram", "2026-11-02"),
  "x-archive": at("x", "2026-11-02"),
  "signal-export": at("signal", "2026-11-02"),
  "discord-package": at("discord", "2026-11-02"),
};
for (const folder of Object.values(written)) await mkdir(folder, { recursive: true });
await writeDyiParts(written["facebook-dyi"]);
await writeInstagramExport(written["instagram-dyi"]);
await writeXArchiveFolder(written["x-archive"]);
await writeSignalExport(written["signal-export"]);
await writeDiscordPackageFolder(written["discord-package"]);
for (const folder of Object.values(written)) await unpackExport(folder);
for (const [connector, folder] of Object.entries(written)) console.log(`${connector} ${folder}`);
EXPORTS
  ran write-exports node --no-warnings /work/write-exports.mjs "$data"
  if [ "$ran_status" -ne 0 ]; then
    row FAIL "Made-up exports written" "$(grep -v '^\s*$' "$ran_log" | tail -1 | cut -c1-300) ($(basename "$ran_log"))"
    return
  fi
  row pass "Made-up exports written and unpacked" "$(awk '{print $1}' "$ran_log" | tr '\n' ' ')"
  check "npm run archive -- backup before-import" backup npm run archive -- backup before-import-linux-run
  local connector folder
  while read -r connector folder; do
    ran "enable-$connector" npm run archive -- enable "$connector"
    ran "import-$connector" npm run archive -- import "$connector" "$folder"
    if [ "$ran_status" -eq 0 ]; then
      row pass "npm run archive -- import $connector" "$(grep -m3 -E '^(Messages|People|Calls|Chats|Accounts|Media)' "$ran_log" | tr '\n' ';' | cut -c1-200) ($(basename "$ran_log"))"
    else
      row FAIL "npm run archive -- import $connector" "exit $ran_status: $(grep -v '^\s*$' "$ran_log" | tail -1 | cut -c1-300) ($(basename "$ran_log"))"
    fi
  done <"$LOGS/$(printf '%02d' $((step_no - 1)))-write-exports.log"
  check "npm run check-data (after the imports)" imports-check-data npm run check-data
  check "npm run archive -- import-status" import-status npm run archive -- import-status
}

# The testing data's crowd, served as the systemd unit would: the addresses the audit asked by curl, the agents' door,
# every page by curl and in headless Chrome, the read-only commands, and a stop on SIGTERM.
served_testing_data() {
  local data=/work/testing-data base=http://127.0.0.1:$PORT
  check "npm run testing-data -- <folder> --crowd" testing-data npm run testing-data -- "$data" --crowd
  export LIFE_ARCHIVE_DATA=$data
  ran mcp-key npm run archive -- mcp key add linux-run
  local key
  key=$(grep -oE 'la_mcp_[A-Za-z0-9_-]+' "$ran_log" | head -1 || true)
  [ -n "$key" ] && row pass "npm run archive -- mcp key add linux-run" "a key made" || row FAIL "npm run archive -- mcp key add" "no key printed ($(basename "$ran_log"))"
  if ! start_server "$data" "$LOGS/testing-data-server.log"; then
    row FAIL "Server on the testing data" "did not answer: $(tail -2 "$LOGS/testing-data-server.log" | tr '\n' ' ')"
    kill "$server_pid" 2>/dev/null || true
    return
  fi
  row pass "Server on the testing data, started as the systemd unit would" "$(grep -m1 -i 'running at' "$LOGS/testing-data-server.log" | cut -c1-160); $(grep -m1 -i 'modules on' "$LOGS/testing-data-server.log" | cut -c1-300)"

  local answers=() code
  expect_code() {
    local want=$1 what=$2
    shift 2
    code=$(curl -s -o /dev/null -w '%{http_code}' "$@")
    answers+=("$what $code")
    [ "$code" = "$want" ] || row FAIL "Address: $what" "answered $code, not $want"
  }
  expect_code 302 "/" "$base/"
  expect_code 200 "/api/archive/people" "$base/api/archive/people"
  expect_code 404 "an unknown page" "$base/life-archive/no-such-page"
  expect_code 403 "a foreign Host" -H "Host: elsewhere.example" "$base/life-archive/events"
  expect_code 401 "the agents' door without a key" -X POST -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' --data '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' "$base/life-archive/mcp"
  row fact "Addresses by curl" "${answers[*]}"

  if [ -n "$key" ]; then
    local mcp=(-s -X POST -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -H "authorization: Bearer $key" "$base/life-archive/mcp")
    curl "${mcp[@]}" --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"linux-run","version":"0"}}}' >"$LOGS/mcp-initialize.txt"
    curl "${mcp[@]}" --data '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' >"$LOGS/mcp-tools.txt"
    curl "${mcp[@]}" --data '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"start_here","arguments":{}}}' >"$LOGS/mcp-start-here.txt"
    local tools
    tools=$(grep -o '"name":"[a-z_]*"' "$LOGS/mcp-tools.txt" | grep -c . || true)
    if grep -q '"serverInfo"' "$LOGS/mcp-initialize.txt" && [ "$tools" -gt 0 ] && grep -q 'Start here' "$LOGS/mcp-start-here.txt"; then
      row pass "The agents' door" "initialize answers, $tools tools listed, start_here answers"
    else
      row FAIL "The agents' door" "initialize: $(head -c 150 "$LOGS/mcp-initialize.txt"); tools: $tools; start_here: $(head -c 150 "$LOGS/mcp-start-here.txt")"
    fi
  fi

  curl_pages "Testing data"
  walk_pages "Testing data" testing-data

  # The read-only commands, while the server runs (as a person runs them beside it).
  check "npm run check-data" check-data npm run check-data
  check "npm run archive -- import-status" testing-import-status npm run archive -- import-status
  check "npm run archive -- connectors" connectors npm run archive -- connectors
  check "npm run modules -- list" testing-modules-list npm run modules -- list
  check "npm run archive -- calendar check" calendar-check npm run archive -- calendar check
  stop_server "$data" "Testing data"
}

# What each scheduled job's install says on Linux: a sentence that refuses, as SETUP.md promises, or a crash.
job_installs() {
  export LIFE_ARCHIVE_DATA=/work/testing-data
  local installs=("npm run keep-running -- install" "npm run nas-backup -- install" "npm run night -- install" "npm run module -- friend-map mac-imports install" "npm run module -- friend-map whatsapp-mac-calls install" "npm run module -- friend-map mac-exports install" "npm run module -- journal install" "npm run module -- sleep eight-sleep install")
  local install
  for install in "${installs[@]}"; do
    # shellcheck disable=SC2086 # the words of the command
    ran "install-$(echo "$install" | awk '{print $NF == "install" ? $(NF-1) : $NF}' | tr -c 'a-z\n-' '-')" $install
    local said
    said=$(grep -v '^\s*$' "$ran_log" | grep -v '^>' | tail -1 | cut -c1-240)
    if [ "$ran_status" -eq 0 ]; then
      row FAIL "$install" "exit 0 on Linux: it says it installed ($said)"
    elif grep -qE 'ENOENT|^\s+at |Error: ' "$ran_log"; then
      row FAIL "$install" "crashed (exit $ran_status): $said"
    else
      row pass "$install" "refuses (exit $ran_status): $said"
    fi
  done
  row fact "Left in a Linux home by the installs" "$(ls -d "$HOME/Library"/*/* 2>/dev/null | sed "s|$HOME|~|" | tr '\n' ' ' || true)"
  unset LIFE_ARCHIVE_DATA
}

# SETUP.md's systemd unit, as written there with this run's paths, read by systemd's own checker. systemd does not run
# in the container, so this is the unit's text alone, never the service.
unit_file() {
  mkdir -p "$HOME/.config/systemd/user"
  awk '/^\[Unit\]/,/^WantedBy/' /work/life-archive/SETUP.md |
    sed -e "s|/path/to/life-archive|/work/life-archive|" -e "s|/path/to/node-24.24.0|$HOME/node/bin/node|" >"$HOME/.config/systemd/user/life-archive.service"
  # A control beside it: the same unit starting /usr/bin/true. Where systemd's checker refuses even that (under Rosetta
  # it finds no program executable), the check says nothing of the unit, and the run says so rather than fail it.
  sed "s|^ExecStart=.*|ExecStart=/usr/bin/true|" "$HOME/.config/systemd/user/life-archive.service" >/tmp/control.service
  mkdir -m 700 /tmp/xdg-runtime 2>/dev/null || true
  ran unit-control env XDG_RUNTIME_DIR=/tmp/xdg-runtime systemd-analyze --user verify /tmp/control.service
  local control=$ran_status control_said
  control_said=$(grep -v 'generator.*failed' "$ran_log" | grep -v '^\s*$' | tail -1 | cut -c1-160)
  ran unit-verify env XDG_RUNTIME_DIR=/tmp/xdg-runtime systemd-analyze --user verify "$HOME/.config/systemd/user/life-archive.service"
  local said
  said=$(grep -v 'generator.*failed' "$ran_log" | grep -v '^\s*$' | tail -1 | cut -c1-200)
  if [ "$control" -ne 0 ]; then
    row fact "SETUP.md's systemd unit, by systemd-analyze --user verify" "cannot be judged here: the checker refuses a control unit too ($control_said); the unit's own answer was: ${said:-clean}"
  elif [ "$ran_status" -eq 0 ]; then
    row pass "SETUP.md's systemd unit, by systemd-analyze --user verify" "its text is clean (systemd does not run here: the service itself is not proved)"
  else
    row FAIL "SETUP.md's systemd unit, by systemd-analyze --user verify" "exit $ran_status: $said"
  fi
}

# ---------------------------------------------------------------------------------------------------------------------
# On this machine: the bundles, the container, its steps, the results out, and the clean-up.
# ---------------------------------------------------------------------------------------------------------------------
host() {
  local mode=${1:-}
  if [ "$mode" != main ]; then
    sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//' >&2
    exit 2
  fi
  shift
  local here repo
  here=$(cd "$(dirname "$0")" && pwd)
  repo=$(cd "$here/../.." && pwd)
  [ "$(cat "$repo/.node-version")" = "$NODE_VERSION" ] || {
    echo "tools/linux/run.sh fetches Node $NODE_VERSION, but .node-version says $(cat "$repo/.node-version"): change NODE_VERSION at the top of it." >&2
    exit 1
  }

  # The machine-wide turn for heavy runs, held for the whole run: the file server/heavyLock.ts takes (heavyLockFile),
  # HEAVY_TEST_LOCK read as it reads it, trimmed, and its default passed over, said, when it cannot be made.
  local heavy_lock=${HEAVY_TEST_LOCK:-}
  heavy_lock=${heavy_lock#"${heavy_lock%%[![:space:]]*}"}
  heavy_lock=${heavy_lock%"${heavy_lock##*[![:space:]]}"}
  if [ -z "$heavy_lock" ]; then
    heavy_lock=$HOME/.local/state/heavy-test.lock
    if ! { mkdir -p "$(dirname "$heavy_lock")" && : >>"$heavy_lock"; } 2>/dev/null; then
      echo "The heavy-run lock's default file ${heavy_lock} cannot be made or opened, so the run goes without waiting its turn; HEAVY_TEST_LOCK can name a file this run may write." >&2
      heavy_lock=off
    fi
  fi
  if [ "$heavy_lock" != off ] && [ -z "${LINUX_RUN_LOCKED:-}" ]; then
    mkdir -p "$(dirname "$heavy_lock")"
    # A run with its place in Infinitary's line would hold that place idle while it waited (server/heavyLock.ts's
    # takeHeavyTurn): it takes the lock only when a try finds it free.
    local lock_busy=
    if [ -n "${INFINITARY_LOAD_HOLD:-}" ]; then
      if command -v lockf >/dev/null; then
        lockf -k -s -t 0 "$heavy_lock" true || lock_busy=$?
      elif command -v flock >/dev/null; then
        flock -w 0 -E 75 "$heavy_lock" true || lock_busy=$?
      fi
    fi
    if [ "$lock_busy" = 75 ]; then
      echo "Another heavy run holds the heavy-run lock ${heavy_lock}; this run has its own place in this computer's line, so it goes on without waiting."
    else
      echo "Waiting for the heavy runs' turn on ${heavy_lock}…"
      if command -v lockf >/dev/null; then
        LINUX_RUN_LOCKED=1 exec lockf -k -t 3600 "$heavy_lock" "$0" "$mode" "$@"
      elif command -v flock >/dev/null; then
        LINUX_RUN_LOCKED=1 exec flock -w 3600 "$heavy_lock" "$0" "$mode" "$@"
      else
        echo "Neither lockf nor flock is here: the run goes at once." >&2
      fi
    fi
  fi

  command -v docker >/dev/null && docker info >/dev/null 2>&1 || {
    echo "Docker is not running here: the Linux run needs it (it never starts or stops Docker itself)." >&2
    exit 1
  }
  local out=${1:-$(mktemp -d)}
  mkdir -p "$out"
  out=$(cd "$out" && pwd)
  if [ -n "$(ls -A "$out")" ]; then
    echo "The out folder $out is not empty: name a new one." >&2
    exit 1
  fi
  echo "Out: $out"

  # Not local: the clean-up reads them when the script exits, after host has returned.
  image=${LINUX_RUN_IMAGE:-archlinux:latest} platform=${LINUX_RUN_PLATFORM:-linux/amd64}
  pulled=
  name="la-linux-run-$(date +%s)"
  stage=$(mktemp -d)
  cleanup() {
    local status=$?
    if [ "${LINUX_RUN_KEEP:-}" = 1 ]; then
      echo "Container $name kept: docker rm -f $name when done."
    else
      docker rm -f -v "$name" >/dev/null 2>&1 && echo "Container $name removed." || true
      if [ -n "$pulled" ]; then docker image rm "$image" >/dev/null 2>&1 && echo "Image $image removed (this run pulled it)." || true; fi
    fi
    rm -rf "$stage"
    exit "$status"
  }
  trap cleanup EXIT

  # Only code goes in: git bundles of the commits, never a working folder.
  local what
  git -C "$repo" bundle create "$stage/core.bundle" HEAD 2>/dev/null
  what="The repository at $(git -C "$repo" rev-parse --short=12 HEAD) ($(git -C "$repo" log -1 --format=%s | cut -c1-100))"
  [ -z "$(git -C "$repo" status --porcelain --untracked-files=no)" ] || what="$what; this checkout has changes not committed, which are not in the run"
  node -e 'const p = require(process.argv[1]); console.log((p.dependencies ?? {})["playwright-core"] ?? (p.devDependencies ?? {})["playwright-core"] ?? "")' "$repo/package.json" >"$stage/playwright-core.version"
  [ -s "$stage/playwright-core.version" ] && [ "$(cat "$stage/playwright-core.version")" != "" ] || echo "1.57.0" >"$stage/playwright-core.version"
  echo "$what" >"$stage/what.txt"
  echo "$what"

  if ! docker image inspect "$image" >/dev/null 2>&1; then
    echo "Pulling $image ($platform)…"
    docker pull --platform "$platform" "$image" >/dev/null
    pulled=1
  fi
  what="$what. Image $image ($(docker image inspect --format '{{index .RepoDigests 0}}' "$image" 2>/dev/null || echo "no digest")), $platform, through Docker $(docker version --format '{{.Server.Version}}')"
  echo "$what" >"$stage/what.txt"

  docker run -d --name "$name" --platform "$platform" --label "life-archive.linux-run=$name" "$image" sleep infinity >/dev/null
  echo "Container $name started."
  docker exec "$name" mkdir -p /work/in /work/out/logs
  docker cp -q "$stage/." "$name:/work/in/"
  docker cp -q "$0" "$name:/work/run.sh"
  echo "Arch's packages…"
  docker exec "$name" bash /work/run.sh inside-root
  local status=0
  docker exec -u archie -w /work -e LINUX_RUN_QUICK="${LINUX_RUN_QUICK:-}" "$name" bash /work/run.sh inside 2>&1 | tee "$out/run.log" || status=$?
  docker cp -q "$name:/work/out/." "$out/"
  echo
  cat "$out/results.md"
  echo
  echo "Out: $out (results.md, logs/, pages/, suite.json)"
  grep -q '^| FAIL ' "$out/results.md" && return 1
  return "$status"
}

case ${1:-} in
inside-root) inside_root ;;
inside) inside ;;
*) host "$@" ;;
esac
