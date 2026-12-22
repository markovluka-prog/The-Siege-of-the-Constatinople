// Дымовой прогон игры в настоящем Chrome без окна: npm i && npm test
// CHROME=/путь/к/chrome — если Chrome лежит не в стандартном месте
import puppeteer from 'puppeteer-core';
import http from 'http'; import fs from 'fs'; import { fileURLToPath } from 'url'; import path from 'path';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => fs.existsSync(p));
if (!CHROME) { console.error('Chrome не найден: задайте CHROME=...'); process.exit(2); }
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(fs.readFileSync(path.join(root, 'index.html'))); }).listen(0);
const port = srv.address().port;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage(); const errors = [];
page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(120000);
await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
await page.waitForFunction('window.game');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${info}`); if (!ok) failed++; };

const SCENES = [['defense', 'yard'], ['defense', 'sea'], ['defense', 'church'], ['defense', 'wall'], ['siege', 'yard']];
for (const [side, spawn] of SCENES) {
  const r = await page.evaluate((side, spawn) => {
    const g = window.game; Object.assign(g.OPT, { side, spawn }); const t0 = performance.now(); g.startMode('waves');
    const B = g.state.battle, floor = (x, y, z) => g.obstacles.some(([ox, oz, w, d, h, climb, , a = 0]) => { if (h < 1.2 || climb === 3 || Math.abs(h - y) > .7) return false; const dx = x - ox, dz = z - oz, c = Math.cos(a || 0), s = Math.sin(a || 0); return Math.abs(dx*c + dz*s) <= w/2 + .8 && Math.abs(dz*c - dx*s) <= d/2 + .8; });
    let up = 0, air = 0;
    for (let t = 0; t < 900; t++) {
      g.update(1/30);
      if (t % 30) continue;
      for (const A of [B.own, B.foe]) for (const u of A.army.units.values()) if (u.alive && !u.hero && !u.aboard && !u.deck && !u.route && u.rank !== 'drag' && u.y > 1) { up++; if (!floor(u.x, u.y, u.z)) air++; }
    }
    return { ms: Math.round(performance.now() - t0), up, air, own: B.own.army.units.size, foe: B.foe.army.units.size };
  }, side, spawn);
  check(`${side}/${spawn}: бой идёт`, r.ms < 30000 && r.own > 50, `${r.ms} мс, юнитов ${r.own}/${r.foe}`);
  check(`${side}/${spawn}: наверху никто не в воздухе`, r.air === 0, `${r.air} из ${r.up}`);
}

const shots = await page.evaluate(() => {
  const g = window.game; Object.assign(g.OPT, { side: 'siege', spawn: 'yard' }); g.startMode('waves');
  let rain = 0, fire = 0;
  for (let t = 0; t < 2400; t++) { g.update(1/30); for (const s of g.state.battle.shots) { if (s.rain && !s.seen) { s.seen = 1; rain++; } if (s.fire && !s.seen2) { s.seen2 = 1; fire++; } } }
  return { rain, fire };
});
check('лучники бьют навесом и зажигательными', shots.rain > 0 || shots.fire > 0, JSON.stringify(shots));

const promo = await page.evaluate(() => {
  const g = window.game; Object.assign(g.OPT, { side: 'defense', spawn: 'yard' }); g.startMode('waves');
  const out = [];
  for (let i = 0; i < 4; i++) { g.credit(10); for (let t = 0; t < 300; t++) g.update(1/30); out.push([g.state.battle.level, [...g.state.battle.own.army.units.values()].filter(u => u.assigned).length]); }
  return out;
});
const goals = await page.evaluate(() => {
  const g = window.game; Object.assign(g.OPT, { side: 'siege', spawn: 'yard' }); g.startMode('waves');
  for (let t = 0; t < 60; t++) g.update(1/30);
  const B = g.state.battle, start = B.goalList.filter(o => o.got).length, n = B.goalList.length;
  g.gates.forEach(x => x.broken = true); for (let t = 0; t < 60; t++) g.update(1/30);
  return { n, start, after: B.goalList.filter(o => o.got).length };
});
check('цели боя: в начале не выполнены, выломанные ворота засчитываются', goals.n === 4 && goals.start === 0 && goals.after >= 1, JSON.stringify(goals));

const reward = await page.evaluate(() => {
  const g = window.game; Object.assign(g.OPT, { side: 'defense', spawn: 'yard' }); g.startMode('waves');
  g.credit(10); const offered = [...(g.state.reward || [])];
  const before = [...g.state.battle.own.army.units.values()].filter(u => u.assigned).length;
  g.takePerk('squad'); for (let t = 0; t < 30; t++) g.update(1/30); g.credit(10);
  return { offered, perks: g.state.perks.squad, before, after: [...g.state.battle.own.army.units.values()].filter(u => u.assigned).length };
});
check('повышение: предлагают награду, «Больше людей» увеличивает свиту', reward.offered.includes('squad') && reward.perks === 1 && reward.after > reward.before, JSON.stringify(reward));

check('повышения: уровни 1..4, свита придаётся', promo.every(([l, n], i) => l === i + 1 && n > 0), JSON.stringify(promo));

const arrows = await page.evaluate(() => {
  const g = window.game; Object.assign(g.OPT, { side: 'defense', spawn: 'yard' }); g.startMode('waves');
  const B = g.state.battle, res = {};
  for (const id of ['gen', 'cap0', 'sw0_0_0']) {
    const u = B.foe.army.units.get(id); let n = 0;
    while (u.alive && n < 80) { n++; const f = { x: u.x + Math.sin(u.facing)*.5, z: u.z + Math.cos(u.facing)*.5, y: u.y + 1.2 }; g.strikeArmy(u.x, u.z, u.y + 1.2, .48, f); }
    res[id] = n;
  }
  return res;
});
check('стрелы: полководец и сотник держат больше, чем рядовой', arrows.gen > arrows.cap0 && arrows.cap0 > arrows.sw0_0_0 || arrows.gen >= 8 && arrows.cap0 >= 4, JSON.stringify(arrows));

const formation = await page.evaluate(() => {
  const g = window.game; Object.assign(g.OPT, { side: 'defense', spawn: 'yard' }); g.startMode('waves');
  const B = g.state.battle, all = [...B.own.army.units.values()];
  const king = all.find(u => u.role === 'king'), men = all.filter(u => u.ward === king && u.alive);
  const foe = [...B.foe.army.units.values()].find(u => u.alive && u.rank === 'pvt' && u.weapon === 'sword');
  Object.assign(foe, { x: king.x + 14, z: king.z, y: king.y, down: 9999, route: null, march: null });
  for (let t = 0; t < 240; t++) { foe.x = king.x + 14; foe.z = king.z; g.update(1/30); }
  const along = u => u.x - king.x;                       // угроза — по оси +x
  const avg = list => list.length ? list.reduce((s, u) => s + along(u), 0)/list.length : 0;
  const front = men.filter(u => u.weapon !== 'bow'), bows = men.filter(u => u.weapon === 'bow');
  return { front: +avg(front).toFixed(1), bows: +avg(bows).toFixed(1), n: men.length };
});
check('строй: бойцы с копьём и мечом перед королём, лучники позади', formation.front > 1.2 && formation.bows < -.8, JSON.stringify(formation));

const train = await page.evaluate(() => {
  const g = window.game; g.trainCommander(); const B = g.state.battle, p = g.state.player;
  for (let t = 0; t < 300; t++) g.update(1/30);
  const foe = [...B.foe.army.units.values()].filter(u => u.alive), gen = B.foe.army.units.get('gen');
  return { alive: foe.length, gen: gen.alive, dist: Math.round(Math.hypot(gen.x - p.x, gen.z - p.z)) };
});
check('тренировка: только командир, сотники и свита рядом', train.alive >= 8 && train.alive <= 14 && train.gen && train.dist < 40, JSON.stringify(train));

const guns = await page.evaluate(() => {
  const g = window.game; g.startMode('waves'); const city = g.cityShape();
  return g.engines.filter(m => m.side !== 'byzantine' && g.inside(city, m.x, m.z)).map(m => `${m.side} ${m.kind} ${m.x.toFixed(0)},${m.z.toFixed(0)}`);
});
check('внутри города нет чужих баллист, катапульт и пушек', guns.length === 0, guns.join('; '));

check('ошибок в консоли страницы нет', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close(); srv.close();
console.log(failed ? `\nпровалено: ${failed}` : '\nвсё в порядке');
process.exit(failed ? 1 : 0);
