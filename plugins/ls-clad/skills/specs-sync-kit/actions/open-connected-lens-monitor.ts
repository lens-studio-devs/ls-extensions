// @eec
// Opens (or closes) the Connected Lens Monitor panel — Window → Utilities →
// Connected Lens Monitor — so the user can watch the session while the agent
// verifies it. The monitor data itself does not need the panel open; read it
// with ConnectedLensMonitorTool or actions/connected-lens-monitor-snapshot.ts.
// args: { open?: boolean }  (default true; false closes the panel)
const PANEL_ID = "Snap.Plugin.Gui.ConnectedLensMonitorPanel";
const errorMessage = (error: unknown): string => {
  const caught = error as { message?: unknown };
  return typeof caught?.message === "string" ? caught.message : String(error);
};
const input = (args ?? {}) as { open?: unknown };
if (input.open !== undefined && typeof input.open !== "boolean") {
  return { ok: false, reason: "invalid_args", error: "open must be a boolean" };
}
const open = input.open !== false;

try {
  const registered = pluginSystem.descriptors.some((d) => d.id === PANEL_ID);
  if (!registered) {
    return { ok: false, reason: "panel_not_registered", panelId: PANEL_ID };
  }
  const dock = pluginSystem.findInterface(Editor.Dock.IDockManager) as Editor.Dock.IDockManager;
  const wasOpen = dock.containsPanels(PANEL_ID);
  if (open && !wasOpen) dock.createPanel(PANEL_ID);
  if (!open && wasOpen) dock.removePanels(PANEL_ID);
  return { ok: true, panelId: PANEL_ID, wasOpen, isOpen: dock.containsPanels(PANEL_ID) };
} catch (error) {
  return { ok: false, panelId: PANEL_ID, error: errorMessage(error) };
}
