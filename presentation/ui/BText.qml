import QtQuick

// shellf UI text: a family role (ui, mono, display) and token names for size, weight, letter
// spacing and line height; tabular figures always (type.features: Qt 6.12's font.features).
Text {
    property string role: "ui"
    property string size: "rowValue"
    property string weight: "bold"
    property string spacing: ""
    property string lineHeightToken: ""
    font.family: Tokens.family(role)
    font.pixelSize: Tokens.ok ? Tokens.t.type.size[size] : font.pixelSize
    font.weight: Tokens.ok ? Tokens.t.type.weight[weight] : font.weight
    font.letterSpacing: Tokens.ok && spacing !== "" ? Tokens.t.type.letterSpacing[spacing] : 0
    font.features: Tokens.ok ? Tokens.t.type.features : ({})
    lineHeightMode: Text.ProportionalHeight
    lineHeight: Tokens.ok && lineHeightToken !== "" ? Tokens.t.type.lineHeight[lineHeightToken] : 1
    renderType: Text.NativeRendering
}
