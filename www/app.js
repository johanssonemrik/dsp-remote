/* DSP Remote - screens. Everything the processor knows lives in core.js. */
(function () {
  'use strict';
  var C = window.DSPCore, A = C.A, L = window.DSPLinks;
  var VERSION = '1.0';
  var $ = function (id) { return document.getElementById(id); };

  // ---- Small helpers ----
  function el(tag, attrs) {
    var n = document.createElement(tag);
    for (var k in attrs || {}) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'onclick') n.addEventListener('click', v);
      else if (k === 'text') n.textContent = v;
      else if (k === 'svg') n.innerHTML = v; // fixed icons below only
      else if (k === 'style') n.style.cssText = v;
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (var i = 2; i < arguments.length; i++) [].concat(arguments[i]).forEach(function (c) { if (c !== null && c !== undefined && c !== false) n.append(c); });
    return n;
  }
  var store = {
    get: function (k) {
      if (window.nativeStore && k in window.nativeStore) return window.nativeStore[k];
      try { return localStorage.getItem('dsp.' + k); } catch (e) { return null; }
    },
    set: function (k, v) {
      if (link && link.remember) { link.remember(k, String(v)); (window.nativeStore = window.nativeStore || {})[k] = String(v); }
      else try { localStorage.setItem('dsp.' + k, v); } catch (e) {}
    }
  };
  var toastTimer;
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.className = 'on'; clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = ''; }, 2600); }

  // Resolves to false, true, or the typed text.
  function ask(o) {
    return new Promise(function (done) {
      var d = $('ask'), input = o.input !== undefined ? el('input', { type: 'text', maxlength: 14, 'aria-label': o.title, autocomplete: 'off' }) : null;
      if (input) input.value = o.input;
      var result = false;
      var yes = function () { result = input ? input.value : true; d.close(); };
      d.replaceChildren(el('h2', { text: o.title }), o.body ? el('p', { text: o.body }) : '', input || '',
        el('div', { class: 'row' }, el('button', { class: 'btn', text: 'Cancel', onclick: function () { d.close(); } }),
          el('button', { class: 'btn ' + (o.warn ? 'warn' : 'main'), text: o.ok, onclick: yes })));
      d.onclose = function () { done(result); };
      if (input) input.onkeydown = function (e) { if (e.key === 'Enter') yes(); };
      d.showModal();
      if (input) input.select();
    });
  }

  function trim(n, d) { return String(+n.toFixed(d)); }
  function fmtHz(f) { return f >= 1000 ? trim(f / 1000, 2) + ' kHz' : trim(f, 1) + ' Hz'; }
  function fmtDb(g) { return (g > 0 ? '+' : g < 0 ? '\u2212' : '') + Math.abs(g).toFixed(1) + ' dB'; }
  function wireStyle(c) { return '--c:var(--w' + (c >> 1) + ')'; }
  function wire(c) { return el('span', { class: 'wire' + (c & 1 ? ' stripe' : ''), style: wireStyle(c) }); }
  function wireColor(c) { return getComputedStyle(document.documentElement).getPropertyValue('--w' + (c >> 1)).trim(); }
  function chName(c) { return 'CH' + (c + 1); }
  function roleName(c) { return C.ROLES[dsp.role(c)].name; }
  function presetName(i) { return dsp.names[i] || 'Preset ' + (i + 1); }

  // ---- Fader: drag moves it relative to where it is, so a stray tap never
  // makes the volume jump. The minus and plus keys repeat while held. ----
  function fader(o) {
    var value = 0, out = el('output'), fill = el('div', { class: 'fill' }), cap = el('div', { class: 'cap' });
    var track = el('div', { class: 'track', role: 'slider', tabindex: 0, 'aria-label': o.label, 'aria-valuemin': o.min, 'aria-valuemax': o.max }, fill, cap);
    var show = function () {
      var p = (value - o.min) / (o.max - o.min) * 100, z = o.zero === undefined ? 0 : (o.zero - o.min) / (o.max - o.min) * 100;
      cap.style.left = p + '%'; fill.style.left = Math.min(p, z) + '%'; fill.style.width = Math.abs(p - z) + '%';
      var t = o.fmt ? o.fmt(value) : String(value);
      if (out.textContent !== t) out.textContent = t;
      track.setAttribute('aria-valuenow', value); track.setAttribute('aria-valuetext', t);
    };
    var put = function (v) {
      v = Math.max(o.min, Math.min(o.max, v));
      if (v === value) return;
      if (o.set(v) !== false) value = v;
      show(); changed(!o.volume);
    };
    var drag = null;
    track.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, v: value, w: track.clientWidth, id: e.pointerId }; track.setPointerCapture(e.pointerId); });
    track.addEventListener('pointermove', function (e) { if (drag && e.pointerId === drag.id) put(Math.round(drag.v + (e.clientX - drag.x) / drag.w * (o.max - o.min))); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (n) { track.addEventListener(n, function () { drag = null; }); });
    track.addEventListener('keydown', function (e) {
      var s = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
      if (s) { e.preventDefault(); put(value + s); }
    });
    var nudge = function (dir, sign) {
      var t1, t2, b = el('button', { class: 'nudge', 'aria-label': (dir > 0 ? 'Raise ' : 'Lower ') + o.label.toLowerCase(), text: sign });
      var stop = function () { clearTimeout(t1); clearInterval(t2); };
      b.addEventListener('pointerdown', function () { stop(); t1 = setTimeout(function () { t2 = setInterval(function () { put(value + dir); }, 70); b.held = true; }, 400); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (n) { b.addEventListener(n, stop); });
      b.addEventListener('click', function () { if (b.held) b.held = false; else put(value + dir); });
      return b;
    };
    var node = el('div', { class: 'fader' + (o.big ? ' big' : '') }, el('div', { class: 'head' }, el('span', { text: o.label }), out),
      el('div', { class: 'body' }, nudge(-1, '\u2212'), track, nudge(1, '+')));
    return {
      node: node,
      refresh: function () {
        if (o.enabled) node.setAttribute('aria-disabled', !o.enabled());
        if (!drag) value = Math.max(o.min, Math.min(o.max, o.get()));
        show();
      }
    };
  }
  function seg(label, items, get, set) {
    var node = el('div', { class: 'seg', role: 'group', 'aria-label': label }), btns = items.map(function (it) {
      var b = el('button', { text: it[1], onclick: function () { set(it[0]); } }); node.append(b); return [it[0], b];
    });
    return { node: node, refresh: function () { var v = get(); btns.forEach(function (b) { b[1].setAttribute('aria-pressed', b[0] === v); }); } };
  }
  function toggle(label, get, set) {
    var node = el('button', { class: 'switch', role: 'switch', onclick: function () { set(!get()); refresh(); } }, el('span', { text: label }), el('i'));
    return { node: node, refresh: function () { node.setAttribute('aria-checked', get()); } };
  }
  function picker(label, items, get, set) {
    var s = el('select', { 'aria-label': label }, items.map(function (t, i) { return el('option', { value: i, text: t }); }));
    s.addEventListener('change', function () { set(+s.value); refresh(); });
    return { node: el('label', { class: 'pick' }, el('span', { text: label }), s), select: s, refresh: function () { s.value = String(get()); } };
  }
  function channelKeys(get, set, linked) {
    var btns = [], node = el('div', { class: 'chans', role: 'group', 'aria-label': 'Channel' });
    for (var c = 0; c < C.CHANNELS; c++) (function (c) {
      var b = el('button', { 'aria-label': chName(c), onclick: function () { set(c); } }, String(c + 1), wire(c)); btns.push(b); node.append(b);
    })(c);
    return { node: node, refresh: function () { btns.forEach(function (b, c) {
      b.setAttribute('aria-pressed', get() === c);
      b.className = linked && c === (get() ^ 1) && dsp.links[c >> 1] ? 'pair' : '';
    }); } };
  }

  // ---- Graph ----
  function graph(o) {
    var cv = el('canvas', { role: 'img', 'aria-label': o.label }), F = [], N = 260;
    for (var i = 0; i <= N; i++) F.push(20 * Math.pow(1000, i / N));
    var g = { node: cv, freqs: F };
    var pad = { l: 30, r: 8, t: 8, b: 22 };
    g.x = function (f) { return pad.l + Math.log10(f / 20) / 3 * (g.w - pad.l - pad.r); };
    g.y = function (db) { return pad.t + (o.top - db) / (o.top - o.bottom) * (g.h - pad.t - pad.b); };
    g.fAt = function (x) { return 20 * Math.pow(1000, (x - pad.l) / (g.w - pad.l - pad.r)); };
    g.dbAt = function (y) { return o.top - (y - pad.t) / (g.h - pad.t - pad.b) * (o.top - o.bottom); };
    g.refresh = function () {
      var w = cv.clientWidth; if (!w) return;
      var r = Math.min(3, window.devicePixelRatio || 1);
      g.w = w; g.h = o.height;
      if (cv.width !== Math.round(w * r)) { cv.width = Math.round(w * r); cv.height = Math.round(o.height * r); cv.style.height = o.height + 'px'; }
      var x = cv.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, w, g.h);
      x.font = '500 13px Barlow, sans-serif'; x.fillStyle = '#a9bfc1'; x.lineWidth = 1;
      x.textAlign = 'center';
      [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach(function (f) {
        x.strokeStyle = '#294650'; x.beginPath(); x.moveTo(g.x(f), pad.t); x.lineTo(g.x(f), g.h - pad.b); x.stroke();
        x.textAlign = f === 20000 ? 'right' : 'center';
        x.fillText(f >= 1000 ? f / 1000 + 'k' : f, g.x(f) + (f === 20000 ? 5 : 0), g.h - 6);
      });
      x.textAlign = 'right';
      for (var d = o.top; d >= o.bottom; d -= o.grid) {
        x.strokeStyle = d === 0 ? '#5d7f88' : '#294650'; x.beginPath(); x.moveTo(pad.l, g.y(d)); x.lineTo(w - pad.r, g.y(d)); x.stroke();
        x.fillText((d > 0 ? '+' : d < 0 ? '\u2212' : '') + Math.abs(d), pad.l - 5, g.y(d) + 4);
      }
      x.save(); x.beginPath(); x.rect(pad.l, pad.t, w - pad.l - pad.r, g.h - pad.t - pad.b); x.clip(); o.draw(x, g); x.restore();
      if (o.over) o.over(x, g);
    };
    g.curve = function (x, db, color, width, stripe) {
      x.beginPath();
      for (var i = 0; i < F.length; i++) x[i ? 'lineTo' : 'moveTo'](g.x(F[i]), g.y(Math.max(o.bottom - 10, db[i])));
      x.strokeStyle = color; x.lineWidth = width; x.lineJoin = 'round'; x.setLineDash(stripe ? [7, 4] : []); x.stroke(); x.setLineDash([]);
    };
    return g;
  }

  // ---- State ----
  var link = null, dsp, engineTimer = null, tab = 'home', view = null, ch = 0, band = 8, side = 0, openCh = -1;
  var unsaved = false, found = {}, phase = 'idle', message = '', progress = 0, wanted = null, retries = 0, deviceName = '', hiddenAt = 0;
  // Which channel pairs are linked. The demo gets its own, so trying things
  // out there never links channels on the real DSP.
  function savedLinks() { var t = store.get('links') || ''; return [0, 1, 2, 3].map(function (i) { return t.charAt(i) === '1'; }); }

  dsp = new C.Dsp({
    send: function (f) { if (link) link.write(f); },
    emit: function (name, d) {
      if (name === 'progress') { progress = d; if (phase === 'sync') drawConnect(); }
      else if (name === 'state') onState(d);
      else if (name === 'fail') onFail(d);
      else if (name === 'saved') { unsaved = false; toast('Saved as ' + presetName(d)); refresh(); }
      else if (name === 'resetIgnored') toast('The DSP did not confirm the reset. Nothing was changed.');
      else refresh();
    }
  });

  var queued = false;
  function refresh() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; if (dsp.state === 'ready' && view) { drawTop(); view.refresh(); } });
  }
  function changed(tuning) { if (tuning) unsaved = true; refresh(); }

  // ---- Connecting ----
  var REASONS = {
    'no-answer': 'The DSP did not answer. Turn it off and on, then connect again.',
    'wrong-device': 'That device is not an XQ-48DSP V3, so nothing was sent to it.',
    'pc-connected': 'The PC software is connected to the DSP. Close it or unplug the USB cable, then connect again.',
    'link-lost': 'The DSP stopped answering. Move closer and connect again.',
    'sync-lost': 'The connection dropped while reading your settings. Nothing was changed. Connect again.',
    'lost': 'The connection was lost. Check that the DSP is on, then connect again.',
    'not-a-dsp': 'That device does not have the DSP control service. Pick the DSP in the list.',
    'failed': 'Could not connect. Check that no other phone is connected to the DSP, then try again.'
  };
  var events = {
    onOpen: function (name) { deviceName = name || 'XQ-48DSP V3'; retries = 0; phase = 'hello'; dsp.start(); clearInterval(engineTimer); engineTimer = setInterval(function () { dsp.tick(); }, C.TICK_MS); drawConnect(); },
    onData: function (b) { dsp.parser.push(b); },
    onClose: function (why) {
      var was = phase;
      stopEngine();
      if (was === 'idle' || why === 'cancelled') { phase = 'idle'; return drawConnect(); }
      if (link && link.kind === 'native' && wanted && (was !== 'connecting' || retries > 0) && retries < 3) {
        retries++; phase = 'connecting'; message = ''; showApp(false); drawConnect();
        return setTimeout(function () { if (phase === 'connecting') link.connect(wanted); }, 1000);
      }
      fallBack(REASONS[why] || REASONS.lost);
    },
    onRadio: function () { if ((link.radio === 'off' || link.radio === 'denied') && phase === 'connecting') { wanted = null; fallBack(''); }
      if (link.radio === 'on' && phase === 'idle') { link.scan(); reconnectLast(); } drawConnect(); },
    onFound: function (m) { found[m.id] = m; if (phase === 'idle') drawConnect(); }
  };
  function reconnectLast() {
    var last = store.get('last');
    if (last && !reconnectLast.done) { reconnectLast.done = true; begin(last); }
  }
  function begin(id) { wanted = id; message = ''; phase = 'connecting'; if (link.stopScan) link.stopScan(); link.connect(id); drawConnect(); }
  function stopEngine() { clearInterval(engineTimer); engineTimer = null; if (dsp.state !== 'idle') dsp.stop(); }
  function fallBack(msg) { phase = 'idle'; message = msg || ''; progress = 0; showApp(false); if (link && link.scan) { found = {}; link.scan(); } drawConnect(); }
  function onFail(why) { stopEngine(); wanted = null; phase = 'idle'; if (link) link.disconnect(); fallBack(REASONS[why]); }
  function disconnect() { wanted = null; phase = 'idle'; if (link) link.disconnect(); stopEngine(); if (link.kind === 'demo') link = null; setupLink(); fallBack(''); }
  function onState(s) {
    if (s === 'syncing') { phase = 'sync'; showApp(false); drawConnect(); }
    if (s === 'ready') {
      phase = 'ready'; unsaved = false;
      if (link.kind === 'native') store.set('last', wanted);
      showApp(true); go(tab);
    }
  }
  function setupLink() { dsp.links = savedLinks(); if (!link) { if (L.native) { link = new L.NativeLink(events); link.post({ cmd: 'hello' }); } else if (L.web) link = new L.WebLink(events); } }
  function demo() { if (link && link.stopScan) link.stopScan(); link = new L.DemoLink(events); dsp.links = [false, false, false, false]; begin('demo'); }

  function showApp(on) { $('app').hidden = !on; $('connect').hidden = on; }
  function drawConnect() {
    if (phase === 'ready') return;
    var busy = phase !== 'idle', part = phase === 'connecting' ? 0.12 : phase === 'hello' ? 0.22 : phase === 'sync' ? 0.22 + 0.78 * progress : 0.12;
    var loom = $('connect').querySelector('.loom');
    if (!loom) {
      loom = el('div', { class: 'loom', 'aria-hidden': true });
      for (var c = 0; c < 8; c++) loom.append(el('span', { class: c & 1 ? 'stripe' : '', style: wireStyle(c) }));
      $('connect').append(loom, el('div', { class: 'mid' }), el('div', { class: 'foot stack' }));
    }
    [].forEach.call(loom.children, function (s, c) { s.style.setProperty('--len', (busy ? part * 100 : 30 + ((c * 37) % 41)) + '%'); });
    var mid = [], foot = [];
    if (busy) {
      mid.push(el('h1', { text: phase === 'connecting' ? 'Connecting' : phase === 'hello' ? 'Checking the DSP' : 'Reading your settings' }),
        el('p', { text: phase === 'sync' ? Math.round(progress * 100) + '% read. Nothing is changed on the DSP while this runs.' : 'This takes a few seconds.' }));
      foot.push(el('button', { class: 'btn wide', text: 'Cancel', onclick: disconnect }));
    } else {
      mid.push(el('h1', { text: 'DSP Remote' }), el('p', { text: 'Controls the For-X XQ-48DSP V3 over Bluetooth.' }));
      if (message) mid.push(el('p', { class: 'err', text: message }));
      if (link && link.kind === 'native') {
        if (link.radio === 'off') mid.push(el('p', { class: 'err', text: 'Bluetooth is off. Turn it on in Control Center.' }));
        else if (link.radio === 'denied') mid.push(el('p', { class: 'err', text: 'Bluetooth is not allowed for this app. Turn it on under Settings, DSP Remote.' }));
        else {
          var all = Object.keys(found).map(function (k) { return found[k]; }), likely = all.filter(function (d) { return /dsp|mango|audio|app/i.test(d.name); });
          var list = (events.showAll || !likely.length ? all : likely).sort(function (a, b) { return b.rssi - a.rssi; });
          mid.push(el('h2', { text: list.length ? 'Choose your DSP' : 'Looking for the DSP' }));
          if (!list.length) mid.push(el('p', { text: 'Turn on the DSP and check that its Bluetooth module is plugged in.' }));
          else mid.push(el('div', { class: 'found' }, list.map(function (d) {
            return el('button', { onclick: function () { begin(d.id); } }, d.name, el('small', { text: d.rssi > -65 ? 'Very near' : d.rssi > -85 ? 'In range' : 'Weak' }));
          })));
          if (likely.length && all.length > likely.length && !events.showAll) foot.push(el('button', { class: 'link', text: 'Show all Bluetooth devices', onclick: function () { events.showAll = true; drawConnect(); } }));
        }
      } else if (link && link.kind === 'web') foot.push(el('button', { class: 'btn main wide', text: 'Connect to the DSP', onclick: function () { begin('web'); } }));
      else mid.push(el('p', { text: 'This browser can not use Bluetooth. Open this page in the free Bluefy browser on your iPhone, or try the demo here.' }));
      foot.push(el('button', { class: 'btn wide', text: 'Try the demo', onclick: demo }));
    }
    $('connect').querySelector('.mid').replaceChildren.apply($('connect').querySelector('.mid'), mid);
    $('connect').querySelector('.foot').replaceChildren.apply($('connect').querySelector('.foot'), foot);
  }

  // ---- Frame around the screens ----
  var ICON = {
    home: '<path d="M5 18a9 9 0 1 1 14 0"/><path d="M12 13l4-5"/>',
    channels: '<path d="M6 4v16M12 4v16M18 4v16"/><path d="M4 9h4M10 15h4M16 7h4"/>',
    eq: '<path d="M2 14c4 0 4-8 7-8s3 12 6 12 3-6 7-6"/>',
    mixer: '<path d="M3 6h5l8 12h5M3 18h5l2.5-3.8M13.5 9.8 16 6h5"/>',
    system: '<path d="M4 7h16M4 12h16M4 17h10"/>'
  };
  var TABS = [['home', 'Home'], ['channels', 'Channels'], ['eq', 'EQ'], ['mixer', 'Mixer'], ['system', 'System']];
  TABS.forEach(function (t) { $('tabs').append(el('button', { 'data-tab': t[0], onclick: function () { go(t[0]); } }, el('span', { class: 'ico', svg: '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[t[0]] + '</svg>' }), t[1])); });
  var topName = el('b'), topSub = el('span'), topMute = el('button', { class: 'btn mute', onclick: function () { dsp.setAllMuted(!dsp.allMuted()); refresh(); } });
  $('top').append(el('div', { class: 'who' }, topName, topSub), topMute);
  function drawTop() {
    topName.textContent = presetName(dsp.currentPreset());
    topSub.textContent = (unsaved ? 'Unsaved changes' : deviceName);
    topMute.setAttribute('aria-pressed', dsp.allMuted()); topMute.textContent = dsp.allMuted() ? 'Muted' : 'Mute';
  }
  function go(name) {
    tab = name;
    [].forEach.call($('tabs').children, function (b) { if (b.dataset.tab === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    view = SCREENS[name](); $('view').replaceChildren(view.node); $('view').scrollTop = 0; drawTop(); view.refresh();
  }
  function screen(sections, parts, more) {
    return { node: el('div', {}, sections), refresh: function () { parts.forEach(function (p) { p.refresh(); }); if (more) more(); } };
  }

  // ---- Home ----
  var SCREENS = {};
  SCREENS.home = function () {
    var all = graph({ label: 'Crossover and EQ of all channels', height: 210, top: 12, bottom: -36, grid: 12, draw: function (x, g) {
      for (var c = 7; c >= 0; c--) if (!dsp.muted(c) && dsp.role(c)) g.curve(x, dsp.response(c, g.freqs), wireColor(c), 2, c & 1);
    } });
    var legend = el('div', { class: 'legend' }), keys = [];
    for (var c = 0; c < 8; c++) (function (c) { var t = el('span'), b = el('button', { onclick: function () { ch = c; go('eq'); } }, wire(c), t); keys.push([b, t]); legend.append(b); })(c);
    var vol = fader({ label: 'Volume', big: true, volume: true, min: 0, max: 60, get: function () { return dsp.mainVolume(); }, set: function (v) { dsp.setMainVolume(v); } });
    var subMax = function () { return dsp.subChannels().reduce(function (m, c) { return Math.max(m, dsp.gain(c)); }, 0); };
    var sub = fader({ label: 'Subwoofer', min: 0, max: 60, get: subMax, enabled: function () { return dsp.subChannels().length > 0; }, set: function (v) {
      var by = v - subMax(); dsp.subChannels().forEach(function (c) { dsp.setGain(c, Math.max(0, Math.min(60, dsp.gain(c) + by))); });
    } });
    var noSub = el('p', { text: 'No channel is set as a subwoofer. Choose one under Channels.' });
    var input = seg('Source', [[C.INPUT.BT, 'Bluetooth'], [C.INPUT.USB, 'USB'], [C.INPUT.AUX, 'AUX'], [C.INPUT.HIGH, 'High level']], function () { return dsp.input(); }, function (v) {
      if (v === C.INPUT.USB && dsp.usb === false) return toast('No USB stick in the DSP.');
      dsp.setInput(v); refresh();
    });
    var btHint = el('p', { style: 'margin-top:12px', text: 'For music, also pair the DSP under Settings, Bluetooth on the iPhone. Then play from any app.' });
    var pl = player();
    var presets = el('div', { class: 'presets' }), pb = [];
    for (var i = 0; i < C.PRESETS; i++) (function (i) { var b = el('button', { onclick: function () { loadPreset(i); } }); pb.push(b); presets.append(b); })(i);
    return screen([
      el('section', { class: 'stack' }, vol.node, el('div', {}, sub.node, noSub)),
      el('section', {}, el('h2', { text: 'Source' }), input.node, btHint, pl.node),
      el('section', {}, el('h2', { text: 'Presets' }), presets),
      el('section', {}, el('h2', { text: 'Your system' }), all.node, legend)
    ], [vol, sub, input, pl, all], function () {
      noSub.hidden = dsp.subChannels().length > 0;
      btHint.hidden = dsp.input() !== C.INPUT.BT; pl.node.hidden = dsp.input() !== C.INPUT.USB;
      pb.forEach(function (b, i) { b.textContent = presetName(i); b.setAttribute('aria-pressed', dsp.currentPreset() === i); });
      keys.forEach(function (k, c) { k[1].textContent = chName(c) + ' ' + roleName(c); k[1].className = dsp.muted(c) || !dsp.role(c) ? 'off' : ''; });
    });
  };
  function player() {
    var key = function (label, path, cmd) { return el('button', { class: 'btn', 'aria-label': label, svg: '<svg viewBox="0 0 24 24">' + path + '</svg>', onclick: function () { dsp.playerCommand(cmd()); } }); };
    var title = el('div', { class: 'title' }), meta = el('p'), fill = el('i'), time = el('p');
    var play = key('Play or pause', '', function () { dsp.player.playing = !dsp.player.playing; refresh(); return dsp.player.playing ? 'play' : 'pause'; });
    var rep = key('Repeat', '<path d="M6 7h10V4l5 4-5 4V9H8v4H6zM18 17H8v3l-5-4 5-4v3h8v-4h2z"/>', function () { return 'repeat'; });
    var clock = function (s) { return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); };
    return { node: el('div', { class: 'player', style: 'margin-top:18px' }, title, meta, el('div', { class: 'bar' }, fill), time,
      el('div', { class: 'keys' }, key('Previous track', '<path d="M6 5h2.5v14H6zM20 5v14L9.5 12z"/>', function () { return 'prev'; }), play, key('Next track', '<path d="M15.5 5H18v14h-2.5zM4 5l10.5 7L4 19z"/>', function () { return 'next'; }), rep)),
      refresh: function () {
        var p = dsp.player;
        title.textContent = p.title || (p.track ? 'Track ' + p.track : 'USB');
        meta.textContent = [p.folder, p.tracks ? 'track ' + p.track + ' of ' + p.tracks : ''].filter(Boolean).join(', ');
        fill.style.width = p.len ? Math.min(100, p.pos / p.len * 100) + '%' : '0';
        time.textContent = clock(p.pos) + (p.len ? ' of ' + clock(p.len) : '') + (p.repeatOne ? ', repeating this track' : '');
        play.querySelector('svg').innerHTML = p.playing ? '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>' : '<path d="M7 4l13 8-13 8z"/>';
      } };
  }
  async function loadPreset(i) {
    if (i === dsp.currentPreset() && !unsaved) return;
    if (unsaved && !await ask({ title: 'Load ' + presetName(i) + '?', body: 'Your unsaved changes will be lost.', ok: 'Load' })) return;
    dsp.loadPreset(i); toast('Loading ' + presetName(i));
  }

  // ---- Channels ----
  SCREENS.channels = function () {
    var rows = [];
    for (var c = 0; c < 8; c++) rows.push(channelRow(c));
    return screen([el('div', {}, rows.map(function (r) { return r.node; }))], rows);
  };
  function channelRow(c) {
    var name = el('b', { text: chName(c) }), info = el('small'), num = el('span', { class: 'num' });
    var mute = el('button', { class: 'btn mute', onclick: function () { dsp.setMuted(c, !dsp.muted(c)); changed(true); } });
    var more = el('div', { class: 'more stack' }), parts = [];
    var level = fader({ label: 'Level', min: 0, max: 60, get: function () { return dsp.gain(c); }, set: function (v) { dsp.setGain(c, v); } });
    var delay = fader({ label: 'Delay', min: 0, max: 960, get: function () { return dsp.delaySamples(c); }, set: function (v) { dsp.setDelaySamples(c, v); },
      fmt: function (n) { var us = C.samplesToUs(n); return (us / 1000).toFixed(2) + ' ms, ' + C.usToCm(us).toFixed(1) + ' cm'; } });
    var pol = seg('Polarity', [[false, 'Normal, 0\u00b0'], [true, 'Reversed, 180\u00b0']], function () { return dsp.inverted(c); }, function (v) { dsp.setInverted(c, v); changed(true); });
    var role = picker('Speaker on this channel', C.ROLES.map(function (r) { return r.name; }), function () { return dsp.role(c); }, async function (r) {
      var d = C.ROLES[r];
      if (await ask({ title: chName(c) + ' as ' + (r ? d.name : 'not used') + '?', body: r ? 'This also sets the crossover to ' + fmtHz(d.hpf) + ' to ' + fmtHz(Math.min(20000, d.lpf)) + ' and changes the input routing for this channel.' : 'This removes the input routing for this channel, so it goes silent.', ok: 'Change' })) { dsp.setRole(c, r); changed(true); }
      refresh();
    });
    var toEq = el('button', { class: 'btn wide', text: 'EQ and crossover for ' + chName(c), onclick: function () { ch = c; go('eq'); } });
    more.append(level.node, delay.node, pol.node, role.node, toEq); parts = [level, delay, pol, role];
    var open = el('button', { class: 'open', onclick: function () { openCh = openCh === c ? -1 : c; refresh(); } }, wire(c), el('div', {}, name, info), num);
    var node = el('div', { class: 'chan' }, el('div', { class: 'sum' }, open, mute), more);
    return { node: node, refresh: function () {
      info.textContent = roleName(c) + ', ' + (C.samplesToUs(dsp.delaySamples(c)) / 1000).toFixed(2) + ' ms' + (dsp.inverted(c) ? ', reversed' : '');
      num.textContent = dsp.gain(c);
      node.classList.toggle('is-muted', dsp.muted(c));
      mute.setAttribute('aria-pressed', dsp.muted(c)); mute.textContent = dsp.muted(c) ? 'Muted' : 'Mute'; mute.setAttribute('aria-label', (dsp.muted(c) ? 'Unmute ' : 'Mute ') + chName(c));
      open.setAttribute('aria-expanded', openCh === c); more.hidden = openCh !== c;
      if (openCh === c) {
        var no = dsp.blockedRoles(c), now = dsp.role(c);
        [].forEach.call(role.select.options, function (op, i) { op.disabled = no.has(i) && i !== now; });
        parts.forEach(function (p) { p.refresh(); });
      }
    } };
  }

  // ---- EQ and crossover ----
  SCREENS.eq = function () {
    var g = graph({ label: 'EQ curve. Drag a point to change it.', height: 250, top: 20, bottom: -20, grid: 10, draw: function (x, g) {
      var full = dsp.response(ch, g.freqs);
      if (side === 0 && dsp.eqOn(ch)) { var one = new Float64Array(g.freqs.length); C.bandDb(dsp.band(ch, band), g.freqs, one); x.beginPath(); x.moveTo(g.x(20), g.y(0)); for (var i = 0; i < one.length; i++) x.lineTo(g.x(g.freqs[i]), g.y(one[i])); x.lineTo(g.x(20000), g.y(0)); x.fillStyle = 'rgba(255,184,77,.28)'; x.fill(); }
      g.curve(x, full, wireColor(ch), 3, ch & 1);
    }, over: function (x, g) {
      if (side !== 0) {
        ['hpf', 'lpf'].forEach(function (s) { var xo = dsp.crossover(ch, s), f = Math.min(20000, Math.max(20, xo.freq)); x.strokeStyle = '#ffb84d'; x.lineWidth = 2; x.beginPath(); x.moveTo(g.x(f), g.y(20)); x.lineTo(g.x(f), g.y(-20)); x.stroke(); });
        return;
      }
      for (var b = 0; b < C.BANDS; b++) { var p = dsp.band(ch, b); if (b === band) continue; x.beginPath(); x.arc(g.x(Math.max(20, p.freq)), g.y(p.gain), p.gain ? 5 : 3, 0, 7); x.fillStyle = p.gain ? '#f0f3ec' : '#7d999f'; x.fill(); }
      var s = dsp.band(ch, band); x.beginPath(); x.arc(g.x(Math.max(20, s.freq)), g.y(s.gain), 10, 0, 7); x.fillStyle = '#ffb84d'; x.fill(); x.lineWidth = 3; x.strokeStyle = '#14262c'; x.stroke();
    } });
    var cv = g.node, drag = null;
    cv.style.touchAction = 'none';
    var at = function (e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    cv.addEventListener('pointerdown', function (e) {
      if (side !== 0 || !dsp.eqOn(ch)) return;
      var p = at(e), best = -1, bd = 1e9;
      for (var b = 0; b < C.BANDS; b++) { var q = dsp.band(ch, b), d = Math.hypot(g.x(Math.max(20, q.freq)) - p.x, (g.y(q.gain) - p.y) * 0.6); if (b === band) d -= 14; if (d < bd) { bd = d; best = b; } }
      band = best; var s = dsp.band(ch, band);
      drag = { x: p.x, y: p.y, fx: g.x(Math.max(20, s.freq)), gy: g.y(s.gain), moved: false }; cv.setPointerCapture(e.pointerId); refresh();
    });
    cv.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var p = at(e), dx = p.x - drag.x, dy = p.y - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 8) return;
      if (!drag.moved) { drag.moved = true; drag.lockF = Math.abs(dx) < Math.abs(dy) * 1.5; }
      var ch2 = { gain: Math.round(g.dbAt(drag.gy + dy) * 2) / 2 };
      if (!drag.lockF) ch2.freq = C.EQ_FREQS[C.nearestIndex(C.EQ_FREQS, g.fAt(drag.fx + dx))];
      dsp.setBand(ch, band, ch2); changed(true);
    });
    ['pointerup', 'pointercancel'].forEach(function (n) { cv.addEventListener(n, function () { drag = null; }); });

    var keys = channelKeys(function () { return ch; }, function (c) { ch = c; refresh(); }, true);
    var who = el('p');
    var pages = seg('Section', [[0, 'EQ'], [1, 'Crossover']], function () { return side; }, function (v) { side = v; refresh(); });

    // EQ page
    var on = toggle('EQ on for this channel', function () { return dsp.eqOn(ch); }, function (v) { dsp.setEqOn(ch, v); unsaved = true; });
    var bandName = el('h2');
    var step = function (d) { return function () { band = (band + d + C.BANDS) % C.BANDS; refresh(); }; };
    var bandRow = el('div', { class: 'row spread' }, el('button', { class: 'btn', text: 'Previous', onclick: step(-1) }), bandName, el('button', { class: 'btn', text: 'Next', onclick: step(1) }));
    var gain = fader({ label: 'Gain', min: -200, max: 200, zero: 0, fmt: function (v) { return fmtDb(v / 10); }, get: function () { return Math.round(dsp.band(ch, band).gain * 10); }, set: function (v) { dsp.setBand(ch, band, { gain: v / 10 }); } });
    var freq = fader({ label: 'Frequency', min: 0, max: C.EQ_FREQS.length - 1, fmt: function (i) { return fmtHz(C.EQ_FREQS[i]); }, get: function () { return C.nearestIndex(C.EQ_FREQS, dsp.band(ch, band).freq); }, set: function (i) { dsp.setBand(ch, band, { freq: C.EQ_FREQS[i] }); } });
    var q = fader({ label: 'Q, higher is narrower', min: 0, max: C.Q_VALUES.length - 1, fmt: function (i) { return trim(C.Q_VALUES[i], 2); }, get: function () { return C.nearestIndex(C.Q_VALUES, dsp.band(ch, band).q); }, set: function (i) { dsp.setBand(ch, band, { q: C.Q_VALUES[i] }); } });
    var shape = seg('Shape', [[C.EQ_LOW_SHELF, 'Low shelf'], [C.EQ_PEAK, 'Peak'], [C.EQ_HIGH_SHELF, 'High shelf']], function () { return dsp.band(ch, band).type; }, function (v) { dsp.setBand(ch, band, { type: v }); changed(true); });
    var flat = el('button', { class: 'btn wide warn', text: 'Reset this channel\u2019s EQ', onclick: async function () {
      var c = ch;
      if (!await ask({ title: 'Reset EQ on ' + chName(c) + '?', body: 'All 31 bands go back to 0 dB and their standard frequencies. The crossover stays as it is.', ok: 'Reset', warn: true })) return;
      dsp.flattenEq(c); if (!dsp.eqOn(c)) dsp.setEqOn(c, true); changed(true);
      setTimeout(function () { if (dsp.state === 'ready') { dsp.resetEqBands(c); changed(true); } }, 2000); // gains first, so nothing jumps
    } });
    var bandBox = el('div', { class: 'stack' }, bandRow, gain.node, freq.node, q.node, shape.node);
    var eqPage = el('div', { class: 'stack' }, on.node, bandBox, flat);

    // Crossover page
    var hp = crossoverBox('hpf'), lp = crossoverBox('lpf');
    var xoPage = el('div', {}, hp.node, lp.node);

    var linkBox = toggle('', function () { return dsp.links[ch >> 1]; }, async function (v) {
      var p = ch >> 1, c = ch;
      if (v) { if (!await ask({ title: 'Link ' + chName(p * 2) + ' and ' + chName(p * 2 + 1) + '?', body: chName(c ^ 1) + ' gets the same EQ and crossover as ' + chName(c) + ', and later changes go to both. Level, delay and polarity stay separate.', ok: 'Link' })) return refresh(); dsp.copyTuning(c, c ^ 1); unsaved = true; }
      dsp.links[p] = v; if (link.kind !== 'demo') store.set('links', dsp.links.map(function (x) { return x ? 1 : 0; }).join('')); refresh();
    });
    return screen([
      el('section', { class: 'stack' }, keys.node, el('div', {}, who, g.node), pages.node, eqPage, xoPage),
      el('section', {}, linkBox.node)
    ], [keys, g, pages, on, gain, freq, q, shape, hp, lp, linkBox], function () {
      who.textContent = chName(ch) + ', ' + roleName(ch);
      eqPage.hidden = side !== 0; xoPage.hidden = side !== 1; bandBox.hidden = flat.hidden = !dsp.eqOn(ch);
      bandName.textContent = 'Band ' + (band + 1);
      linkBox.node.firstChild.textContent = 'Link ' + chName(ch & ~1) + ' and ' + chName(ch | 1);
    });
  };
  function crossoverBox(s) {
    var hp = s === 'hpf', xo = function () { return dsp.crossover(ch, s); };
    var risky = async function () { // a tweeter without its high-pass burns out quickly
      if (!hp || C.TWEETER_ROLES.indexOf(dsp.role(ch)) < 0) return true;
      return ask({ title: 'Remove tweeter protection?', body: chName(ch) + ' is a tweeter. Without a high-pass, bass goes straight to it and can destroy it.', ok: 'Turn off', warn: true });
    };
    var last = C.XO_FREQS.length - 1, tweeterStop = 0;
    var freq = fader({ label: hp ? 'Play above' : 'Play below', min: 0, max: last, get: function () { return C.nearestIndex(C.XO_FREQS, xo().freq); },
      fmt: function (i) { return hp && C.XO_FREQS[i] <= 20 ? 'Off' : !hp && C.XO_FREQS[i] >= 20000 ? 'Off' : fmtHz(C.XO_FREQS[i]); },
      set: function (i) {
        var f = C.XO_FREQS[i];
        if (hp && C.TWEETER_ROLES.indexOf(dsp.role(ch)) >= 0 && f < 1000 && f < xo().freq) {
          if (Date.now() - tweeterStop > 3000) toast(chName(ch) + ' is a tweeter. It stops at 1 kHz to protect it.');
          tweeterStop = Date.now(); return false;
        }
        if (!dsp.setCrossover(ch, s, { freq: f })) { toast(hp ? 'The high-pass can not go above the low-pass.' : 'The low-pass can not go below the high-pass.'); return false; }
      } });
    var slope = picker('Slope per octave', C.XO_SLOPES, function () { return xo().slope; }, async function (v) { if (v === C.SLOPE_OFF && !await risky()) return refresh(); dsp.setCrossover(ch, s, { slope: v }); changed(true); });
    var type = picker('Type', C.XO_TYPES, function () { return xo().type; }, function (v) { dsp.setCrossover(ch, s, { type: v }); changed(true); });
    return { node: el('div', { class: 'stack', style: hp ? 'padding-bottom:26px' : '' }, el('h2', { text: hp ? 'High-pass' : 'Low-pass' }), freq.node, el('div', { class: 'row' }, slope.node, type.node)),
      refresh: function () { freq.refresh(); slope.refresh(); type.refresh(); } };
  }

  // ---- Mixer ----
  SCREENS.mixer = function () {
    var keys = channelKeys(function () { return ch; }, function (c) { ch = c; refresh(); });
    var who = el('p'), none = el('p', { text: 'This source has no mixer.' }), box = el('div', { class: 'stack' }), parts = [], shown = '';
    var build = function (m) {
      parts = []; box.replaceChildren();
      m.names.forEach(function (n, i) {
        var addr = function () { return m.base[ch] + i; };
        var on = toggle(n, function () { return dsp.mix(addr()).on; }, function (v) { dsp.setMix(addr(), v, dsp.mix(addr()).level); unsaved = true; });
        var lv = fader({ label: 'Level', min: 0, max: 100, fmt: function (v) { return v + '%'; }, get: function () { return dsp.mix(addr()).level; }, set: function (v) { dsp.setMix(addr(), dsp.mix(addr()).on, v); } });
        parts.push(on, lv); box.append(el('div', {}, on.node, lv.node));
      });
    };
    return screen([el('section', { class: 'stack' }, keys.node, el('div', {}, who), none, box)], [keys], function () {
      var m = dsp.mixerInputs(), k = m ? m.names[0] : '';
      if (k !== shown) { shown = k; if (m) build(m); }
      none.hidden = !!m; box.hidden = !m;
      who.textContent = 'What ' + chName(ch) + ' (' + roleName(ch) + ') plays from the current source.';
      parts.forEach(function (p) { p.refresh(); });
    });
  };

  // ---- System ----
  SCREENS.system = function () {
    var slots = [], list = el('div');
    for (var i = 0; i < C.PRESETS; i++) (function (i) {
      var name = el('b'), now = el('small', { text: 'In use' });
      list.append(el('div', { class: 'slot' }, el('div', {}, name, now),
        el('button', { class: 'btn', text: 'Load', 'aria-label': 'Load preset ' + (i + 1), onclick: function () { loadPreset(i); } }),
        el('button', { class: 'btn', text: 'Save', 'aria-label': 'Save to preset ' + (i + 1), onclick: async function () {
          var n = await ask({ title: 'Save to preset ' + (i + 1), body: 'Replaces what is stored there. Up to 14 letters, without \u00e5, \u00e4 or \u00f6.', ok: 'Save', input: presetName(i) });
          if (n !== false) dsp.savePreset(i, n.trim() || 'Preset ' + (i + 1));
        } })));
      slots.push([name, now]);
    })(i);
    var gate = fader({ label: 'Noise gate', min: 0, max: 20, fmt: function (v) { return v ? String(v) : 'Off'; }, get: function () { return dsp.gate(); }, set: function (v) { dsp.setGate(v); } });
    var plain = function (label, a) { return fader({ label: label, volume: true, min: 0, max: 100, get: function () { return C.decPlainVol(dsp.get(a)); }, set: function (v) { dsp.set(a, C.encPlainVol(v)); } }); };
    var bt = plain('Bluetooth level', A.btVol), usb = plain('USB level', A.usbVol);
    var resetOne = el('button', { class: 'btn wide warn', onclick: async function () {
      var i = dsp.currentPreset();
      if (await ask({ title: 'Reset ' + presetName(i) + '?', body: 'Puts this preset back to factory values. This can not be undone. Turn the volume down first.', ok: 'Reset', warn: true })) dsp.resetPreset(i);
    } });
    var resetAll = el('button', { class: 'btn wide warn', text: 'Factory reset the DSP', onclick: async function () {
      if (await ask({ title: 'Factory reset the DSP?', body: 'All 6 presets go back to factory values, and tweeters may lose their crossover. This can not be undone. Turn the volume down first.', ok: 'Factory reset', warn: true })) dsp.factoryReset();
    } });
    return screen([
      el('section', {}, el('h2', { text: 'Presets' }), list),
      el('section', { class: 'stack' }, el('h2', { text: 'Inputs', style: 'margin-bottom:0' }), gate.node, bt.node, usb.node),
      el('section', { class: 'stack', style: 'gap:10px' }, el('h2', { text: 'DSP', style: 'margin-bottom:0' }), el('p', { text: deviceName }), el('button', { class: 'btn wide', text: link && link.kind === 'demo' ? 'Leave the demo' : 'Disconnect', onclick: disconnect }), resetOne, resetAll),
      el('section', {}, el('p', { text: 'DSP Remote ' + VERSION + '. Unofficial, not made or approved by For-X.' }))
    ], [gate, bt, usb], function () {
      slots.forEach(function (s, i) { s[0].textContent = (i + 1) + '. ' + presetName(i); s[1].hidden = dsp.currentPreset() !== i; });
      resetOne.textContent = 'Reset ' + presetName(dsp.currentPreset());
    });
  };

  // ---- Coming back from the background: another phone or the PC may have changed things ----
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) hiddenAt = Date.now();
    else if (dsp.state === 'ready' && Date.now() - hiddenAt > 30000 && !unsaved) dsp.resync();
  });
  window.addEventListener('resize', refresh);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refresh);

  setupLink();
  drawConnect();
  window.DSPApp = { dsp: dsp, demo: demo, go: go }; // used by the automated checks
})();
