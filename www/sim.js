/* A pretend XQ-48DSP V3, used by the demo and by the automated tests.
 * It answers the same frames the real processor does. */
(function (root) {
  'use strict';
  var C = root.DSPCore, A = C.A;

  function Sim(onData, opts) {
    var self = this;
    opts = opts || {};
    this.onData = onData;
    this.id = opts.id || C.DEVICE_ID;
    this.pcBusy = !!opts.pcBusy;
    this.chunk = opts.chunk || 20;       // bytes per Bluetooth packet
    this.bulkCount = opts.bulkCount || 60;
    this.drop = opts.drop || 0;          // share of replies to lose, for tests
    this.sync = !!opts.sync;             // reply at once, for tests
    this.dead = false;
    this.v = new Uint16Array(C.TABLE_SIZE);
    this.log = [];
    this.names = ['Daily', 'Demo loud', 'Night', '', '', ''];
    this.track = 3; this.pos = 41; this.playing = true;
    this.presets = [];
    this.parser = new C.FrameParser(function (f) { self.frame(f); });
    for (var i = 0; i < C.PRESETS; i++) { this.fill(i); this.presets.push(this.v.slice()); }
    this.fill(0);
    if (!this.sync) this.timer = setInterval(function () { self.second(); }, 1000);
  }
  Sim.prototype.close = function () { clearInterval(this.timer); this.dead = true; };

  Sim.prototype.fill = function (preset) {
    var v = this.v, set = function (a, x) { v[a - 1] = x; };
    var roles = [1, 7, 2, 8, 3, 9, 22, 23];
    var gains = [38, 38, 44, 44, 50, 50, 46, 46], delays = [1.25, 0.60, 1.10, 0.48, 1.94, 1.52, 0, 0];
    set(A.muteAll, 0);
    for (var c = 0; c < 8; c++) {
      var d = C.ROLES[roles[c]];
      set(A.mute[c], 0);
      set(A.mainVol[c], C.encLevel(false, C.uiToPct(34)));
      set(A.gain[c], C.encLevel(c === 5, C.uiToPct(gains[c] - (preset === 2 ? 12 : 0))));
      set(A.role[c], roles[c]);
      set(A.eqOn[c], 1);
      set(A.delay[c], C.samplesToUs(Math.round(delays[c] * 48)));
      set(A.hpfFreq[c], C.encFreq(c > 5 ? 28 : d.hpf)); set(A.hpfCode[c], c < 2 ? 24 : 20);
      set(A.lpfFreq[c], C.encFreq(c > 5 ? 60 : d.lpf)); set(A.lpfCode[c], d.lpfCode);
      for (var b = 0; b < C.BANDS; b++) {
        set(A.eqType[c] + b * 4, C.EQ_PEAK);
        set(A.eqFreq[c] + b * 4, C.encFreq(C.EQ_FREQS[C.DEFAULT_BAND_INDEX[b]]));
        set(A.eqGain[c] + b * 4, C.encGain(0));
        set(A.eqQ[c] + b * 4, C.encQ(C.DEFAULT_Q));
      }
      for (var i = 0; i < 4; i++) set(A.mixHigh[c] + i, i === (c & 1) ? 25601 : 0);
      for (i = 0; i < 2; i++) { set(A.mixDigital[c] + i, i === (c & 1) ? 25601 : 0); set(A.mixAux[c] + i, i === (c & 1) ? 25601 : 0); }
    }
    var tweak = function (c, b, g, q) { set(A.eqGain[c] + b * 4, C.encGain(g)); if (q) set(A.eqQ[c] + b * 4, C.encQ(q)); };
    if (preset !== 3) {
      tweak(0, 24, -3.5, 5); tweak(0, 28, 2); tweak(1, 23, -2.5, 5); tweak(1, 28, 2);
      tweak(2, 15, -4, 4); tweak(2, 19, 2.5); tweak(3, 16, -3, 4); tweak(3, 19, 2);
      tweak(4, 8, -5, 6); tweak(4, 11, 3, 3); tweak(5, 9, -4.5, 6); tweak(5, 11, 3, 3);
      tweak(6, 3, 4, 3); tweak(6, 5, -3, 5); tweak(7, 3, 4, 3); tweak(7, 5, -3, 5);
    }
    set(A.selectInput, C.INPUT.USB); set(A.activeInput, C.INPUT.USB);
    set(A.preset, preset + 1); set(A.alive, this.pcBusy ? 1 : 0); set(A.noiseGate, 5);
    set(A.btVol, C.encPlainVol(80)); set(A.usbVol, C.encPlainVol(72));
  };

  Sim.prototype.write = function (bytes) {
    if (this.dead) return;
    if (bytes.length > 20) throw new Error('frame longer than one Bluetooth packet');
    this.log.push(Array.from(bytes));
    this.parser.push(bytes);
  };
  Sim.prototype.reply = function (cmd, payload) {
    if (this.dead || Math.random() < this.drop) return;
    var f = C.frame(cmd, payload), self = this;
    for (var i = 0; i < f.length; i += this.chunk) {
      (function (part) {
        if (self.sync) self.onData(part); else setTimeout(function () { if (!self.dead) self.onData(part); }, 12);
      })(f.slice(i, i + this.chunk));
    }
  };
  Sim.prototype.frame = function (f) {
    var end = f.length - 2, i, at, x, out = [];
    switch (f[2]) {
      case 0x00: return this.reply(0, [this.id >> 8, this.id & 255]);
      case 0x01:
        this.v.set(this.presets[f[3] - 1].subarray(0, C.SYNC_SIZE)); this.v[A.preset - 1] = f[3];
        return this.reply(1, [f[3]]);
      case 0x03:
        for (i = 3; i < end; i += 4) {
          at = (f[i] << 8) | f[i + 1]; x = (f[i + 2] << 8) | f[i + 3];
          this.v[at] = x; out.push(f[i], f[i + 1], f[i + 2], f[i + 3]);
          if (at === A.selectInput - 1) this.v[A.activeInput - 1] = x;
          if (at === A.reset - 1) { if ((x >> 8) === 0xb5) this.fill((x & 255) - 1); if (x === 0xa5a6) this.fill(3); }
        }
        return this.reply(3, out);
      case 0x04:
        var n = C.encodeName(this.names[f[3] - 1] || '');
        return this.reply(4, [f[3]].concat(n));
      case 0x06:
        for (i = 3; i < end; i += 2) { at = (f[i] << 8) | f[i + 1]; out.push(f[i], f[i + 1], this.v[at] >> 8, this.v[at] & 255); }
        return this.reply(6, out);
      case 0x10:
        this.names[f[3] - 1] = String.fromCharCode.apply(null, f.slice(4, 18)).trim();
        this.v[A.preset - 1] = f[3];
        this.presets[f[3] - 1] = this.v.slice();
        return this.reply(0x10, [f[3]]);
      case 0x61:
        at = (f[3] << 8) | f[4]; out = [f[3], f[4]];
        for (i = 0; i < this.bulkCount && at + i < C.TABLE_SIZE; i++) out.push(this.v[at + i] >> 8, this.v[at + i] & 255);
        return this.reply(0x61, out);
      case 0x72: return this.player(f[3], f[5]);
    }
  };
  Sim.prototype.titles = ['Low end theory', 'Trunk rattle', 'Winter drive', 'Harbour lights', 'Test tones 20-80 Hz'];
  Sim.prototype.player = function (lo, cmd) {
    var n = this.titles.length;
    if (cmd === 0xa0) this.playing = true;
    if (cmd === 0xa1) this.playing = false;
    if (cmd === 0xa6 || cmd === 0xa4) { this.track = (this.track - 1 + (cmd === 0xa6 ? 1 : n - 1)) % n + 1; this.pos = 0; }
    if (cmd === 0xaa) this.one = !this.one;
    if (cmd === 0xd0 && lo === 4) { this.text(0, 'Car mixes'); this.text(1, this.titles[this.track - 1]); return; }
    this.status();
  };
  Sim.prototype.text = function (kind, s) {
    var b = [0xaa, 0, s.length + 10, 0, 0, 0, kind, 0, 0, 0, 0, this.track], sum = 0, i;
    for (i = 0; i < s.length; i++) b.push(s.charCodeAt(i));
    for (i = 0; i < b.length; i++) sum += b[i];
    b.push(sum & 255);
    for (i = 0; i < b.length; i += 12) this.reply(0x71, [0x82, Math.min(12, b.length - i)].concat(b.slice(i, i + 12)));
  };
  Sim.prototype.status = function () {
    var p = this.pos, n = this.titles.length;
    this.reply(0x71, [1, 0, this.playing ? 2 : 3, 0, 0, n & 255, n >> 8, this.track & 255, this.track >> 8, Math.floor(p / 60), p % 60, (this.one ? 8 : 0) | 0x50]);
    this.reply(0x71, [0x80, p % 60, 3, 52, 0, 0, 1, this.track]);
  };
  Sim.prototype.second = function () {
    if (this.dead || this.v[A.activeInput - 1] !== C.INPUT.USB) return;
    if (this.playing && ++this.pos >= 232) { this.pos = 0; this.track = this.track % this.titles.length + 1; }
    this.status();
  };
  root.DSPSim = Sim;
})(typeof window !== 'undefined' ? window : globalThis);
