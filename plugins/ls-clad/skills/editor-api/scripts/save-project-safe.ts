// Copyright 2026 Specs Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Save the open project, waiting out the transient "asset operation in progress"
// throw. Can't wait with setTimeout (EEC GCs unretained timer handles), so wait on
// the real event-driven barrier — Task.ITaskManager.whenAllCompleted — then save
// once. If still asset-locked, return busy:true and the caller re-invokes (a fresh
// EEC call gives the editor more time). untitled:true = new/template project with no
// file yet. Run BY PATH via ExecuteEditorCode.
// args.saveTo (optional): absolute "<dir>/<Name>.esproj" for Save As; creates folders,
// retargets the project.
// Returns { saved:true, projectFile } | { saved:false, busy:true, reason }
//       | { saved:false, untitled:true, reason } | { saved:false, error:true, reason }.

const model = pluginSystem.findInterface(Editor.Model.IModel) as Editor.Model.IModel;
const project = model.project;
if (Editor.isNull(project)) return { saved: false, error: true, reason: 'no project is open' };
const rawSaveTo = args?.saveTo;
if (rawSaveTo !== undefined && (typeof rawSaveTo !== 'string' || !rawSaveTo.trim()))
    return { saved: false, error: true, reason: 'args.saveTo must be a non-empty path string' };
const saveTo = typeof rawSaveTo === 'string' ? rawSaveTo.trim() : '';

try {
    const taskManager = pluginSystem.findInterface(Task.ITaskManager) as Task.ITaskManager;
    if (!Editor.isNull(taskManager)) await taskManager.whenAllCompleted();
} catch (e) { /* non-fatal; the save below is the source of truth */ }

try {
    if (saveTo) project.saveTo(new Editor.Path(saveTo));
    else project.save();
    return { saved: true, projectFile: project.projectFile.toString() };
} catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    if (/asset operation/i.test(reason) && /in progress/i.test(reason)) return { saved: false, busy: true, reason };
    if (/mLocation\.hasFile/.test(reason)) return { saved: false, untitled: true, reason };
    return { saved: false, error: true, reason };
}
