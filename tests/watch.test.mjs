// The part of js/auto.js that talks to the page, with a small stand-in for the page, the desktop app and the voice.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import vm from 'node:vm'; import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), DATA = D.heroes ? D : globalThis.DBH_DATA, { makeNewest } = r('../js/app.js'), COACH = r('../js/coach.js'), ENGINE = r('../js/engine.js'), KNOW = r('../data/knowledge.js');
const code = fs.readFileSync(new URL('../js/auto.js', import.meta.url), 'utf8'), rest = () => new Promise((k) => setImmediate(k));
const HEROES = Object.values(DATA.heroes), OLD = { id: 5000, heroId: HEROES[0].id, sections: [] }, NEW = HEROES[1], build = (id, heroId = NEW.id) => ({ id, heroId, sections: [] });

/** asks = the builds that were asked for, each with yes(build), no() and soon(build). wait(ms) = that much later. */
function page(coach) {
  const on = {}, asks = [], spoken = [], timers = []; let clock = 1e12, n = 0;
  const el = () => ({ classList: { toggle() {} }, setAttribute() {}, append() {}, insertBefore() {}, addEventListener(name, f) { this[name] = f; } }), made = [];
  const g = { state: ENGINE.newState(OLD), open: false };
  const app = { gameBuilds: {}, state: () => g.state, busy: () => g.open, advised: () => ({ next: null, slots: {} }), waiting: () => false, wait() {}, watch() {}, refresh() {}, setPurse() {}, setKillers() {}, setCoach() {}, broker: () => null, next: () => null, seen(t, s) { g.state = s; }, quiet(s) { g.state = s; }, fit: () => 0, lookups: makeNewest(),
    useBuild(b) { g.state = { ...g.state, build: b }; }, buildFor: (heroId, items, again, wanted, soon) => new Promise((yes, no) => { asks.push({ heroId, wanted, yes, no: () => no(new Error('no')), soon }); }) };
  const speech = { cancel() { spoken.push('(cut)'); }, speak(s) { spoken.push(s.text); }, getVoices: () => [{ lang: 'en-US', localService: true, default: true }], addEventListener() {} };
  const w = { DBH_APP: app, DBH_DATA: DATA, DBH_ENGINE: ENGINE, DBH_KNOWLEDGE: KNOW, DBH_COACH: { ...COACH, ...coach }, speechSynthesis: speech, __TAURI__: { event: { listen: (name, f) => { on[name] = f; return Promise.resolve(); } }, core: { invoke: () => Promise.resolve() } } };
  const NOW = class extends Date { static now() { return clock; } };
  vm.runInNewContext(code, { window: w, document: { createElement: () => { const e = el(); made.push(e); return e; }, body: { prepend() {} } }, localStorage: { getItem: () => null, setItem() {} }, Date: NOW, SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    setTimeout: (f, ms) => { timers.push({ id: ++n, at: clock + ms, f }); return n; }, clearTimeout: (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); }, console });
  const wait = async (ms) => { const end = clock + ms; for (;;) { await rest(); const t = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!t) break; clock = t.at; timers.splice(timers.indexOf(t), 1); t.f(); } clock = end; await rest(); };
  return { g, app, asks, spoken, made, wait, emit: (name, payload) => on[name]({ payload }) };
}
/** You pick another build in the game, so the app looks that one up. */
const choose = (p, id, hero = NEW) => { p.emit('last-builds', { x: 1 }); p.emit('last-builds', { x: 1, [hero.code]: id }); return p.asks.at(-1); };

test('a build you picked by hand stays when a lookup that was still out fails', async () => {
  const p = page(), ask = choose(p, 7000), mine = build(8000, OLD.heroId);
  p.g.state = { ...p.g.state, build: mine }; ask.no(); await p.wait(60000);
  assert.equal(p.asks.length, 1, 'no new lookup'); assert.equal(p.g.state.build, mine);
  const q = page(); choose(q, 7000).no(); await q.wait(1); assert.equal(q.asks.length, 2, 'without a choice of yours it takes a public one');
});
test('a saved build that turns out to be the answer is still checked against your items later', async () => {
  const p = page(), foes = HEROES.slice(12, 18).map((h) => ({ hero: h.id, souls: 8 })), team = [NEW, ...HEROES.slice(2, 7)].map((h, i) => ({ hero: h.id, souls: 8, me: i === 0 }));
  const items = Object.values(DATA.items).filter((i) => i.tier === 1 && !i.components.length).slice(0, 4).map((i) => i.id), look = () => p.emit('reading', { left: team, right: foes, enemy: 'right', items, maybe: [], free: 5, locked: 3, shop: false, purse: null, damage: null });
  for (let i = 0; i < 8 && !p.asks.length; i++) { look(); await p.wait(4500); }
  const saved = build(9000), ask = p.asks[0]; assert.equal(ask.heroId, NEW.id); ask.soon(saved); assert.equal(p.g.state.build, saved); ask.yes(saved); await p.wait(1);
  for (let i = 0; i < 12 && p.asks.length < 2; i++) { look(); await p.wait(4500); }
  assert.ok(p.g.state.owned.length >= 4); assert.equal(p.asks.length, 2, 'your items do not fit it, so it looks once more');
  // The same, but now you picked that build yourself.
  const q = page(); for (let i = 0; i < 8 && !q.asks.length; i++) { q.emit('reading', { left: team, right: foes, enemy: 'right', items: [], maybe: [], free: 9, locked: 3, shop: false, purse: null, damage: null }); await q.wait(4500); }
  q.asks[0].soon(saved); q.asks[0].yes(saved); await q.wait(1); q.g.state = { ...q.g.state, byHand: true };
  for (let i = 0; i < 12; i++) { q.emit('reading', { left: team, right: foes, enemy: 'right', items, maybe: [], free: 5, locked: 3, shop: false, purse: null, damage: null }); await q.wait(4500); }
  assert.ok(q.g.state.owned.length >= 4); assert.equal(q.asks.length, 1, 'your own choice stays');
});
test('a build that is found while you have a window of the app open comes in when you close it', async () => {
  const p = page(), ask = choose(p, 7000), found = build(7000); p.g.open = true; ask.yes(found); await p.wait(5000); assert.equal(p.g.state.build, OLD, 'not under your hands');
  p.g.open = false; await p.wait(2000); assert.equal(p.g.state.build, found);
  const q = page(), late = choose(q, 7000), mine = build(8000); q.g.open = true; late.yes(found); await q.wait(3000); q.app.lookups.drop(); q.g.state = { ...q.g.state, build: mine }; q.g.open = false; await q.wait(5000); assert.equal(q.g.state.build, mine, 'your own choice in that window goes first');
});
test('a sentence that can wait lets the one before it finish, an urgent one does not', async () => {
  let heard = {}; const p = page({ makeCoach: () => ({ step: () => heard }) }), r = { left: [], right: [], enemy: null, items: [], maybe: [], shop: false, purse: null, damage: null };
  const say = async (say, urgent, ms) => { heard = { ring: true, urgent, say }; p.emit('reading', r); await p.wait(ms); };
  await say('One.', true, 3000); p.spoken.length = 0;
  await say('Two.', false, 3000); await say('Three.', true, 3000); assert.deepEqual(p.spoken, ['Two.', '(cut)', 'Three.']);
  p.spoken.length = 0; await p.wait(60000); await say('Four.', false, 1000); assert.deepEqual(p.spoken, ['(cut)', 'Four.'], 'a voice that got stuck starts again');
});
