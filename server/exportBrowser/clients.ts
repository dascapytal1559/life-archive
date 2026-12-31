// Who is connected to the export browser's DevTools (docs/data.md's "The agents' browser"): every TCP connection open
// to its port on loopback, by the process that holds it, as the system sees it. DevTools itself cannot say: Chrome
// lists no other clients, and a client connected to the browser that has not attached to a tab yet shows nowhere in it.
// The fence (fence.ts) asks this before the vault types a sign-in, and before each value and each send; a stop its owner
// finishes from their phone (ownerStop.ts) asks it all the while, and before anything they type goes in.
//
// macOS: lsof (part of the system), which sees the processes of the user it runs as. Linux: the kernel's own tables
// (/proc/net/tcp and tcp6), each connection's socket found among the processes' open files; a connection whose process
// this user cannot see is still counted, as one it cannot name. Anywhere else it cannot be asked, and says so.
//
// A plain native helper (docs/effect.md, "Which side of the rule"): one child process waited for, or files read, per call.

import { execFile } from "node:child_process";
import { readdir, readFile, readlink } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

/** A connection to the port: the process holding it, when this user can see which. */
export interface Client {
  readonly pid: number | null;
  /** The process's name, or words saying it could not be seen. */
  readonly command: string;
}

/** How long lsof is given. */
const LSOF_MS = 10_000;

/**
 * Every TCP connection established to 127.0.0.1:`port` from this machine, one a connection, by its process (see the
 * top). Throws when the system cannot be asked: the caller then types nothing.
 */
export async function clientsOf(port: number, os: NodeJS.Platform = process.platform): Promise<Client[]> {
  if (os === "darwin") return lsofClients(port);
  if (os === "linux") return procClients(port);
  throw new Error(`which programs are connected to the browser's DevTools cannot be asked on ${os}`);
}

const named = (clients: readonly Client[]): string =>
  [...new Map(clients.map((client) => [client.pid ?? client.command, client])).values()].map((client) => (client.pid === null ? client.command : `${client.command || "a process"} (process ${client.pid})`)).join(", ");

/**
 * Throws, saying which, when a process other than this one is connected to DevTools' port; and when this process's own
 * connection is not seen, since a check that misses it cannot be trusted to see another's.
 */
export async function onlyUs(port: number, clients: (port: number) => Promise<Client[]> = clientsOf): Promise<void> {
  const seen = await clients(port);
  if (!seen.some((client) => client.pid === process.pid)) throw new Error("the check of who is connected to the browser's DevTools did not see even this holder's own connection, so it cannot be trusted to see another's");
  const others = seen.filter((client) => client.pid !== process.pid);
  if (others.length > 0) throw new Error(`another program is connected to the browser's DevTools, past the agents' door: ${named(others)}. Stop it (a script, or a tool pointed at the browser's own port) and sign in again`);
}

/** macOS: lsof's fields (-F: p its pid, c its name, n the connection, local->remote) for the connections at the port. */
async function lsofClients(port: number): Promise<Client[]> {
  let out: string;
  try {
    ({ stdout: out } = await promisify(execFile)("/usr/sbin/lsof", ["-nP", `-iTCP@127.0.0.1:${port}`, "-sTCP:ESTABLISHED", "-Fpcn"], { timeout: LSOF_MS }));
  } catch (error) {
    // lsof ends 1, saying nothing, when no connection matches.
    const failed = error as { code?: unknown; stdout?: string; stderr?: string };
    if (failed.code === 1 && !failed.stdout && !failed.stderr) return [];
    throw new Error(`lsof could not say who is connected to the browser's DevTools: ${failed.stderr?.trim() || (error as Error).message}`);
  }
  const clients: Client[] = [];
  let pid: number | null = null;
  let command = "";
  for (const line of out.split("\n")) {
    const [field, value] = [line[0], line.slice(1)];
    if (field === "p") [pid, command] = [Number(value), ""];
    else if (field === "c") command = value;
    else if (field === "n" && value.endsWith(`->127.0.0.1:${port}`)) clients.push({ pid, command });
  }
  return clients;
}

/** 127.0.0.1:`port` as the kernel's tables write a remote address: IPv4's, and IPv6's for an IPv4 address mapped into it. */
const procAddresses = (port: number): string[] => {
  const hex = port.toString(16).toUpperCase().padStart(4, "0");
  return [`0100007F:${hex}`, `0000000000000000FFFF00000100007F:${hex}`];
};

/** Linux: the sockets (inodes) of connections established to the port, then the process holding each. */
async function procClients(port: number): Promise<Client[]> {
  const remote = new Set(procAddresses(port));
  const inodes: string[] = [];
  for (const table of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let text: string;
    try {
      text = await readFile(table, "utf8");
    } catch (error) {
      if (table.endsWith("6")) continue; // a kernel without IPv6
      throw new Error(`${table} could not be read: ${(error as Error).message}`);
    }
    for (const line of text.split("\n").slice(1)) {
      // sl local_address rem_address st tx_queue:rx_queue tr:tm->when retrnsmt uid timeout inode
      const fields = line.trim().split(/\s+/);
      if (fields.length > 9 && remote.has(fields[2]!) && fields[3] === "01") inodes.push(fields[9]!);
    }
  }
  if (inodes.length === 0) return [];
  const owners = new Map<string, Client>();
  for (const entry of await readdir("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    let fds: string[];
    try {
      fds = await readdir(join("/proc", entry, "fd"));
    } catch {
      continue; // another user's, or ended meanwhile
    }
    for (const fd of fds) {
      const link = await readlink(join("/proc", entry, "fd", fd)).catch(() => "");
      const inode = /^socket:\[(\d+)\]$/.exec(link)?.[1];
      if (inode && inodes.includes(inode) && !owners.has(inode)) {
        const command = (await readFile(join("/proc", entry, "comm"), "utf8").catch(() => "")).trim();
        owners.set(inode, { pid: Number(entry), command: command || "a process" });
      }
    }
  }
  return inodes.map((inode) => owners.get(inode) ?? { pid: null, command: "a process this user cannot see" });
}
