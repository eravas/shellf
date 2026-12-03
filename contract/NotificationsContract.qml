import QtQuick
import "notifications.mjs" as C

// Per-item actions carry their exact argument, so the generic invoke()/validate() applies.
Contract {
    name: "notifications"
    required property var input   // NotificationModel.value
    required property var cfg     // config.notifications
    out: C.derive(input, cfg)
}
