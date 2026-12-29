import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), K = r('../data/foreign.js'), W = r('../js/words.js'), E = r('../js/engine.js');
const ids = Object.values(D.items).filter((i) => i.cost === 1600).map((i) => i.id);
const one = (name, description = '', n = 3, optional = null) => E.normalizeBuild({ hero_build: { hero_build_id: 1, hero_id: 19, name: 'x', details: { mod_categories: [{ name, description, optional, mods: ids.slice(0, n).map((ability_id) => ({ ability_id })) }] } } }, D).sections[0];

test('left to right is understood in every language, and so is its opposite', () => {
  for (const t of ['从左往右出', '按顺序购买', '顺出即可', '왼쪽에서 오른쪽으로', '순서대로 구매', 'Em ordem de compra', 'EARLY NA ORDEM >>>', 'Comprar en este orden.', 'Compralos en orden', 'Usually izq-derech', 'De izq. a der.', 'E -> D', 'buy these in this exact order', '左から右に買う', 'Покупать слева направо', 'покупаем по порядку', 'ซื้อจากซ้ายไปขวา']) assert.equal(one('A', t).ordered, true, t);
  for (const t of ['不用按顺序', '顺序随意', '不用顺出', '不一定非要从左到右', 'Não é necessariamente na ordem', 'Em ordem de prioridade', 'na ordem que precisar', 'No seguir en orden', "You don't have to buy things in exact order", 'Not necessarily in order', '순서 상관 없음', '順番は自由', 'порядок не важен', 'в любом порядке']) assert.equal(one('A', t).ordered, false, t);
});
test('how many to buy is understood, but only when it is about the whole section', () => {
  for (const t of ['三选一', '3选1', '選一個', '只出一件', '3개 중 하나', 'どれか一つ', 'один из трёх', 'เลือก 1']) assert.equal(one('A', t).max, 1, t);
  assert.equal(one('A', '三选一', 8).max, null, 'about three of the eight');
  for (const t of ['至少出两件', '至少买2个', '최소 2개', '最低2つ', 'минимум два', 'อย่างน้อย 2']) assert.equal(one('A', t).min, 2, t);
  for (const t of ['最多两件', '최대 2개', 'не более двух', 'ไม่เกิน 2']) assert.equal(one('A', t).max, 2, t);
});
test('do not buy is left out', () => {
  for (const [n, t] of [['别买', ''], ['不要买这些', ''], ['看注释', '别买这个'], ['Не покупать', ''], ['사지 마세요', ''], ['ห้ามซื้อ', '']]) { const b = E.normalizeBuild({ hero_build: { hero_id: 19, details: { mod_categories: [{ name: n, description: t, mods: [{ ability_id: ids[0] }] }] } } }, D); assert.equal(b.sections.length, 0, n + t); }
  assert.ok(one('A', '前期别买太多')); // a remark, not a ban
});
test('core, optional, counter and the part of the match come from the title', () => {
  const E2 = (n, o) => { const s = E.normalizeBuild({ hero_build: { hero_id: 19, details: { mod_categories: [{ name: 'Core', mods: [{ ability_id: ids[5] }] }, { name: n, optional: o, mods: [{ ability_id: ids[0] }] }] } } }, D).sections[1]; return [s.role, s.phase, s.name]; };
  assert.deepEqual(E2('后期核心装'), ['core', 'late', 'Late, core']); assert.deepEqual(E2('中期可选出装'), ['situational', 'mid', 'Mid, optional']);
  assert.deepEqual(E2('克制装备', true).slice(0, 1), ['counter']); assert.deepEqual(E2('Поздняя игра, если нужно').slice(1, 2), ['late']);
  assert.deepEqual(E2('후반 선택'), ['situational', 'late', 'Late, optional']); assert.equal(E2('神秘的东西', true)[2], 'Early optional items', 'an unknown title gets a plain one');
});
test('known texts are shown in English with the original kept, other builds do not change', () => {
  const s = one('三选一', '更推荐前俩个'); assert.equal(s.original, '三选一'); assert.equal(s.note, '更推荐前俩个');
  const long = one('AP大件，出完燃烧，炮台质变。打架宗旨：只见炮台不见人！苟=赢'); assert.equal(long.name, 'Early core items'); assert.match(long.note, /they see the turrets, not you!$/);
  assert.equal(one('左到右').name, 'Left to right'); assert.ok(!('original' in one('Early', 'L-R')));
  assert.deepEqual(W.buildName('[FaxFox Warden]的副本').text, 'Copy of [FaxFox Warden]'); assert.equal(W.buildName('[新名字]的副本').text, 'Copy of 新名字'); assert.equal(W.buildName('Plain').original, '');
  for (const [a, b] of Object.entries(K)) { assert.ok(!W.foreign(b) && b.length > 1 && b.length <= 300, a); }
});
