pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "common"

// The polkit dialog, on `screen`, while a request is open; nothing exists otherwise.
Scope {
    id: root
    required property var contract   // polkit
    property var screen: null

    readonly property bool open: ["waiting", "prompt", "retry", "checking"].includes(contract.state)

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
            screen: root.screen
            surfaceColor: "transparent"
            viewUrl: Qt.resolvedUrl("ui/Dialog.qml")
            ns: "shellf-polkit"
            probeName: "polkit"
            viewContract: facade
            canSubmit: root.contract.state === "prompt" || root.contract.state === "retry"
            echo: !!root.contract.detail.echo
            resetKey: `${root.contract.state}:${root.contract.detail.startedAt ?? 0}:${root.contract.detail.failures ?? 0}:${root.contract.detail.prompt ?? ""}`
            onSubmitText: (text) => root.contract.invoke("submit", { response: text })
            onCancelled: root.contract.invoke("cancel", {})
        }
    }

    function snapshot() { return { open, view: "Dialog.qml" }; }
}
