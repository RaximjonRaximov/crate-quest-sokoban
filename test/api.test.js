const test = require('node:test');
const assert = require('node:assert');
const os = require('os'), fs = require('fs'), path = require('path');
const E = require('../public/engine');
const { createApp } = require('../server');

let server, base, file;
test.before(async () => {
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cq-')), 'db.json');
  server = createApp({ dataFile: file, now: () => new Date('2026-12-15T05:00:00Z') }).listen(0);
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());
const j = async (p, opts = {}) => { const r = await fetch(base + p, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body && JSON.stringify(opts.body) }); return { status: r.status, body: await r.json() }; };
const solution = xsb => { const { level, state } = E.parse(xsb); return E.solve(level, state).lurd; };

test('health, levels, static index', async () => {
  assert.strictEqual((await j('/api/health')).body.status, 'ok');
  const lv = await j('/api/levels'); assert.strictEqual(lv.body.length, 10);
  const html = await fetch(base + '/'); assert.match(await html.text(), /Crate/);
});

test('scores are replay-verified, best per player kept, ranked by moves', async () => {
  const { body: l } = await j('/api/level/L03');
  const sol = solution(l.xsb);
  assert.strictEqual((await j('/api/scores', { method: 'POST', body: { key: 'L03', name: 'Cheat', moves: 'r' } })).status, 400);
  assert.strictEqual((await j('/api/scores', { method: 'POST', body: { key: 'L03', name: 'Cheat', moves: 'zz' } })).status, 400);
  const ok = await j('/api/scores', { method: 'POST', body: { key: 'L03', name: 'Vali', moves: sol } });
  assert.strictEqual(ok.status, 201); assert.strictEqual(ok.body.rank, 1); assert.strictEqual(ok.body.moves, l.par);
  const again = await j('/api/scores', { method: 'POST', body: { key: 'L03', name: 'vali', moves: sol } });
  assert.strictEqual(again.body.improved, false);
  const lb = (await j('/api/scores/L03')).body;
  assert.strictEqual(lb.filter(s => s.name.toLowerCase() === 'vali').length, 1);
  assert.ok(!('lurd' in lb[0]));
  const rep = await j('/api/replay/' + ok.body.id); assert.strictEqual(rep.body.lurd.toLowerCase(), sol.toLowerCase());
});

test('daily and random levels are deterministic; future dailies are hidden', async () => {
  const d = (await j('/api/daily')).body; assert.strictEqual(d.key, 'D-2026-12-15');
  const a = (await j('/api/level/' + d.key)).body, b = (await j('/api/level/' + d.key)).body; assert.strictEqual(a.xsb, b.xsb);
  assert.strictEqual((await j('/api/level/D-2026-12-16')).status, 404);
  const r = (await j('/api/random?size=s&seed=abc')).body; assert.strictEqual(r.key, 'R-s-abc');
  const lvl = (await j('/api/level/R-s-abc')).body;
  const sc = await j('/api/scores', { method: 'POST', body: { key: 'R-s-abc', name: 'Rand', moves: solution(lvl.xsb) } });
  assert.strictEqual(sc.status, 201);
});

test('community levels require a verified solution; likes are de-duplicated', async () => {
  const xsb = '#######\n#@ $ .#\n#  $ .#\n#######';
  assert.strictEqual((await j('/api/custom', { method: 'POST', body: { name: 'Twins', xsb, solution: '' } })).status, 400);
  assert.strictEqual((await j('/api/custom', { method: 'POST', body: { name: 'Bad', xsb: '###\n#@#', solution: 'r' } })).status, 400);
  const pub = await j('/api/custom', { method: 'POST', body: { name: 'Twins', author: 'Raxim', xsb, solution: solution(xsb) } });
  assert.strictEqual(pub.status, 201);
  assert.strictEqual((await j('/api/custom', { method: 'POST', body: { name: 'Copy', xsb, solution: solution(xsb) } })).status, 409);
  const list = (await j('/api/custom')).body; assert.strictEqual(list[0].name, 'Twins');
  assert.strictEqual((await j(`/api/custom/${pub.body.id}/like`, { method: 'POST', body: { voter: 'u1' } })).body.likes, 1);
  assert.strictEqual((await j(`/api/custom/${pub.body.id}/like`, { method: 'POST', body: { voter: 'u1' } })).status, 409);
  assert.strictEqual((await j('/api/level/' + pub.body.key)).body.author, 'Raxim');
});

test('data persists to disk', async () => {
  await new Promise(r => setTimeout(r, 250));
  const db = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(db.scores.L03.length >= 1); assert.ok(Object.keys(db.custom).length === 1);
  const stats = (await j('/api/stats')).body; assert.ok(stats.solves >= 2);
});
