import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../reader-mod/reader.js', import.meta.url), 'utf8');

class Panel {
  constructor(type, id = '', classes = [], extra = {}, children = []) {
    this.paneltype = type; this.id = id; this.cls = classes; this.list = children; this.attr = {};
    Object.assign(this, extra); for (const c of children) c.up = this;
  }
  IsValid() { return true; } GetParent() { return this.up || null; } Children() { return this.list; }
  BHasClass(c) { return this.cls.includes(c); }
  GetAttributeString(k, d) { return this.attr[k] ?? d; } SetAttributeString(k, v) { this.attr[k] = v; }
  FindChildTraverse(id) { for (const c of this.list) { const r = c.id === id ? c : c.FindChildTraverse(id); if (r) return r; } return null; }
}

function play(seconds, copies = 1) {
  const player = (n) => new Panel('CitadelHudTopBarPlayer', 'P' + n, [n > 5 ? 'Enemy' : 'friend'], { heroid: n, steamid: '76561190000000000' }, [
    new Panel('Label', 'Name', [], { text: 'SecretPlayerName' }), new Panel('Label', 'SoulsValue', [], { text: '12,345' }),
    new Panel('CitadelAvatar', 'PlayerNameBox', [], { accountid: 42 })]);
  const feed = new Panel('Panel', 'HudDataFeed');
  const root = new Panel('Panel', 'Hud', [], {}, [feed, new Panel('CitadelHudTopBar', 'Top', [], {}, [...Array(12).keys()].map(player)),
    new Panel('Panel', 'hud_passive_items', [], {}, [new Panel('Button', 'slot_item_1', ['isSpiritSlot'], { itemname: 'upgrade_x' })])]);
  const log = [], queue = []; let now = 0;
  const $ = { GetContextPanel: () => feed, Msg: (m) => log.push(m), Schedule: (s, f) => queue.push([now + s, f]) };
  for (let i = 0; i < copies; i++) vm.runInNewContext(code, { $ });
  while (queue.length) { queue.sort((a, b) => a[0] - b[0]); if (queue[0][0] > seconds) break; const [t, f] = queue.shift(); now = t; f(); }
  return { log, root };
}

test('reports players, souls and items', () => {
  const all = play(10).log.join('\n');
  assert.match(all, /players 12/); assert.match(all, /"c":\["Enemy"\]/); assert.match(all, /12,345/);
  assert.match(all, /"heroid":"7"/); assert.match(all, /upgrade_x/); assert.doesNotMatch(all, /error/);
});
test('never reports names or Steam ids', () => {
  assert.doesNotMatch(play(400).log.join('\n'), /SecretPlayerName|7656119|PlayerNameBox|accountid|steamid/i);
});
test('stops by itself and stays small', () => {
  const { log } = play(4000);
  assert.equal(log.filter((l) => /# dump/.test(l)).length, 4); assert.ok(log.length <= 1501);
});
test('two copies do not both report', () => {
  assert.equal(play(4000, 2).log.filter((l) => /# dump/.test(l)).length, 4);
});
test('has no way to act on the game', () => {
  assert.doesNotMatch(code, /DispatchEvent|ConCommand|SetURL|AsyncWebRequest|CreatePanel|GameUI|\.SetFocus|\.AddClass/);
});
