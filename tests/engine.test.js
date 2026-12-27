// Run with:  node --test tests/*.test.js
require('../www/core.js'); require('../www/sim.js');
const test = require('node:test'), assert = require('node:assert');
const C = globalThis.DSPCore, A = C.A, Sim = globalThis.DSPSim;

function rig(opts) {
  const events = [];
  let sim;
  const dsp = new C.Dsp({ send: f => sim.write(f), emit: (n, d) => events.push([n, typeof d === 'object' && d ? JSON.parse(JSON.stringify(d)) : d]) });
  sim = new Sim(b => dsp.parser.push(b), Object.assign({ sync: true }, opts));
  dsp.links = [false, false, false, false];
  dsp.start();
  const run = n => { for (let i = 0; i < n; i++) dsp.tick(); };
  const until = (fn, max = 4000) => { let i = 0; while (!fn() && i++ < max) dsp.tick(); return i; };
  return { dsp, sim, events, run, until };
}
const writes = sim => sim.log.filter(f => f[2] === 0x03);

test('CRC and frame layout', () => {
  assert.equal(C.crc16(Buffer.from('123456789'), 9), 0x4b37); // published CRC-16/MODBUS check value
  assert.deepEqual(Array.from(C.frame(0x61, [0, 0])).slice(0, 5), [0x80, 5, 0x61, 0, 0]);
});

test('connects, reads everything, and writes nothing on the way', () => {
  const { dsp, sim, until, events } = rig();
  until(() => dsp.state === 'ready');
  assert.equal(dsp.state, 'ready');
  assert.equal(writes(sim).length, 0, 'no writes before the tuning is known');
  assert.deepEqual(Array.from(dsp.val.slice(0, C.SYNC_SIZE)), Array.from(sim.v.slice(0, C.SYNC_SIZE)));
  assert.equal(dsp.get(A.btVol), sim.v[A.btVol - 1]);
  assert.ok(events.some(e => e[0] === 'progress' && e[1] === 1));
});

test('left alone after connecting, it only ever writes the keep-alive', () => {
  const { dsp, sim, until, run } = rig();
  until(() => dsp.state === 'ready');
  const before = sim.v.slice();
  run(4000);
  for (const w of writes(sim)) for (let i = 3; i < w.length - 2; i += 4) assert.equal((w[i] << 8 | w[i + 1]) + 1, A.alive);
  before[A.alive - 1] = sim.v[A.alive - 1];
  assert.deepEqual(Array.from(sim.v), Array.from(before));
});

test('refuses the wrong device, and a box that the PC software is using', () => {
  let r = rig({ id: 4061 }); r.run(400);
  assert.deepEqual(r.events.at(-1), ['fail', 'wrong-device']); assert.equal(writes(r.sim).length, 0);
  r = rig({ pcBusy: true }); r.run(400);
  assert.deepEqual(r.events.at(-1), ['fail', 'pc-connected']); assert.equal(writes(r.sim).length, 0);
});

test('gives up cleanly when nobody answers, or the link dies', () => {
  let r = rig(); r.sim.dead = true; r.run(400);
  assert.deepEqual(r.events.at(-1), ['fail', 'no-answer']);
  r = rig(); r.until(() => r.dsp.state === 'ready'); r.sim.dead = true; r.run(3000);
  assert.deepEqual(r.events.at(-1), ['fail', 'link-lost']);
});

