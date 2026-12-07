pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "common"

// The LUKS passphrase dialog, on `screen`, while the storage contract has an unlock prompt open.
Scope {
    id: root
    required property var contract   // storage
    property var screen: null

    readonly property var u: contract.detail.unlock ?? null
    readonly property bool open: !!u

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
            screen: root.screen
            surfaceColor: "transparent"
            viewUrl: Qt.resolvedUrl("ui/Dialog.qml")
            ns: "shellf-unlock"
            probeName: "storage-unlock"
            viewContract: facade
            canSubmit: !!root.u && !root.contract.detail.busy && (root.u.state === "prompt" || root.u.state === "retry")
            echo: false
            allowEmpty: false
            resetKey: root.u ? `${root.u.key}:${root.u.state}` : ""
            onSubmitText: (text) => { if (root.u) root.contract.invoke("unlockSubmit", { key: root.u.key, passphrase: text }); }
            onCancelled: root.contract.invoke("unlockCancel", { key: root.u ? root.u.key : "" })
        }
    }

    function snapshot() { return { open, view: "Dialog.qml" }; }
}
