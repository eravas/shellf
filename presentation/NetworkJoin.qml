pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "common"

// The Wi-Fi password dialog, on `screen`, while the network contract has a join prompt open.
Scope {
    id: root
    required property var contract   // network
    property var screen: null

    readonly property var j: contract.detail.join ?? null
    readonly property bool open: !!j

    QtObject {
        id: facade
        readonly property string name: "network"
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
            ns: "shellf-join"
            probeName: "network-join"
            viewContract: facade
            canSubmit: !!root.j && root.j.state !== "checking"
            echo: false
            allowEmpty: false
            resetKey: root.j ? `${root.j.name}:${root.j.state}:${root.j.tries}` : ""
            onSubmitText: (text) => { if (root.j) root.contract.invoke("joinSubmit", { name: root.j.name, password: text }); }
            onCancelled: if (root.j) root.contract.invoke("joinCancel", { name: root.j.name })
        }
    }

    function snapshot() { return { open, view: "Dialog.qml" }; }
}
