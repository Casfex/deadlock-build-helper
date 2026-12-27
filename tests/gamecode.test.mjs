// The text for "Paste Build" in the game, checked against one the game made itself.
import test from 'node:test'; import assert from 'node:assert/strict'; import zlib from 'node:zlib'; import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), { code } = r('../js/gamecode.js'), D = r('../data/game-data.js'), SKILLS = r('../data/skills.js'), { choose } = r('../js/skills.js'), IMBUE = r('../data/imbue.js');
// "Copy to Clipboard" on the standard build of Seven, December 2026.
const REAL = 'KLUv/WA0Ar0NAEQUCOoHEAIYACDC4uLMBiodQ29weSBvZiBbRGVmYXVsdCBTZXZlbiBCdWlsZF0yKCNDaXRhZGVsX0hlcm9zX0Rlc2M4AEAASABSxQUKdwoKCMm0y+EDEgAgYgoICIS1o8UKIGMKBgiZjdDNA5DV4fsIzb7+iA4KDAiH6eHnAiib4PD7k77m1Azmmv2hAxIdRWFybHlHYW1lGgAlMzM7RC0AACtDCoABCgUIpZzEqruo4Aftj7j/CijN142BAgoKCILP09kJYKfn844Jnv/5lQfw5a73AoObxegEBgjUnZGTDBIbTWlkNLNRdOGK75wDChAI+IeUowwAl+epuQSDpvCPCvaHqLQDwY24sQmG8K2ZC7+1rusBEhxMYXRlAIAS0AIKEwgQAhj/AQEQAgHDsruABNDBhNcH/vv++1i+2LMRWFiRoLYWNCigSIbKDoGREkhSIgkqEIk6jAEukiJwKYAXVoN5gSqwv2OYV5a6gSoNAgRtKJcx+rvbEMMzCigEzQs/wDlCcJpp6Kl3utKusnB+25jlDOwQQ65X89ybfOWiRoOX+ERCJsTOaGGBvW6nFa/m2xaTswc=';
const unpack = zlib.zstdDecompressSync, skip = !unpack && 'this Node cannot read zstd';

/** Reads a protobuf message as [[field, value]]: numbers, floats, or the bytes of a part. */
function read(b) {
  let i = 0; const out = [], num = () => { let v = 0n, s = 0n; for (;;) { const c = b[i++]; assert.ok(c !== undefined, 'cut short'); v |= BigInt(c & 127) << s; if (!(c & 128)) return Number(BigInt.asIntN(64, v)); s += 7n; } };
  while (i < b.length) { const k = num(), field = k >> 3, kind = k & 7;
    if (kind === 0) out.push([field, num()]); else if (kind === 5) { out.push([field, b.readFloatLE(i)]); i += 4; } else { assert.equal(kind, 2); const n = num(); assert.ok(i + n <= b.length); out.push([field, b.subarray(i, i + n)]); i += n; } }
  return out;
}
const all = (m, f) => m.filter((x) => x[0] === f).map((x) => x[1]), one = (m, f) => all(m, f)[0];
function build(text) {
  const m = read(unpack(Buffer.from(text, 'base64'))), d = read(one(m, 10));
  assert.ok(one(m, 1) > 0, 'the game ignores a build with number 0'); return { heroId: one(m, 2), name: one(m, 5).toString(), about: one(m, 6).toString(),
    parts: all(d, 1).map(read).map((c) => ({ name: one(c, 2).toString(), items: all(c, 1).map(read).map((x) => [one(x, 1), one(x, 5) || null]), size: [one(c, 4), one(c, 5)], optional: !!one(c, 6) })),
    order: all(read(one(d, 2)), 1).map(read).map((x) => [one(x, 1), one(x, 2), one(x, 3)]) };
}

test('the same build gives the same content as the text of the game', { skip }, () => {
  const real = build(REAL), on = new Map(real.parts.flatMap((p) => p.items));
  const mine = build(code({ heroId: real.heroId, sections: real.parts.map((p) => ({ name: p.name, role: 'core', items: p.items.map((x) => x[0]) })) }, { name: real.name, about: real.about, order: real.order.map((x) => x[0]), target: (id) => on.get(id) }));
  assert.equal(real.heroId, 2); assert.deepEqual(real.parts.map((p) => p.items.length), [8, 9, 8]);
  for (const x of [real, mine]) x.parts.forEach((p) => { p.size = null; });
  assert.deepEqual(mine, real);
});
test('the standard build becomes a whole text', { skip }, () => {
  for (const x of [{ heroId: D.defaultBuild.heroId, build: D.defaultBuild }]) {
    const b = build(code(x.build, { name: x.build.name, about: 'Test', order: choose(x.build, SKILLS).steps.map((s) => s.id), target: (id) => (IMBUE.choose(x.build, id) || {}).ability }));
    assert.equal(b.heroId, x.heroId); assert.deepEqual(b.parts.map((p) => p.items.map((i) => i[0])), x.build.sections.map((s) => s.items)); assert.deepEqual(b.parts.map((p) => p.optional), x.build.sections.map((s) => s.role !== 'core'));
    assert.equal(b.order.length, 16); assert.equal(b.order.filter((o) => o[1] === 2 && o[2] === -1).length, 4);
  }
});
