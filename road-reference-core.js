(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SGRoadReference = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  function validPoint(point) {
    return point && Number.isFinite(point.lat) && Math.abs(point.lat) <= 90 &&
      Number.isFinite(point.lng) && Math.abs(point.lng) <= 180;
  }
  function freshPosition(position, now = Date.now()) {
    return validPoint(position) && Number.isFinite(position.at) &&
      position.at <= now + 10000 && now - position.at <= 120000 &&
      Number.isFinite(position.accuracy) && position.accuracy >= 0 && position.accuracy <= 100;
  }
  function distanceMeters(a, b) {
    if (!validPoint(a) || !validPoint(b)) return Infinity;
    const rad = Math.PI / 180;
    const dlat = (b.lat - a.lat) * rad;
    const dlng = (b.lng - a.lng) * rad;
    const value = Math.sin(dlat / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dlng / 2) ** 2;
    return 12742000 * Math.asin(Math.min(1, Math.sqrt(value)));
  }
  function nearbyItems(items, position, radius, now = Date.now()) {
    if (!freshPosition(position, now) || !Number.isFinite(radius) || radius <= 0) return [];
    return items.map(item => ({item, distance: distanceMeters(position, item)}))
      .filter(result => result.distance <= radius)
      .sort((a, b) => a.distance - b.distance);
  }
  // One alert per point until it is left by a margin and five minutes have passed.
  // A shared gap prevents dense clusters from producing a stream of beeps.
  function createApproachTracker() {
    const seen = new Map();
    let lastAlert = -Infinity;
    return {
      next(items, position, radius, now = Date.now()) {
        if (!freshPosition(position, now) || ![200, 500, 1000].includes(radius)) return [];
        for (const item of items) {
          const entry = seen.get(item.id);
          if (entry && distanceMeters(position, item) > radius + Math.max(100, radius * 0.25)) entry.left = true;
        }
        const candidates = nearbyItems(items, position, radius, now).filter(({item}) => {
          const previous = seen.get(item.id);
          return !previous || (previous.left && now - previous.at >= 300000);
        });
        if (!candidates.length || now - lastAlert < 10000) return [];
        for (const {item} of candidates) seen.set(item.id, {at: now, left: false});
        lastAlert = now;
        return candidates;
      }
    };
  }
  function minutes(time) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time || '')) return NaN;
    const [hours, mins] = time.split(':').map(Number);
    return hours * 60 + mins;
  }
  function rateFor(rates, options) {
    const {groupId, vehicle, date, time, holiday = false, eve = false} = options;
    const group = rates.groups.find(item => item.id === groupId);
    const at = minutes(time);
    const day = new Date(date + 'T12:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !Number.isFinite(day.getTime()) ||
        day.toISOString().slice(0, 10) !== date || !Number.isFinite(at) ||
        !group || !Object.hasOwn(rates.vehicle_factors, vehicle)) return {status: 'invalid'};
    if (date < rates.effective_from || date > rates.effective_until) return {status: 'out-of-date'};
    if (holiday || day.getUTCDay() === 0 || (eve && at >= 780)) return {status: 'listed', amount: 0};
    const periods = group.periods[day.getUTCDay() === 6 ? 'saturday' : 'weekday'];
    const period = periods.find(item => at >= minutes(item.start) && at < minutes(item.end));
    const base = period ? period.base : 0;
    return {status: 'listed', amount: Math.round(base * rates.vehicle_factors[vehicle] * 100) / 100};
  }
  function singaporeDateTime(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(now);
    const get = type => parts.find(part => part.type === type).value;
    return {date: get('year') + '-' + get('month') + '-' + get('day'), time: get('hour') + ':' + get('minute')};
  }
  return {validPoint, freshPosition, distanceMeters, nearbyItems, createApproachTracker, rateFor, singaporeDateTime};
});
