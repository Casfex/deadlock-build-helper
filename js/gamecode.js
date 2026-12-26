/* Turns a build into the text Deadlock understands: Build Browser, Create new Build, the button "Paste Build". The game makes the same text with "Copy to Clipboard":
   the build as a protobuf message, packed as zstd, written as base64. */
(function (g) {
  'use strict';
  const utf8 = (s) => [...new TextEncoder().encode(s)];
  /** A whole number the way protobuf writes it; negative ones take ten bytes. */
  function varint(n) { let v = BigInt.asUintN(64, BigInt(n)); const out = []; do { const b = Number(v & 127n); v >>= 7n; out.push(v ? b | 128 : b); } while (v); return out; }
  const int = (field, n) => [...varint(field << 3), ...varint(n)];
  const bytes = (field, list) => [...varint(field << 3 | 2), ...varint(list.length), ...list], text = (field, s) => bytes(field, utf8(s));
  const float = (field, x) => [...varint(field << 3 | 5), ...new Uint8Array(new Float32Array([x]).buffer)];

  /** order = ability ids, first time = unlock, then upgrade 1, 2 and 3 (js/skills.js). target(itemId) = the ability an item goes on, or nothing. */
  function message(build, { name, about, order = [], target = () => null, now = 0 }) {
    const parts = build.sections.filter((s) => s.items.length).map((s) => bytes(1, [
      ...s.items.flatMap((id) => { const on = target(id); return bytes(1, [...int(1, id), ...(on ? int(5, on) : [])]); }),
      ...text(2, s.name), ...text(3, s.note || ''), ...float(4, Math.max(300, s.items.length * 90 + 29)), ...float(5, 171), ...(s.role === 'core' ? [] : int(6, 1))]));
    const seen = {}, steps = order.map((id) => { const tier = seen[id] = seen[id] === undefined ? 0 : seen[id] + 1; return bytes(1, [...int(1, id), ...int(2, tier ? 1 : 2), ...int(3, -[1, 1, 2, 5][tier])]); });
    // The build number may be anything but 0: with 0 the game does nothing at all, without a word (tried in the game, December 2026).
    return [...int(1, 1), ...int(2, build.heroId), ...int(3, 0), ...int(4, now), ...text(5, name), ...text(6, about), ...int(7, 0), ...int(8, 0), ...int(9, 0),
      ...bytes(10, [...parts.flat(), ...(steps.length ? bytes(2, steps.flat()) : [])])];
  }
  /** A zstd frame that holds the bytes as they are: valid for every reader, and no packing code needed. */
  function frame(list) {
    const n = list.length; if (n < 256 || n > 65791) throw new Error('a build of ' + n + ' bytes does not fit');
    const size = n - 256, block = n << 3 | 1; // one last block, not compressed
    return [0x28, 0xb5, 0x2f, 0xfd, 0x60, size & 255, size >> 8, block & 255, block >> 8 & 255, block >> 16, ...list];
  }
  const X = { message, code: (build, more) => btoa(frame(message(build, more)).map((b) => String.fromCharCode(b)).join('')) };
  g.DBH_GAMECODE = X;
  if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);
