const express = require('express');
const path = require('path');
const crypto = require('crypto');
const E = require('./public/engine');
const CAMPAIGN = require('./src/levels');
const { createStore } = require('./src/store');

const SIZES = { s: { w: 8, h: 7, boxes: 2 }, m: { w: 9, h: 8, boxes: 3 }, l: { w: 10, h: 9, boxes: 4 }, xl: { w: 11, h: 9, boxes: 5 } };
const DAILY_BY_WEEKDAY = ['l', 's', 's', 'm', 'm', 'l', 'xl']; // Sun..Sat — the week gets harder towards the weekend
const cleanName = s => String(s ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 20);
const genCache = new Map();

function generated(size, seed) {
  const k = `${size}:${seed}`;
  if (!genCache.has(k)) { if (genCache.size > 500) genCache.clear(); const o = SIZES[size]; genCache.set(k, E.generate(`${size}:${seed}`, { ...o, pulls: 80 + o.boxes * 40 })); }
  return genCache.get(k);
}
const todayKey = (d = new Date()) => d.toISOString().slice(0, 10);

function createApp({ dataFile, now = () => new Date() } = {}) {
  const store = createStore(dataFile, { scores: {}, custom: {}, plays: {} });
  const db = store.data;
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  // Resolve any level key to { key, name, xsb, kind }.
  function resolve(key) {
    let m;
    if ((m = /^L\d{2}$/.exec(key))) { const l = CAMPAIGN.find(x => x.id === key); return l && { key, kind: 'campaign', name: l.name, xsb: l.xsb, par: l.par, parPushes: l.parPushes }; }
    if ((m = /^D-(\d{4}-\d{2}-\d{2})$/.exec(key))) {
      const date = m[1]; if (isNaN(new Date(date)) || date > todayKey(now())) return null; // no peeking at future dailies
      const size = DAILY_BY_WEEKDAY[new Date(date + 'T00:00:00Z').getUTCDay()];
      return { key, kind: 'daily', name: `Daily ${date}`, xsb: generated(size, 'daily-' + date), size, date };
    }
    if ((m = /^R-(s|m|l|xl)-([A-Za-z0-9]{1,16})$/.exec(key))) return { key, kind: 'random', name: `Random ${m[1].toUpperCase()} #${m[2]}`, xsb: generated(m[1], m[2]), size: m[1] };
    if ((m = /^C-([a-f0-9]{8})$/.exec(key))) { const c = db.custom[m[1]]; return c && { key, kind: 'custom', name: c.name, author: c.author, xsb: c.xsb, par: c.par }; }
    return null;
  }
  const leaderboard = (key, limit = 10) => (db.scores[key] || []).slice(0, limit).map(({ lurd, ...s }) => s);
  const best = key => (db.scores[key] || [])[0] || null;

  app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'crate-quest-sokoban', levels: CAMPAIGN.length }));

  app.get('/api/levels', (req, res) => res.json(CAMPAIGN.map(l => ({ id: l.id, name: l.name, par: l.par, boxes: (l.xsb.match(/[$*]/g) || []).length, best: best(l.id) && { name: best(l.id).name, moves: best(l.id).moves }, plays: db.plays[l.id] || 0 }))));

  app.get('/api/level/:key', (req, res) => {
    const l = resolve(req.params.key); if (!l) return res.status(404).json({ error: 'level not found' });
    db.plays[l.key] = (db.plays[l.key] || 0) + 1; store.save();
    res.json({ ...l, leaderboard: leaderboard(l.key) });
  });
  app.get('/api/daily', (req, res) => { const date = todayKey(now()); res.json({ key: `D-${date}`, date, size: DAILY_BY_WEEKDAY[now().getUTCDay()] }); });
  app.get('/api/random', (req, res) => {
    const size = SIZES[req.query.size] ? req.query.size : 'm';
    const seed = /^[A-Za-z0-9]{1,16}$/.test(req.query.seed || '') ? req.query.seed : crypto.randomBytes(4).toString('hex');
    res.json({ key: `R-${size}-${seed}`, size, seed });
  });

  // Scores are only accepted with a full move list that the server replays and verifies.
  app.post('/api/scores', (req, res) => {
    const { key, name, moves, timeMs } = req.body || {};
    const l = resolve(String(key || '')); if (!l) return res.status(404).json({ error: 'level not found' });
    const player = cleanName(name); if (!player) return res.status(400).json({ error: 'name is required' });
    if (typeof moves !== 'string' || moves.length > 5000) return res.status(400).json({ error: 'moves must be a LURD string' });
    const { level, state } = E.parse(l.xsb);
    const r = E.replay(level, state, moves);
    if (!r.valid) return res.status(400).json({ error: r.error });
    if (!r.solved) return res.status(400).json({ error: 'the moves do not solve this level' });
    const entry = { id: crypto.randomBytes(5).toString('hex'), name: player, moves: r.moves, pushes: r.pushes, timeMs: Math.max(0, Math.min(86400000, Number(timeMs) || 0)), at: Date.now(), lurd: r.lurd };
    const list = db.scores[l.key] ||= [];
    const prev = list.findIndex(s => s.name.toLowerCase() === player.toLowerCase());
    const better = (a, b) => a.moves - b.moves || a.pushes - b.pushes || a.timeMs - b.timeMs || a.at - b.at;
    let improved = true;
    if (prev >= 0) { if (better(entry, list[prev]) < 0) list.splice(prev, 1); else improved = false; }
    if (improved) { list.push(entry); list.sort(better); if (list.length > 100) list.length = 100; }
    store.save();
    const kept = improved ? entry : list.find(s => s.name.toLowerCase() === player.toLowerCase());
    res.status(improved ? 201 : 200).json({ improved, rank: list.indexOf(kept) + 1, moves: r.moves, pushes: r.pushes, par: l.par ?? null, id: kept.id, leaderboard: leaderboard(l.key) });
  });
  app.get('/api/scores/:key', (req, res) => { if (!resolve(req.params.key)) return res.status(404).json({ error: 'level not found' }); res.json(leaderboard(req.params.key, Math.min(100, Number(req.query.limit) || 10))); });
  app.get('/api/replay/:id', (req, res) => {
    for (const [key, list] of Object.entries(db.scores)) { const s = list.find(x => x.id === req.params.id); if (s) return res.json({ key, name: s.name, moves: s.moves, pushes: s.pushes, lurd: s.lurd }); }
    res.status(404).json({ error: 'replay not found' });
  });

  // Community levels: publishing requires a solution that the server verifies.
  app.post('/api/custom', (req, res) => {
    const { name, author, xsb, solution } = req.body || {};
    const title = cleanName(name), by = cleanName(author) || 'anonymous';
    if (!title) return res.status(400).json({ error: 'name is required' });
    if (typeof xsb !== 'string' || xsb.length > 1200) return res.status(400).json({ error: 'xsb level required (max 1200 chars)' });
    let parsed; try { parsed = E.parse(xsb); } catch (e) { return res.status(400).json({ error: 'invalid level: ' + e.message }); }
    if (parsed.level.w > 20 || parsed.level.h > 16) return res.status(400).json({ error: 'max level size is 20×16' });
    if (parsed.state.boxes.size > 10) return res.status(400).json({ error: 'max 10 boxes' });
    if (E.isSolved(parsed.level, parsed.state)) return res.status(400).json({ error: 'level is already solved' });
    const r = E.replay(parsed.level, parsed.state, String(solution || ''));
    if (!r.valid || !r.solved) return res.status(400).json({ error: 'publish requires a verified solution — beat your level first' });
    if (Object.keys(db.custom).length >= 2000) return res.status(409).json({ error: 'community level limit reached' });
    const canon = E.serialize(parsed.level, parsed.state);
    if (Object.values(db.custom).some(c => c.xsb === canon)) return res.status(409).json({ error: 'this exact level already exists' });
    const id = crypto.randomBytes(4).toString('hex');
    db.custom[id] = { id, name: title, author: by, xsb: canon, par: r.moves, likes: 0, likedBy: [], createdAt: Date.now() };
    store.save();
    res.status(201).json({ key: `C-${id}`, id, name: title });
  });
  app.get('/api/custom', (req, res) => {
    const sort = req.query.sort === 'new' ? (a, b) => b.createdAt - a.createdAt : (a, b) => b.likes - a.likes || b.createdAt - a.createdAt;
    res.json(Object.values(db.custom).sort(sort).slice(0, 50).map(c => ({ key: `C-${c.id}`, name: c.name, author: c.author, likes: c.likes, par: c.par, plays: db.plays[`C-${c.id}`] || 0, boxes: (c.xsb.match(/[$*]/g) || []).length, createdAt: c.createdAt })));
  });
  app.post('/api/custom/:id/like', (req, res) => {
    const c = db.custom[req.params.id]; if (!c) return res.status(404).json({ error: 'level not found' });
    const voter = crypto.createHash('sha256').update(String(req.body?.voter || req.ip)).digest('hex').slice(0, 16);
    if (c.likedBy.includes(voter)) return res.status(409).json({ error: 'already liked', likes: c.likes });
    c.likedBy.push(voter); c.likes++; store.save(); res.json({ likes: c.likes });
  });

  app.get('/api/stats', (req, res) => {
    const all = Object.values(db.scores).flat();
    res.json({ campaignLevels: CAMPAIGN.length, communityLevels: Object.keys(db.custom).length, solves: all.length, players: new Set(all.map(s => s.name.toLowerCase())).size, totalMoves: all.reduce((a, s) => a + s.moves, 0) });
  });

  app.locals.flush = () => store.flush();
  return app;
}

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  createApp({ dataFile: process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json') }).listen(PORT, () => console.log(`Crate Quest running at http://localhost:${PORT}`));
}
module.exports = { createApp, SIZES };
