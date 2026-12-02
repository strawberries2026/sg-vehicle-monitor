const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../road-reference-core.js');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/road-reference.json'), 'utf8'));
const now = Date.parse('2026-12-02T00:00:00Z');

test('official data has bounded, unique Singapore points with distinct source dates', () => {
  const points = [...data.cameras, ...data.gantries];
  assert.equal(data.cameras.length, 100);
  assert.equal(data.gantries.length, 60);
  assert.equal(new Set(points.map(item => item.id)).size, points.length);
  for (const item of points) {
    assert.ok(core.validPoint(item));
    assert.ok(item.lat > 1.1 && item.lat < 1.6 && item.lng > 103.5 && item.lng < 104.2);
    assert.ok(data.sources[item.source].url.startsWith('https://'));
    assert.notEqual(item.published, data.checked);
  }
  assert.equal(data.rates.groups.length, 35);
  for (const gantry of data.gantries) {
    assert.ok(data.rates.groups.find(group => group.id === gantry.group).gantries.includes(gantry.reference));
  }
});

test('nearby results reject stale, low-quality and future GPS and sort by distance', () => {
  const origin = {lat: 1.3, lng: 103.8, accuracy: 20, at: now};
  const points = [{id: 'far', lat: 1.304, lng: 103.8}, {id: 'near', lat: 1.301, lng: 103.8}];
  assert.deepEqual(core.nearbyItems(points, origin, 500, now).map(result => result.item.id), ['near', 'far']);
  assert.equal(core.nearbyItems(points, {...origin, at: now - 120001}, 500, now).length, 0);
  assert.equal(core.nearbyItems(points, {...origin, at: now + 10001}, 500, now).length, 0);
  assert.equal(core.nearbyItems(points, {...origin, accuracy: 101}, 500, now).length, 0);
  assert.equal(core.nearbyItems(points, {...origin, lat: NaN}, 500, now).length, 0);
  assert.equal(core.nearbyItems(points, null, 500, now).length, 0);
});

test('ERP time boundaries use inclusive start and exclusive end with vehicle factors', () => {
  const group = data.rates.groups.find(item => item.gantries.includes('52'));
  const options = {groupId: group.id, vehicle: 'car', date: '2026-12-02'};
  assert.equal(core.rateFor(data.rates, {...options, time: '07:00'}).amount, 0.5);
  assert.equal(core.rateFor(data.rates, {...options, time: '07:04'}).amount, 0.5);
  assert.equal(core.rateFor(data.rates, {...options, time: '07:05'}).amount, 1);
  assert.equal(core.rateFor(data.rates, {...options, time: '07:35', vehicle: 'motorcycle'}).amount, 2);
  assert.equal(core.rateFor(data.rates, {...options, time: '07:35', vehicle: 'heavy'}).amount, 6);
  assert.equal(core.rateFor(data.rates, {...options, time: '07:35', vehicle: 'very-heavy'}).amount, 8);
});

test('ERP public holidays, Sundays, Saturdays and holiday eves follow selected day rules', () => {
  const group = data.rates.groups.find(item => item.gantries.includes('52'));
  const options = {groupId: group.id, vehicle: 'car', date: '2026-12-02', time: '08:35'};
  assert.equal(core.rateFor(data.rates, {...options, holiday: true}).amount, 0);
  assert.equal(core.rateFor(data.rates, {...options, date: '2026-12-06'}).amount, 0);
  assert.equal(core.rateFor(data.rates, {...options, date: '2026-12-05'}).amount, 0);
  const cbd = data.rates.groups.find(item => item.gantries.includes('47'));
  assert.equal(core.rateFor(data.rates, {...options, groupId: cbd.id, date: '2026-12-24', time: '13:00', eve: true}).amount, 0);
});

test('ERP rejects invalid or out-of-period selections instead of showing an assumed charge', () => {
  const options = {groupId: data.rates.groups[0].id, vehicle: 'car', date: '2026-12-02', time: '08:00'};
  assert.equal(core.rateFor(data.rates, {...options, date: '2027-01-01'}).status, 'out-of-date');
  assert.equal(core.rateFor(data.rates, {...options, date: '2026-11-22'}).status, 'out-of-date');
  assert.equal(core.rateFor(data.rates, {...options, date: '2026-02-30'}).status, 'invalid');
  assert.equal(core.rateFor(data.rates, {...options, time: '24:00'}).status, 'invalid');
  assert.equal(core.rateFor(data.rates, {...options, vehicle: 'unknown'}).status, 'invalid');
  assert.equal(core.rateFor(data.rates, {...options, groupId: 'unknown'}).status, 'invalid');
});

test('rate schedules are internally consistent and every midnight uses Singapore time', () => {
  for (const group of data.rates.groups) {
    for (const periods of Object.values(group.periods)) {
      let end = '';
      for (const period of periods) {
        assert.ok(period.start >= end);
        assert.ok(period.end > period.start);
        assert.ok(period.base > 0 && period.base <= 20);
        end = period.end;
      }
    }
  }
  assert.deepEqual(core.singaporeDateTime(new Date('2026-12-01T16:01:00Z')), {date: '2026-12-02', time: '00:01'});
});

test('PWA pre-cache contains all road-reference assets and uses a development cache', () => {
  const source = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
  for (const file of ['road-reference.js', 'road-reference-core.js', 'road-reference.css', 'data/road-reference.json']) assert.ok(source.includes(file));
  assert.ok(source.includes('v3-4-0-dev'));
});
