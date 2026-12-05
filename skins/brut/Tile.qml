import QtQuick

// A pattern tile from scripts/gen-patterns.mjs, repeated over the item (Image.Tile): the level
// edges, the muted slash, the encrypted edge, the urgent hatch, barcodes, dashes.
Image {
    property string pattern: ""
    source: pattern !== "" ? Tokens.pattern(pattern) : ""
    fillMode: Image.Tile
    horizontalAlignment: Image.AlignLeft
    verticalAlignment: Image.AlignTop
    smooth: false
    cache: true
}
