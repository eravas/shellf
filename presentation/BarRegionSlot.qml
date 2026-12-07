pragma ComponentBehavior: Bound

import QtQuick

// One component region inside Bar.qml: loads its presentation/ui view directly,
// keeps host properties bound, and reports hidden/length.
Loader {
    id: slot
    required property var bar
    required property string modelData

    readonly property string name: modelData
    readonly property var contract: bar.byName[name]
    readonly property var rect: bar.rectFor(name)
    z: name === bar.expName ? 3 : (item && item.peeking === true ? 2 : 0)
    enabled: bar.expName === ""
    x: bar.edgeX(rect)
    y: rect.y
    width: rect.width
    visible: !hiddenNow
    opacity: bar.expOverlay && bar.expName === name ? bar.expRow : 1
    readonly property bool hiddenNow: !!(item && item.hidden === true)
    property bool takesExpanded: false
    onLoaded: takesExpanded = item.expanded !== undefined
    Binding { target: slot.item; property: "expanded"; value: slot.bar.expName === slot.name; when: slot.status === Loader.Ready && slot.takesExpanded }
    readonly property real lengthNow: !item ? 0 : typeof item.preferredLength === "number" && item.preferredLength >= 0 ? item.preferredLength : item.height
    onHiddenNowChanged: bar.report(name, hiddenNow, lengthNow)
    onLengthNowChanged: bar.report(name, hiddenNow, lengthNow)

    readonly property var viewFiles: ({
        clock: "ui/Clock.qml",
        workspace: "ui/Workspace.qml",
        taskbar: "ui/Taskbar.qml",
        storage: "ui/Storage.qml",
        tray: "ui/Tray.qml",
        notifications: "ui/Notifications.qml",
        battery: "ui/DockRow.qml",
        volume: "ui/DockRow.qml",
        microphone: "ui/DockRow.qml",
        brightness: "ui/DockRow.qml",
        network: "ui/DockRow.qml",
        bluetooth: "ui/DockRow.qml",
        power: "ui/Power.qml",
    })

    Component.onCompleted: {
        const file = viewFiles[name] ?? "ui/Small.qml";
        setSource(file, { contract, width: rect.width, compact: bar.barState.compact, edge: bar.edge, bar });
    }
    Binding { target: slot.item; property: "compact"; value: slot.bar.barState.compact; when: slot.status === Loader.Ready }
    Binding { target: slot.item; property: "edge"; value: slot.bar.edge; when: slot.status === Loader.Ready }
    onStatusChanged: {
        if (status === Loader.Ready) bar.report(name, hiddenNow, lengthNow);
        else if (status === Loader.Error) console.warn(`shellf: view for ${name} failed to load`);
    }
}
