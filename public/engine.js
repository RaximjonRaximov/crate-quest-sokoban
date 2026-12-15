/* Crate Quest engine — Sokoban rules, LURD replay validation, reverse-play level generator,
 * dead-square analysis and a push-optimal BFS solver. UMD: shared by browser and server. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DIRS = { l: [-1, 0], u: [0, -1], r: [1, 0], d: [0, 1] };
  const DKEYS = ['l', 'u', 'r', 'd'];

  // ---------- parsing ----------
  function parse(xsb) {
    const rows = String(xsb).replace(/\r/g, '').split('\n').filter((r, i, a) => r.trim() !== '' || (i > 0 && i < a.length - 1 && false));
    const h = rows.length, w = Math.max(0, ...rows.map(r => r.length));
    const walls = new Uint8Array(w * h), goals = new Uint8Array(w * h), boxes = [];
    let player = -1, nGoals = 0;
    rows.forEach((row, y) => {
      for (let x = 0; x < w; x++) {
        const c = row[x] ?? ' ', i = y * w + x;
        if (c === '#') walls[i] = 1;
        if (c === '.' || c === '*' || c === '+') { goals[i] = 1; nGoals++; }
        if (c === '$' || c === '*') boxes.push(i);
        if (c === '@' || c === '+') { if (player >= 0) throw new Error('more than one player'); player = i; }
        if (!'#.$*@+ -_'.includes(c)) throw new Error(`invalid character "${c}"`);
      }
    });
    if (player < 0) throw new Error('no player (@)');
    if (!boxes.length) throw new Error('no boxes ($)');
    if (boxes.length !== nGoals) throw new Error(`boxes (${boxes.length}) and goals (${nGoals}) must match`);
    const level = { w, h, walls, goals };
    // the player must be enclosed — flood fill must not reach the border
    const seen = reach(level, new Set(), player);
    for (const i of seen) { const x = i % w, y = (i / w) | 0; if (x === 0 || y === 0 || x === w - 1 || y === h - 1) throw new Error('level is not enclosed by walls'); }
    for (const b of boxes) if (!seen.has(b)) throw new Error('every box must be inside the playable area');
    return { level, state: { player, boxes: new Set(boxes) } };
  }
  function serialize(level, state) {
    let out = '';
    for (let y = 0; y < level.h; y++) {
      let row = '';
      for (let x = 0; x < level.w; x++) {
        const i = y * level.w + x, g = level.goals[i], b = state.boxes.has(i), p = state.player === i;
        row += level.walls[i] ? '#' : p ? (g ? '+' : '@') : b ? (g ? '*' : '$') : g ? '.' : ' ';
      }
      out += row.replace(/\s+$/, '') + '\n';
    }
    return out.replace(/\n$/, '');
  }
  const clone = s => ({ player: s.player, boxes: new Set(s.boxes) });
  const neighbor = (level, i, d) => { const [dx, dy] = DIRS[d]; const x = i % level.w + dx, y = ((i / level.w) | 0) + dy; return x < 0 || y < 0 || x >= level.w || y >= level.h ? -1 : y * level.w + x; };

  // ---------- rules ----------
  // Returns { state, push } or null when blocked. Never mutates the input.
  function step(level, state, d) {
    const n = neighbor(level, state.player, d);
    if (n < 0 || level.walls[n]) return null;
    if (state.boxes.has(n)) {
      const nn = neighbor(level, n, d);
      if (nn < 0 || level.walls[nn] || state.boxes.has(nn)) return null;
      const s = clone(state); s.boxes.delete(n); s.boxes.add(nn); s.player = n;
      return { state: s, push: true };
    }
    return { state: { player: n, boxes: state.boxes }, push: false };
  }
  const isSolved = (level, state) => { for (const b of state.boxes) if (!level.goals[b]) return false; return true; };

  // Replay a LURD string (case-insensitive input; uppercase in output marks pushes).
  function replay(level, start, moves) {
    let s = start, pushes = 0, lurd = '';
    const str = String(moves);
    if (!/^[lurdLURD]*$/.test(str)) return { valid: false, error: 'moves must contain only l, u, r, d' };
    for (let k = 0; k < str.length; k++) {
      const r = step(level, s, str[k].toLowerCase());
      if (!r) return { valid: false, error: `illegal move #${k + 1}`, at: k };
      s = r.state; if (r.push) pushes++;
      lurd += r.push ? str[k].toUpperCase() : str[k].toLowerCase();
    }
    return { valid: true, solved: isSolved(level, s), moves: str.length, pushes, lurd, state: s };
  }

  function reach(level, boxes, from) {
    const seen = new Set([from]), q = [from];
    while (q.length) { const i = q.pop(); for (const d of DKEYS) { const n = neighbor(level, i, d); if (n >= 0 && !level.walls[n] && !boxes.has(n) && !seen.has(n)) { seen.add(n); q.push(n); } } }
    return seen;
  }
  // Shortest walking path (as lurd) from a to b avoiding boxes; null when unreachable.
  function walkPath(level, boxes, a, b) {
    if (a === b) return '';
    const prev = new Map([[a, null]]), q = [a];
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      for (const d of DKEYS) {
        const n = neighbor(level, i, d);
        if (n < 0 || level.walls[n] || boxes.has(n) || prev.has(n)) continue;
        prev.set(n, [i, d]);
        if (n === b) { let p = '', c = n; while (prev.get(c)) { p = prev.get(c)[1] + p; c = prev.get(c)[0]; } return p; }
        q.push(n);
      }
    }
    return null;
  }

  // ---------- deadlock analysis ----------
  // A floor cell is "live" if a box standing there can still be pushed onto some goal (pull-reachability from goals).
  function liveSquares(level) {
    const live = new Uint8Array(level.w * level.h), q = [];
    for (let i = 0; i < live.length; i++) if (level.goals[i]) { live[i] = 1; q.push(i); }
    while (q.length) {
      const i = q.pop();
      for (const d of DKEYS) {
        const from = neighbor(level, i, d), pl = from >= 0 ? neighbor(level, from, d) : -1;
        if (from < 0 || pl < 0 || level.walls[from] || level.walls[pl] || live[from]) continue;
        live[from] = 1; q.push(from);
      }
    }
    return live;
  }
  // Boxes that can never reach a goal (dead square or frozen 2×2 block not on goals).
  function deadBoxes(level, state, live = liveSquares(level)) {
    const dead = new Set();
    for (const b of state.boxes) if (!live[b]) dead.add(b);
    const solid = i => i < 0 || level.walls[i] || state.boxes.has(i);
    for (const b of state.boxes) {
      for (const [d1, d2] of [['r', 'd'], ['l', 'd'], ['r', 'u'], ['l', 'u']]) {
        const a = neighbor(level, b, d1), c = neighbor(level, b, d2), e = a >= 0 ? neighbor(level, a, d2) : -1;
        const cells = [b, a, c, e];
        if (cells.every(solid) && cells.some(i => i >= 0 && state.boxes.has(i) && !level.goals[i])) cells.forEach(i => { if (i >= 0 && state.boxes.has(i)) dead.add(i); });
      }
    }
    return dead;
  }

  // 2×2 block of walls/boxes containing cell i with any box off-goal → unsolvable.
  function squareFrozen(level, boxes, i) {
    const solid = c => c < 0 || level.walls[c] || boxes.has(c);
    for (const [d1, d2] of [['r', 'd'], ['l', 'd'], ['r', 'u'], ['l', 'u']]) {
      const a = neighbor(level, i, d1), c = neighbor(level, i, d2), e = a >= 0 ? neighbor(level, a, d2) : -1;
      const cells = [i, a, c, e];
      if (cells.every(solid) && cells.some(k => k >= 0 && boxes.has(k) && !level.goals[k])) return true;
    }
    return false;
  }

  // ---------- solver (BFS over pushes; returns full LURD) ----------
  function solve(level, start, { maxStates = 200000 } = {}) {
    const live = liveSquares(level), N = level.w * level.h, W = level.w;
    // fast flood fill with reusable typed arrays (the solver's hot path)
    const mark = new Uint32Array(N), occ = new Uint8Array(N), stack = new Int32Array(N);
    let gen = 0;
    const fill = (boxes, from) => {
      gen++; for (const b of boxes) occ[b] = 1;
      let sp = 0, min = from; stack[sp++] = from; mark[from] = gen;
      while (sp) {
        const i = stack[--sp]; if (i < min) min = i;
        for (const n of [i - 1, i + 1, i - W, i + W]) if (n >= 0 && n < N && !level.walls[n] && !occ[n] && mark[n] !== gen) { mark[n] = gen; stack[sp++] = n; }
      }
      for (const b of boxes) occ[b] = 0;
      return min;
    };
    const keyOf = (boxes, player) => { const m = fill(boxes, player); return [...boxes].sort((a, b) => a - b).join(',') + '|' + m; };
    const startKey = keyOf(start.boxes, start.player);
    const prev = new Map([[startKey, null]]);
    let frontier = [{ boxes: start.boxes, player: start.player, key: startKey }];
    if (isSolved(level, start)) return { solved: true, lurd: '', pushes: 0, states: 1 };
    while (frontier.length) {
      const next = [];
      for (const node of frontier) {
        fill(node.boxes, node.player);
        const moves = []; // collect legal pushes first: keyOf() below reuses the flood-fill marks
        for (const b of node.boxes) for (const d of DKEYS) {
          const [dx, dy] = DIRS[d];
          const from = b - dx - dy * level.w, to = neighbor(level, b, d);
          if (from < 0 || from >= N || mark[from] !== gen || to < 0 || level.walls[to] || node.boxes.has(to) || !live[to]) continue;
          moves.push([b, d, from, to]);
        }
        for (const [b, d, from, to] of moves) {
          const nb = new Set(node.boxes); nb.delete(b); nb.add(to);
          if (squareFrozen(level, nb, to)) continue;
          const key = keyOf(nb, b);
          if (prev.has(key)) continue;
          prev.set(key, { parent: node.key, from, d, boxesBefore: node.boxes, playerBefore: node.player, box: b });
          const child = { boxes: nb, player: b, key };
          if (isSolved(level, child)) return { solved: true, ...rebuild(level, prev, key), states: prev.size };
          if (prev.size > maxStates) return { solved: false, reason: 'search limit reached', states: prev.size };
          next.push(child);
        }
      }
      frontier = next;
    }
    return { solved: false, reason: 'no solution', states: prev.size };
  }
  function rebuild(level, prev, key) {
    const chain = [];
    for (let k = key; prev.get(k); k = prev.get(k).parent) chain.unshift(prev.get(k));
    let lurd = '';
    for (const c of chain) lurd += walkPath(level, c.boxesBefore, c.playerBefore, c.from) + c.d.toUpperCase();
    return { lurd, pushes: chain.length };
  }

  // ---------- generator (reverse play guarantees solvability) ----------
  function rng(seed) { let a = (typeof seed === 'string' ? hash(seed) : seed) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  function generate(seed, { w = 9, h = 8, boxes = 3, pulls = 120, tries = 60 } = {}) {
    const R = rng(seed), ri = n => Math.floor(R() * n);
    let best = null;
    for (let t = 0; t < tries; t++) {
      const W = w, H = h, walls = new Uint8Array(W * H).fill(1), goals = new Uint8Array(W * H);
      // carve rooms with a random walk of 2×2 / 1×1 stamps
      let x = 1 + ri(W - 2), y = 1 + ri(H - 2), carved = 0;
      const target = Math.floor((W - 2) * (H - 2) * (0.5 + R() * 0.15));
      for (let k = 0; k < 2000 && carved < target; k++) {
        const big = R() < 0.4;
        for (const [ox, oy] of big ? [[0, 0], [1, 0], [0, 1], [1, 1]] : [[0, 0]]) {
          const cx = x + ox, cy = y + oy;
          if (cx > 0 && cy > 0 && cx < W - 1 && cy < H - 1 && walls[cy * W + cx]) { walls[cy * W + cx] = 0; carved++; }
        }
        const [dx, dy] = DIRS[DKEYS[ri(4)]];
        x = Math.min(W - 2, Math.max(1, x + dx)); y = Math.min(H - 2, Math.max(1, y + dy));
      }
      const floor = []; for (let i = 0; i < walls.length; i++) if (!walls[i]) floor.push(i);
      if (floor.length < boxes * 3 + 4) continue;
      const level = { w: W, h: H, walls, goals };
      // goals on cells with at least 2 open neighbours
      const open = i => DKEYS.filter(d => { const n = neighbor(level, i, d); return n >= 0 && !walls[n]; }).length;
      const cand = floor.filter(i => open(i) >= 2);
      const gs = new Set(); while (gs.size < boxes && gs.size < cand.length) gs.add(cand[ri(cand.length)]);
      if (gs.size < boxes) continue;
      gs.forEach(g => goals[g] = 1);
      const free = floor.filter(i => !gs.has(i));
      let s = { player: free[ri(free.length)], boxes: new Set(gs) };
      // random reverse moves: walk, or pull a box behind the player
      const moved = new Set();
      let pullCount = 0;
      for (let k = 0; k < pulls * 6 && pullCount < pulls; k++) {
        const d = DKEYS[ri(4)], [dx, dy] = DIRS[d];
        const n = neighbor(level, s.player, d);
        if (n < 0 || walls[n] || s.boxes.has(n)) continue;
        const behind = s.player - dx - dy * W; // box on the opposite side gets pulled
        if (s.boxes.has(behind) && R() < 0.7) {
          const nb = new Set(s.boxes); nb.delete(behind); nb.add(s.player);
          moved.add(behind); s = { player: n, boxes: nb }; pullCount++;
        } else s = { player: n, boxes: s.boxes };
      }
      if (isSolved(level, s)) continue;
      const offGoal = [...s.boxes].filter(b => !goals[b]).length;
      // score: boxes off goal and spread distance, prefer puzzles that are not trivial
      let spread = 0; for (const b of s.boxes) { let m = Infinity; for (const g of gs) m = Math.min(m, Math.abs(b % W - g % W) + Math.abs(((b / W) | 0) - ((g / W) | 0))); spread += m; }
      const score = offGoal * 10 + spread;
      if (!best || score > best.score) best = { score, level, state: s };
    }
    if (!best) throw new Error('could not generate a level');
    return trim(best.level, best.state);
  }
  // Remove unreachable interior and fully-walled outer rows/cols; returns XSB.
  function trim(level, state) {
    const r = reach(level, new Set(), state.player), W = level.w;
    const keep = new Set(r);
    // walls adjacent (incl. diagonals) to reachable floor are kept, others become empty space
    const walls = new Uint8Array(level.walls.length), outside = new Uint8Array(level.walls.length);
    for (let i = 0; i < walls.length; i++) {
      if (keep.has(i)) continue;
      const x = i % W, y = (i / W) | 0; let adj = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < W && ny < level.h && keep.has(ny * W + nx)) adj = true; }
      if (adj) walls[i] = 1; else outside[i] = 1;
    }
    let out = [];
    for (let y = 0; y < level.h; y++) {
      let row = '';
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (outside[i]) { row += ' '; continue; }
        if (walls[i]) { row += '#'; continue; }
        const g = level.goals[i], b = state.boxes.has(i), p = state.player === i;
        row += p ? (g ? '+' : '@') : b ? (g ? '*' : '$') : g ? '.' : '-';
      }
      out.push(row);
    }
    out = out.filter(r => r.trim());
    const left = Math.min(...out.map(r => r.search(/\S/))); out = out.map(r => r.slice(left).replace(/\s+$/, ''));
    return out.join('\n');
  }

  return { DIRS, parse, serialize, step, isSolved, replay, reach, walkPath, liveSquares, deadBoxes, solve, generate, rng, hash, clone };
});
