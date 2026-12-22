function invalidArgs(error: string) {
  return { ok: false, reason: "invalid_args", error };
}

const errorMessage = (error: unknown): string => {
  const caught = error as { message?: unknown };
  return typeof caught?.message === "string" ? caught.message : String(error);
};
const errorStack = (error: unknown): string => {
  const caught = error as { stack?: unknown };
  return typeof caught?.stack === "string" ? caught.stack : "";
};
type TraceSession = { finish(): Promise<Editor.Path>; cancel(): void };
type ProfilingCapture = {
  activeTraceSession: TraceSession | null;
  startTrace(path: Editor.Path): TraceSession;
};

const input = args as any;
if (typeof input.outputPath !== "string" || !/\.pftrace$/.test(input.outputPath.trim())) {
  return invalidArgs("outputPath must be a string ending in .pftrace");
}
if (!/^(\/|[A-Za-z]:[\\/]|\\\\)/.test(input.outputPath.trim())) {
  return invalidArgs("outputPath must be absolute; Lens Studio's working directory is not the caller's");
}
if (!Number.isFinite(input.durationMs) || input.durationMs <= 0) {
  return invalidArgs("durationMs must be a positive finite number");
}
if (typeof input.stateKey !== "string" || input.stateKey.trim().length === 0) {
  return invalidArgs("stateKey must be a non-empty string");
}

let session: TraceSession | null = null;
try {
  const outputPath = input.outputPath.trim();
  const durationMs = input.durationMs;
  const stateKey = input.stateKey.trim();
  // Computed specifier: editor.d.ts does not declare this module yet, so a literal one fails the
  // sandbox compile (TS2792). Older Lens Studio builds have no such module and the import rejects.
  const deviceTracingModule = "LensStudio:" + "DeviceTracing";
  let DeviceTracing: any;
  try {
    DeviceTracing = await import(deviceTracingModule);
  } catch (_) {
    return { ok: false, reason: "unsupported", error: "This Lens Studio build has no LensStudio:DeviceTracing module" };
  }
  const capture = pluginSystem.findInterface(DeviceTracing.IProfilingCapture) as unknown as ProfilingCapture | null;
  if (!capture) {
    return { ok: false, reason: "unsupported", error: "IProfilingCapture is not registered in this Lens Studio build" };
  }

  const previous = (globalThis as any)[stateKey];
  // Stopping through the previous state records its result, so a caller still polling that
  // state sees it finish even if this call returns early below.
  if (typeof previous?.stop === "function") {
    try { await previous.stop(false); } catch (_) {}
  }
  // Any capture still active here was not started under this stateKey (for example, from the
  // SPECS Monitor panel), so it belongs to someone else and must not be stopped.
  if (capture.activeTraceSession != null) {
    return { ok: false, reason: "capture_in_progress", error: "Another device capture is already running" };
  }

  try {
    session = capture.startTrace(new Editor.Path(outputPath));
  } catch (error) {
    return { ok: false, reason: "start_failed", error: errorMessage(error) };
  }

  // Held on globalThis: a collected session cancels its capture and deletes the partial trace.
  const state: any = {
    session,
    outputPath,
    durationMs,
    startedAt: Date.now(),
    stoppedAt: null,
    result: null,
    timer: null,
    finishing: null,
    stop: null,
  };
  const activeSession = session;
  // The single way to end this capture. The timer and the other actions all call it, and every
  // call after the first returns the same promise, so the session is finished or cancelled once.
  state.stop = (discard: boolean): Promise<void> => {
    if (state.finishing) {
      return state.finishing;
    }
    if (state.timer) {
      try { clearTimeout(state.timer); } catch (_) {}
      state.timer = null;
    }
    state.stoppedAt = Date.now();
    if (discard) {
      try { activeSession.cancel(); } catch (_) {}
      state.result = { ok: false, error: "discarded" };
      state.session = null;
      state.finishing = Promise.resolve();
      return state.finishing;
    }
    // Called inside then() so a synchronous throw from finish() also becomes a rejection.
    state.finishing = Promise.resolve()
      .then(() => activeSession.finish())
      .then(
        (written) => { state.result = { ok: true, tracePath: written.toString() }; },
        (error) => { state.result = { ok: false, error: errorMessage(error) }; },
      )
      .finally(() => { state.session = null; });
    return state.finishing;
  };
  state.timer = setTimeout(() => {
    state.timer = null;
    state.stop(false);
  }, durationMs);
  (globalThis as any)[stateKey] = state;

  return { ok: true, scheduled: true, outputPath, durationMs, startedAt: state.startedAt };
} catch (error) {
  if (session) { try { session.cancel(); } catch (_) {} }
  return { ok: false, error: errorMessage(error), stack: errorStack(error) };
}
