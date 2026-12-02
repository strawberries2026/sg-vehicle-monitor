const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = require('../road-reference-core.js');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/road-reference.json'), 'utf8'));
class Element {
  constructor() { this.value = ''; this.checked = false; this.textContent = ''; this.events = {}; this.children = []; }
  addEventListener(name, fn) { this.events[name] = fn; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this[name] = value; }
  focus() {}
  scrollIntoView() {}
}
function harness(fail = false, withMap = false, Audio = null) {
  const nodes = new Map();
  const get = id => { if (!nodes.has(id)) nodes.set(id, new Element()); return nodes.get(id); };
  const events = {};
  const document = {hidden: false, getElementById: get, createElement: () => new Element(),
    createDocumentFragment: () => new Element(), addEventListener(name, fn) { events[name] = fn; }};
  get('road-kind').value = 'all';
  get('road-sort').value = 'source';
  get('road-radius').value = '500';
  get('erp-vehicle').value = 'car';
  const window = {SGRoadReference: core, addEventListener(name, fn) { events[name] = fn; }};
  if (Audio) window.AudioContext = Audio;
  const mapMarkers = [];
  const classes = new Set();
  if (withMap) {
    window.sgVehicleMap = {getSize: () => ({x: 321, y: 374}), getContainer: () => ({classList: {
      add: value => classes.add(value), remove: value => classes.delete(value)
    }})};
  }
  const L = {layerGroup: () => ({addTo() { return this; }, clearLayers() { mapMarkers.length = 0; }}),
    circleMarker: () => {
      const marker = {events: {}, addTo() { return this; }, bindPopup(content, options) {
        this.content = content; this.options = options; return this;
      }, bindTooltip() {}, on(name, fn) { this.events[name] = fn; },
      closeTooltip() { this.tooltipClosed = true; }};
      mapMarkers.push(marker);
      return marker;
    }};
  if (withMap) window.L = L;
  const requests = [];
  let shouldFail = fail;
  const context = {document, window, L, location: {}, console, Date, AbortController, setInterval() {},
    setTimeout(fn, ms) { return ms === 15000 ? 0 : setTimeout(fn, ms); }, clearTimeout, fetch: async url => {
      requests.push(url);
      if (shouldFail) throw Error('offline');
      return {ok: true, json: async () => data};
    }};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../road-reference.js'), 'utf8'), context);
  return {get, events, requests, document, mapMarkers, classes, recover() { shouldFail = false; }};
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('road reference load makes one local data request and works with an unavailable map', async () => {
  const h = harness();
  await flush();
  assert.deepEqual(h.requests, ['./data/road-reference.json']);
  assert.match(h.get('road-data-status').textContent, /100 published speed-camera points/);
  assert.match(h.get('road-map-status').textContent, /Map unavailable/);
  assert.equal(h.get('road-reminders').checked, false);
});

test('reminders require an accepted position and stop after GPS stop, clear or hidden view', async () => {
  const h = harness();
  await flush();
  h.get('road-reminders').checked = true;
  h.get('road-reminders').events.change();
  assert.match(h.get('road-reminder-status').textContent, /Waiting/);
  const point = {...data.cameras[0], accuracy: 20, at: Date.now()};
  h.events['sg-gps-update']({detail: point});
  assert.match(h.get('road-reminder-status').textContent, /Nearby within 500 m/);
  h.document.hidden = true;
  h.events.visibilitychange();
  assert.match(h.get('road-reminder-status').textContent, /paused/);
  h.document.hidden = false;
  h.events['sg-gps-state']({detail: {state: 'stopped'}});
  assert.match(h.get('road-reminder-status').textContent, /Waiting/);
  h.events['sg-gps-update']({detail: {...point, at: Date.now() - 120001}});
  assert.match(h.get('road-reminder-status').textContent, /Waiting/);
  h.events['sg-gps-update']({detail: {...point, at: Date.now()}});
  h.events['sg-gps-state']({detail: {state: 'cleared'}});
  assert.match(h.get('road-reminder-status').textContent, /Waiting/);
  assert.equal(h.requests.length, 1);
});

test('failed data loading leaves an enabled retry and succeeds on the next request', async () => {
  const h = harness(true);
  await flush();
  assert.match(h.get('road-data-status').textContent, /unavailable/);
  assert.equal(h.get('road-retry').disabled, false);
  h.recover();
  await h.get('road-retry').events.click();
  assert.match(h.get('road-data-status').textContent, /100 published speed-camera points/);
});

test('ERP lookup starts with an explicit location choice', async () => {
  const h = harness();
  await flush();
  assert.equal(h.get('erp-group').children[0].value, '');
  assert.match(h.get('erp-rate-result').textContent, /Select a valid location/);
});


test('phone map popups keep type first, bound their size and restore controls on close', async () => {
  const h = harness(false, true);
  await flush();
  for (const [toggle, expected] of [['road-layer-speed', 'Fixed speed camera'], ['road-layer-erp', 'ERP gantry']]) {
    h.get('road-layer-speed').checked = false;
    h.get('road-layer-erp').checked = false;
    h.get(toggle).checked = true;
    h.get(toggle).events.change();
    const marker = h.mapMarkers[0];
    assert.equal(marker.content.children[0].textContent, expected);
    assert.equal(marker.options.className, 'road-popup');
    assert.ok(marker.options.maxWidth <= 321 - 96);
    assert.ok(marker.options.maxHeight <= 374 - 100);
    marker.events.popupopen();
    assert.equal(h.classes.has('road-popup-open'), true);
    assert.equal(marker.tooltipClosed, true);
    marker.events.popupclose();
    assert.equal(h.classes.has('road-popup-open'), false);
  }
});


test('approach banner needs reminders and fresh GPS; hidden view and stop clear it', async () => {
  const h = harness();
  await flush();
  h.get('road-approach-alert').hidden = true;
  const point = {...data.cameras[0],accuracy:20,at:Date.now()};
  h.events['sg-gps-update']({detail:point});
  assert.equal(h.get('road-approach-alert').hidden,true);
  h.get('road-reminders').checked = true;
  h.events['sg-gps-update']({detail:point});
  assert.equal(h.get('road-approach-alert').hidden,false);
  assert.match(h.get('road-approach-text').textContent,/nearby.*approximately/);
  h.document.hidden = true;
  h.events.visibilitychange();
  assert.equal(h.get('road-approach-alert').hidden,true);
  h.events['sg-gps-update']({detail:{...point,at:Date.now()}});
  assert.equal(h.get('road-approach-alert').hidden,true);
  h.document.hidden = false;
  h.events.visibilitychange();
  assert.match(h.get('road-reminder-status').textContent,/Waiting/);
  h.events['sg-gps-state']({detail:{state:'stopped'}});
  assert.equal(h.get('road-approach-alert').hidden,true);
});

test('sound is gesture-only, can test and mute, and does not beep for repeated GPS', async () => {
  let created=0,beeps=0;
  class Audio {
    constructor() {created++;this.state='suspended';this.currentTime=0;}
    async resume() {this.state='running';}
    createOscillator() {return {frequency:{},connect(){},disconnect(){},start(){beeps++;},stop(){}};}
    createGain() {return {gain:{setValueAtTime(){},linearRampToValueAtTime(){}},connect(){},disconnect(){}};}
  }
  const h=harness(false,false,Audio);
  await flush();
  assert.equal(created,0);
  await h.get('road-sound').events.click();
  assert.equal(created,1);
  assert.equal(beeps,2);
  h.get('road-reminders').checked=true;
  const detail={...data.cameras[0],accuracy:20,at:Date.now()};
  h.events['sg-gps-update']({detail});
  assert.equal(beeps,4);
  h.events['sg-gps-update']({detail});
  assert.equal(beeps,4);
  await h.get('road-sound-test').events.click();
  assert.equal(beeps,6);
  await h.get('road-sound').events.click();
  assert.equal(h.get('road-sound-test').disabled,true);
  await h.get('road-sound-test').events.click();
  assert.equal(beeps,6);
});

test('unsupported or blocked audio leaves visual alerts available and retry enabled', async () => {
  const unsupported=harness();
  await flush();
  await unsupported.get('road-sound').events.click();
  assert.match(unsupported.get('road-sound-status').textContent,/unsupported/);
  class Blocked {async resume(){throw Error('blocked');}}
  const blocked=harness(false,false,Blocked);
  await flush();
  await blocked.get('road-sound').events.click();
  assert.match(blocked.get('road-sound-status').textContent,/could not start/);
  assert.equal(blocked.get('road-sound').disabled,false);
  assert.equal(blocked.get('road-sound-test').disabled,true);
});
