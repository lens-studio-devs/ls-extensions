// @eec
const POLL_MS = 1000;
const CONNECT_POLLS = 20;
// The outcome can reach the log a moment after push() settles.
const OUTCOME_POLLS = 5;
const LENS_LOG_WINDOW_MS = 10000;
const MAX_LENS_LOGS = 50;
const MAX_ERRORS = 5;
const MAX_PUSH_LINES = 3;
const RETAINED_TIMEOUTS_KEY = "__specsPushToDeviceTimeouts";

// Lens Studio PushToDevice log messages: released builds report the push outcome only in the log.
const STARTED = "Push export queued";
const REFUSED = "Lens is already being pushed";
const SENT = "The Lens was sent in ";
const NOT_SENT = ["The Lens was not sent", "Lens upload was canceled."];
const LENS_LINE = /^\[[^\]\s]+\] /;

type Line = { head: string; text: string };
type Outcome = { sentIn: string; index: number };

class Failure extends Error {
  reason: string;
  constructor(reason: string, error: string) {
    super(error);
    this.reason = reason;
  }
}

const errorMessage = (error: unknown): string => {
  const caught = error as { message?: unknown };
  return typeof caught?.message === "string" ? caught.message : String(error);
};

function sleep(durationMs: number): Promise<void> {
  return new Promise((resolve) => {
    // Lens Studio cancels a timeout whose handle is collected.
    const retained = ((globalThis as any)[RETAINED_TIMEOUTS_KEY] ??= []) as unknown[];
    const timeout = setTimeout(() => {
      const index = retained.indexOf(timeout);
      if (index >= 0) retained.splice(index, 1);
      resolve();
    }, durationMs);
    retained.push(timeout);
  });
}

// Lens Studio log lines read `<level> <time> <source>] <message>`.
function parse(text: string): Line[] {
  const lines: Line[] = [];
  for (const line of text.split(/\r?\n/)) {
    const split = line.indexOf("] ");
    if (split >= 0) lines.push({ head: line.slice(0, split), text: line.slice(split + 2) });
  }
  return lines;
}

// Lines start right before this push. Lens Studio can stop a push before its start line, and only
// one push runs at a time: a send before the start line and a refusal after it belong to another push.
function pushOutcome(lines: Line[]): Outcome | null {
  let started = false;
  for (let index = 0; index < lines.length; index++) {
    const text = lines[index].text;
    if (text.startsWith(STARTED)) {
      started = true;
    } else if (text.startsWith(REFUSED) && !started) {
      throw new Failure("push_failed", text);
    } else if (text.startsWith(SENT) && started) {
      return { sentIn: text.slice(SENT.length).trim(), index };
    } else if (NOT_SENT.some((marker) => text.startsWith(marker))) {
      // Reasons follow the not-sent line; a running Lens can log errors every frame.
      const errors = [...lines.slice(index + 1), ...lines.slice(0, index)]
        .filter((line) => line.head.startsWith("E ") && !LENS_LINE.test(line.text))
        .map((line) => line.text);
      throw new Failure("push_failed", [text, ...errors.slice(0, MAX_ERRORS)].join("; "));
    }
  }
  return null;
}

// Computed specifiers: editor.d.ts lacks PushToDevice, and FileSystem.getLogFile on released builds, so typed
// imports fail the sandbox compile.
let PushToDevice: any;
try {
  PushToDevice = await import("LensStudio:" + "PushToDevice");
} catch (_) {
  return { ok: false, reason: "unsupported", error: "This Lens Studio build has no LensStudio:PushToDevice module" };
}

