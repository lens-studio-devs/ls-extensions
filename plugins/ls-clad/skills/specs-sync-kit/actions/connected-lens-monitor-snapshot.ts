// @eec
// Fallback reader for the Connected Lens Monitor when ConnectedLensMonitorTool
// returns `api_unavailable`. Reads IConnectedLensMonitor directly.
// args: {
//   action?: "snapshot" | "start" | "stop"   (default "snapshot")
//   entityId?: string                        (keep only this store)
//   keyPrefix?: string                       (keep only stores with a key starting with it, dropping the
//                                             rest; values filtered to those keys plus _network_id. Unlike
//                                             ConnectedLensMonitorTool's keyPrefix, which lists every store
//                                             and drops _network_id from the values)
//   storeLimit?: number                      (default 50, max stores returned)
//   includeMessages?: boolean                (default false)
//   messageLimit?: number                    (default 20, newest kept)
//   maxStringChars?: number                  (default 512, caps values/text)
// }
// start returns at once while the monitor joins asynchronously: poll with
// action "snapshot" until isMonitoring is true and the users appear.
// start throws "No Connected Lens session ID is configured" until a Preview
// has created or joined a Connected Lens session — join first, then start.
// stop returns { ok: true, action: "stop", isMonitoring: false } once the
// monitor has left the session.
const errorMessage = (error: unknown): string => {
  const caught = error as { message?: unknown };
  return typeof caught?.message === "string" ? caught.message : String(error);
};
const invalid = (error: string) => ({ ok: false, reason: "invalid_args", error });
const input = (args ?? {}) as Record<string, unknown>;
const action = input.action ?? "snapshot";
if (action !== "snapshot" && action !== "start" && action !== "stop") {
  return invalid("action must be snapshot, start, or stop");
}
for (const key of ["entityId", "keyPrefix"]) {
  if (input[key] !== undefined && (typeof input[key] !== "string" || input[key] === "")) {
    return invalid(key + " must be a non-empty string");
  }
}
for (const key of ["storeLimit", "messageLimit", "maxStringChars"]) {
  const v = input[key];
  if (v !== undefined && (typeof v !== "number" || !Number.isFinite(v) || v < 1)) {
    return invalid(key + " must be a number >= 1");
  }
}
if (input.includeMessages !== undefined && typeof input.includeMessages !== "boolean") {
  return invalid("includeMessages must be a boolean");
}
const entityId = input.entityId as string | undefined;
const keyPrefix = input.keyPrefix as string | undefined;
const storeLimit = typeof input.storeLimit === "number" ? Math.floor(input.storeLimit) : 50;
const includeMessages = input.includeMessages === true;
const messageLimit = typeof input.messageLimit === "number" ? Math.floor(input.messageLimit) : 20;
const maxChars = typeof input.maxStringChars === "number" ? Math.max(64, Math.floor(input.maxStringChars)) : 512;
const cap = (s: string): string => (s.length > maxChars ? s.slice(0, maxChars) + "…[truncated]" : s);

try {
  // Hidden module: not declared in editor.d.ts, so import it untyped.
  const moduleName = "LensStudio:ConnectedLensMonitor";
  const mod: any = await import(moduleName as any);
  const monitor: any = pluginSystem.findInterface(mod.IConnectedLensMonitor);
  if (!monitor) return { ok: false, reason: "api_unavailable" };

  if (action === "start") monitor.start();
  if (action === "stop") monitor.stop();

  const startNote = "start is asynchronous: poll with action \"snapshot\" until isMonitoring is true";
  const snap: any = monitor.session?.snapshot;
  if (!snap) {
    if (action === "start") return { ok: true, action, isMonitoring: false, note: startNote };
    if (action === "stop") return { ok: true, action, isMonitoring: false };
    return { ok: false, reason: "no_session", sessionValid: monitor.session?.isValid ?? false };
  }

  // Lens Studio's monitor joins the session as its own connection; SyncKit
  // filters it out of getUsers(), so report it separately.
  const MONITOR_NAME = "STUDIO_CONNECTED_LENS_MONITOR";
  const allUsers = (snap.users as any[]).map((u) => ({
    connectionId: u.connectionId,
    displayName: cap(String(u.displayName ?? "")),
    isHost: u.isHost,
  }));
  const users = allUsers.filter((u) => u.displayName !== MONITOR_NAME);
  const monitorConnections = allUsers.filter((u) => u.displayName === MONITOR_NAME).map((u) => u.connectionId);
  const matched = (snap.stores as any[])
    .filter((s) => entityId === undefined || s.entityId === entityId)
    .filter((s) => keyPrefix === undefined || (s.values as any[]).some((v) => String(v.key).startsWith(keyPrefix)))
    .map((s) => ({
      entityId: s.entityId,
      ownerConnectionId: s.ownerConnectionId,
      persistenceType: s.persistenceType,
      allowOwnerChange: s.allowOwnerChange,
      values: (s.values as any[])
        .filter((v) => keyPrefix === undefined || v.key === "_network_id" || String(v.key).startsWith(keyPrefix))
        .map((v) => ({ key: v.key, value: cap(String(v.value)) })),
    }));
  const stores = matched.slice(0, storeLimit);
  const result: any = {
    ok: true,
    action,
    sessionId: snap.sessionId,
    isMonitoring: snap.isMonitoring,
    hostConnectionId: snap.hostConnectionId,
    userCount: users.length, // excludes the monitor's own connection
    monitorConnections,
    storeCount: matched.length, // after entityId / keyPrefix filters
    storesTruncated: matched.length > stores.length,
    users,
    stores,
  };
  if (action === "start") {
    result.note = startNote;
  }
  if (includeMessages) {
    const all = snap.messages as any[];
    result.messagesTruncated = snap.messagesTruncated;
    result.messages = all.slice(-messageLimit).map((m) => ({
      connectionId: m.connectionId,
      timestampMs: m.timestampMs,
      text: cap(String(m.text)),
    }));
  }
  return result;
} catch (error) {
  return { ok: false, action, error: errorMessage(error) };
}
