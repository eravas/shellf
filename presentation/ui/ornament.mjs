// Pure: the decor tile's ornament (Decor.qml), a line of characters: ┼──•──┤ ◊ ├──•──┼
// Only characters IBM Plex Mono has, so every one is as wide as the next and the line joins up.
const MIDDLE = "┤ ◊ ├", ARM = "──•──┼";

// At most `n` characters, the same on both sides, each side ending on a mark.
export function rule(n) {
  const room = Math.floor((n - MIDDLE.length) / 2);
  if (room < 0) return "";
  const arm = ARM.repeat(Math.ceil(room / ARM.length)).slice(0, room).replace(/─+$/, "");
  return arm.split("").reverse().join("") + MIDDLE + arm;
}
