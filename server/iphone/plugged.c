// The iPhone plugged in (docs/iphone.md's "On the cable"): what launchd starts when the phone's USB device appears, the
// launchd agent local.life-archive-iphone-plugged (plugged.ts), which starts the agent named by its one argument
// (local.life-archive-iphone, the cable trigger) and exits. Nothing of it runs while no phone is plugged in.
//
// It is a program of its own, not the jobs' launcher (../launcher.c): launchd's event must be taken by the very program
// launchd starts, through xpc_set_event_stream_handler, or launchd starts it again every ten seconds for as long as the
// phone stays; no process it starts can take it, and a change to the launcher would cost every job its grants. It reads
// nothing and needs no permission.
//
// One plug-in is one start: the phone's USB device can appear twice, a second apart, as the phone sets itself up, so it
// lingers LINGER_SECONDS after the first, taking what else comes. The trigger by then runs and listens to usbmuxd
// itself (onCable.ts), so a phone truly unplugged and plugged in again in that time is the trigger's to see.

#include <dispatch/dispatch.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>
#include <xpc/xpc.h>

#define LINGER_SECONDS 3
// Started with no event to take (by hand, with launchctl kickstart), it goes after this.
#define IDLE_SECONDS 5

extern char **environ;

/** Starts the agent `label` as launchd's own (nothing when it is running): launchctl's exit code. */
static int start(const char *label) {
  char target[512];
  snprintf(target, sizeof target, "gui/%u/%s", getuid(), label);
  char *const args[] = {"launchctl", "kickstart", target, NULL};
  pid_t child;
  int status;
  int failed = posix_spawn(&child, "/bin/launchctl", NULL, NULL, args, environ);
  if (failed != 0) {
    fprintf(stderr, "cannot run launchctl: %s\n", strerror(failed));
    return 1;
  }
  if (waitpid(child, &status, 0) < 0 || !WIFEXITED(status)) return 1;
  return WEXITSTATUS(status);
}

static void exit_after(int seconds, int code) {
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, seconds * (int64_t)NSEC_PER_SEC), dispatch_get_main_queue(), ^{ exit(code); });
}

int main(int argc, char **argv) {
  if (argc != 2) {
    fprintf(stderr, "%s starts a launchd agent, given by its label, when launchd hands it an event\n", argv[0]);
    return 2;
  }
  const char *label = argv[1];
  __block int plugged = 0;
  xpc_set_event_stream_handler("com.apple.iokit.matching", dispatch_get_main_queue(), ^(xpc_object_t event) {
    (void)event;
    if (plugged) return;
    plugged = 1;
    exit_after(LINGER_SECONDS, start(label));
  });
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, IDLE_SECONDS * (int64_t)NSEC_PER_SEC), dispatch_get_main_queue(), ^{
    if (!plugged) exit(0);
  });
  dispatch_main();
}
