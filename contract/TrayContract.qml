import QtQuick
import "tray.mjs" as C

// invoke() checks the action with the tray's own validate() (its arguments are per item
// and per click, so the generic one doesn't fit), then hands it to the model.
Contract {
    name: "tray"
    required property var input   // TrayModel.value
    // handler: TrayModel, act(key, id, arg) → "" or an error (set in shell.qml)
    out: C.derive(input)

    function invoke(id, arg) {
        const why = C.validate(out, id, arg) || handler.act(arg.key, id, arg);
        if (why) console.warn(`shellf: tray ${id}: ${why}`);
        return why === "";
    }
}
