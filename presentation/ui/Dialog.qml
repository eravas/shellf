pragma ComponentBehavior: Bound

import QtQuick

// Polkit and storage-unlock dialog view (host SecretDialog keeps window, keys, and SecretField).
Item {
    id: dlg
    required property var contract   // polkit or storage (facade: no invoke)
    required property var ui
    required property var handle
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.dialog : null
    readonly property var c: tk ? tk.color : null
    readonly property bool storage: contract.name === "storage"
    readonly property var d: contract.detail ?? ({})
    readonly property var u: storage ? d.unlock ?? { key: "", state: "", error: "" } : null
    readonly property var vol: storage ? (d.volumes ?? []).find(v => v.key === u.key) ?? null : null
    readonly property bool retry: storage ? (u.error ?? "") !== "" : contract.state === "retry"
    readonly property bool checking: storage ? u.state === "checking" : contract.state === "checking"
    readonly property Item secretSlot: fieldSlot
    readonly property var secretStyle: ({
        color: c ? c.panelInk : "transparent",
        font: Qt.font({ family: Tokens.family("ui"), pixelSize: tk ? tk.type.size.panelBody : 0 }),
        padX: sp ? sp.fieldPadX : 0,
    })

    implicitWidth: sp ? sp.width : 0
    implicitHeight: plate.implicitHeight

    Plate {
        id: plate
        anchors { left: parent.left; right: parent.right }
        fill: "panel"
        hasOverrideBorder: true
        overrideBorderColor: dlg.c ? (dlg.retry ? dlg.c.critical : fillColor) : "transparent"
        clip: true

        Item {
            width: parent.width
            height: col.implicitHeight + (dlg.sp ? dlg.sp.pad + dlg.sp.pad : 0)
            SurfaceFill {
                visible: dlg.retry
                anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                width: dlg.tk ? dlg.tk.edge.expanded : 0
                topLeftRadius: plate.radius
                bottomLeftRadius: plate.radius
                fillColor: dlg.c ? dlg.c.warning : "transparent"
                pattern: dlg.tk ? dlg.tk.decor.indicator.warning : "none"
                patternColor: dlg.c ? dlg.c.warningInk : "transparent"
            }
            Column {
                id: col
                x: dlg.sp ? dlg.sp.pad : 0
                y: x
                width: parent.width - x - x
                spacing: dlg.sp ? dlg.sp.gap : 0

                BText {
                    role: "display"; size: "dialogTitle"; weight: "regular"
                    color: dlg.c ? dlg.c.panelInk : "transparent"
                    text: dlg.storage ? "Unlock volume" : "Authenticate"
                }
                BText {
                    width: col.width
                    wrapMode: Text.Wrap
                    textFormat: Text.PlainText
                    role: "ui"; size: "panelBody"; weight: "medium"
                    color: dlg.c ? dlg.c.panelInk : "transparent"
                    text: dlg.storage ? (dlg.vol ? `${dlg.vol.label} · ${dlg.vol.sizeText} · LUKS` : dlg.u.key) : (dlg.d.message || "(no message)")
                }
                BText {
                    visible: !dlg.storage && text !== ""
                    width: col.width
                    elide: Text.ElideMiddle
                    role: "mono"; size: "code"
                    color: dlg.c ? dlg.c.panelSub : "transparent"
                    text: dlg.storage ? "" : dlg.d.actionId ?? ""
                }
                BText {
                    visible: dlg.retry
                    width: col.width
                    wrapMode: Text.Wrap
                    role: "mono"; size: "code"; weight: "bold"
                    color: dlg.c ? dlg.c.critical : "transparent"
                    text: dlg.storage ? `${(dlg.u.error ?? "").toUpperCase()}. TRY AGAIN.`
                        : dlg.d.failures > 1 ? `WRONG PASSWORD (${dlg.d.failures} TRIES). TRY AGAIN.` : "WRONG PASSWORD. TRY AGAIN."
                }
                BText {
                    visible: !dlg.storage && (dlg.d.info ?? "") !== ""
                    width: col.width
                    wrapMode: Text.Wrap
                    textFormat: Text.PlainText
                    role: "ui"; size: "panelSub"; weight: "regular"
                    color: dlg.c ? (dlg.d.infoIsError ? dlg.c.critical : dlg.c.panelSub) : "transparent"
                    text: dlg.d.info ?? ""
                }
                Rectangle {
                    width: col.width
                    height: dlg.sp ? dlg.sp.fieldHeight : 0
                    radius: dlg.tk ? dlg.tk.radius.small : 0
                    color: dlg.c ? dlg.c.fillRecess : "transparent"
                    border.width: !dlg.tk ? 0 : dlg.ui.fieldFocused ? dlg.tk.space.panel.focusRing : dlg.tk.border.row
                    border.color: !dlg.c ? "transparent" : dlg.retry ? dlg.c.critical : dlg.ui.fieldFocused ? dlg.c.accent : dlg.c.panelItemBorder
                    opacity: dlg.ui.canSubmit || dlg.checking ? 1 : (dlg.tk ? dlg.tk.space.panel.disabledOpacity : 1)
                    Item { id: fieldSlot; anchors.fill: parent }
                    BText {
                        visible: dlg.ui.empty
                        anchors { left: parent.left; leftMargin: dlg.sp ? dlg.sp.fieldPadX : 0; verticalCenter: parent.verticalCenter }
                        role: "mono"; size: "code"
                        color: dlg.c ? dlg.c.panelSub : "transparent"
                        text: dlg.checking ? "CHECKING…" : dlg.storage ? "PASSPHRASE" : !dlg.storage && dlg.contract.state === "waiting" ? "STARTING…" : (dlg.d.prompt || "PASSWORD").toUpperCase()
                    }
                }
                Row {
                    spacing: dlg.sp ? dlg.sp.gap : 0
                    Repeater {
                        model: [{ id: "cancel", label: "CANCEL" }, { id: "submit", label: dlg.storage ? "UNLOCK" : "AUTHENTICATE" }]
                        Rectangle {
                            id: btn
                            required property var modelData
                            readonly property bool submit: modelData.id === "submit"
                            readonly property bool usable: !submit || dlg.ui.canSubmit
                            readonly property bool focused: dlg.ui.focus === modelData.id
                            width: label.implicitWidth + (dlg.sp ? dlg.sp.buttonPadX + dlg.sp.buttonPadX : 0)
                            height: dlg.sp ? dlg.sp.buttonHeight : 0
                            radius: dlg.tk ? dlg.tk.radius.small : 0
                            color: !dlg.c ? "transparent" : submit ? dlg.c.notice : dlg.c.panelItem
                            border.width: !dlg.tk ? 0 : focused ? dlg.tk.space.panel.focusRing : dlg.tk.border.row
                            border.color: !dlg.c ? "transparent" : focused ? dlg.c.accent : dlg.c.panelItemBorder
                            opacity: usable ? 1 : (dlg.tk ? dlg.tk.space.panel.disabledOpacity : 1)
                            BText {
                                id: label
                                anchors.centerIn: parent
                                role: "mono"; size: "button"; weight: "bold"
                                color: !dlg.c ? "transparent" : btn.submit ? dlg.c.noticeInk : dlg.c.panelInk
                                text: btn.modelData.label
                            }
                            MouseArea {
                                anchors.fill: parent
                                onClicked: btn.submit ? dlg.handle.submit() : dlg.handle.cancel()
                            }
                        }
                    }
                }
                BText {
                    width: col.width
                    wrapMode: Text.Wrap
                    role: "mono"; size: "code"
                    color: dlg.c ? dlg.c.panelSub : "transparent"
                    text: dlg.storage ? "ENTER UNLOCKS AND MOUNTS · ESC CANCELS"
                        : `ENTER AUTHENTICATES · ESC CANCELS · ${Math.round((dlg.d.timeoutMs ?? 0) / 1000)} S`   // token-lint: allow (ms to s)
                }
            }
        }
    }
}
