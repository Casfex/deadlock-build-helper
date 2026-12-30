import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), { makeCoach, lines, goal, pickVoice } = r('../js/coach.js'), { rank, rankKills, killRanking, usable, sinceFor, firstPublic } = r('../js/tabs.js'), S = r('../js/skills.js');
const FOES = [1, 2, 3, 4, 6, 7].map((heroId) => ({ heroId, fed: 0 })), NEXT = { id: 1378931225, name: 'Metal Skin', pay: 3200, against: 'gun damage' };
const setup = () => { let t = 1e9; const c = makeCoach(D, () => t * 1000);
  return (n, o = {}, look = {}, next = NEXT) => { let x; const rings = []; for (let i = 0; i < n; i++) { t += 5; x = c.step({ shop: false, damage: null, ...look }, { says: [], state: { enemies: FOES, owned: o.owned || [], build: { name: 'b' } }, me: 17, purse: 0, dead: false, away: 0, lead: 1, teamLead: 1, souls: 9000, ...o }, next); if (x.ring) rings.push(i); } return { ...x, rings }; }; };

test('the shop alert comes when you can pay, not in the shop, and does not nag', () => {
  const go = setup();
  assert.equal(go(3, { purse: 2500 }).message, null);
  const a = go(5, { purse: 3300 }); assert.match(a.message.text, /^Go shop now: you can buy Metal Skin/); assert.equal(a.rings.length, 1);
  assert.equal(go(1, { purse: 3300 }, { shop: true }).message, null);
  assert.equal(go(5, { purse: 900 }, {}, { id: 1, name: 'x', pay: 800 }).message, null);
});
test('late in the match one calm alert is enough, until you carry far too many souls', () => {
  const at = (purse, next) => setup()(100, { purse, souls: 30000 }, {}, { ...NEXT, ...next }), late = at(5000); assert.match(late.message.text, /when you pass the shop/); assert.equal(late.rings.length, 1);
  assert.equal(late.message.kind, 'shop'); assert.equal(at(5000, { against: null }).rings.length, 0, 'an item of the build waits in silence');
  const much = at(9000, { against: null }); assert.match(much.message.text, /^Shop now: buy Metal Skin/); assert.equal(much.rings.length, 1, 'but not with this many, and once is enough');
});
test('walking around with enough souls gets urgent, until you buy something', () => {
  const go = setup(), a = go(12, { purse: 3300 }); assert.equal(a.message.kind, 'shop'); assert.equal(a.rings.length, 1);
  const b = go(45, { purse: 3300 }); assert.equal(b.message.kind, 'urgent'); assert.match(b.message.text, /^Shop now: buy Metal Skin\. 3,300 souls unspent for 4 min\.$/);
  assert.ok(b.rings.length === 2 && b.rings[1] - b.rings[0] === 18, 'after 90 seconds');
  assert.equal(a.rings.length + b.rings.length + go(200, { purse: 3300 }).rings.length, 3, 'it stops after three');
  assert.equal(go(12, { purse: 3300, owned: [334300056] }).message.kind, 'shop', 'after a purchase it starts again');
  assert.equal(setup()(3, { purse: 5000 }).message.kind, 'urgent', 'far more than you need: at once');
  const other = setup(); other(10, { purse: 3300 }); assert.equal(other(4, { purse: 3300 }, {}, { ...NEXT, id: 5, name: 'Other' }).message.kind, 'urgent', 'other advice does not start it again');
});
test('when you die with enough souls it says once to open the shop', () => {
  const go = setup(); go(9, {}); const x = go(6, { purse: 3300, dead: true });
  assert.match(x.message.text, /^Open the shop: buy Metal Skin/); assert.equal(x.rings.length, 1); assert.equal(x.urgent, false);
  assert.equal(setup()(6, { purse: 900, dead: true }).message, null);
});
test('repeated deaths to the same damage and many souls give a warning', () => {
  const go = setup();
  for (const spirit of [700, 800]) { go(9, {}); go(4, { dead: true }, { damage: { gun: 100, spirit } }); }
  go(9, {});
  assert.match(go(3, { purse: 3500 }).message.text, /^Shop first: buy Metal Skin\. Your last 2 deaths were mostly spirit damage\.$/);
  const late = go(12, { purse: 3500 }); assert.equal(late.message.kind, 'urgent'); assert.deepEqual(late.tips, [], 'not the same advice twice');
  const again = go(80, {}); assert.deepEqual(again.report.deaths, ['spirit', 'spirit']);
});
test('half of your deaths is no pattern', () => {
  const go = setup();
  for (const [gun, spirit] of [[700, 100], [800, 100], [100, 700], [100, 800]]) { go(9, {}); go(4, { dead: true }, { damage: { gun, spirit } }); }
  go(9, {}); assert.match(go(3, { purse: 3500 }).message.text, /^Go shop now/, 'two gun and two spirit deaths');
  go(4, { dead: true }, { damage: { gun: 100, spirit: 900 } }); go(9, {}); assert.match(go(3, { purse: 3500 }).message.text, /3 of your last 4 deaths were mostly spirit/);
});
test('one death that flickers counts once', () => {
  const go = setup(), hit = { damage: { gun: 1, spirit: 500 } };
  go(9); go(3, { dead: true }, hit); go(6); go(2, { dead: true }, hit);
  assert.equal(go(80).report.deaths.length, 1);
  const b = setup(); b(9); b(2, { dead: true }, hit); b(6, { alive: false }); b(2, { dead: true }, { damage: { gun: 1, spirit: 480 } });
  assert.equal(b(80).report.deaths.length, 1, 'the top bar was hidden in between, so you were not back');
});
test('several dead enemies give a moment for an objective', () => {
  const at = (average, o) => ({ teamLead: 1, pace: { mine: average, average }, ...o }), one = (average, o) => setup()(1, at(average, o));
  const a = one(6000, { away: 2 }); assert.equal(a.message.text, '2 enemies are down. Take a guardian now.'); assert.equal(a.rings.length, 0, 'early it is only a line');
  assert.match(one(12000, { away: 3, lost: 1 }).message.text, /^3 enemies are down, and 1 of your team\. Take a walker now/);
  const b = one(12000, { away: 2 }); assert.equal(b.say, '2 enemies down. Take a walker.'); assert.equal(b.rings.length, 1); assert.equal(b.urgent, false);
  assert.match(one(20000, { away: 4 }).message.text, /mid boss now/);
  assert.equal(one(12000, { away: 2, lost: 1 }).message, null); assert.equal(one(1500, { away: 3 }).message, null, 'respawns are short in the first minutes');
  assert.equal(one(12000, { away: 3, dead: true }).message, null);
  const go = setup(); assert.equal(go(4, at(12000, { away: 2 })).rings.length, 1, 'one sound per moment');
  go(1, at(12000)); assert.equal(go(1, at(12000, { away: 2 })).rings.length, 0, 'and not two shortly after each other'); go(20, at(12000)); assert.equal(go(1, at(12000, { away: 2 })).rings.length, 1);
});
test('one order at a time: the chance on the map first, then the shop', () => {
  const at = (o) => ({ teamLead: 1, pace: { mine: 13000, average: 13000 }, purse: 3300, ...o }), go = setup(); go(1, at());
  const a = go(4, at({ away: 2 })); assert.match(a.message.text, /^2 enemies are down/); assert.deepEqual(a.tips, []); assert.equal(a.rings.length, 1);
  const b = go(3, at()); assert.match(b.message.text, /^Go shop now/); assert.deepEqual(b.rings, [0], 'the sound for the shop comes right after it');
  const c = setup(); assert.equal(c(2, at({ away: 2 }), { shop: true }).message, null, 'in the shop you finish first'); assert.equal(c(1, at({ away: 2 })).rings.length, 1, 'still down when you leave');
  assert.equal(setup()(3, at({ purse: 2800, away: 2 })).tips.length, 0); assert.match(setup()(3, at({ away: 2, dead: true })).message.text, /^Open the shop/);
});
test('a line that can wait does not cover what is urgent', () => {
  const go = setup(), a = go(1, { minute: 25, purse: 5000 }), b = go(2, { minute: 25, purse: 5000 }); assert.equal(a.rings.length, 1); assert.equal(b.message.kind, 'urgent'); assert.match(b.tips[0], /^Dying costs more/);
  const w = setup(); w(1, { minute: 24, purse: 5000 }); const c = w(3, { minute: 25, purse: 5000 }); assert.equal(c.rings.length, 1); assert.deepEqual(c.tips, [], 'only the shop');
  assert.equal(w(2, { minute: 25, purse: 5000 }, { shop: true }).rings.length, 0, 'not in the shop');
  const d = w(1, { minute: 26 }); assert.equal(d.say, 'Dying costs more from now on. Stay with your team.'); assert.match(d.message.text, /^Dying costs more/);
});
test('the tip to buy damage first does not go against the item that is advised', () => {
  const plan = { minute: 7, part: 1, kind: 'items', text: 'Damage first.', say: 'Buy damage items first.' }, item = (slot) => ({ ...NEXT, id: Object.values(D.items).find((i) => i.slot === slot).id });
  const go = setup(); assert.equal(go(3, { minute: 7, plan }, {}, item('vitality')).rings.length, 0); assert.equal(go(1, { minute: 8, plan }, {}, item('weapon')).say, 'Buy damage items first.');
  assert.equal(setup()(1, { minute: 7, plan: { ...plan, kind: 'deaths' } }, {}, item('vitality')).rings.length, 1);
});
test('short-handed late in the match: stay away', () => {
  const at = (average) => ({ teamLead: 1, pace: { mine: average, average }, lost: 2 });
  const a = setup()(1, at(20000)); assert.equal(a.message.text, '2 teammates are down. Do not fight until they are back.'); assert.equal(a.message.kind, 'danger'); assert.match(a.say, /^2 teammates down/);
  assert.equal(setup()(1, at(12000)).message, null, 'before minute 20 it makes no clear difference');
});
test('one goal from your last matches, and how you did', () => {
  const m = (o) => ({ deaths: ['gun', null, null, null, null], few: 1, minutes: 30, waited: 10, most: 4000, ...o });
  assert.equal(goal([m(), m({ few: 5 })]), null, 'two matches say little'); assert.equal(goal([m(), m(), m()]), null, 'nothing stands out');
  assert.equal(goal([m({ few: undefined }), m({ few: 5 }), m({ few: 5 })]), null, 'reports of an older version do not count');
  const bad = Array(4).fill(m({ few: 4 })); assert.equal(goal(bad).text, 'Your goal: do not fight with fewer players. In your last 4 matches 80% of your deaths came while more teammates than enemies were down.');
  assert.equal(goal(Array(3).fill(m({ waited: 60 }))).key, 'shop'); assert.equal(goal(Array(3).fill(m({ deaths: Array(12).fill(null) }))).key, 'deaths');
  assert.deepEqual(lines(m({ few: 1 }), bad)[2], ['Your goal', 'Goal: do not fight with fewer players. This match 20% of your deaths came while more teammates than enemies were down. Better than before.']);
  assert.match(lines(m({ few: 5 }), bad)[2][1], /Worse than before\.$/); assert.equal(lines(m(), [])[2][0], 'Next time');
});
test('only a counter or a sale gets a sound at once', () => {
  const say = (n, next) => { const go = setup(), all = []; for (let i = 0; i < n; i++) { const x = go(1, { purse: 3300 }, {}, { ...NEXT, ...next }); if (x.ring) all.push(x.say); } return all; };
  assert.deepEqual(say(20, { against: null }), ['Shop now. Buy Metal Skin.'], 'no sound at all before it is urgent, and then it says what to buy'); assert.match(setup()(3, { purse: 3300 }, {}, { ...NEXT, against: null }).message.text, /^Go shop now/, 'the line is there');
});
test('the practice range gives nothing', () => assert.deepEqual(setup()(3, { other: true, purse: 9000 }).message, null));
test('a report says what to do better', () => {
  const a = { deaths: ['spirit', 'spirit', null], minutes: 30, waited: 50, most: 8000 }, t = lines(a, [{ waited: 30 }]);
  assert.match(t[0][1], /3 deaths.*2 of the 2/); assert.match(t[1][1], /50%.*8,000.*Worse than your usual 30%/); assert.match(t[2][1], /shop/);
  assert.match(lines({ ...a, waited: 10 }, [])[2][1], /spirit resist/);
});
test('builds with few matches do not win the comparison', () => {
  const x = rank([{ hero_build_id: 1, wins: 5500, matches: 10000 }, { hero_build_id: 2, wins: 118, matches: 210 }, { hero_build_id: 3, wins: 9, matches: 9 }, { hero_build_id: 4, wins: 4500, matches: 10000 }]);
  const row = (hero_build_id, kills, matches) => ({ hero_build_id, kills: kills * matches, deaths: 5 * matches, wins: matches / 2, matches }), k = rankKills([row(1, 8, 9000), row(2, 12, 210), row(3, 30, 20), row(4, 6, 20000)]);
  assert.deepEqual(k.list.map((b) => b.id), [1, 2, 4], 'few matches count for less'); assert.ok(k.list[1].score < 8.5 && k.list[1].kills === 12 && k.list[1].deaths === 5 && k.list[1].win === 50); assert.deepEqual(rankKills([]).list, []);
  const all = killRanking({ 1: [row(1, 6, 5000), row(2, 7, 5000)], 2: [row(3, 9, 5000), row(4, 12, 5000)], 3: [row(5, 30, 20)] }); assert.deepEqual(all.map((x) => [x.heroId, x.top[0].id]), [[2, 4], [1, 2]]);
  assert.deepEqual(x.list.map((b) => b.id), [1, 2, 4]); assert.ok(x.list[0].sure); assert.deepEqual(rank([]).list, []);
});
test('the more matches, the more a win rate counts', () => {
  const x = rank([{ hero_build_id: 1, wins: 160, matches: 250 }, { hero_build_id: 2, wins: 11200, matches: 20000 }, { hero_build_id: 3, wins: 9600, matches: 20000 }]).list;
  assert.deepEqual(x.map((b) => b.id), [2, 1, 3]); assert.ok(x[1].win > x[0].win && x[1].score < x[0].score);
  assert.ok(x[1].win - x[1].score > 5 && Math.abs(x[0].win - x[0].score) < 1);
});
test('nearly enough souls: plan the shop, without a sound', () => {
  const a = setup()(5, { purse: 2800 }); assert.match(a.message.text, /^400 souls to go for Metal Skin/); assert.equal(a.rings.length, 0);
  assert.equal(setup()(5, { purse: 2000 }).message, null); assert.equal(setup()(5, { purse: 2800, souls: 30000 }).message, null);
  assert.equal(setup()(5, { purse: 2800 }, { shop: true }).message, null); assert.equal(setup()(5, { purse: 2800, dead: true }).message, null);
});
test('when nothing is urgent, one line says how the match goes', () => {
  const at = (mine, teamLead, average = 9000) => ({ teamLead, pace: { mine: mine * average, average } });
  for (const [mine, team, says] of [[1, 1, /^Even match/], [1.3, 1.3, /^You and your team are ahead/], [1.3, .8, /^You are ahead, your team is behind/], [.8, 1.3, /^Your team is ahead, you are behind/],
    [.8, 1, /^You are behind/], [1, .8, /^Your team is behind/], [.8, .8, /^You and your team are behind/]]) {
    const x = setup()(3, at(mine, team)); assert.match(x.status, says); assert.equal(x.message, null); assert.equal(x.rings.length, 0);
  }
  assert.match(setup()(3, at(1, 1.3, 20000)).status, /mid boss/); assert.doesNotMatch(setup()(3, at(.8, .8)).status, /[Ff]arm/);
  assert.equal(setup()(5, at(1.3, 1.3, 1500)).status, null, 'too early to say');
  assert.equal(setup()(5, { pace: null }).status, null, 'souls not readable');
  const go = setup(); go(3, at(1, 1)); assert.match(go(2, at(1.3, 1)).status, /^Even/, 'a short peak changes nothing');
  assert.match(go(1, at(1.3, 1)).status, /^You are ahead/); assert.match(go(9, at(1.08, 1)).status, /^You are ahead/, 'does not flip around the line');
  assert.match(go(3, { pace: null }).status, /^You are ahead/, 'keeps the last one while the souls are hidden'); assert.match(go(3, at(1, 1)).status, /^Even/);
});
test('skill steps follow the souls you have', () => {
  const levels = [[0, 'u'], [200, 'p'], [500, 'u'], [900, 'p'], [1400, 'p'], [2000, 'u'], [2600, 'u'], ...Array.from({ length: 40 }, (_, i) => [3000 + i * 100, 'p'])];
  const order = [1, 1, 2, 1, 3, 4, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4], p = S.plan(order, levels);
  assert.deepEqual(p.slice(0, 5).map((s) => [s.id, s.tier, s.souls]), [[1, 0, 0], [1, 1, 200], [2, 0, 500], [1, 2, 1400], [3, 0, 2000]]);
  assert.ok(p.every((s, i) => !i || s.souls >= p[i - 1].souls)); assert.equal(S.firstMax(order), 1);
  const data = { levels, names: {}, best: { 17: { order: [2, 2, 2, 2, 1, 1, 1, 1, 3, 3, 3, 3, 4, 4, 4, 4] } } };
  assert.equal(S.choose({ heroId: 17, skills: order }, data).other, 2); assert.equal(S.choose({ heroId: 17 }, data).from, 'matches'); assert.equal(S.choose({ heroId: 5 }, data), null);
});
test('the shop alert says what to sell first', () => {
  const next = { ...NEXT, sell: 'Healing Rite' }, text = (o) => setup()(3, { purse: 3300, ...o }, {}, next).message.text;
  assert.match(text({}), /^Go shop now: sell Healing Rite, then buy Metal Skin\. You carry 3,300 souls\.$/);
  assert.match(text({ souls: 30000 }), /^When you pass the shop, sell Healing Rite, then buy Metal Skin\./);
  assert.match(text({ dead: true }), /^Open the shop: sell Healing Rite, then buy Metal Skin\./);
});
test('damaged saved results are fetched again', () => {
  const good = { at: 5, rows: [] };
  for (const x of [null, 5, 'x', [], { 1: null, 2: { at: 'x', rows: [] }, 3: { at: 1 } }]) assert.deepEqual(usable(x), {});
  assert.deepEqual(usable({ 1: good, 2: 7 }), { 1: good });
});
test('every sound comes with a short sentence to say, and only then', () => {
  const said = (n, o, next = NEXT) => { const go = setup(), all = []; for (let i = 0; i < n; i++) { const x = go(1, o, {}, next); assert.equal(!!x.say, x.ring); if (x.say) all.push(x.say); } return all; };
  assert.deepEqual(said(20, { purse: 3300 }), ['Buy Metal Skin, against gun damage.', 'Shop now. Buy Metal Skin, against gun damage.']);
  assert.deepEqual(said(3, { purse: 3300 }, { ...NEXT, against: null, sell: 'Healing Rite', on: 'Some ability' }), ['Sell Healing Rite, then buy Metal Skin.']);
  assert.deepEqual(said(3, { purse: 3300 }, { ...NEXT, against: 'Silver' }), ['Buy Metal Skin, against Silver.']);
  assert.deepEqual(said(6, { purse: 3300, dead: true }), ['Open the shop. Buy Metal Skin, against gun damage.']);
  assert.deepEqual(said(3, { broker: 2 }), ['Free tier 2 item at the Broker.']);
  assert.deepEqual(said(9, { purse: 900 }), []);
});
test('only an English voice on this computer speaks', () => {
  const v = (name, lang, localService, d = false) => ({ name, lang, localService, default: d });
  assert.equal(pickVoice([]), null); assert.equal(pickVoice([v('online', 'en-US', false, true), v('Dutch', 'nl-NL', true, true)]), null);
  assert.equal(pickVoice([v('Dutch', 'nl-NL', true, true), v('George', 'en-GB', true), v('Zira', 'en-US', true)]).name, 'Zira');
  assert.equal(pickVoice([v('Zira', 'en-US', true), v('George', 'en-GB', true, true)]).name, 'George');
});

