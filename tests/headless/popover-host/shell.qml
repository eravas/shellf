//@ pragma UseQApplication
import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import "common"   // the driver copies presentation/common beside this file (Quickshell loads
                  // modules only from inside the config folder)

// PopoverCore hosted in a plain test PanelWindow (Stage 10c): no shellf, no bar, a fake
// contract that records what it is asked to do. The headless driver (popoverCoreHost) runs
// the keyboard tests against it through `qs ipc`.
ShellRoot {
    id: shell
    property var calls: []
    QtObject {
        id: fake
        property string name: "fake"
        property string state: "ok"
        property string level: "normal"
        property string label: "fake"
        property bool confirm: false
        readonly property var detail: ({ error: "", sections: [0, 1, 2].map(i => ({ key: `s${i}`, title: `Section ${i}`, body: "", level: "normal" })) })
        readonly property var actions: confirm
            ? [{ id: "cancel", label: "cancel", enabled: true }, { id: "confirm", label: "confirm", enabled: true }]
            : [{ id: "step", label: "+", enabled: true, arg: { delta: 1 }, role: "up", hidden: true },
               { id: "step", label: "−", enabled: true, arg: { delta: -1 }, role: "down", hidden: true },
               { id: "ask", label: "ask", enabled: true }]
                .concat(picks)
        // (No Array.flatMap in Quickshell's JS engine, 0.3.2.)
        readonly property var picks: {
            const out = [];
            for (let s = 0; s < 3; s++) for (let i = 0; i < 5; i++) out.push({ id: "pick", label: `${s}.${i}`, enabled: true, arg: { s, i }, section: `s${s}` });
            return out;
        }
        function invoke(id, arg) {
            shell.calls = shell.calls.concat([id + (arg ? " " + JSON.stringify(arg) : "")]);
            if (id === "ask") confirm = true;
            if (id === "cancel") confirm = false;
            return true;
        }
    }
    QtObject {
        id: host
        function closePopover() { shell.calls = shell.calls.concat(["closePopover"]); core.active = false; }
    }
    PanelWindow {
        anchors { left: true; top: true }
        implicitWidth: 260
        implicitHeight: 240
        color: "white"
        exclusionMode: ExclusionMode.Ignore
        WlrLayershell.layer: WlrLayer.Overlay
        WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive
        PopoverCore {
            id: core
            width: 260
            height: 240
            host: host
            contract: fake
            padding: 6
            rowSpacing: 4
            buttonSpacing: 4
            header: Component { Text { property var ctx: null; text: "header" } }
            body: Component { Item { property var ctx: null; implicitHeight: 0 } }
            sectionHeader: Component { Text { property var ctx: null; width: ctx ? ctx.width : 0; text: ctx ? ctx.head.title : "" } }
            button: Component {
                Rectangle {
                    property var ctx: null
                    width: 60; height: 24
                    border.width: ctx && ctx.focused ? 3 : 1
                    Text { anchors.centerIn: parent; text: parent.ctx ? parent.ctx.label : "" }
                }
            }
            footer: Component { Text { property var ctx: null; text: ctx ? ctx.reasons.join(" ") : "" } }
        }
    }
    IpcHandler {
        target: "core"
        function open(): string { core.active = true; return "ok"; }
        function state(): string { return JSON.stringify(Object.assign({ active: core.active, calls: shell.calls }, core.info())); }
    }
}
