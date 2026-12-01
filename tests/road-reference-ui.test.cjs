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
  focus() {}
  scrollIntoView() {}
}
function harness(fail = false) {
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
  const requests = [];
  let shouldFail = fail;
  const context = {document, window, location: {}, console, Date, AbortController, setInterval() {},
    setTimeout, clearTimeout, fetch: async url => {
      requests.push(url);
      if (shouldFail) throw Error('offline');
      return {ok: true, json: async () => data};
    }};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../road-reference.js'), 'utf8'), context);
  return {get, events, requests, document, recover() { shouldFail = false; }};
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
