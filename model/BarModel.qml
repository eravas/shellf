import QtQuick
import Quickshell
import Quickshell.Io
import "barEdge.mjs" as E

// The edge the bar is on: bar.edge of the config, or what was chosen on the Codex's Binding page,
// remembered in stateDir/bar.json until bar.edge is edited. The config file is never written.
Scope {
    id: root
    required property string configured   // bar.edge
    required property bool configReady
    property string stateDir: ""
    property bool dryRun: false

    property var choice: null
    readonly property string edge: E.edgeOf(choice, configured)
    property string lastError: ""
    readonly property var value: ({ edge, configured, lastError })

    // Before the config is read, `configured` is only the default: its first value is no edit.
    onConfiguredChanged: if (configReady && choice) keep(null)

    function keep(next) {
        choice = next;
        lastError = "";
        if (dryRun) console.info(`shellf bar (dry run): edge → ${edge}, not saved`);
        else if (stateDir !== "") store.setText(E.choiceText(next));
    }
    function act(id, arg) {
        if (id !== "setEdge" || !arg || !E.EDGES.includes(arg.edge)) return `unknown bar action ${id}`;
        keep(E.choose(arg.edge, configured));
        return "";
    }

    FileView {
        id: store
        path: root.stateDir !== "" ? `${root.stateDir}/bar.json` : ""
        blockLoading: true
        printErrors: false
        atomicWrites: true
        watchChanges: false
        onSaveFailed: (error) => {
            root.lastError = `cannot save the edge to ${path} (FileViewError ${error})`;
            console.warn(`shellf bar: ${root.lastError}`);
        }
    }
    Component.onCompleted: if (stateDir !== "") choice = E.parseChoice(store.text())
}
