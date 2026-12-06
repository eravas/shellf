import QtQuick
import "taskbar.mjs" as C

Contract {
    name: "taskbar"
    required property var input
    out: C.derive(input)
    validateFn: C.validate
    invokeHandler: (id, arg) => handler ? handler.act(arg.key, id) : "taskbar has no handler"
    function captureSource(key) { return handler && handler.captureSourceFor ? handler.captureSourceFor(key) : null; }
}
