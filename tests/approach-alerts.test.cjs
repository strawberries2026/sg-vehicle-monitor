const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createApproachTracker} = require('../road-reference-core.js');
const point = {id:'erp-1',kind:'erp',lat:1.3,lng:103.8};
const now = 1800000000000;
const fix = (at = now, lat = 1.3) => ({lat,lng:103.8,accuracy:20,at});
test('one alert on entry, none on stationary readings or GPS jitter', () => {
  const tracker = createApproachTracker();
  assert.equal(tracker.next([point],fix(),500,now).length,1);
  assert.equal(tracker.next([point],fix(now+11000),500,now+11000).length,0);
  // 556m is outside 500m but inside the exit margin, so it does not rearm.
  tracker.next([point],fix(now+310000,1.305),500,now+310000);
  assert.equal(tracker.next([point],fix(now+320000),500,now+320000).length,0);
});
test('a return alert needs both leaving by a margin and five-minute cooldown', () => {
  const tracker = createApproachTracker();
  tracker.next([point],fix(),500,now);
  tracker.next([point],fix(now+20000,1.31),500,now+20000);
  assert.equal(tracker.next([point],fix(now+30000),500,now+30000).length,0);
  assert.equal(tracker.next([point],fix(now+300000),500,now+300000).length,1);
});
test('clusters batch together and new locations respect the shared ten-second gap', () => {
  const tracker = createApproachTracker();
  const second = {...point,id:'camera-2',kind:'fixed'};
  assert.equal(tracker.next([point,second],fix(),500,now).length,2);
  const third = {...point,id:'camera-3'};
  assert.equal(tracker.next([point,second,third],fix(now+1000),500,now+1000).length,0);
  assert.equal(tracker.next([point,second,third],fix(now+10000),500,now+10000)[0].item.id,'camera-3');
});
test('stale, inaccurate, future and invalid-radius positions cannot create alerts', () => {
  const tracker = createApproachTracker();
  assert.equal(tracker.next([point],fix(now-120001),500,now).length,0);
  assert.equal(tracker.next([point],{...fix(),accuracy:101},500,now).length,0);
  assert.equal(tracker.next([point],fix(now+10001),500,now).length,0);
  assert.equal(tracker.next([point],fix(),999999,now).length,0);
  assert.equal(tracker.next([point],fix(),500,now).length,1);
});