test('changes arrive, at any packet size and with a fifth of the replies lost', () => {
  for (const opts of [{}, { chunk: 7 }, { chunk: 182, bulkCount: 120 }, { bulkCount: 7 }, { drop: 0.2 }]) {
    const { dsp, sim, until } = rig(opts);
    until(() => dsp.state === 'ready', 20000);
    assert.equal(dsp.state, 'ready', JSON.stringify(opts));
    dsp.setMainVolume(20); dsp.setMuted(3, true); dsp.setInverted(2, true); dsp.setDelaySamples(4, 100);
    dsp.setBand(1, 12, { gain: -6.3, freq: 1250, q: 4.2, type: C.EQ_LOW_SHELF });
    dsp.setCrossover(6, 'lpf', { freq: 80, type: 0, slope: 3 });
    until(() => !dsp.pending(), 4000);
    for (let c = 0; c < 8; c++) assert.equal(sim.v[A.mainVol[c] - 1], 5600);
    assert.equal(sim.v[A.mute[3] - 1], 1);
    assert.equal(dsp.inverted(2), true); assert.equal(dsp.gain(2), 44, 'flipping polarity keeps the level');
    assert.equal(sim.v[A.delay[4] - 1], 2083);
    assert.deepEqual(dsp.band(1, 12), { type: C.EQ_LOW_SHELF, freq: 1250, gain: -6.3, q: 4.2 });
    assert.equal(sim.v[A.eqGain[1] + 48 - 1], 437);
    assert.equal(sim.v[A.lpfCode[6] - 1], 21); assert.equal(sim.v[A.lpfFreq[6] - 1], 0x8000 | 800);
  }
});

test('no frame is ever longer than one 20-byte packet, one frame per tick', () => {
  const { dsp, sim, until } = rig();
  until(() => dsp.state === 'ready');
  let last = sim.log.length;
  for (let i = 0; i < 2000; i++) {
    dsp.setMainVolume(i % 60); dsp.setBand(i % 8, i % 31, { gain: i % 12 });
    if (i % 100 === 0) dsp.playerCommand('next');
    dsp.tick();
    assert.ok(sim.log.length - last <= 1); last = sim.log.length;
  }
  assert.ok(sim.log.every(f => f.length <= 20));
});

test('load, save and reset a preset', () => {
  const { dsp, sim, until, run, events } = rig();
  until(() => dsp.state === 'ready'); run(400);
  assert.deepEqual(dsp.names.slice(0, 3), ['Daily', 'Demo loud', 'Night']);
  dsp.loadPreset(2);
  until(() => dsp.state === 'syncing'); until(() => dsp.state === 'ready');
  assert.equal(dsp.currentPreset(), 2); assert.equal(dsp.gain(0), 26);
  dsp.savePreset(4, 'Åland sväng');
  until(() => events.some(e => e[0] === 'saved'));
  assert.equal(sim.names[4], 'Aland svang'); assert.equal(dsp.names[4], 'Aland svang');
  dsp.resetPreset(3); until(() => dsp.state === 'syncing'); until(() => dsp.state === 'ready');
  assert.equal(dsp.band(0, 24).gain, 0); assert.equal(dsp.currentPreset(), 3);
  assert.equal(sim.log.filter(f => f[2] === 3 && (f[3] << 8 | f[4]) === A.reset - 1).length, 1, 'reset sent once when it is confirmed');
});

test('linked channels share EQ and crossover but not level, delay or mute', () => {
  const { dsp, sim, until } = rig();
  until(() => dsp.state === 'ready');
  dsp.links = [true, false, false, false];
  dsp.copyTuning(0, 1);
  dsp.setBand(1, 5, { gain: 4 }); dsp.setCrossover(0, 'hpf', { freq: 3500 }); dsp.setGain(0, 10); dsp.setMuted(0, true);
  until(() => !dsp.pending());
  for (let b = 0; b < 31; b++) assert.deepEqual(dsp.band(0, b), dsp.band(1, b));
  assert.deepEqual(dsp.crossover(0, 'hpf'), dsp.crossover(1, 'hpf'));
  assert.equal(sim.v[A.hpfFreq[1] - 1], 3500);
  assert.equal(dsp.gain(1), 38); assert.equal(dsp.muted(1), false);
  assert.equal(dsp.band(2, 5).gain, 0, 'other pairs untouched');
});

