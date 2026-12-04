import QtQuick

// The launcher's query field: SecretField's mechanism without secrecy (Stage 10d). The host
// draws it over the view's `querySlot`, owns the keys and sends the text to the contract.
SecretField {
    secret: false
}
