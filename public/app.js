/* Crate Quest client: routing, game loop, undo/redo, hints (worker), replays, editor, leaderboards. */
(() => {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const api = async (url, opts = {}) => { const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body && JSON.stringify(opts.body) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { status: r.status, data: j }); return j; };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400); };
  const fmt = ms => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const LS = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('cq.' + k)) ?? d; } catch { return d; } }, set: (k, v) => localStorage.setItem('cq.' + k, JSON.stringify(v)) };
  let progress = LS.get('progress', {}); // key -> best moves
  let playerName = LS.get('name', '');
  $('#me-name').textContent = playerName || 'guest';
  $('#me').onclick = () => { const n = prompt('Your player name (max 20 characters):', playerName); if (n != null && n.trim()) { playerName = n.trim().slice(0, 20); LS.set('name', playerName); $('#me-name').textContent = playerName; } };

  // ---------- audio ----------
  let actx = null, muted = LS.get('muted', false);
  $('#mute').textContent = muted ? '🔇' : '🔊';
  $('#mute').onclick = () => { muted = !muted; LS.set('muted', muted); $('#mute').textContent = muted ? '🔇' : '🔊'; };
  function tone(f, d = 0.06, type = 'sine', v = 0.08, slide = 0) {
    if (muted) return; actx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(f * slide, t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d);
  }
  const sfx = { step: () => tone(520, 0.04, 'triangle', 0.03), push: () => tone(140, 0.09, 'square', 0.04, 0.7), goal: () => { tone(660, 0.1, 'sine', 0.08); setTimeout(() => tone(990, 0.14, 'sine', 0.07), 70); }, bump: () => tone(90, 0.05, 'sawtooth', 0.03), undo: () => tone(380, 0.05, 'triangle', 0.03, 0.8), win: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.22, 'triangle', 0.09), i * 110)) };

  // ---------- router ----------
  function show(v) { $$('.view').forEach(e => e.classList.toggle('hidden', e.id !== 'v-' + v)); }
  async function route() {
    const h = location.hash.slice(1) || '/';
    stopReplay();
    if (h.startsWith('/play/')) { show('game'); await openLevel(decodeURIComponent(h.slice(6))); }
    else if (h === '/editor') { show('editor'); edInit(); }
    else { show('menu'); loadMenu(); }
  }
  window.addEventListener('hashchange', route);

  // ---------- menu ----------
  async function loadMenu() {
    const [levels, stats] = await Promise.all([api('/api/levels'), api('/api/stats')]);
    $('#stats').innerHTML = `<div><b>${stats.solves}</b>verified solves</div><div><b>${stats.players}</b>players</div><div><b>${stats.communityLevels}</b>community levels</div>`;
    let unlocked = true;
    $('#levels').innerHTML = levels.map(l => {
      const best = progress[l.id], locked = !unlocked; unlocked = !!best;
      const stars = best ? starCount(best, l.par) : 0;
      return `<div class="lv ${locked ? 'locked' : ''} ${best ? 'done' : ''}" data-k="${l.id}"><span class="st">${'★'.repeat(stars)}</span><span class="n">${l.id} · ${l.boxes} crate${l.boxes > 1 ? "s" : ""}</span><b>${locked ? '🔒 ' : ''}${esc(l.name)}</b><div class="meta"><span>par ${l.par}</span><span>${best ? 'you: ' + best : l.best ? '🏆 ' + l.best.moves : ''}</span></div></div>`;
    }).join('');
    loadCommunity();
  }
  async function loadCommunity() {
    const list = await api('/api/custom?sort=' + $('#comm-sort').value);
    $('#community').innerHTML = list.length ? list.map(c => `<div class="lv ${progress[c.key] ? 'done' : ''}" data-k="${c.key}"><span class="st">❤ ${c.likes}</span><span class="n">by ${esc(c.author)} · ${c.boxes} crate${c.boxes > 1 ? "s" : ""}</span><b>${esc(c.name)}</b><div class="meta"><span>author ${c.par} moves</span><span>${c.plays} plays</span></div></div>`).join('') : '<p class="muted">No community levels yet. Make the first one in the editor.</p>';
  }
  $('#comm-sort').onchange = loadCommunity;
  document.addEventListener('click', e => { const lv = e.target.closest('.lv[data-k]'); if (lv) location.hash = '/play/' + lv.dataset.k; });
  $('#play-daily').onclick = async () => { const d = await api('/api/daily'); location.hash = '/play/' + d.key; };
  $('#play-random').onclick = async () => { const r = await api('/api/random?size=' + $('#rand-size').value); location.hash = '/play/' + r.key; };
  const starCount = (moves, par) => !par ? 3 : moves <= par ? 3 : moves <= par * 1.5 ? 2 : 1;

  // demo animation on the menu: the solver plays a tiny level forever
  (function demo() {
    const cv = $('#demo'), { level, state } = Engine.parse('########\n#------#\n#-$-.#-#\n#-@$-.-#\n#--#---#\n########');
    const sol = Engine.solve(level, state).lurd; let s = state, k = 0, anim = null, facing = 'd';
    const t = Render.fit(cv, level.w, level.h, 360, 300);
    setInterval(() => { if (!document.getElementById('v-menu').classList.contains('hidden')) {
      if (k >= sol.length) { s = state; k = 0; return; }
      const d = sol[k++].toLowerCase(), r = Engine.step(level, s, d);
      anim = { k: 0, fromPlayer: s.player, fromBox: r.push ? r.state.player : null, toBox: r.push ? r.state.player + (r.state.player - s.player) : null };
      facing = d; s = r.state; } }, 260);
    (function loop() { if (anim) anim.k = Math.min(1, anim.k + 0.12); Render.draw(cv, t, level, s, { anim, facing }); requestAnimationFrame(loop); })();
  })();

  // ---------- game ----------
  const G = { info: null, level: null, start: null, state: null, hist: [], future: [], moves: '', anim: null, facing: 'd', t: 40, t0: 0, ended: false, assisted: false, test: false, particles: [], live: null, inside: null, highlight: null, replay: null };
  const cv = $('#board');
  async function openLevel(key, testXsb) {
    $('#win').classList.add('hidden');
    try {
      G.info = testXsb ? { key: 'TEST', kind: 'test', name: 'Test play', xsb: testXsb, leaderboard: [] } : await api('/api/level/' + encodeURIComponent(key));
    } catch (e) { toast(e.message); location.hash = '/'; return; }
    G.test = !!testXsb;
    const p = Engine.parse(G.info.xsb); G.level = p.level; G.start = p.state;
    G.live = Engine.liveSquares(G.level); G.inside = Render.inside(G.level, G.start.player);
    $('#g-name').textContent = G.info.name;
    $('#g-sub').textContent = { campaign: 'Campaign', daily: 'Daily puzzle · same level for everyone today', random: 'Generated level · share the URL to challenge a friend', custom: 'Community level by ' + (G.info.author || ''), test: 'Editor test play' }[G.info.kind] || '';
    $('#par-text').innerHTML = G.info.par ? `Solve in <b>${G.info.par}</b> moves or fewer for ★★★.${G.info.parPushes ? ` The optimal solution uses ${G.info.parPushes} pushes.` : ''}` : 'No par for generated levels. Try to get the fewest moves on the leaderboard.';
    renderBoard(G.info.leaderboard);
    reset(); resize();
  }
  function reset() { G.state = G.start; G.hist = []; G.future = []; G.moves = ''; G.anim = null; G.t0 = 0; G.ended = false; G.assisted = false; G.highlight = null; G.particles = []; hud(); }
  function resize() { if (!G.level) return; const box = cv.parentElement; G.t = Render.fit(cv, G.level.w, G.level.h, box.clientWidth - 30, Math.max(380, innerHeight - 330)); }
  addEventListener('resize', resize);
  function hud() {
    const pushes = (G.moves.match(/[LURD]/g) || []).length;
    $('#g-moves').textContent = G.moves.length; $('#g-pushes').textContent = pushes;
    G.dead = Engine.deadBoxes(G.level, G.state, G.live);
    $('#dead').classList.toggle('hidden', !G.dead.size || G.ended);
  }
  function move(d, record = true, force = false) {
    if (G.ended || (G.replay && !force)) return false;
    const r = Engine.step(G.level, G.state, d); G.facing = d;
    if (!r) { sfx.bump(); return false; }
    if (!G.t0) G.t0 = performance.now();
    const before = G.state;
    G.hist.push({ state: before, moves: G.moves }); if (record) G.future = [];
    G.anim = { k: 0, fromPlayer: before.player, fromBox: r.push ? r.state.player : null, toBox: r.push ? r.state.player * 2 - before.player : null };
    G.state = r.state; G.moves += r.push ? d.toUpperCase() : d; G.highlight = null;
    if (r.push) { sfx.push(); if (G.level.goals[G.anim.toBox]) { sfx.goal(); burst(G.anim.toBox); } } else sfx.step();
    hud();
    if (Engine.isSolved(G.level, G.state)) { if (G.replay) { G.ended = true; sfx.win(); } else win(); }
    return true;
  }
  function undo() { if (G.ended || G.replay || !G.hist.length) return; const h = G.hist.pop(); G.future.push(G.moves.slice(h.moves.length)); G.state = h.state; G.moves = h.moves; G.anim = null; sfx.undo(); hud(); }
  function redo() { const m = G.future.pop(); if (m) move(m.toLowerCase(), false); }
  function burst(i) { const x = (i % G.level.w + .5) * G.t, y = (Math.floor(i / G.level.w) + .5) * G.t; for (let k = 0; k < 18; k++) { const a = Math.random() * 6.28, v = 1 + Math.random() * 3; G.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, life: 1, s: 3 + Math.random() * 3, c: ['#ffb84d', '#5ee6b5', '#ff7ac8'][k % 3] }); } }

  // walk to a clicked tile
  cv.addEventListener('click', e => {
    if (G.ended || G.replay || swipe.moved) return;
    const r = cv.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / G.t), y = Math.floor((e.clientY - r.top) / G.t), i = y * G.level.w + x;
    const p = Engine.walkPath(G.level, G.state.boxes, G.state.player, i);
    if (p) playSeq(p, 45);
  });
  let seqTimer = null;
  function playSeq(seq, ms = 90, done) { clearInterval(seqTimer); let k = 0; seqTimer = setInterval(() => { if (k >= seq.length || G.ended) { clearInterval(seqTimer); done && done(); return; } move(seq[k++].toLowerCase()); }, ms); }
  const swipe = { x: 0, y: 0, moved: false };
  cv.addEventListener('touchstart', e => { swipe.x = e.touches[0].clientX; swipe.y = e.touches[0].clientY; swipe.moved = false; }, { passive: true });
  cv.addEventListener('touchend', e => { const dx = e.changedTouches[0].clientX - swipe.x, dy = e.changedTouches[0].clientY - swipe.y; if (Math.max(Math.abs(dx), Math.abs(dy)) > 24) { swipe.moved = true; move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : (dy > 0 ? 'd' : 'u')); setTimeout(() => swipe.moved = false, 50); } });
  $$('.dpad button').forEach(b => b.onclick = () => move(b.dataset.d));
  const KEYS = { ArrowLeft: 'l', ArrowUp: 'u', ArrowRight: 'r', ArrowDown: 'd', a: 'l', w: 'u', d: 'r', s: 'd' };
  addEventListener('keydown', e => {
    if ($('#v-game').classList.contains('hidden') || e.target.matches('input,textarea,select')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (KEYS[k]) { e.preventDefault(); clearInterval(seqTimer); move(KEYS[k]); }
    else if (k === 'z' || k === 'Backspace') { e.preventDefault(); undo(); } else if (k === 'y') redo(); else if (k === 'r') reset(); else if (k === 'h') hint();
  });
  $('#undo').onclick = undo; $('#redo').onclick = redo; $('#restart').onclick = reset; $('#hint').onclick = () => hint();
  $('#back').onclick = () => { location.hash = G.test ? '/editor' : '/'; };

  // ---------- hints via Web Worker ----------
  let worker = null, reqId = 0; const pending = new Map();
  function solveAsync(xsb, maxStates) { worker ||= new Worker('/solver-worker.js'); worker.onmessage = ({ data }) => { pending.get(data.id)?.(data); pending.delete(data.id); }; return new Promise(res => { const id = ++reqId; pending.set(id, res); worker.postMessage({ id, xsb, maxStates }); }); }
  async function hint() {
    if (G.ended || G.replay) return;
    if (G.dead.size) { toast('A crate is stuck. Undo first'); return; }
    $('#hint').disabled = true; $('#hint').textContent = '💡 Thinking…';
    const r = await solveAsync(Engine.serialize(G.level, G.state), 150000);
    $('#hint').disabled = false; $('#hint').textContent = '💡 Hint';
    if (!r.solved) { toast(r.reason === 'no solution' ? 'No solution from here. Undo a few moves' : 'Too complex to hint from here'); return; }
    G.assisted = true;
    const firstPush = r.lurd.search(/[LURD]/);
    const seq = r.lurd.slice(0, firstPush + 1);
    toast(`Hint: ${r.pushes} pushes left from here (found in ${r.ms} ms)`);
    playSeq(seq, 70);
  }

  // ---------- win ----------
  async function win() {
    G.ended = true; clearInterval(seqTimer);
    const ms = performance.now() - G.t0, moves = G.moves.length, pushes = (G.moves.match(/[LURD]/g) || []).length;
    const stars = starCount(moves, G.info.par);
    setTimeout(sfx.win, 150);
    for (let k = 0; k < 6; k++) setTimeout(() => G.state.boxes.forEach(burst), k * 120);
    $('#stars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    $('#win-title').textContent = ['', 'Solved!', 'Great job!', 'Perfect!'][stars];
    $('#win-text').innerHTML = `<b>${moves}</b> moves · <b>${pushes}</b> pushes · ${fmt(ms)}${G.info.par ? ` · par ${G.info.par}` : ''}`;
    $('#win-rank').textContent = '';
    const acts = $('#win-actions'); acts.innerHTML = '';
    const btn = (label, fn, cls = '') => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.innerHTML = label; b.onclick = fn; acts.appendChild(b); return b; };
    if (G.test) {
      acts.innerHTML = `<input id="pub-name" placeholder="Level name" maxlength="20" /><input id="pub-author" placeholder="Your name" maxlength="20" value="${esc(playerName)}" />`;
      const solution = G.moves;
      btn('🚀 Publish level', async () => {
        try { const r = await api('/api/custom', { method: 'POST', body: { name: $('#pub-name').value, author: $('#pub-author').value, xsb: G.info.xsb, solution } }); toast('Published!'); location.hash = '/play/' + r.key; }
        catch (e) { toast(e.message); }
      }, 'primary');
      btn('🛠 Back to editor', () => { location.hash = '/editor'; });
    } else {
      const prev = progress[G.info.key];
      if (!G.assisted && (!prev || moves < prev)) { progress[G.info.key] = moves; LS.set('progress', progress); }
      if (G.assisted) $('#win-rank').textContent = 'You used a hint, so this run is not submitted to the leaderboard.';
      else {
        if (!playerName) { const n = prompt('Solved! Enter a name for the leaderboard:', ''); if (n && n.trim()) { playerName = n.trim().slice(0, 20); LS.set('name', playerName); $('#me-name').textContent = playerName; } }
        if (playerName) try {
          const r = await api('/api/scores', { method: 'POST', body: { key: G.info.key, name: playerName, moves: G.moves, timeMs: Math.round(ms) } });
          $('#win-rank').textContent = r.improved ? `Verified by the server ✓ · you are #${r.rank} on this level` : `Verified ✓ · your best (#${r.rank}) is still better`;
          renderBoard(r.leaderboard);
        } catch (e) { $('#win-rank').textContent = 'Could not submit: ' + e.message; }
      }
      if (G.info.kind === 'campaign') { const n = 'L' + String(+G.info.key.slice(1) + 1).padStart(2, '0'); btn('Next level →', () => { location.hash = '/play/' + n; }, 'primary').disabled = +G.info.key.slice(1) >= 10; }
      if (G.info.kind === 'random') btn('🎲 Another one', async () => { const r = await api('/api/random?size=' + (G.info.size || 'm')); location.hash = '/play/' + r.key; }, 'primary');
      if (G.info.kind === 'custom') btn('❤ Like', async e => { try { const r = await api(`/api/custom/${G.info.key.slice(2)}/like`, { method: 'POST', body: { voter: LS.get('voter', null) || (LS.set('voter', Math.random().toString(36).slice(2)), LS.get('voter')) } }); e.target.textContent = '❤ ' + r.likes; } catch (err) { toast(err.message); } });
      btn('⟲ Play again', () => { $('#win').classList.add('hidden'); reset(); });
      btn('🔗 Share', () => { navigator.clipboard?.writeText(location.href); toast('Link copied'); });
    }
    setTimeout(() => $('#win').classList.remove('hidden'), 500);
  }

  // ---------- leaderboard & replays ----------
  function renderBoard(list = []) {
    $('#board-list').innerHTML = list.length ? list.map((s, i) => `<div class="lb ${s.name === playerName ? 'me' : ''}" data-id="${s.id}" title="Watch replay"><span class="r">${['🥇', '🥈', '🥉'][i] || i + 1}</span><span class="nm">${esc(s.name)}</span><span>${s.moves} <small class="muted">/${s.pushes}p</small></span></div>`).join('') : '<p class="muted small">No verified solves yet. Be the first!</p>';
    $$('#board-list .lb').forEach(el => el.onclick = () => watch(el.dataset.id));
  }
  async function watch(id) {
    const r = await api('/api/replay/' + id).catch(e => toast(e.message)); if (!r) return;
    $('#win').classList.add('hidden'); reset(); G.replay = true; toast(`▶ Replay: ${r.name} · ${r.moves} moves`);
    let k = 0; clearInterval(seqTimer);
    seqTimer = setInterval(() => { if (k >= r.lurd.length) { stopReplay(); toast('Replay finished'); return; } const ok = move(r.lurd[k++].toLowerCase(), true, true); if (!ok) stopReplay(); }, 110);
  }
  function stopReplay() { if (G.replay) { G.replay = null; clearInterval(seqTimer); setTimeout(reset, 600); } }

  // ---------- render loop ----------
  (function loop() {
    if (!$('#v-game').classList.contains('hidden') && G.level) {
      if (G.anim) { G.anim.k = Math.min(1, G.anim.k + 0.2); if (G.anim.k >= 1) G.anim = null; }
      G.particles = G.particles.filter(p => (p.x += p.vx, p.y += p.vy, p.vy += 0.12, p.life -= 0.025) > 0);
      Render.draw(cv, G.t, G.level, G.state, { anim: G.anim, facing: G.facing, dead: G.dead, particles: G.particles, inside: G.inside, highlight: G.highlight });
      if (G.t0 && !G.ended) $('#g-time').textContent = fmt(performance.now() - G.t0);
    }
    requestAnimationFrame(loop);
  })();

  // ---------- editor ----------
  const ED = { w: 10, h: 8, grid: [], tool: '#', paint: false, t: 40 };
  const edCv = $('#ed');
  function edBlank(w, h) { ED.w = w; ED.h = h; ED.grid = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (x === 0 || y === 0 || x === w - 1 || y === h - 1) ? '#' : '-')); }
  function edInit() { if (!ED.grid.length) { const saved = LS.get('editor', null); saved ? edLoad(saved) : edBlank(10, 8); } edDraw(); }
  function edXsb() { return ED.grid.map(r => r.join('').replace(/\s+$/, '')).join('\n'); }
  function edLoad(xsb) { const rows = xsb.replace(/\r/g, '').split('\n').filter(r => r.length); const w = Math.min(20, Math.max(...rows.map(r => r.length))), h = Math.min(16, rows.length); ED.w = w; ED.h = h; ED.grid = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => { const c = rows[y][x] || ' '; return c === '_' ? '-' : c; })); $('#ed-w').value = w; $('#ed-h').value = h; }
  function edDraw() {
    const box = edCv.parentElement; ED.t = Render.fit(edCv, ED.w, ED.h, Math.min(760, box.clientWidth), innerHeight - 240);
    const ctx = edCv.getContext('2d'), t = ED.t;
    ctx.clearRect(0, 0, edCv.width, edCv.height);
    for (let y = 0; y < ED.h; y++) for (let x = 0; x < ED.w; x++) {
      const c = ED.grid[y][x], px = x * t, py = y * t;
      ctx.strokeStyle = '#ffffff10'; ctx.strokeRect(px + .5, py + .5, t - 1, t - 1);
      if (c === ' ') continue;
      if (c === '#') { ctx.fillStyle = Render.C.wall; Render.rr(ctx, px + 1, py + 1, t - 2, t - 2, t * .18); ctx.fill(); continue; }
      ctx.fillStyle = (x + y) % 2 ? Render.C.floor : Render.C.floor2; ctx.fillRect(px, py, t, t);
      if ('.*+'.includes(c)) { ctx.strokeStyle = Render.C.goal; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px + t / 2, py + t / 2, t * .26, 0, 7); ctx.stroke(); ctx.lineWidth = 1; }
      if ('$*'.includes(c)) Render.drawCrate(ctx, px, py, t, c === '*', false);
      if ('@+'.includes(c)) Render.drawPlayer(ctx, px, py, t, 'd', 0);
    }
    $('#ed-xsb').value = edXsb(); LS.set('editor', edXsb()); edValidate();
  }
  function edValidate() { try { Engine.parse(edXsb()); $('#ed-status').textContent = '✓ The level is valid. Check it is solvable or test play it.'; return true; } catch (e) { $('#ed-status').textContent = '✗ ' + e.message; return false; } }
  function edPaint(e) {
    const r = edCv.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / ED.t), y = Math.floor((e.clientY - r.top) / ED.t);
    if (x < 0 || y < 0 || x >= ED.w || y >= ED.h) return;
    const cur = ED.grid[y][x], goal = '.*+'.includes(cur), tool = e.buttons === 2 ? '-' : ED.tool;
    let c = tool;
    if (tool === '@') { ED.grid.forEach(row => row.forEach((v, i) => { if (v === '@') row[i] = '-'; if (v === '+') row[i] = '.'; })); c = goal ? '+' : '@'; }
    else if (tool === '$') c = goal ? '*' : '$';
    else if (tool === '.') c = cur === '$' ? '*' : cur === '@' ? '+' : '.';
    if (ED.grid[y][x] !== c) { ED.grid[y][x] = c; edDraw(); }
  }
  edCv.addEventListener('pointerdown', e => { ED.paint = true; edPaint(e); }); edCv.addEventListener('pointermove', e => ED.paint && edPaint(e)); addEventListener('pointerup', () => ED.paint = false); edCv.addEventListener('contextmenu', e => e.preventDefault());
  $$('#tools button').forEach(b => b.onclick = () => { $$('#tools button').forEach(x => x.classList.remove('on')); b.classList.add('on'); ED.tool = b.dataset.t; });
  $('#ed-clear').onclick = () => { edBlank(Math.min(20, Math.max(5, +$('#ed-w').value)), Math.min(16, Math.max(5, +$('#ed-h').value))); edDraw(); };
  $('#ed-load').onclick = () => { edLoad($('#ed-xsb').value); edDraw(); };
  $('#ed-solve').onclick = async () => { if (!edValidate()) return; $('#ed-status').textContent = '🤖 Solving…'; const r = await solveAsync(edXsb(), 250000); $('#ed-status').textContent = r.solved ? `✓ Solvable: ${r.pushes} pushes, ${r.lurd.length} moves (searched ${r.states} positions)` : r.reason === 'no solution' ? '✗ This level cannot be solved.' : `? Too big to prove (${r.states} positions). Try test play.`; };
  $('#ed-test').onclick = () => { if (!edValidate()) return toast('Fix the level first'); try { if (Engine.isSolved(...Object.values(Engine.parse(edXsb())))) return toast('The level is already solved'); } catch {} show('game'); history.replaceState(null, '', '#/test'); openLevel(null, edXsb()); };

  route();
})();