test('high-pass can not be pushed past low-pass', () => {
  const { dsp, until } = rig(); until(() => dsp.state === 'ready');
  assert.equal(dsp.setCrossover(4, 'hpf', { freq: 600 }), false);
  assert.equal(dsp.crossover(4, 'hpf').freq, 60);
});

test('choosing a role sets crossover and routing, and blocks clashing roles', () => {
  const { dsp, until } = rig(); until(() => dsp.state === 'ready');
  dsp.setRole(7, 0); assert.equal(dsp.mix(A.mixDigital[7]).on, false);
  assert.equal(dsp.blockedRoles(7).has(24), true, 'one "Subwoofer" can not join a left/right pair');
  dsp.setRole(6, 0); assert.equal(dsp.blockedRoles(6).has(24), false);
  dsp.setRole(6, 24);
  assert.deepEqual(dsp.crossover(6, 'lpf'), { freq: 60, type: 2, slope: 3 });
  assert.deepEqual(dsp.mix(A.mixDigital[6]), { on: true, level: 50 });
  assert.deepEqual(dsp.mix(A.mixDigital[6] + 1), { on: true, level: 50 });
});

test('USB player status and titles', () => {
  const { dsp, sim, until, run, events } = rig(); until(() => dsp.state === 'ready');
  sim.second(); run(40);
  assert.equal(dsp.usb, true); assert.equal(dsp.player.title, 'Winter drive'); assert.equal(dsp.player.folder, 'Car mixes');
  dsp.playerCommand('next'); run(5); assert.equal(dsp.player.track, 4); run(30); assert.equal(dsp.player.title, 'Harbour lights');
  dsp.playerCommand('pause'); run(5); assert.equal(dsp.player.playing, false);
  assert.ok(events.some(e => e[0] === 'player'));
});

test('switching input is not undone by the old source still being reported', () => {
  const { dsp, sim, until, run } = rig(); until(() => dsp.state === 'ready');
  const orig = sim.frame.bind(sim);
  sim.frame = f => { const was = sim.v[A.activeInput - 1]; orig(f); if (f[2] === 3) sim.v[A.activeInput - 1] = was; };
  dsp.setInput(C.INPUT.BT); run(30);
  assert.equal(sim.v[A.selectInput - 1], C.INPUT.BT); assert.equal(dsp.input(), C.INPUT.BT);
  sim.v[A.activeInput - 1] = C.INPUT.HIGH; run(200); assert.equal(dsp.input(), C.INPUT.HIGH);
});

test('curves: a crossover is where it should be', () => {
  const at = (side, xo, f) => { const o = new Float64Array(1); C.crossoverDb(side, xo, [f], o); return o[0]; };
  assert.ok(Math.abs(at('lpf', { freq: 100, type: 2, slope: 3 }, 100) + 6.02) < 0.05, 'LR24 is -6 dB at the crossover');
  assert.ok(Math.abs(at('hpf', { freq: 100, type: 0, slope: 3 }, 100) + 3.01) < 0.05, 'Butterworth is -3 dB');
  for (let s = 0; s < 8; s++) assert.ok(Math.abs(at('hpf', { freq: 1000, type: 0, slope: s }, 125) - at('hpf', { freq: 1000, type: 0, slope: s }, 62.5) - (s + 1) * 6.02) < 0.5, 'slope ' + s);
  const o = new Float64Array(3); C.bandDb({ type: 7, freq: 1000, gain: -7.5, q: 4 }, [1000, 20, 19000], o);
  assert.ok(Math.abs(o[0] + 7.5) < 1e-6 && Math.abs(o[1]) < 0.05 && Math.abs(o[2]) < 0.05);
  for (const t of [5, 6]) { const p = new Float64Array(2); C.bandDb({ type: t, freq: 500, gain: 6, q: 1 }, [20, 20000], p); assert.ok(Math.abs(p[t === 5 ? 1 : 0] - 6) < 0.1 && Math.abs(p[t === 5 ? 0 : 1]) < 0.1); }
});