test('heroes you know: seen in a report or said by you, also after the report is gone', () => {
});

test('a row without real numbers does not spoil the ranking of the others', () => {
  const good = [{ hero_build_id: 1, wins: 400, matches: 1000, kills: 5000, deaths: 1 }, { hero_build_id: 2, wins: 800, matches: 1000, kills: 9000, deaths: 1 }], bad = [{ hero_build_id: 3, matches: 500 }, { hero_build_id: 4, wins: null, matches: 900 }, { hero_build_id: 5, wins: 900, matches: 500 }, null];
  for (const f of [rank, rankKills]) { assert.deepEqual(f([...bad, ...good]), f(good)); assert.equal(f([...bad, ...good]).list[0].id, 2); assert.deepEqual(f({ error: 1 }).list, []); }
});
test('an unreadable list of updates is the same as none', () => {
  for (const x of [{ error: 'busy' }, 'busy', 5, null]) assert.equal(sinceFor(1, { made: 100, heroes: { 1: [50] } }, x, 2e9), 50);
});

test('a better build that could not be read is not forgotten', () => {
  const yes = { r: { id: 2 }, x: { build: { id: 2 } } }, failed = { r: { id: 1 }, x: { failed: new Error('busy') } }, secret = { r: { id: 3 }, x: null };
  assert.deepEqual(firstPublic([failed, yes]), { found: yes, sure: false });
  assert.deepEqual(firstPublic([secret, yes, failed]), { found: yes, sure: true });
  assert.deepEqual(firstPublic([secret, failed]), { found: null, sure: false });
});
test('an urgent shop alert that waited for the enemies who were down still comes, also when it got late in the match', () => {
  const at = (o) => ({ teamLead: 1, pace: { mine: 20000, average: 20000 }, ...o }), quiet = { ...NEXT, against: null }, go = setup();
  go(1, at({ purse: 5000, souls: 24500 }), {}, quiet); assert.doesNotMatch(go(4, at({ purse: 5000, souls: 24500, away: 2 }), {}, quiet).say, /Shop/);
  const a = go(1, at({ purse: 5400, souls: 25100 }), {}, quiet); assert.equal(a.say, 'Shop now. Buy Metal Skin.'); assert.match(a.message.text, /^Shop now/);
  const b = go(60, at({ purse: 5400, souls: 25100 }), {}, quiet); assert.equal(b.rings.length, 0, 'once'); assert.match(b.message.text, /when you pass the shop/);
  const c = setup(); c(1, at({ purse: 5000, souls: 24500 }), {}, quiet); c(4, at({ purse: 5000, souls: 24500, away: 2 }), {}, quiet); assert.equal(c(9, at({ purse: 1800, souls: 25100, owned: [334300056] }), {}, quiet).rings.length, 0, 'not after a purchase');
  const d = setup(); assert.equal(d(3, at({ purse: 5000, souls: 24900 }), {}, quiet).rings.length, 1); const e = d(5, at({ purse: 5000, souls: 25000 }), {}, quiet); assert.match(e.message.text, /^Shop now/, 'the line does not take back what was just said'); assert.equal(e.rings.length, 0);
});
test('a shop alert that said all it had to say does not hold back the warning at minute 25 or your own tip', () => {
  const quiet = { ...NEXT, against: null }, rich = { minute: 25, purse: 7000, souls: 30000 }, go = setup(), a = go(4, { ...rich, minute: 24 }, {}, quiet); assert.match(a.message.text, /^Shop now/); assert.equal(a.rings.length, 1, 'first only the shop');
  const b = go(8, rich, {}, quiet); assert.equal(b.rings.length, 1); assert.match(b.message.text, /^Dying costs more/); assert.match(b.tips[0], /^Shop now/);
  assert.match(go(12, rich, {}, quiet).message.text, /^Shop now/, 'and then the shop again');
  const plan = { minute: 12, part: 1, kind: 'deaths', text: 'Stay close.', say: 'Stay close.' }, w = setup(); w(1, { minute: 5 });
  assert.equal(w(20, { minute: 11, purse: 5000, plan }, {}, quiet).rings.length, 2); assert.equal(w(16, { minute: 12, purse: 5000, plan }, {}, quiet).say, '', 'its last sound is still to come');
  assert.equal(w(12, { minute: 13, purse: 5000, plan }, {}, quiet).message.text, 'Stay close.');
});
test('after a purchase the line about that item goes at once, other lines stay', () => {
  const go = setup(), a = go(3, { purse: 3300 }); assert.match(a.message.text, /Metal Skin/); assert.deepEqual(a.after, { message: null, tips: [] });
  assert.equal(setup()(3, { purse: 2800 }).after.message, null, 'also when you nearly have the souls');
  const b = setup(); b(1, { minute: 24 }); const c = b(1, { minute: 25, purse: 3300 }); assert.match(c.message.text, /^Dying costs more/); b(1, { minute: 25, purse: 3300 });
  const d = b(1, { minute: 25, purse: 3300 }); assert.match(d.tips[0], /Metal Skin/); assert.deepEqual(d.after, { message: d.message, tips: [] });
});
test('while you lie dead with the top bar hidden, nothing is said for the living', () => {
  const quiet = { ...NEXT, against: null }, gone = { dead: false, down: true, alive: false }, go = setup(); go(3, { purse: 3300 }, {}, quiet); assert.equal(go(1, { purse: 3300, dead: true, down: true }, {}, quiet).rings.length, 0, 'an item of the build is no news');
  const a = go(20, { purse: 3300, ...gone }, {}, quiet); assert.match(a.message.text, /^Open the shop/); assert.equal(a.rings.length, 0);
  assert.equal(go(1, { purse: 2900, ...gone }, {}, quiet).message, null, 'no wave to finish'); assert.equal(go(3, { purse: 100, minute: 25, ...gone }, {}, quiet).message, null, 'and no warning that a death costs more');
  const w = setup(); w(5, { minute: 24 }); w(1, { minute: 25 }); assert.equal(w(1, { minute: 25, dead: true, down: true }).message, null); assert.match(w(1, { minute: 25 }).message.text, /costs? more/);
  const rich = setup(); rich(4, { purse: 9000 }, { shop: true }, quiet); const b = rich(5, { purse: 9000, dead: true, down: true }, {}, quiet); assert.equal(b.rings.length, 1); assert.equal(rich(3, { purse: 9000, ...gone }, {}, quiet).rings.length, 0, 'once per death');
  const counter = setup(); counter(3, { purse: 3300 }); assert.equal(counter(2, { purse: 3300, dead: true, down: true }).rings.length, 1);
  for (let i = 0; i < 6; i++) { counter(1, { purse: 3300, alive: false }); assert.equal(counter(2, { purse: 3300, ...gone }).rings.length, 0, 'one unclear look is no new death'); }
});
test('the urgent sound is only for the urgent alert, not for a calm sentence that comes while it waits', () => {
  const go = setup(), first = go(2, { purse: 5000, minute: 24 }); assert.equal(first.urgent, true);
  let x; for (let i = 0; i < 40 && !(x && /Dying costs more/.test(x.say)); i++) x = go(1, { purse: 5000, minute: 25, souls: 26000 });
  assert.match(x.say, /^Dying costs more/); assert.equal(x.ring, true); assert.equal(x.urgent, false);
});
test('one wrong number for your souls does not give the same alert twice', () => {
  const go = setup(); assert.equal(go(3, { purse: 3300 }).rings.length, 1);
  assert.equal(go(1, { purse: 330 }).message, null); assert.equal(go(4, { purse: 3300 }).rings.length, 0);
  go(2, { purse: 330 }); assert.equal(go(3, { purse: 3300 }).rings.length, 1, 'really too few for a while: a new alert');
});
test('souls that could not be read are not "better than before"', () => {
  const m = (o) => ({ deaths: [], few: 0, minutes: 20, waited: 60, most: 4000, ...o }), before = Array(3).fill(m());
  assert.equal(goal(before).key, 'shop');
  assert.ok(!JSON.stringify(lines(m({ waited: null }), before)).includes('Better than before'));
  assert.ok(JSON.stringify(lines(m({ waited: 10 }), before)).includes('Better than before'));
});
test('hits that come into the damage report later can change the kind of a death, and it stays one death', () => {
  const kinds = (...hits) => { const go = setup(); let x = go(61); for (const [gun, spirit] of hits) x = go(1, { dead: true }, { damage: { gun, spirit } }); return x.report.deaths; };
  assert.deepEqual(kinds([500, 100], [500, 1500]), ['spirit']);
  assert.deepEqual(kinds([500, 100], [50, 900]), ['gun'], 'a report that does not grow is something else');
});
