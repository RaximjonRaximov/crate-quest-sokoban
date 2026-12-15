/* Canvas renderer: floor, walls, goals, crates (green on goal, red when dead) and the player, with tweening. */
const Render = (() => {
  const C = { floor: '#3a2f5c', floor2: '#352a55', wall: '#6b4fa8', wallTop: '#8c6fd1', wallDark: '#4a3578', goal: '#ffb84d', crate: '#c98a4b', crateDark: '#8a5a2b', crateOn: '#41c99a', crateOnDark: '#228066', dead: '#ff6b8a', player: '#ffd7f0', void: 'transparent' };
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function fit(canvas, w, h, maxW, maxH) {
    const t = Math.max(16, Math.min(64, Math.floor(Math.min(maxW / w, maxH / h))));
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * t * dpr; canvas.height = h * t * dpr; canvas.style.width = w * t + 'px'; canvas.style.height = h * t + 'px';
    canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    return t;
  }
  // which cells are inside (floor reachable area incl. goals/boxes) — used to avoid painting floor outside walls
  function inside(level, player) {
    const r = Engine.reach(level, new Set(), player), s = new Uint8Array(level.w * level.h);
    r.forEach(i => s[i] = 1); return s;
  }
  function drawTiles(ctx, level, t, ins, time) {
    for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
      const i = y * level.w + x, px = x * t, py = y * t;
      if (level.walls[i]) {
        ctx.fillStyle = C.wallDark; rr(ctx, px + 1, py + 2, t - 2, t - 2, t * 0.18); ctx.fill();
        ctx.fillStyle = C.wall; rr(ctx, px + 1, py + 1, t - 2, t - 5, t * 0.18); ctx.fill();
        ctx.fillStyle = C.wallTop; rr(ctx, px + t * 0.18, py + t * 0.14, t * 0.64, t * 0.18, t * 0.08); ctx.fill();
      } else if (ins[i]) {
        ctx.fillStyle = (x + y) % 2 ? C.floor : C.floor2; ctx.fillRect(px, py, t, t);
        if (level.goals[i]) {
          const pulse = 0.75 + Math.sin(time / 300 + i) * 0.12;
          ctx.strokeStyle = C.goal; ctx.lineWidth = Math.max(2, t * 0.07); ctx.globalAlpha = pulse;
          ctx.beginPath(); ctx.arc(px + t / 2, py + t / 2, t * 0.26, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = C.goal; ctx.beginPath(); ctx.arc(px + t / 2, py + t / 2, t * 0.08, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
        }
      }
    }
  }
  function drawCrate(ctx, px, py, t, on, dead) {
    const m = t * 0.1, s = t - m * 2;
    ctx.fillStyle = 'rgba(0,0,0,.25)'; rr(ctx, px + m + 2, py + m + 4, s, s, t * 0.12); ctx.fill();
    ctx.fillStyle = dead ? '#a33a55' : on ? C.crateOnDark : C.crateDark; rr(ctx, px + m, py + m, s, s, t * 0.12); ctx.fill();
    ctx.fillStyle = dead ? C.dead : on ? C.crateOn : C.crate; rr(ctx, px + m + t * 0.06, py + m + t * 0.06, s - t * 0.12, s - t * 0.12, t * 0.08); ctx.fill();
    ctx.strokeStyle = dead ? '#a33a55' : on ? C.crateOnDark : C.crateDark; ctx.lineWidth = Math.max(2, t * 0.07);
    ctx.beginPath(); ctx.moveTo(px + m + t * 0.12, py + m + t * 0.12); ctx.lineTo(px + t - m - t * 0.12, py + t - m - t * 0.12); ctx.moveTo(px + t - m - t * 0.12, py + m + t * 0.12); ctx.lineTo(px + m + t * 0.12, py + t - m - t * 0.12); ctx.stroke();
    if (on) { ctx.fillStyle = '#fff'; ctx.font = `bold ${t * 0.32}px Fredoka`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('✓', px + t / 2, py + t / 2); }
  }
  function drawPlayer(ctx, px, py, t, facing, time, bob = 0) {
    const cx = px + t / 2, cy = py + t / 2 + Math.sin(time / 180) * t * 0.02 - bob;
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(cx, py + t * 0.86, t * 0.26, t * 0.08, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff7ac8'; ctx.beginPath(); ctx.arc(cx, cy, t * 0.33, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.player; ctx.beginPath(); ctx.arc(cx, cy - t * 0.03, t * 0.27, 0, Math.PI * 2); ctx.fill();
    const [fx, fy] = Engine.DIRS[facing] || [0, 1];
    for (const s of [-1, 1]) {
      const ex = cx + fx * t * 0.1 + (fy !== 0 ? s * t * 0.1 : 0), ey = cy - t * 0.05 + fy * t * 0.08 + (fx !== 0 ? s * t * 0.07 : 0);
      ctx.fillStyle = '#2a1a3a'; ctx.beginPath(); ctx.arc(ex, ey, t * 0.05, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ex + t * 0.015, ey - t * 0.015, t * 0.016, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#ff9ad5'; ctx.globalAlpha = .6; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + s * t * 0.17, cy + t * 0.08, t * 0.04, 0, Math.PI * 2); ctx.fill(); } ctx.globalAlpha = 1;
  }
  // anim: { k: 0..1, fromPlayer, fromBox, toBox }
  function draw(canvas, t, level, state, opts = {}) {
    const ctx = canvas.getContext('2d'), time = performance.now();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const ins = opts.inside || inside(level, state.player);
    drawTiles(ctx, level, t, ins, time);
    const pos = i => [(i % level.w) * t, Math.floor(i / level.w) * t];
    const a = opts.anim, ease = a ? 1 - Math.pow(1 - a.k, 3) : 1;
    const lerp = (from, to) => { const [x0, y0] = pos(from), [x1, y1] = pos(to); return [x0 + (x1 - x0) * ease, y0 + (y1 - y0) * ease]; };
    if (opts.highlight) for (const i of opts.highlight) { const [x, y] = pos(i); ctx.fillStyle = 'rgba(94,230,181,.25)'; rr(ctx, x + 3, y + 3, t - 6, t - 6, 6); ctx.fill(); }
    for (const b of state.boxes) {
      const [x, y] = a && a.toBox === b ? lerp(a.fromBox, b) : pos(b);
      drawCrate(ctx, x, y, t, level.goals[b] && (!a || a.toBox !== b || a.k >= 1), opts.dead && opts.dead.has(b));
    }
    const [px, py] = a ? lerp(a.fromPlayer, state.player) : pos(state.player);
    drawPlayer(ctx, px, py, t, opts.facing || 'd', time, a ? Math.sin(a.k * Math.PI) * t * 0.08 : 0);
    if (opts.particles) for (const p of opts.particles) { ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.c; ctx.fillRect(p.x, p.y, p.s, p.s); } ctx.globalAlpha = 1;
  }
  return { draw, fit, inside, rr, C, drawCrate, drawPlayer };
})();
