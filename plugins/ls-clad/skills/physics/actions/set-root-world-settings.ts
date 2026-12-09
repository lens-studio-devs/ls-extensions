// ExecuteEditorCode body. Sets the Scene's root physics WorldSettingsAsset
// (Scene.physicsRootWorldSettings), creating and assigning one if the slot is empty.
// args (all optional): gravity [x, y, z] cm/s², simulationRate Hz (30–240, step 30),
//                      absoluteSpeedLimit, relativeSpeedLimit
// Returns { ok: true, created, assetId, gravity, simulationRate, absoluteSpeedLimit,
//           relativeSpeedLimit } or { ok: false, error } for bad args.

const KEYS = ["gravity", "simulationRate", "absoluteSpeedLimit", "relativeSpeedLimit"];
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
if (args != null && (typeof args !== "object" || Array.isArray(args))) {
    return { ok: false, error: "args must be an object" };
}
const a = (args ?? {}) as { gravity?: number[]; simulationRate?: number; absoluteSpeedLimit?: number; relativeSpeedLimit?: number };
const unknown = Object.keys(a).filter((k) => !KEYS.includes(k));
if (unknown.length) return { ok: false, error: `Unknown args: ${unknown.join(", ")}. Allowed: ${KEYS.join(", ")}` };
if (a.gravity !== undefined && !(Array.isArray(a.gravity) && a.gravity.length === 3 && a.gravity.every(num))) {
    return { ok: false, error: "gravity must be [x, y, z] numbers" };
}
if (a.simulationRate !== undefined && !(num(a.simulationRate) && a.simulationRate >= 30 && a.simulationRate <= 240 && a.simulationRate % 30 === 0)) {
    return { ok: false, error: "simulationRate must be 30–240 Hz in steps of 30" };
}
for (const k of ["absoluteSpeedLimit", "relativeSpeedLimit"] as const) {
    if (a[k] !== undefined && !(num(a[k]) && a[k]! >= 0)) return { ok: false, error: `${k} must be a number >= 0` };
}

const project = pluginSystem.findInterface(Editor.Model.IModel).project;
const scene = project.scene;
let ws = scene.physicsRootWorldSettings as Editor.Assets.Physics.WorldSettingsAsset;
let created = false;
if (Editor.isNull(ws)) {
    ws = project.assetManager.createNativeAsset("WorldSettingsAsset", "Root World Settings",
        new Editor.Model.SourcePath(new Editor.Path(""), Editor.Model.SourceRootDirectory.Assets)) as unknown as Editor.Assets.Physics.WorldSettingsAsset;
    created = true;
}
if (a.gravity) ws.gravity = new vec3(a.gravity[0], a.gravity[1], a.gravity[2]);
if (a.simulationRate) ws.simulationRate = a.simulationRate / 30; // editor stores a 1–8 multiple of 30 Hz
if (a.absoluteSpeedLimit !== undefined) ws.absoluteSpeedLimit = a.absoluteSpeedLimit;
if (a.relativeSpeedLimit !== undefined) ws.relativeSpeedLimit = a.relativeSpeedLimit;
if (created) scene.physicsRootWorldSettings = ws; // assign after configuring
const g = ws.gravity;
return {
    ok: true,
    created,
    assetId: ws.id.toString(),
    gravity: [g.x, g.y, g.z],
    simulationRate: ws.simulationRate * 30, // Hz
    absoluteSpeedLimit: ws.absoluteSpeedLimit,
    relativeSpeedLimit: ws.relativeSpeedLimit,
};
