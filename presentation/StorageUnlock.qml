pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "common"
import "modes.mjs" as M

// The LUKS passphrase dialog, on `screen`, while the storage contract has an unlock prompt
// open; nothing exists otherwise. Host (Stage 10d): common/SecretDialog keeps the window,
// keys and the passphrase field; the view is the skin's `storageUnlock` file (else plain's),
// or debug/StorageUnlockDebug.qml when presentation config says debug for "storage".
// Its view sees state, level, label and detail (volumes, unlock: key, state, error), never
// actions or invoke. An empty passphrase isn't sent.
Scope {
    id: root
    required property var contract   // storage
    required property var modes
    required property var skinHost
    property var screen: null

    readonly property var u: contract.detail.unlock ?? null
    readonly property bool open: !!u
    readonly property string mode: M.modeFor(modes, "storage", (skinHost.windows.storageUnlock?.skin ?? "debug") !== "debug")
    property var lastView: ({ view: "", reason: "" })

    QtObject {
        id: facade
        readonly property string name: "storage"
        readonly property string state: root.contract.state
        readonly property string level: root.contract.level
        readonly property string label: root.contract.label
        readonly property var detail: root.contract.detail
    }

    LazyLoader {
        active: root.open
        SecretDialog {
            id: dlg
            screen: root.screen
            surfaceColor: "transparent"
            entry: root.skinHost.windows.storageUnlock ?? null
            mode: root.mode
            debugUrl: Qt.resolvedUrl("debug/StorageUnlockDebug.qml")
            ns: "shellf-unlock"
            probeName: "storage-unlock"
            viewContract: facade
            canSubmit: !!root.u && !root.contract.detail.busy && (root.u.state === "prompt" || root.u.state === "retry")
            echo: false
            allowEmpty: false
            // Only when the prompt's state changes (a retry), not on every new `u` object: the
            // contract re-derives on any storage change, e.g. while you type.
            resetKey: root.u ? `${root.u.key}:${root.u.state}` : ""
            onSubmitText: (text) => { if (root.u) root.contract.invoke("unlockSubmit", { key: root.u.key, passphrase: text }); }
            onCancelled: root.contract.invoke("unlockCancel", { key: root.u ? root.u.key : "" })
            onLoadedChanged: root.lastView = { view: loaded, reason: dlg.reason }
            onReasonChanged: root.lastView = { view: loaded, reason: dlg.reason }
        }
    }

    function snapshot() { return { open, mode, view: lastView.view, reason: lastView.reason }; }
}
