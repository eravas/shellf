// Pure: keyboard selection among named things on a plate (Astrolabe.qml, BluetoothVolvelle.qml).

// The name after `selected` in `names`, delta +1 or -1. From nothing selected: the first or the
// last. Past either end: "" (so Tab moves on to what follows the plate), or round if `wrap`.
export function stepName(names, selected, delta, wrap) {
  const n = names.length;
  const at = names.indexOf(selected);
  let i = at < 0 ? (delta > 0 ? 0 : n - 1) : at + delta;
  if (wrap && n > 0) i = (i + n) % n;
  return i >= 0 && i < n ? names[i] : "";
}
