/* Runs the BFS solver off the main thread so hints never freeze the game. */
importScripts('/engine.js');
self.onmessage = ({ data }) => {
  try {
    const { level, state } = Engine.parse(data.xsb);
    const t0 = Date.now();
    const r = Engine.solve(level, state, { maxStates: data.maxStates || 150000 });
    self.postMessage({ id: data.id, ...r, ms: Date.now() - t0 });
  } catch (e) { self.postMessage({ id: data.id, solved: false, reason: e.message }); }
};
