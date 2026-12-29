import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), F = r('../js/fresh.js'), DAY = 86400, now = 1.8e9, iso = (t) => new Date(t * 1000).toISOString();

test('scores are only refreshed after a big update or when they are old', () => {
  assert.equal(F.since(now - 5 * DAY, [iso(now - 80 * DAY)], now), null);
  const x = F.since(now - 5 * DAY, [iso(now - 80 * DAY), iso(now - 2 * DAY)], now); assert.equal(x.update, now - 2 * DAY); assert.equal(x.from, now - 2 * DAY);
  assert.equal(F.since(now - 5 * DAY, [iso(now + DAY)], now), null); // announced, not out yet
  assert.equal(F.since(now - 40 * DAY, [], now).update, null);
  assert.equal(F.since(now - 40 * DAY, [iso(now - 30 * DAY)], now).from, now - 14 * DAY);
});
test('sure new results count more than unsure ones, and few purchases not at all', () => {
  const row = (item_id, wpa, standard_error, purchases = 5000) => ({ item_id, wpa, standard_error, purchases }), known = { 1: 1, 2: 1, 3: 1, 4: 1 };
  const { own, used } = F.blend({ 1: 0, 2: 0, 3: 1 }, [row(1, 4, 0.2), row(2, -4, 5), row(3, 9, 0.2, 20), row(9, 5, 0.2)], known);
  assert.equal(used, 2); assert.ok(own[1] > 3); assert.ok(own[2] < 0 && own[2] > -1); assert.equal(own[3], 1); assert.equal(own[9], undefined);
});
test('a general shift in the numbers changes nothing between items', () => {
  const { own } = F.blend({ 1: 1, 2: -1 }, [1, 2].map((i) => ({ item_id: i, wpa: (i === 1 ? 1 : -1) + 5, standard_error: 0.3, purchases: 1000 })), { 1: 1, 2: 1 });
  assert.deepEqual(own, { 1: 1, 2: -1 });
});
test('an unreadable list of updates is the same as none', () => {
  for (const x of [{ error: 'busy' }, 'busy', null]) assert.equal(F.since(now - 5 * DAY, x, now), null);
});
