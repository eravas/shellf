import QtQuick

// One per shell window: counts that window's rendered frames into FrameMeter (when enabled).
Item {
    id: probe
    required property string name
    width: 0
    height: 0
    Connections {
        target: FrameMeter.enabled ? probe.Window.window : null
        function onFrameSwapped() { FrameMeter.frame(probe.name); }
    }
}
