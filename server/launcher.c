// The program every launchd agent of the archive's starts first: one copy per job, named after the job
// (life-archive-mac-exports for local.life-archive-mac-exports), which runs the job's command, the rest of the
// agent's ProgramArguments (`installLaunchAgent` and `launchdPlist` in server/jobs.ts write both).
//
// macOS names a background item, in Login Items and in its "can run in the background" notice, after the program
// launchd starts, as its path ends: an agent that started node, bash or caffeinate showed as "node", "bash" or
// "caffeinate". Started through its own copy of this, each shows as its job.
//
// It is also what holds a job's privacy grants. macOS holds the program launchd starts responsible for every process
// it starts, so a job that reads another app's data (the Messages app's databases, Voice Memos' recordings, WhatsApp's
// container) needs Full Disk Access given to its own launcher, and to nothing else: not to node, whose other agents
// would then have it too. So it spawns the command and waits, rather than becoming it (exec would hand the
// responsibility to node), passes launchd's SIGTERM, SIGINT and SIGHUP on, and exits as the command does. It sets
// LIFE_ARCHIVE_LAUNCHER to its own path, so the command can name the program a grant must be given to when it has none.
//
// launchd kills a job that has not stopped ExitTimeOut (20 s) after its SIGTERM, but only the program it started: a
// command stuck where no signal reaches it (waiting on a macOS permission prompt, say) would live on without its
// launcher, holding what it held. So the command gets GRACE_SECONDS from the first signal passed on, and is then
// killed by the launcher itself.
//
// macOS knows the program by the hash of its code signature, whose identifier is the job's label: only a change to
// this file builds a new one, which needs its grants given again. The command is not part of it, so a new Node or a
// moved checkout keeps the grant.

#include <errno.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

// Under launchd's ExitTimeOut, so the command goes before its launcher does. A test builds its own copy with a
// shorter one (-DGRACE_SECONDS=1, launcher.test.ts), so it need not sit the whole grace out.
#ifndef GRACE_SECONDS
#define GRACE_SECONDS 15
#endif

extern char **environ;
static pid_t child = 0;
static int stopping = 0;

static void pass_on(int sig) {
  if (child <= 0) return;
  kill(child, sig);
  if (!stopping) {
    stopping = 1;
    alarm(GRACE_SECONDS);
  }
}

static void kill_child(int sig) {
  (void)sig;
  if (child > 0) kill(child, SIGKILL);
}

int main(int argc, char **argv) {
  if (argc < 2 || argv[1][0] != '/') {
    fprintf(stderr, "%s runs a job's command, given by its full path after it\n", argv[0]);
    return 2;
  }
  setenv("LIFE_ARCHIVE_LAUNCHER", argv[0], 1);
  // The signals it passes on wait while the command starts, so one that comes then reaches the command once it has a
  // pid; the command starts with none of them held.
  sigset_t passed, none;
  sigemptyset(&passed);
  sigaddset(&passed, SIGTERM);
  sigaddset(&passed, SIGINT);
  sigaddset(&passed, SIGHUP);
  sigemptyset(&none);
  sigprocmask(SIG_BLOCK, &passed, NULL);
  signal(SIGTERM, pass_on);
  signal(SIGINT, pass_on);
  signal(SIGHUP, pass_on);
  signal(SIGALRM, kill_child);
  posix_spawnattr_t attr;
  posix_spawnattr_init(&attr);
  posix_spawnattr_setsigmask(&attr, &none);
  posix_spawnattr_setflags(&attr, POSIX_SPAWN_SETSIGMASK);
  int failed = posix_spawn(&child, argv[1], NULL, &attr, argv + 1, environ);
  posix_spawnattr_destroy(&attr);
  sigprocmask(SIG_UNBLOCK, &passed, NULL);
  if (failed != 0) {
    fprintf(stderr, "cannot start %s: %s\n", argv[1], strerror(failed));
    return 1;
  }
  int status;
  while (waitpid(child, &status, 0) < 0) {
    if (errno != EINTR) {
      perror("waitpid");
      return 1;
    }
  }
  if (WIFEXITED(status)) return WEXITSTATUS(status);
  return 128 + WTERMSIG(status);
}
