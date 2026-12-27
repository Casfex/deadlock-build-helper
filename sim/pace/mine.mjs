// What the app would say about your own matches with today's code. Reads app/matches on this computer; nothing is sent. Usage: node sim/pace/mine.mjs
import fs from 'node:fs'; import { createRequire } from 'node:module'; import { read } from '../review.mjs';
const need = createRequire(import.meta.url), D = need('../../data/game-data.js'), P = need('../../data/pace.js'), E = need('../../js/engine.js'), { makeTracker, minutesSince } = need('../../js/auto.js'), { makeCoach } = need('../../js/coach.js'), M = need('../../js/pace.js');
const dir = new URL('../../app/matches/', import.meta.url), reports = [];
for (const name of fs.readdirSync(dir).sort()) {
  let looks; try { looks = read(new URL(name + '/log.jsonl', dir)).looks; } catch { continue; }
  if (looks.length < 60) continue;
  const day = /(\d+)-(\d+)-(\d+) (\d+)\.(\d+)\.(\d+)/.exec(name).slice(1).map(Number), zero = new Date(day[0], day[1] - 1, day[2], day[3], day[4], day[5]).getTime(), first = looks[0].at;
  let now = zero, report = null; const t = makeTracker(D, E), c = makeCoach(D, () => now), me = looks.map((x) => x.me).filter(Boolean).at(-1); let state = E.newState({ id: 1, name: 'x', heroId: me, sections: [] });
  for (const x of looks) { now = zero + (x.at - first) * 1000; const r = { ...x, left: (x.left || []).map(([hero, souls]) => ({ hero, souls })), right: (x.right || []).map(([hero, souls]) => ({ hero, souls })) };
    let out; try { out = t.step(r, state); } catch { continue; } state = out.state; out.minute = x.start ? minutesSince(x.start, new Date(now)) : null; if (!out.me) out.me = x.me; out.dead = x.dead; if (x.owned) out.state = { ...out.state, owned: x.owned };
    const heard = c.step(r, out, null); if (heard.report) report = heard.report; }
  if (report) { reports.unshift(report); console.log('\n' + name, D.heroes[report.heroId].name, report.minutes + ' min, deaths at', report.at.join(' '), '| souls seen', report.souls.length, JSON.stringify(report.souls.filter((_, i) => i % 12 === 0)), 'hurt', report.hurt.join('/')); for (const l of M.lines(report, P, D.heroes[report.heroId].name)) console.log('  ', l.join(': ')); }
}
for (let k = 0; k < 4; k++) { const l = reports.slice(0, 8).map((r) => M.analyse(r, P)).flatMap((x) => (x ? x.parts : []).filter((p) => p.part === k)); console.log('part', M.PARTS[k].join('-'), 'matches', l.length, 'souls', (l.reduce((a, p) => a + p.soulPoints, 0) / l.length).toFixed(1), 'deaths', (l.reduce((a, p) => a + p.deathPoints, 0) / l.length).toFixed(1)); }
console.log('\nweak spot', M.weakSpot(reports, P), '\ntip', M.plan(reports, P));
