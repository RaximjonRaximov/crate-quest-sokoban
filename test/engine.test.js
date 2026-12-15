const test = require('node:test');
const assert = require('node:assert');
const E = require('../public/engine');
const LEVELS = require('../src/levels');

test('parse validates levels', () => {
  assert.throws(() => E.parse('#####\n#@$ #\n#####'), /must match/);
  assert.throws(() => E.parse('#####\n# $.#\n#####'), /no player/);
  assert.throws(() => E.parse('@$.'), /enclosed/);
  const { level, state } = E.parse('#####\n#@$.#\n#####');
  assert.strictEqual(level.w, 5); assert.strictEqual(state.boxes.size, 1);
});

test('step: walking, pushing and blocking', () => {
  const { level, state } = E.parse('######\n#@$$.#\n#   .#\n######');
  assert.strictEqual(E.step(level, state, 'r'), null, 'cannot push two crates');
  assert.strictEqual(E.step(level, state, 'u'), null, 'wall blocks');
  const r = E.step(level, state, 'd'); assert.ok(r && !r.push);
});

test('replay verifies LURD and marks pushes uppercase', () => {
  const { level, state } = E.parse('#####\n#@$.#\n#####');
  const ok = E.replay(level, state, 'r');
  assert.deepStrictEqual([ok.valid, ok.solved, ok.pushes, ok.lurd], [true, true, 1, 'R']);
  assert.strictEqual(E.replay(level, state, 'l').valid, false);
  assert.strictEqual(E.replay(level, state, 'x').valid, false);
});

test('dead squares and frozen blocks are detected', () => {
  const { level, state } = E.parse('#######\n#$ @ .#\n#     #\n#######');
  assert.ok(E.deadBoxes(level, state).size === 1, 'crate in a corner without goal is dead');
});

test('every campaign level is solvable and par matches the solver', () => {
  assert.strictEqual(LEVELS.length, 10);
  for (const l of LEVELS) {
    const { level, state } = E.parse(l.xsb);
    const s = E.solve(level, state);
    assert.ok(s.solved, l.name);
    assert.strictEqual(s.pushes, l.parPushes, l.name);
    assert.ok(E.replay(level, state, s.lurd).solved);
  }
});

test('generator is deterministic and always produces solvable puzzles', () => {
  assert.strictEqual(E.generate('seed-1'), E.generate('seed-1'));
  for (let i = 0; i < 12; i++) {
    const { level, state } = E.parse(E.generate('g' + i, { w: 9, h: 8, boxes: 3 }));
    assert.ok(!E.isSolved(level, state));
    assert.ok(E.solve(level, state).solved, 'seed g' + i);
  }
});

test('serialize round-trips', () => {
  const x = LEVELS[5].xsb; const p = E.parse(x);
  const again = E.parse(E.serialize(p.level, p.state));
  assert.deepStrictEqual([...again.state.boxes].sort(), [...p.state.boxes].sort());
});
