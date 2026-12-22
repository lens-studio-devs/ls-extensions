// @eec
const errorMessage = (error: unknown): string => {
  const caught = error as { message?: unknown };
  return typeof caught?.message === "string" ? caught.message : String(error);
};
const input = args as any;
if (typeof input.stateKey !== "string" || input.stateKey.trim().length === 0) {
  return { ok: false, reason: "invalid_args", error: "stateKey must be a non-empty string" };
}

try {
  const state = (globalThis as any)[input.stateKey.trim()];
  if (!state) {
    return { ok: false, reason: "no_capture", error: "No device trace capture state found" };
  }
  // Returns at once. A timer awaited inside ExecuteEditorCode can be collected before it fires,
  // so waiting for the capture window belongs to the caller.
  const phase = state.result ? "done" : state.finishing ? "writing" : "recording";
  return {
    ok: true,
    phase,
    outputPath: state.outputPath,
    durationMs: state.durationMs,
    startedAt: state.startedAt,
    stoppedAt: state.stoppedAt,
    result: state.result,
  };
} catch (error) {
  return { ok: false, error: errorMessage(error) };
}
