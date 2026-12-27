/* Three ways to reach the processor, all with the same shape:
 *   link.connect(id)  link.disconnect()  link.write(Uint8Array)
 *   and events: onOpen, onData(Uint8Array), onClose(reason)
 *
 * NativeLink - the iPhone app (Swift does the Bluetooth, see ios/Sources)
 * WebLink    - a browser with Web Bluetooth, for example Bluefy on iPhone or Chrome
 * DemoLink   - the simulated processor
 */
(function (root) {
  'use strict';
  var SERVICE = 0xae00, WRITE = 0xae01, NOTIFY = 0xae02;

  function toHex(b) { var s = ''; for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16); return s; }
  function fromHex(s) { var b = new Uint8Array(s.length >> 1); for (var i = 0; i < b.length; i++) b[i] = parseInt(s.substr(i * 2, 2), 16); return b; }

  // ---- iPhone app ----
  function NativeLink(ev) {
    this.kind = 'native'; this.ev = ev;
    var self = this;
    root.nativeEvent = function (m) {
      if (m.t === 'data') ev.onData(fromHex(m.hex));
      else if (m.t === 'open') ev.onOpen(m.name);
      else if (m.t === 'close') ev.onClose(m.reason || 'lost');
      else if (m.t === 'radio') { self.radio = m.v; ev.onRadio(m.v); }
      else if (m.t === 'found') ev.onFound(m);
    };
  }
  NativeLink.prototype.post = function (m) { root.webkit.messageHandlers.dsp.postMessage(m); };
  NativeLink.prototype.scan = function () { this.post({ cmd: 'scan' }); };
  NativeLink.prototype.stopScan = function () { this.post({ cmd: 'stopScan' }); };
  NativeLink.prototype.connect = function (id) { this.post({ cmd: 'connect', id: id }); };
  NativeLink.prototype.disconnect = function () { this.post({ cmd: 'disconnect' }); };
  NativeLink.prototype.write = function (b) { this.post({ cmd: 'write', hex: toHex(b) }); };
  NativeLink.prototype.remember = function (key, value) { this.post({ cmd: 'remember', key: key, value: value }); };

  // ---- Browser with Web Bluetooth ----
  function WebLink(ev) { this.kind = 'web'; this.ev = ev; this.queue = Promise.resolve(); }
  WebLink.prototype.connect = async function () {
    var self = this, ev = this.ev;
    try {
      var device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [SERVICE] });
    } catch (e) { return ev.onClose('cancelled'); }
    try {
      this.device = device;
      device.addEventListener('gattserverdisconnected', function () { if (self.device === device) { self.device = null; ev.onClose('lost'); } });
      var service = await (await device.gatt.connect()).getPrimaryService(SERVICE);
      this.tx = await service.getCharacteristic(WRITE);
      var rx = await service.getCharacteristic(NOTIFY);
      rx.addEventListener('characteristicvaluechanged', function (e) {
        var v = e.target.value; ev.onData(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
      });
      await rx.startNotifications();
      ev.onOpen(device.name || 'DSP');
    } catch (e) { this.device = null; try { device.gatt.disconnect(); } catch (_) {} ev.onClose('not-a-dsp'); }
  };
  WebLink.prototype.disconnect = function () { var d = this.device; this.device = null; if (d) d.gatt.disconnect(); };
  WebLink.prototype.write = function (b) {
    var tx = this.tx;
    this.queue = this.queue.then(function () {
      return tx.properties && tx.properties.writeWithoutResponse && tx.writeValueWithoutResponse ? tx.writeValueWithoutResponse(b) : tx.writeValue(b);
    }).catch(function () {}); // anything lost is sent again by the engine
  };

  // ---- Demo ----
  function DemoLink(ev) { this.kind = 'demo'; this.ev = ev; }
  DemoLink.prototype.connect = function () {
    var ev = this.ev;
    this.sim = new root.DSPSim(function (b) { ev.onData(b); }, { bulkCount: 110, chunk: 180 });
    setTimeout(function () { ev.onOpen('Demo XQ-48DSP V3'); }, 150);
  };
  DemoLink.prototype.disconnect = function () { if (this.sim) this.sim.close(); this.sim = null; };
  DemoLink.prototype.write = function (b) { if (this.sim) this.sim.write(b); };

  root.DSPLinks = {
    native: !!(root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.dsp),
    web: !!(root.navigator && root.navigator.bluetooth),
    NativeLink: NativeLink, WebLink: WebLink, DemoLink: DemoLink, toHex: toHex, fromHex: fromHex
  };
})(typeof window !== 'undefined' ? window : globalThis);
