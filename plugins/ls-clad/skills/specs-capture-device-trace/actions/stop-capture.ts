// @eec
const errorMessage = (error: unknown): string => {
  const caught = error as { message?: unknown };
  return typeof caught?.message === "string" ? caught.message : String(error);
};
const input = args as any;
if (typeof input.stateKey !== "string" || input.stateKey.trim().length === 0) {
  return { ok: false, reason: "invalid_args", error: "stateKey must be a non-empty string" };
}
if (input.discard !== undefined && typeof input.discard !== "boolean") {
  return { ok: false, reason: "invalid_args", error: "discard must be a boolean when provided" };
}

try {
  const stateKey = input.stateKey.trim();
  const state = (globalThis as any)[stateKey];
  if (!state || typeof state.stop !== "function") {
    return { ok: false, reason: "no_capture", error: "No device trace capture state found" };
  }
  const discard = input.discard === true;
  // A stop that already began, by the timer or an earlier call, cannot be changed into a discard.
  const discardIgnored = discard && state.finishing != null;
  await state.stop(discard);
  return {
    ok: true,
    outputPath: state.outputPath,
    stoppedAt: state.stoppedAt,
    result: state.result,
    ...(discardIgnored ? { discardIgnored: true } : {}),
  };
} catch (error) {
  return { ok: false, error: errorMessage(error) };
}
