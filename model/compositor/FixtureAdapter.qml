import QtQuick
import Quickshell
import Quickshell.Io

// Tests only (Stage 10d): workspace state from a JSON file, SHELLF_WORKSPACE_FIXTURE.
//   { "focusedOutput": "HEADLESS-1" | null,
//     "workspaces": [{ "key", "index", "name", "output", "active", "focused", "urgent" }] }
// Followed live (the file is watched). It can't switch workspaces. A missing or broken file
// is the adapter's `error`.
Scope {
    id: root
    required property string path
    property var value: ({ status: "loading", kind: "fixture", focusedOutput: null, workspaces: [], error: "" })

    function activate(output, slot) { return "the fixture adapter can't switch workspaces"; }

    function read() {
        let o;
        try { o = JSON.parse(file.text()); } catch (e) {
            value = { status: "error", kind: "fixture", focusedOutput: null, workspaces: [], error: `fixture ${path}: ${e.message}` };
            return;
        }
        value = { status: "ok", kind: "fixture", focusedOutput: o.focusedOutput ?? null, workspaces: o.workspaces ?? [],
            canActivate: false, activateNote: "the fixture adapter can't switch workspaces", error: "" };
    }
    FileView {
        id: file
        path: root.path
        watchChanges: true
        printErrors: false
        onLoaded: root.read()
        onFileChanged: reload()
        onLoadFailed: root.value = { status: "error", kind: "fixture", focusedOutput: null, workspaces: [], error: `fixture ${root.path}: cannot be read` }
    }
}
