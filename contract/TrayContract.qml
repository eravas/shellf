import QtQuick
import "tray.mjs" as C

// The first contract with actions. invoke() checks the action against the contract (pure,
// tested in node), then hands it to the model. The presentation never sees the model.
Contract {
    name: "tray"
    required property var input   // TrayModel.value
    required property var handler // TrayModel: act(key, id, arg) → "" or an error
    out: C.derive(input)

    function invoke(id, arg) {
        const why = C.validate(out, id, arg) || handler.act(arg.key, id, arg);
        if (why) console.warn(`shellf: tray ${id}: ${why}`);
        return why === "";
    }
}
