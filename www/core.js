/* DSP Remote - control engine for the For-X XQ-48DSP V3.
 *
 * Talks to the processor over its Bluetooth LE serial link:
 *   service AE00, write characteristic AE01, notify characteristic AE02.
 *
 * Every frame is: 80, length, command, payload..., CRC high, CRC low
 *   length = whole frame minus 2, CRC = CRC-16/MODBUS over everything before it.
 *
 * The processor holds a table of 16-bit values. This file keeps a copy of that
 * table, marks changed entries as "dirty" and resends them until the processor
 * echoes the same value back. Nothing is written until the whole table has been
 * read once, so connecting never changes your tuning.
 */
(function (root) {
  'use strict';

  var CHANNELS = 8, BANDS = 31, PRESETS = 6;
  var TABLE_SIZE = 1933;   // highest address the processor uses
  var SYNC_SIZE = 1572;    // the part that belongs to a preset
  var DEVICE_ID = 4104;    // what an XQ-48DSP V3 answers when asked who it is
  var Q_SCALE = 3.1666666666666665; // Q as displayed = Q as stored x this

  // ---- Address map (1-based, as in the processor's own numbering) ----
  function seq(first, step) {
    var out = [];
    for (var i = 0; i < CHANNELS; i++) out.push(first + i * step);
    return out;
  }
  var A = {
    muteAll: 2,
    mute: seq(3, 1),
    mainVol: seq(13, 1),
    gain: seq(27, 1),       // level and polarity share one value
    role: seq(51, 1),
    eqOn: seq(66, 1),       // 1 = EQ active, 0 = bypassed
    delay: seq(74, 1),      // microseconds
    hpfCode: seq(139, 136),
    hpfFreq: seq(140, 136),
    lpfCode: seq(143, 136),
    lpfFreq: seq(144, 136),
    eqType: seq(147, 136),  // + band * 4
    eqFreq: seq(148, 136),
    eqGain: seq(149, 136),
    eqQ: seq(150, 136),
    mixHigh: seq(1227, 8),  // 4 inputs per output, high-level source
    mixDigital: seq(1361, 8), // 2 inputs per output, Bluetooth and USB
    mixAux: seq(1483, 8),   // 2 inputs per output, AUX
    selectInput: 1555,
    preset: 1563,
    alive: 1565,
    noiseGate: 1566,
    reset: 1567,
    activeInput: 1569,
    btVol: 1901,
    usbVol: 1909
  };

  var INPUT = { AUX: 1, BT: 2, HIGH: 3, USB: 7 };
  var EQ_PEAK = 7, EQ_HIGH_SHELF = 5, EQ_LOW_SHELF = 6;

  // ---- Value tables ----
  var EQ_FREQS = [20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,103,105,107,109,111,114,116,118,120,123,125,127,130,132,135,138,140,143,146,149,152,154,157,160,164,167,170,173,177,180,184,187,191,195,198,200,206,210,214,218,223,227,231,236,241,245,250,255,260,265,270,275,281,286,292,297,303,309,315,321,327,334,340,347,354,360,367,375,382,389,397,400,412,420,429,437,445,454,463,472,481,490,500,510,520,530,540,551,561,572,583,595,606,618,630,642,655,667,680,694,707,721,735,749,764,779,794,800,825,841,857,874,891,908,926,944,962,981,1000,1020,1040,1060,1080,1100,1120,1140,1170,1190,1210,1230,1250,1280,1310,1330,1360,1390,1410,1440,1470,1500,1530,1560,1600,1620,1650,1680,1710,1750,1780,1820,1850,1890,1920,1960,2000,2040,2080,2120,2160,2200,2240,2290,2330,2380,2420,2460,2500,2570,2620,2670,2720,2770,2830,2880,2940,3000,3050,3110,3150,3240,3300,3360,3430,3500,3560,3630,3700,3780,3850,3920,4000,4080,4160,4240,4320,4400,4490,4580,4670,4760,4850,4940,5000,5140,5240,5340,5440,5550,5660,5770,5880,5990,6110,6230,6300,6470,6600,6730,6860,6990,7130,7270,7410,7550,7700,7850,8000,8160,8310,8460,8640,8810,8980,9150,9330,9510,9700,9890,10000,10300,10500,10700,10900,11100,11300,11500,11800,12000,12200,12500,12700,12900,13200,13500,13700,14000,14300,14500,14800,15100,15400,15700,16000,16300,16600,17000,17300,17600,18000,18300,18700,19000,19300,19500,19800,20000];
  // Crossovers use the same steps, with one extra "off" position at each end.
  var XO_FREQS = [10].concat(EQ_FREQS.slice(1, -1), [20200]);
  var Q_VALUES = [0.4,0.42,0.45,0.47,0.5,0.53,0.56,0.59,0.63,0.67,0.71,0.75,0.79,0.84,0.89,0.94,1,1.06,1.12,1.2,1.26,1.3,1.4,1.5,1.6,1.7,1.8,1.9,2,2.1,2.2,2.4,2.5,2.7,2.8,3,3.2,3.4,3.6,3.8,4,4.2,4.5,4.8,5,5.3,5.7,6,6.3,6.7,7.1,7.6,8,8.5,9,9.5,10.1,10.7,11.3,12,12.7,13.5,14,15,16,17,18,19,20,21,23,24,25,27,29,30,32,34,36,38,40,43,45,48,51,54,57,60,64,68,72,76,81,85,91,96,102,108,114,121,128];
  var GATE_VALUES = [0,1,2,3,4,5,6,7,8,9,10,11,13,14,16,18,23,29,41,65,103];
  var DEFAULT_BAND_INDEX = [0,5,12,20,30,43,60,80,92,105,117,128,140,153,164,176,189,200,212,224,236,248,260,272,284,296,308,320,331,344,357];
  var DEFAULT_Q = 7.6;

  // Crossover slope codes: type * 9 + slope. Slope 8 is "off".
  var LPF_CODES = [41,9,15,21,47,53,59,27,65, 43,11,17,23,49,55,61,29,67, 45,13,19,25,51,57,63,31,69];
  var HPF_CODES = [40,8,14,20,46,52,58,26,64, 42,10,16,22,48,54,60,28,66, 44,12,18,24,50,56,62,30,68];
  var XO_TYPES = ['Butterworth', 'Bessel', 'Linkwitz-Riley'];
  var XO_SLOPES = ['6 dB', '12 dB', '18 dB', '24 dB', '30 dB', '36 dB', '42 dB', '48 dB', 'Off'];
  var SLOPE_OFF = 8;

  // What a channel feeds. hpf / lpf / lpfCode are the starting crossover the
  // processor's own software applies when a role is chosen.
  var ROLES = [
    { name: 'Not used',        hpf: 20,   lpf: 20000, lpfCode: 25 },
    { name: 'FL tweeter',      hpf: 3000, lpf: 20000, lpfCode: 69 },
    { name: 'FL midrange',     hpf: 500,  lpf: 3000,  lpfCode: 25 },
    { name: 'FL woofer',       hpf: 60,   lpf: 500,   lpfCode: 25 },
    { name: 'FL mid + tweeter',hpf: 500,  lpf: 20000, lpfCode: 25 },
    { name: 'FL mid + woofer', hpf: 60,   lpf: 3000,  lpfCode: 25 },
    { name: 'FL full range',   hpf: 20,   lpf: 20000, lpfCode: 25 },
    { name: 'FR tweeter',      hpf: 3000, lpf: 20000, lpfCode: 69 },
    { name: 'FR midrange',     hpf: 500,  lpf: 3000,  lpfCode: 25 },
    { name: 'FR woofer',       hpf: 60,   lpf: 500,   lpfCode: 25 },
    { name: 'FR mid + tweeter',hpf: 500,  lpf: 20000, lpfCode: 25 },
    { name: 'FR mid + woofer', hpf: 60,   lpf: 3000,  lpfCode: 25 },
    { name: 'FR full range',   hpf: 20,   lpf: 20000, lpfCode: 25 },
    { name: 'RL tweeter',      hpf: 3000, lpf: 20000, lpfCode: 69 },
    { name: 'RL woofer',       hpf: 60,   lpf: 3000,  lpfCode: 25 },
    { name: 'RL full range',   hpf: 80,   lpf: 20000, lpfCode: 25 },
    { name: 'RR tweeter',      hpf: 3000, lpf: 20000, lpfCode: 69 },
    { name: 'RR woofer',       hpf: 60,   lpf: 3000,  lpfCode: 25 },
    { name: 'RR full range',   hpf: 80,   lpf: 20000, lpfCode: 25 },
    { name: 'Center tweeter',  hpf: 3000, lpf: 20600, lpfCode: 69 },
    { name: 'Center woofer',   hpf: 60,   lpf: 3000,  lpfCode: 25 },
    { name: 'Center full range',hpf: 20,  lpf: 20000, lpfCode: 25 },
    { name: 'Left subwoofer',  hpf: 10,   lpf: 60,    lpfCode: 25 },
    { name: 'Right subwoofer', hpf: 10,   lpf: 60,    lpfCode: 25 },
    { name: 'Subwoofer',       hpf: 10,   lpf: 60,    lpfCode: 25 }
  ];
  var ROLE_HPF_CODE = 24;
  var TWEETER_ROLES = [1, 7, 13, 16, 19];
  var SUB_ROLES = [22, 23, 24];
  // Roles that cannot be used while another channel has the key role.
  var ROLE_CONFLICTS = (function () {
    var m = {}, front = { 1: [4, 6], 2: [4, 5, 6], 3: [5, 6], 4: [1, 2, 6], 5: [2, 3, 6], 6: [1, 2, 3, 4, 5] };
    Object.keys(front).forEach(function (k) {
      m[+k] = front[k].slice();
      m[+k + 6] = front[k].map(function (r) { return r + 6; });
    });
    [13, 16, 19, 22].forEach(function (b) {
      m[b] = [b + 2]; m[b + 1] = [b + 2]; m[b + 2] = [b, b + 1];
    });
    return m;
  })();

  // ---- Value conversion ----
  function encFreq(hz) { return hz < 100 ? (Math.trunc(hz * 10) | 0x8000) : Math.trunc(hz); }
  function decFreq(raw) { return (raw & 0x8000) ? (raw & 0x7fff) / 10 : (raw & 0x7fff); }
  // A few neighbouring steps are stored as the same number; keep one of each.
  Q_VALUES = Q_VALUES.filter(function (q, i) { return !i || encQ(q) !== encQ(Q_VALUES[i - 1]); });
  function encGain(db) { return Math.round(db * 10) + 500; }
  function decGain(raw) { return (raw - 500) / 10; }
  function encQ(q) { return Math.trunc(Math.trunc(q * 100) / Q_SCALE); }
  function decQ(raw) {
    for (var i = 0; i < Q_VALUES.length; i++) if (encQ(Q_VALUES[i]) === raw) return Q_VALUES[i];
    return Q_VALUES[nearestIndex(Q_VALUES, Math.trunc(raw * Q_SCALE) / 100)];
  }
  function encLevel(inverted, pct) { return pct * 10 + (inverted ? 0 : 5000); }
  function levelPct(raw) { return Math.trunc((raw >= 5000 ? raw - 5000 : raw) / 10); }
  function isInverted(raw) { return raw < 5000; }
  // The volume scale runs 0-60. 1-60 are stored as 41-100, 0 is silence.
  function levelToUi(raw) { var p = levelPct(raw); return p <= 0 ? 0 : Math.min(60, Math.max(1, p - 40)); }
  function uiToPct(ui) { return ui > 0 ? ui + 40 : 0; }
  function encPlainVol(v) { return v + 500; }
  function decPlainVol(raw) { return Math.min(100, Math.max(0, raw >= 500 ? raw - 500 : raw)); }
  function samplesToUs(n) { return Math.round(n * 1000 / 48); }
  function usToSamples(us) { return Math.round(us * 48 / 1000); }
  function usToCm(us) { return us * 346 / 10000; }

  function nearestIndex(list, v) {
    var best = 0;
    for (var i = 1; i < list.length; i++) if (Math.abs(list[i] - v) < Math.abs(list[best] - v)) best = i;
    return best;
  }

  function crc16(bytes, n) {
    var crc = 0xffff;
    for (var i = 0; i < n; i++) {
      crc ^= bytes[i];
      for (var b = 0; b < 8; b++) crc = (crc & 1) ? (crc >> 1) ^ 0xa001 : crc >> 1;
    }
    return crc;
  }

  function frame(cmd, payload) {
    var n = payload.length + 5, f = new Uint8Array(n);
    f[0] = 0x80; f[1] = n - 2; f[2] = cmd;
    for (var i = 0; i < payload.length; i++) f[3 + i] = payload[i] & 255;
    var crc = crc16(f, n - 2);
    f[n - 2] = crc >> 8; f[n - 1] = crc & 255;
    return f;
  }

  // Rebuilds frames from a byte stream that may arrive in arbitrary pieces.
  function FrameParser(onFrame) { this.buf = []; this.onFrame = onFrame; }
  FrameParser.prototype.reset = function () { this.buf = []; };
  FrameParser.prototype.push = function (bytes) {
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      if (!this.buf.length && b !== 0x80) continue;
      this.buf.push(b);
      if (this.buf.length < 2) continue;
      var total = this.buf[1] + 2;
      if (total < 6) { this.buf = []; continue; }
      if (this.buf.length === total) {
        var f = this.buf; this.buf = [];
        if (crc16(f, total - 2) === ((f[total - 2] << 8) | f[total - 1])) this.onFrame(f);
      }
    }
  };

  // Track and folder names arrive as a second small protocol inside the first.
  function InfoParser(onInfo) { this.buf = []; this.onInfo = onInfo; }
  InfoParser.prototype.reset = function () { this.buf = []; };
  InfoParser.prototype.push = function (bytes) {
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      if (!this.buf.length && b !== 0xaa) continue;
      this.buf.push(b);
      if (this.buf.length < 3) continue;
      var len = (this.buf[1] << 8) | this.buf[2];
      if (len < 10 || len >= 80) { this.buf = []; continue; }
      if (this.buf.length === len + 3) {
        var f = this.buf, sum = 0; this.buf = [];
        for (var k = 0; k < len + 2; k++) sum += f[k];
        if ((sum & 255) === f[len + 2] && f[3] === 0) this.onInfo(this.decode(f, len));
      }
    }
  };
  InfoParser.prototype.decode = function (f, len) {
    var flags = f[6], s = '', text = f.slice(12, 12 + len - 10);
    if (flags & 0x80) for (var i = 0; i + 1 < text.length; i += 2) s += String.fromCharCode(text[i] | (text[i + 1] << 8));
    else for (var j = 0; j < text.length; j++) s += String.fromCharCode(text[j]);
    return { kind: (flags & 1) ? 'track' : 'folder', text: s.replace(/[\u0000\uFEFF]+/g, '').trim() };
  };

  var TICK_MS = 50;

  /* Dsp - one processor.
   *   send(Uint8Array)   hands a frame to the Bluetooth layer
   *   emit(name, detail) reports: state, progress, changed, presetNames,
   *                      saved, player, fail
   */
  function Dsp(opts) {
    var self = this;
    this.send = opts.send;
    this.emit = opts.emit || function () {};
    this.val = new Uint16Array(TABLE_SIZE);
    this.parser = new FrameParser(function (f) { self._onFrame(f); });
    this.info = new InfoParser(function (i) { self._onInfo(i); });
    this._clear();
  }

  Dsp.prototype._clear = function () {
    this.state = 'idle'; // idle > handshake > syncing > ready
    this.dirty = new Set();
    this.wanted = new Set();
    this.tries = {};
    this.out = [];
    this.names = [];
    this.namesWanted = new Set();
    this.saveJob = null;
    this.recallJob = null;
    this.resetJob = null;
    this.bulk = null;
    this.usb = null;     // null = not known yet
    this.player = { playing: false, track: 0, tracks: 0, pos: 0, len: 0, repeatOne: false, format: 0, title: '', folder: '' };
    this.cluster = 0;
    this.titleTries = 0; this.titleWait = 0;
    this.pcBusy = false;
    this.inputHold = 0;
    this.n = 0;
    this.writeFrom = 0; this.readFrom = 0;
    this.parser.reset(); this.info.reset();
  };

  // Call when the Bluetooth link is up and notifications are on.
  Dsp.prototype.start = function () {
    this._clear();
    this.helloTicks = 0;
    this._setState('handshake');
  };
  Dsp.prototype.stop = function () { this._clear(); this.emit('state', 'idle'); };
  Dsp.prototype._setState = function (s) { this.state = s; this.emit('state', s); };
  Dsp.prototype._fail = function (why) {
    if (this.state === 'idle') return;
    this._clear();
    this.emit('fail', why);
  };

  // ---- Table access (addresses are 1-based) ----
  Dsp.prototype.get = function (addr) { return this.val[addr - 1]; };
  Dsp.prototype.set = function (addr, v) {
    if (this.state !== 'ready') return false; // never write before the tuning is known
    v &= 0xffff;
    if (this.val[addr - 1] === v && !this.dirty.has(addr - 1)) return true;
    this.val[addr - 1] = v;
    this.dirty.add(addr - 1);
    return true;
  };
  Dsp.prototype.pending = function () { return this.dirty.size; };

  Dsp.prototype._attempt = function (key, max) {
    var t = (this.tries[key] || 0) + 1;
    this.tries[key] = t;
    return t < max;
  };
  Dsp.prototype._queue = function (cmd, payload) { if (this.out.length < 6) this.out.push(frame(cmd, payload)); };

  // ---- Heartbeat: call every 50 ms ----
  Dsp.prototype.tick = function () {
    if (this.state === 'idle') return;
    this.n++;
    if (this.n % 3 === 0) this._slow();
    // One frame per tick. The processor's serial side is slow, so never burst.
    if (this.out.length) this.send(this.out.shift());
  };

  Dsp.prototype._slow = function () {
    var s = this.n / 3;
    if (this.state === 'handshake') { this._hello(); if (this.state === 'handshake') this._read(); return; }
    if (this.state === 'syncing') this._bulkRead();
    if (this.state === 'idle') return;
    if (this.state === 'ready') {
      if (this.inputHold > 0) this.inputHold--;
      // Keep-alive, about once a second.
      if (s % 7 === 0) { this.val[A.alive - 1] = 2; this.dirty.add(A.alive - 1); }
      // Which input is really playing (it can change on its own).
      if (s % 4 === 0) this.wanted.add(A.activeInput - 1);
      this._titles();
    }
    if (!this.bulk) this._read();
    if (this.state === 'idle') return;
    if (this.state === 'ready') this._write();
    if (this.state !== 'idle' && s % 3 === 0) this._presetJobs();
  };

  Dsp.prototype._hello = function () {
    var t = ++this.helloTicks;
    if (t >= 30) return this._fail('no-answer');
    if (t % 2) return;
    if (t < 10) this.wanted.add(A.alive - 1);
    else this._queue(0x00, [0]);
  };

  Dsp.prototype._beginSync = function (delayTicks) {
    this.wanted.clear(); this.dirty.clear(); this.out = [];
    this.wanted.add(A.btVol - 1); this.wanted.add(A.usbVol - 1);
    this.bulk = { at: 0, wait: 0, fails: 0, delay: delayTicks || 0 };
    this._setState('syncing');
    this.emit('progress', 0);
  };

  Dsp.prototype.resync = function () { if (this.state === 'ready') this._beginSync(0); };

  Dsp.prototype._bulkRead = function () {
    var b = this.bulk;
    if (!b) {
      if (this.wanted.size === 0) this._synced();
      return;
    }
    if (b.delay > 0) {
      var r = this.resetJob;
      if (r && r.tries < 4 && b.delay % 3 === 0) {
        r.tries++;
        this._queue(0x03, [(A.reset - 1) >> 8, (A.reset - 1) & 255, r.code >> 8, r.code & 255]);
      }
      b.delay--;
      return;
    }
    if (this.resetJob) { this.resetJob = null; this.emit('resetIgnored'); }
    if (b.wait > 0) { b.wait--; return; }
    if (++b.fails > 5) return this._fail('sync-lost');
    b.wait = 7;
    this._queue(0x61, [b.at >> 8, b.at & 255]);
  };

  Dsp.prototype._synced = function () {
    this._setState('ready');
    this.emit('changed', null);
    for (var i = 0; i < PRESETS; i++) this.namesWanted.add(i);
  };

  function roundRobin(set, from, max) {
    var list = Array.from(set).sort(function (a, b) { return a - b; });
    var k = 0;
    while (k < list.length && list[k] < from) k++;
    return list.slice(k).slice(0, max); // like the box's own app: finish the lap, then start over
  }

  Dsp.prototype._read = function () {
    if (!this.wanted.size) { this.readFrom = 0; return; }
    var pick = roundRobin(this.wanted, this.readFrom, 7);
    if (!pick.length) { this.readFrom = 0; pick = roundRobin(this.wanted, 0, 7); }
    var p = [];
    for (var i = 0; i < pick.length; i++) {
      if (!this._attempt('r' + pick[i], 60)) return this._fail('link-lost');
      p.push(pick[i] >> 8, pick[i] & 255);
    }
    this.readFrom = pick[pick.length - 1] + 1;
    this._queue(0x06, p);
  };

  Dsp.prototype._write = function () {
    if (!this.dirty.size) { this.writeFrom = 0; return; }
    var pick = roundRobin(this.dirty, this.writeFrom, 3);
    if (!pick.length) { this.writeFrom = 0; pick = roundRobin(this.dirty, 0, 3); }
    var p = [];
    for (var i = 0; i < pick.length; i++) {
      if (!this._attempt('w' + pick[i], 60)) return this._fail('link-lost');
      var v = this.val[pick[i]];
      p.push(pick[i] >> 8, pick[i] & 255, v >> 8, v & 255);
    }
    this.writeFrom = pick[pick.length - 1] + 1;
    this._queue(0x03, p);
  };

  Dsp.prototype._presetJobs = function () {
    if (this.recallJob) {
      if (!this._attempt('recall', 20)) return this._fail('link-lost');
      return this._queue(0x01, [this.recallJob.i + 1]);
    }
    if (this.saveJob) {
      if (!this._attempt('save', 20)) return this._fail('link-lost');
      return this._queue(0x10, [this.saveJob.i + 1].concat(this.saveJob.name));
    }
    if (this.state === 'ready' && this.namesWanted.size) {
      var i = this.namesWanted.values().next().value;
      if (!this._attempt('name' + i, 20)) { this.namesWanted.delete(i); return; }
      this._queue(0x04, [i + 1]);
    }
  };

  // ---- Frames coming in ----
  Dsp.prototype._onFrame = function (f) {
    if (this.state === 'idle') return;
    var end = f.length - 2, i, at, v;
    switch (f[2]) {
      case 0x00:
        if (this.state !== 'handshake') return;
        if (this.pcBusy) return this._fail('pc-connected');
        if (((f[3] << 8) | f[4]) !== DEVICE_ID) return this._fail('wrong-device');
        this._beginSync(0);
        return;
      case 0x01:
        if (!this.recallJob || f[3] - 1 !== this.recallJob.i) return;
        this.recallJob = null; delete this.tries.recall;
        this._beginSync(5);
        return;
      case 0x03:
        for (i = 3; i + 3 < end; i += 4) {
          at = (f[i] << 8) | f[i + 1]; v = (f[i + 2] << 8) | f[i + 3];
          if (at >= TABLE_SIZE) continue;
          if (at === A.reset - 1) { this.resetJob = null; continue; }
          if (v === this.val[at]) this.dirty.delete(at);
          delete this.tries['w' + at];
        }
        return;
      case 0x04:
        at = f[3] - 1;
        if (at < 0 || at >= PRESETS) return;
        this.names[at] = decodeName(f.slice(4, 18));
        this.namesWanted.delete(at); delete this.tries['name' + at];
        this.emit('presetNames', this.names);
        return;
      case 0x06:
        for (i = 3; i + 3 < end; i += 4) {
          at = (f[i] << 8) | f[i + 1]; v = (f[i + 2] << 8) | f[i + 3];
          if (at >= TABLE_SIZE) continue;
          if (at === A.alive - 1 && this.state === 'handshake' && v === 1) this.pcBusy = true;
          this.wanted.delete(at); delete this.tries['r' + at];
          if (this.dirty.has(at)) continue; // our newer value is still on its way out
          if (at === A.activeInput - 1 && this.inputHold > 0) continue;
          if (this.val[at] !== v) { this.val[at] = v; if (this.state === 'ready') this.emit('changed', at + 1); }
        }
        return;
      case 0x10:
        if (!this.saveJob) return;
        var job = this.saveJob;
        this.saveJob = null; delete this.tries.save;
        this.names[job.i] = decodeName(job.name);
        this.wanted.add(A.preset - 1); // the box may now count this one as the preset in use
        this.emit('presetNames', this.names);
        this.emit('saved', job.i);
        return;
      case 0x61:
        var b = this.bulk;
        if (!b) return;
        at = (f[3] << 8) | f[4];
        if (at !== b.at) return;
        var count = Math.min((end - 5) >> 1, SYNC_SIZE - at);
        for (i = 0; i < count; i++) this.val[at + i] = (f[5 + i * 2] << 8) | f[6 + i * 2];
        b.at += count; b.fails = 0; b.wait = 0;
        this.emit('progress', b.at / SYNC_SIZE);
        if (b.at >= SYNC_SIZE) this.bulk = null;
        return;
      case 0x71:
        this._onPlayer(f);
        return;
    }
  };

  function decodeName(bytes) {
    var n = bytes.length;
    while (n > 0 && (bytes[n - 1] === 0 || bytes[n - 1] === 32 || bytes[n - 1] === 255)) n--;
    if (!n) return '';
    var u = Uint8Array.from(bytes.slice(0, n));
    try { return new TextDecoder('gbk').decode(u); }
    catch (e) { return String.fromCharCode.apply(null, u); }
  }
  // Names are 14 plain characters. The box has no å, ä or ö.
  function encodeName(s) {
    var map = { 'å': 'a', 'ä': 'a', 'ö': 'o', 'Å': 'A', 'Ä': 'A', 'Ö': 'O' }, out = [];
    s = s.replace(/[åäöÅÄÖ]/g, function (c) { return map[c]; }).replace(/[^\x20-\x7e]/g, '').slice(0, 14);
    for (var i = 0; i < 14; i++) out.push(i < s.length ? s.charCodeAt(i) : 32);
    return out;
  }

  // ---- USB player ----
  Dsp.prototype._onPlayer = function (f) {
    var p = this.player;
    if (f[3] === 0x82) return this.info.push(f.slice(5, 5 + f[4]));
    if (f[3] === 0x80) {
      p.pos = Math.floor(p.pos / 60) * 60 + f[4];
      p.len = f[5] * 60 + f[6];
      var c = ((f[7] << 24) | (f[8] << 16) | (f[9] << 8) | f[10]) >>> 0;
      if (c && c !== this.cluster) {
        this.cluster = c;
        p.title = ''; p.folder = '';
        this.titleTries = 4; this.titleWait = 0;
      }
    } else {
      this.usb = f[3] !== 0;
      if ((f[5] & 15) === 2) p.playing = true;
      if ((f[5] & 15) === 3) p.playing = false;
      p.tracks = (f[9] << 8) | f[8];
      p.track = (f[11] << 8) | f[10];
      p.pos = f[12] * 60 + f[13];
      p.repeatOne = (f[14] & 8) !== 0;
      p.format = f[14] & 0xf0;
    }
    this.emit('player', p);
  };
  Dsp.prototype._onInfo = function (i) {
    if (i.kind === 'track') { this.player.title = i.text; this.titleTries = 0; }
    else this.player.folder = i.text;
    this.emit('player', this.player);
  };
  Dsp.prototype._titles = function () {
    if (!this.titleTries || this.input() !== INPUT.USB) return;
    if (this.titleWait > 0) { this.titleWait--; return; }
    this.titleTries--; this.titleWait = 16;
    this._queue(0x72, [4, 0, 0xd0]);
  };
  var PLAYER = { play: 0xa0, pause: 0xa1, prev: 0xa4, next: 0xa6, repeat: 0xaa };
  Dsp.prototype.playerCommand = function (name) {
    if (this.state !== 'ready' || !PLAYER[name]) return;
    this._queue(0x72, [0, 0, PLAYER[name]]);
  };

  // ---- Presets ----
  Dsp.prototype.currentPreset = function () { var p = this.get(A.preset); return p >= 1 && p <= PRESETS ? p - 1 : 0; };
  Dsp.prototype.loadPreset = function (i) { if (this.state === 'ready') { delete this.tries.recall; this.recallJob = { i: i }; } };
  Dsp.prototype.savePreset = function (i, name) { if (this.state === 'ready') { delete this.tries.save; this.saveJob = { i: i, name: encodeName(name) }; } };
  Dsp.prototype.resetPreset = function (i) { this._reset(0xb500 | (i + 1), 20); };
  Dsp.prototype.factoryReset = function () { this._reset(0xa5a6, 33); };
  Dsp.prototype._reset = function (code, waitTicks) {
    if (this.state !== 'ready') return;
    // Repeated until the box confirms it, then everything is read back.
    this._beginSync(waitTicks);
    this.resetJob = { code: code, tries: 0 };
  };

  // ---- Tuning, in human units ----
  Dsp.prototype.input = function () { return this.get(A.activeInput) & 15; };
  Dsp.prototype.setInput = function (id) {
    if (!this.set(A.selectInput, id)) return;
    this.dirty.add(A.selectInput - 1);
    this.val[A.activeInput - 1] = id;
    this.inputHold = 27; // the box needs about 4 s to report the new source
  };
  Dsp.prototype.mainVolume = function () { return levelToUi(this.get(A.mainVol[0])); };
  Dsp.prototype.setMainVolume = function (ui) { for (var c = 0; c < CHANNELS; c++) this.set(A.mainVol[c], encLevel(false, uiToPct(ui))); };
  Dsp.prototype.subChannels = function () {
    var self = this, out = [];
    for (var c = 0; c < CHANNELS; c++) if (SUB_ROLES.indexOf(self.get(A.role[c])) >= 0) out.push(c);
    return out;
  };
  Dsp.prototype.gain = function (c) { return levelToUi(this.get(A.gain[c])); };
  Dsp.prototype.setGain = function (c, ui) { this.set(A.gain[c], encLevel(isInverted(this.get(A.gain[c])), uiToPct(ui))); };
  Dsp.prototype.inverted = function (c) { return isInverted(this.get(A.gain[c])); };
  Dsp.prototype.setInverted = function (c, on) { this.set(A.gain[c], encLevel(on, levelPct(this.get(A.gain[c])))); };
  Dsp.prototype.muted = function (c) { return this.get(A.mute[c]) !== 0; };
  Dsp.prototype.setMuted = function (c, on) { this.set(A.mute[c], on ? 1 : 0); };
  Dsp.prototype.allMuted = function () { return this.get(A.muteAll) !== 0; };
  Dsp.prototype.setAllMuted = function (on) { this.set(A.muteAll, on ? 1 : 0); };
  Dsp.prototype.delaySamples = function (c) { return usToSamples(this.get(A.delay[c])); };
  Dsp.prototype.setDelaySamples = function (c, n) { this.set(A.delay[c], samplesToUs(Math.min(960, Math.max(0, n)))); };
  Dsp.prototype.role = function (c) { var r = this.get(A.role[c]); return r < ROLES.length ? r : 0; };
  Dsp.prototype.blockedRoles = function (c) {
    var out = new Set();
    for (var o = 0; o < CHANNELS; o++) {
      var r = this.role(o);
      if (o === c || !r) continue;
      out.add(r);
      (ROLE_CONFLICTS[r] || []).forEach(function (x) { out.add(x); });
    }
    return out;
  };
  Dsp.prototype.setRole = function (c, r) {
    var d = ROLES[r], i, on = 25601, half = 12801;
    this.set(A.role[c], r);
    this.set(A.lpfFreq[c], encFreq(d.lpf)); this.set(A.lpfCode[c], d.lpfCode);
    this.set(A.hpfFreq[c], encFreq(d.hpf)); this.set(A.hpfCode[c], ROLE_HPF_CODE);
    var hi = [0, 0, 0, 0], st = [0, 0];
    if ((r >= 1 && r <= 6) || r === 22) { hi[0] = on; st[0] = on; }
    else if ((r >= 7 && r <= 12) || r === 23) { hi[1] = on; st[1] = on; }
    else if (r >= 13 && r <= 15) { hi[2] = on; st[0] = on; }
    else if (r >= 16 && r <= 18) { hi[3] = on; st[1] = on; }
    else if (r) { hi[0] = hi[1] = half; st[0] = st[1] = half; }
    for (i = 0; i < 4; i++) this.set(A.mixHigh[c] + i, hi[i]);
    for (i = 0; i < 2; i++) { this.set(A.mixDigital[c] + i, st[i]); this.set(A.mixAux[c] + i, st[i]); }
  };

  // Mixer: which table is in use depends on the source.
  Dsp.prototype.mixerInputs = function () {
    var s = this.input();
    if (s === INPUT.HIGH) return { base: A.mixHigh, names: ['High level 1', 'High level 2', 'High level 3', 'High level 4'] };
    if (s === INPUT.AUX) return { base: A.mixAux, names: ['AUX left', 'AUX right'] };
    if (s === INPUT.BT || s === INPUT.USB) return { base: A.mixDigital, names: ['Bluetooth/USB left', 'Bluetooth/USB right'] };
    return null;
  };
  Dsp.prototype.mix = function (addr) { var v = this.get(addr); return { on: (v & 1) === 1, level: Math.min(100, v >> 8) }; };
  Dsp.prototype.setMix = function (addr, on, level) { this.set(addr, level * 256 + (on ? 1 : 0)); };

  Dsp.prototype.gate = function () { var i = GATE_VALUES.indexOf(this.get(A.noiseGate)); return i < 0 ? 0 : i; };
  Dsp.prototype.setGate = function (i) { this.set(A.noiseGate, GATE_VALUES[Math.min(20, Math.max(0, i))]); };

  // EQ and crossover. Changes are mirrored to the linked neighbour, if any.
  Dsp.prototype.links = [false, false, false, false];
  Dsp.prototype._partner = function (c) { return this.links[c >> 1] ? (c ^ 1) : -1; };
  Dsp.prototype._setBoth = function (map, c, offset, v) {
    this.set(map[c] + offset, v);
    var p = this._partner(c);
    if (p >= 0) this.set(map[p] + offset, v);
  };
  Dsp.prototype.eqOn = function (c) { return this.get(A.eqOn[c]) !== 0; };
  Dsp.prototype.setEqOn = function (c, on) { this._setBoth(A.eqOn, c, 0, on ? 1 : 0); };
  Dsp.prototype.band = function (c, b) {
    var o = b * 4, t = this.get(A.eqType[c] + o);
    return {
      type: t === EQ_HIGH_SHELF || t === EQ_LOW_SHELF ? t : EQ_PEAK,
      freq: decFreq(this.get(A.eqFreq[c] + o)),
      gain: Math.max(-20, Math.min(20, decGain(this.get(A.eqGain[c] + o)))),
      q: decQ(this.get(A.eqQ[c] + o))
    };
  };
  Dsp.prototype.setBand = function (c, b, change) {
    var o = b * 4;
    if (change.type !== undefined) this._setBoth(A.eqType, c, o, change.type);
    if (change.freq !== undefined) this._setBoth(A.eqFreq, c, o, encFreq(change.freq));
    if (change.gain !== undefined) this._setBoth(A.eqGain, c, o, encGain(Math.max(-20, Math.min(20, change.gain))));
    if (change.q !== undefined) this._setBoth(A.eqQ, c, o, encQ(change.q));
  };
  Dsp.prototype.crossover = function (c, side) {
    var hp = side === 'hpf';
    var code = this.get(hp ? A.hpfCode[c] : A.lpfCode[c]);
    var i = (hp ? HPF_CODES : LPF_CODES).indexOf(code);
    if (i < 0) i = 0;
    return { freq: decFreq(this.get(hp ? A.hpfFreq[c] : A.lpfFreq[c])), type: Math.floor(i / 9), slope: i % 9 };
  };
  Dsp.prototype.setCrossover = function (c, side, change) {
    var hp = side === 'hpf', now = this.crossover(c, side), other = this.crossover(c, hp ? 'lpf' : 'hpf');
    if (change.freq !== undefined) {
      if (hp ? change.freq > other.freq : change.freq < other.freq) return false; // the two may not cross
      this._setBoth(hp ? A.hpfFreq : A.lpfFreq, c, 0, encFreq(change.freq));
    }
    if (change.type !== undefined || change.slope !== undefined) {
      var t = change.type === undefined ? now.type : change.type, s = change.slope === undefined ? now.slope : change.slope;
      this._setBoth(hp ? A.hpfCode : A.lpfCode, c, 0, (hp ? HPF_CODES : LPF_CODES)[t * 9 + s]);
    }
    return true;
  };
  Dsp.prototype.copyTuning = function (from, to) {
    var maps = [A.eqGain, A.eqFreq, A.eqQ, A.eqType], self = this;
    for (var b = 0; b < BANDS; b++) maps.forEach(function (m) { self.set(m[to] + b * 4, self.get(m[from] + b * 4)); });
    [A.lpfFreq, A.lpfCode, A.hpfFreq, A.hpfCode, A.eqOn].forEach(function (m) { self.set(m[to], self.get(m[from])); });
  };
  Dsp.prototype.flattenEq = function (c) { for (var b = 0; b < BANDS; b++) this.setBand(c, b, { gain: 0 }); };
  Dsp.prototype.resetEqBands = function (c) {
    for (var b = 0; b < BANDS; b++) this.setBand(c, b, { type: EQ_PEAK, freq: EQ_FREQS[DEFAULT_BAND_INDEX[b]], q: DEFAULT_Q });
  };

  // ---- Response curves (for the graph only) ----
  var FS = 48000;
  function biquadDb(b0, b1, b2, a0, a1, a2, w) {
    var s = Math.sin(w / 2), p = s * s;
    function mag(x0, x1, x2) { var t = x0 + x1 + x2; return t * t - 4 * p * (x0 * x1 + 4 * x0 * x2 + x1 * x2) + 16 * p * p * x0 * x2; }
    return 10 * Math.log10(Math.max(mag(b0, b1, b2), 1e-12) / Math.max(mag(a0, a1, a2), 1e-12));
  }
  function bandDb(band, freqs, out) {
    if (!band.gain) return;
    var A1 = Math.pow(10, band.gain / 40), w0 = 2 * Math.PI * band.freq / FS, cs = Math.cos(w0), sn = Math.sin(w0), c;
    if (band.type === EQ_PEAK) {
      var al = sn * Q_SCALE / (2 * band.q);
      c = [1 + al * A1, -2 * cs, 1 - al * A1, 1 + al / A1, -2 * cs, 1 - al / A1];
    } else {
      var bt = Math.sqrt(A1) / Math.min(band.q, 2) * sn, k = band.type === EQ_LOW_SHELF ? 1 : -1;
      c = [A1 * ((A1 + 1) - k * (A1 - 1) * cs + bt), k * 2 * A1 * ((A1 - 1) - k * (A1 + 1) * cs), A1 * ((A1 + 1) - k * (A1 - 1) * cs - bt),
           (A1 + 1) + k * (A1 - 1) * cs + bt, -k * 2 * ((A1 - 1) + k * (A1 + 1) * cs), (A1 + 1) + k * (A1 - 1) * cs - bt];
    }
    for (var i = 0; i < freqs.length; i++) out[i] += biquadDb(c[0], c[1], c[2], c[3], c[4], c[5], 2 * Math.PI * freqs[i] / FS);
  }
  // Q of each second-order section; 0 means one first-order section.
  var SECTIONS = [
    [[0], [0.7071], [0, 1], [1.3066, 0.5412], [0, 1.618, 0.618], [0.5176, 0.7071, 1.9319], [0, 2.247, 0.8019, 0.555], [0.5098, 0.6013, 0.9, 2.5629]],
    [[0], [0.5774], [0, 0.5774], [0.5774, 0.5774], [0, 0.5774, 0.5774], [0.5774, 0.5774, 0.5774], [0, 0.5774, 0.5774, 0.5774], [0.5774, 0.5774, 0.5774, 0.5774]],
    [[0], [0, 0], [0, 0.7071], [0.7071, 0.7071], [0, 0.7071, 1], [0, 0, 1, 1], [0, 1, 1.3066, 0.5412], [1.3066, 0.5412, 1.3066, 0.5412]]
  ];
  function crossoverDb(side, xo, freqs, out) {
    if (xo.slope === SLOPE_OFF || (side === 'hpf' ? xo.freq <= 20 : xo.freq >= 20000)) return;
    var w0 = 2 * Math.PI * xo.freq / FS, cs = Math.cos(w0), sn = Math.sin(w0), hp = side === 'hpf';
    SECTIONS[xo.type][xo.slope].forEach(function (q) {
      var c;
      if (!q) { var a = cs / (1 + sn); c = hp ? [(1 + a) / 2, -(1 + a) / 2, 0, 1, -a, 0] : [(1 - a) / 2, (1 - a) / 2, 0, 1, -a, 0]; }
      else { var al = sn / (2 * q); c = hp ? [(1 + cs) / 2, -(1 + cs), (1 + cs) / 2, 1 + al, -2 * cs, 1 - al] : [(1 - cs) / 2, 1 - cs, (1 - cs) / 2, 1 + al, -2 * cs, 1 - al]; }
      for (var i = 0; i < freqs.length; i++) out[i] += biquadDb(c[0], c[1], c[2], c[3], c[4], c[5], 2 * Math.PI * freqs[i] / FS);
    });
  }
  Dsp.prototype.response = function (c, freqs, parts) {
    var out = new Float64Array(freqs.length);
    parts = parts || { eq: true, xo: true };
    if (parts.eq && this.eqOn(c)) for (var b = 0; b < BANDS; b++) bandDb(this.band(c, b), freqs, out);
    if (parts.xo) { crossoverDb('hpf', this.crossover(c, 'hpf'), freqs, out); crossoverDb('lpf', this.crossover(c, 'lpf'), freqs, out); }
    return out;
  };

  root.DSPCore = {
    Dsp: Dsp, A: A, CHANNELS: CHANNELS, BANDS: BANDS, PRESETS: PRESETS, TABLE_SIZE: TABLE_SIZE, SYNC_SIZE: SYNC_SIZE, DEVICE_ID: DEVICE_ID, TICK_MS: TICK_MS,
    INPUT: INPUT, ROLES: ROLES, TWEETER_ROLES: TWEETER_ROLES, SUB_ROLES: SUB_ROLES, EQ_PEAK: EQ_PEAK, EQ_HIGH_SHELF: EQ_HIGH_SHELF, EQ_LOW_SHELF: EQ_LOW_SHELF,
    EQ_FREQS: EQ_FREQS, XO_FREQS: XO_FREQS, Q_VALUES: Q_VALUES, XO_TYPES: XO_TYPES, XO_SLOPES: XO_SLOPES, SLOPE_OFF: SLOPE_OFF, HPF_CODES: HPF_CODES, LPF_CODES: LPF_CODES,
    DEFAULT_BAND_INDEX: DEFAULT_BAND_INDEX, DEFAULT_Q: DEFAULT_Q, GATE_VALUES: GATE_VALUES,
    encFreq: encFreq, decFreq: decFreq, encGain: encGain, decGain: decGain, encQ: encQ, decQ: decQ, encLevel: encLevel, levelToUi: levelToUi, uiToPct: uiToPct,
    encPlainVol: encPlainVol, decPlainVol: decPlainVol, samplesToUs: samplesToUs, usToSamples: usToSamples, usToCm: usToCm,
    nearestIndex: nearestIndex, crc16: crc16, frame: frame, FrameParser: FrameParser, encodeName: encodeName, bandDb: bandDb, crossoverDb: crossoverDb
  };
})(typeof window !== 'undefined' ? window : globalThis);