try {
  const FileSystem: any = await import("LensStudio:" + "FileSystem");
  const push = pluginSystem.findInterface(PushToDevice.IPushToDevice) as any;
  if (!push || typeof push.getConnectedDevices !== "function") {
    return { ok: false, reason: "unsupported", error: "This Lens Studio build has no SPECS push Editor API" };
  }
  const model = pluginSystem.findInterface(Editor.Model.IModel) as any;
  if (model.project.targetPlatform !== Editor.TargetPlatform.Spectacles) {
    return { ok: false, reason: "not_specs_project", error: "The open project does not target Spectacles" };
  }

  const logFile = FileSystem.getLogFile();
  const readLog = (): string => FileSystem.readFile(logFile);
  const linesFrom = (offset: number): Line[] => parse(readLog().slice(offset));
  const lastPushLines = (offset: number, levels: RegExp): string =>
    linesFrom(offset)
      .filter((line) => levels.test(line.head) && line.head.includes("PushToDevice"))
      .map((line) => line.text)
      .slice(-MAX_PUSH_LINES)
      .join("; ");

  let devices: any[] = push.getConnectedDevices();
  if (devices.length === 0) {
    // Signed out, a wireless connect opens the sign-in dialog instead of connecting.
    const auth = pluginSystem.findInterface(Editor.IAuthorization) as any;
    if (auth && !auth.isAuthorized) {
      return { ok: false, reason: "not_signed_in", error: "Lens Studio is not signed in to the account paired with the SPECS" };
    }
    const connectOffset = readLog().length;
    // Builds that return a Promise reject it with the reason SPECS did not connect.
    let connectError: string | null = null;
    Promise.resolve()
      .then(() => push.connectWithSpectacles())
      .catch((error: unknown) => { connectError = errorMessage(error); });
    for (let poll = 0; devices.length === 0; poll++) {
      if (connectError !== null) {
        return { ok: false, reason: "connect_failed", error: connectError };
      }
      if (poll >= CONNECT_POLLS) {
        return { ok: false, reason: "connect_timeout", error: lastPushLines(connectOffset, /^[WE] /) || "SPECS did not connect" };
      }
      await sleep(POLL_MS);
      devices = push.getConnectedDevices();
    }
  }
  const names = new Map<unknown, string>([
    [PushToDevice.ConnectionType.Wired, "wired"],
    [PushToDevice.ConnectionType.DirectWireless, "direct_wireless"],
    [PushToDevice.ConnectionType.Cloud, "cloud"],
  ]);
  const connection = names.get(devices[0].connection?.type) ?? "unknown";

  // Read from here on: lines logged while connecting are not this push's.
  const pushOffset = readLog().length;
  let rejection: Failure | null = null;
  try {
    // Can resolve without sending the Lens; the outcome comes from the log.
    await push.push([PushToDevice.PushType.Spectacles]);
  } catch (error) {
    rejection = new Failure("push_failed", errorMessage(error));
  }
  let outcome = pushOutcome(linesFrom(pushOffset));
  for (let poll = 0; !outcome; poll++) {
    if (poll >= OUTCOME_POLLS) {
      const recent = lastPushLines(pushOffset, /^[A-Z] /);
      throw rejection ?? new Failure("no_result", `The Lens Studio log ${logFile.toString()} shows no outcome of the push${recent ? `; last lines: ${recent}` : ""}`);
    }
    await sleep(POLL_MS);
    outcome = pushOutcome(linesFrom(pushOffset));
  }
  if (rejection) throw rejection;

  const sent = { ok: true, sentIn: outcome.sentIn, connection };
  await sleep(LENS_LOG_WINDOW_MS);
  try {
    const bus = pluginSystem.findInterface(PushToDevice.IDeviceMessageBus) as any;
    const lensId: string = bus ? bus.activeLensId() : "";
    if (!lensId) return { ...sent, lensId: "", lensLogs: [] };
    // Lines before the send can come from the copy of the Lens that was still running.
    const lensLogs = linesFrom(pushOffset)
      .slice(outcome.index + 1)
      .map((line) => line.text)
      .filter((text) => text.startsWith(`[${lensId}] `));
    return { ...sent, lensId, lensLogs: lensLogs.slice(0, MAX_LENS_LOGS) };
  } catch (error) {
    return { ...sent, lensId: "", lensLogs: [], lensLogsError: errorMessage(error) };
  }
} catch (error) {
  if (error instanceof Failure) return { ok: false, reason: error.reason, error: error.message };
  return { ok: false, reason: "action_failed", error: errorMessage(error) };
}
