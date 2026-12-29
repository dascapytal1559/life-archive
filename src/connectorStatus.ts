// How a connector is doing, as the core's connector host answers it (server/connectors/host.ts's `statuses`, and
// sync.ts for a sync connector's live state) and the `connectors` command prints it (server/archive/cli.ts). Not in
// friend-map's contract, though the contract (modules/friend-map/contract.ts) passes both shapes on to its page as they are. Nothing here
// runs anywhere in particular.

/** A connector: what it is, whether it is switched on, how its last runs went, and what it can do. */
export interface ConnectorStatus {
  id: string;
  platform: string | null;
  description: string;
  enabled: boolean;
  status: "idle" | "running" | "error" | "disabled";
  lastRunAt: number | null;
  lastOkAt: number | null;
  lastError: string | null;
  failures: number;
  capabilities: { history: boolean; sync: boolean; send: boolean };
  /** The service it reads, if it needs one running beside the archive (its manifest's companion, a bridge rig, say). */
  companion: string | null;
  /** How a sync connector is doing while the server runs it; null for the others, and from the CLI. */
  live: LiveState | null;
}

/** How a sync connector is doing (see server/connectors/sync.ts). */
export interface LiveState {
  /**
   * "off": switched off; "waiting": the service it reads does not answer; "starting"; "stopped";
   * "connecting", "connected", "logged-out" (the service has no login), "bridge-offline"; or "error"
   * (the connection's states, as the connector writes them: server/connectors/contract.ts's CONNECTION_STATES).
   */
  state: "off" | "waiting" | "starting" | "stopped" | "connecting" | "connected" | "logged-out" | "bridge-offline" | "error";
  detail: string | null;
  since: number;
}
