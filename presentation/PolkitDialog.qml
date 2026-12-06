pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "common"
import "modes.mjs" as M

// The polkit dialog, on `screen`, while a request is open; nothing exists otherwise.
// Host (Stage 10d): common/SecretDialog keeps the window, keys and the password field; the
// view is the skin's `polkit` file (SkinHost.windows.polkit: the active skin's, else plain's),
// or debug/PolkitDebug.qml when presentation config says debug for "polkit".
// Its view sees state, level, label and detail (message, actionId, prompt, echo, failures,
// info, infoIsError, timeoutMs), never actions or invoke; its buttons call the handle.
Scope {
    id: root
    required property var contract   // polkit
    required property var modes      // config.presentation
    required property var skinHost
    property var screen: null

    readonly property bool open: ["waiting", "prompt", "retry", "checking"].includes(contract.state)
    readonly property string mode: M.modeFor(modes, "polkit", (skinHost.windows.polkit?.skin ?? "debug") !== "debug")
    property var lastView: ({ view: "", reason: "" })

    QtObject {
        id: facade
        readonly property string name: "polkit"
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
            entry: root.skinHost.windows.polkit ?? null
            mode: root.mode
            debugUrl: Qt.resolvedUrl("debug/PolkitDebug.qml")
            ns: "shellf-polkit"
            probeName: "polkit"
            viewContract: facade
            canSubmit: root.contract.state === "prompt" || root.contract.state === "retry"
            echo: !!root.contract.detail.echo
            resetKey: `${root.contract.state}:${root.contract.detail.startedAt ?? 0}:${root.contract.detail.failures ?? 0}:${root.contract.detail.prompt ?? ""}`
            onSubmitText: (text) => root.contract.invoke("submit", { response: text })
            onCancelled: root.contract.invoke("cancel", {})
            onLoadedChanged: root.lastView = { view: loaded, reason: dlg.reason }
            onReasonChanged: root.lastView = { view: loaded, reason: dlg.reason }
        }
    }

    function snapshot() { return { open, mode, view: lastView.view, reason: lastView.reason }; }
}
