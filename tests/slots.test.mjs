import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
import { review } from '../sim/review.mjs';
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), S = r('../data/skills.js'), I = r('../data/imbue.js'), E = r('../js/engine.js'), { openSlots } = r('../js/auto.js'), { makeCoach } = r('../js/coach.js');
const K = { ...r('../data/knowledge.js'), ...r('../data/evidence.js') }, id = (name) => Object.values(D.items).find((i) => i.name === name).id;

test('a slot stays closed while its padlock shows up now and then, and opens when it stays away', () => {
  assert.equal(openSlots([]), 12);
  assert.equal(openSlots([3, 3, 3, 3]), 9);
  assert.equal(openSlots([1, 0, 0, 0, 1, 0, 0, 1, 0, 0]), 11);
  assert.equal(openSlots([3, 3, 3, 3, 2, 2, 2, 2]), 10);
  assert.equal(openSlots([1, 1, 1, 1, 0, 0, 0, 0]), 12);
  assert.equal(openSlots([0, 0, 1, 0, 0]), 12); // seen once: a mistake
});
test('with 9 slots full of parts for later, the advice goes on and names what to sell', () => {
  const parts = ['Improved Spirit', 'Spirit Lifesteal', 'Mystic Shot', 'Extra Spirit', 'Extra Stamina', 'Grit', 'Mystic Burst', 'Restorative Shot', 'Extra Health'].map(id);
  const sec = (name, phase, items) => ({ name, note: '', phase, role: 'core', max: null, min: 0, ordered: true, items });
  const build = { id: 1, name: 'x', heroId: 76, source: 'online', sections: [sec('A', 'early', parts), sec('B', 'late', [id('Juggernaut'), id('Leech'), id('Boundless Spirit')])] };
  let s = { ...E.newState(build), owned: parts, slots: 9 }, sold = 0;
  for (let i = 0; i < 12; i++) {
    const a = E.recommend(s, D, K); if (!a.next) break;
    if (a.slots.sell) { sold++; assert.ok(D.items[a.slots.sell].cost < D.items[a.next.itemId].cost); s = E.sell(s, a.slots.sell); }
    s = { ...E.buy(s, a.next.itemId, D), slots: 9 };
    assert.ok(s.owned.length <= 9);
  }
  assert.ok(sold >= 1); for (const n of ['Juggernaut', 'Leech', 'Boundless Spirit']) assert.ok(s.owned.includes(id(n)), n);
});
test('what you just bought is not the thing to sell', () => {
  const held = ['Surge of Power', 'Juggernaut', 'Indomitable', 'Spirit Snatch', 'Toxic Bullets', 'Torment Pulse', 'Stamina Mastery', 'Metal Skin', 'Rapid Recharge'].map(id).reverse();
  const build = { id: 1, name: 'x', heroId: 76, source: 'online', sections: [{ name: 'A', note: '', phase: 'late', role: 'core', max: null, min: 0, ordered: true, items: [id('Boundless Spirit')] }] };
  const s = { ...E.newState(build), owned: held, slots: 9, phase: 'late', history: held.map((itemId) => ({ itemId, consumed: [] })) }, a = E.recommend(s, D, K);
  assert.ok(a.slots.sell); assert.ok(!held.slice(-2).includes(a.slots.sell));
});
test('an item that goes on an ability always gets one: from the build, or from popular builds', () => {
  const surge = id('Surge of Power'), build = { heroId: 76 }, usual = I.choose(build, surge);
  assert.equal(usual.from, 'builds'); assert.equal(I.choose({ ...build, imbue: { [surge]: 5 } }, surge).ability, 5); assert.equal(I.choose(build, id('Metal Skin')), null);
  for (const h of Object.keys(S.best)) for (const i of I.items) { const t = I.choose({ heroId: Number(h) }, i); assert.ok(S.best[h].order.includes(t.ability), h + ' ' + i); assert.ok(S.names[t.ability]); }
});
test('the ability the author chose is read from a build, and the alert names it', () => {
  const surge = id('Surge of Power'), mods = [{ ability_id: surge, imbue_target_ability_id: 77 }, { ability_id: id('Metal Skin'), imbue_target_ability_id: null }];
  assert.deepEqual(E.normalizeBuild({ hero_build_id: 1, name: 'x', hero_id: 76, details: { mod_categories: [{ name: 'A', mods }] } }, D).imbue, { [surge]: 77 });
  let t = 1e9; const c = makeCoach(D, () => t * 1000), out = { says: [], purse: 5000, me: 76, state: { enemies: [], owned: [], build: { name: 'x' } } }; let x;
  for (let i = 0; i < 3; i++) { t += 5; x = c.step({ shop: false, damage: null }, out, { id: surge, name: 'Surge of Power', pay: 3200, sell: 'Grit', on: 'Jar of Dead' }); }
  assert.match(x.message.text, /sell Grit, then buy Surge of Power \(put it on Jar of Dead\)/);
});
test('the match review compares only with your own item bar, and counts deaths and purchases', () => {
  const [a, b] = [id('Grit'), id('Extra Spirit')], side = (me) => [1, 2, 3, 4, 6, me].map((h) => [h, 5]);
  const look = (n, o) => ({ t: `00:00:${String(n).padStart(2, '0')}`, at: n, left: side(76), right: side(7), enemy: 'right', items: [a], maybe: [], purse: 100, me: 76, dead: false, says: [], owned: [a], problems: [], advice: { item: b }, build: 1, ...o });
  const q = review([look(0), look(5), look(10, { left: side(null), items: [b] }), look(15, { dead: true, damage: { gun: 1, spirit: 9 }, items: [b] }), look(20, { owned: [a, b], items: [a, b], says: ['Saw you buy Extra Spirit'] })]);
  assert.deepEqual([q.checked, q.right, q.deaths.length, q.buys.length, q.buys[0].followed, q.byHand.length], [3, 3, 1, 1, true, 0]);
});
test('the match review does not call a purchase missed when the look before saw it, or when your souls came right back', () => {
  const [a, b] = [id('Grit'), id('Spirit Resilience')], g = (o) => ({ t: '00:00:16', drop: 1, before: 3627, purse: 437, items: [a, b], maybe: [id('Stalker')], shop: false, did: null, ...o });
  const look = (n, o) => ({ t: `00:00:${String(n).padStart(2, '0')}`, at: n, left: [], right: [], items: [a], maybe: [], purse: 3627, me: 76, dead: false, shop: true, says: [], owned: [a], problems: [], build: 1, ...o });
  const have = { items: [a, b], owned: [a, b], purse: 437 }, told = { ...have, says: ['Saw you buy Spirit Resilience'] }, drop = (...looks) => review(looks).drops[0];
  assert.equal(drop(look(10), look(15, told), look(20, { ...have, glances: [g()] })).later, b, 'the shop hid your souls, so the drop came after the purchase');
  assert.equal(drop(look(10), look(15), look(20, { purse: 437, glances: [g()] })).later, null, 'nothing was seen');
  assert.equal(drop(look(10, told), look(15, { ...have, purse: 3627 }), look(20, { ...have, glances: [g()] })).later, null, 'that was another purchase');
  const wrong = drop(look(10), look(15), look(20, { glances: [g({ purse: 3 }), g({ purse: 3640 })] })); assert.equal(wrong.back, true); assert.equal(wrong.later, null);
  assert.equal(drop(look(10), look(15), look(20, { purse: 437, glances: [g(), g({ purse: 447 })] })).back, false);
});
test('the match review counts a wrong list only for as long as your own item bar was in view', () => {
  const [a, b] = [id('Grit'), id('Extra Spirit')], at = (n, o) => ({ t: '00:00:00', at: n, left: [], right: [], items: [a], maybe: [], purse: 100, me: 76, dead: false, shop: true, says: [], owned: [a], problems: [], build: 1, ...o });
  const dead = Array.from({ length: 20 }, (_, i) => at(10 + i * 5, { dead: true, shop: false })), wrong = (looks) => review(looks).wrong.map((w) => [w.id, w.seconds]);
  assert.deepEqual(wrong([at(0), at(5, { items: [a, b] }), ...dead, at(110)]), [], 'one wrong look, then dead for a while');
  assert.deepEqual(wrong([at(0), at(5, { items: [b] }), at(10, { items: [], shop: false }), at(300, { items: [], shop: false })]), [], 'one look at a menu when the match is over');
  assert.deepEqual(wrong([0, 5, 10, 15, 20, 25].map((n) => at(n, { items: [a, b] })).concat(at(30))), [[b, 30]]);
});
