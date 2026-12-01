// Navigation and local overview only. No new location collection.
(() => {
 'use strict';
 const $ = id => document.getElementById(id);
 const nav = document.querySelector('.bottom-nav');
 const navParents = {
  'map-section': 'map', 'dashboard-cards': 'map', 'journey-summary': 'map',
  'sharing': 'family-find-dashboard', 'sharing-details': 'family-find-dashboard',
  'lost-phone-assistance': 'family-find-dashboard', 'feed-health': 'home-dashboard',
  'traffic': 'home-dashboard', 'smart-traffic': 'home-dashboard',
 };
 function text(id, value) {
  const node = $(id);
  if (node && node.textContent !== value) node.textContent = value;
 }
 function count(key) {
  try {
   const value = JSON.parse(localStorage.getItem(key) || '[]');
   return Array.isArray(value) ? value.length : 0;
  } catch {
   return 0;
  }
 }
 function snapshotAge(time) {
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
  if (minutes === 0) return 'less than 1 min ago';
  if (minutes < 60) return minutes + ' min ago';
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours + ' h' + (remainder ? ' ' + remainder + ' min' : '') + ' ago';
 }
 function update() {
  text('home-gps', $('gps')?.textContent || 'Unavailable');
  const feeds = [
   {name: 'Incidents', ...$('incident-health').dataset},
   {name: 'Road speeds', ...$('speed-health').dataset},
  ];
  const unavailable = feeds.filter(feed => feed.state === 'unavailable');
  const delayed = feeds.filter(feed => feed.state === 'stale');
  const current = feeds.every(feed => feed.state === 'current');
  const state = unavailable.length ? 'unavailable' : delayed.length ? 'stale' : current ? 'current' : 'checking';
  $('home-traffic').dataset.state = state;
  text('home-traffic', {unavailable: 'Feed unavailable', stale: 'Delayed', current: 'Current snapshots', checking: 'Checking…'}[state]);

  const ages = (delayed.length ? delayed : feeds)
   .map(feed => Number(feed.updatedAt))
   .filter(time => Number.isFinite(time) && time > 0);
  let detail = 'Incidents and road speeds';
  if (unavailable.length) {
   detail = unavailable.length === 2 ? 'Incidents and road speeds unavailable' : unavailable[0].name + ' unavailable';
   if (delayed.length) detail += ' · ' + delayed[0].name + ' delayed';
  } else if (ages.length) {
   const label = delayed.length === 1 ? delayed[0].name : 'Oldest snapshot';
   detail = label + ': ' + snapshotAge(Math.min(...ages));
  }
  text('home-traffic-age', detail);
  text('home-favourites', count('sg-vehicle-favourite-cameras-v1') + ' saved');
  text('home-destinations', count('sg-vehicle-destinations-v1') + ' saved');
 }
 function reveal(id, focus = true) {
  const target = $(id === 'map' ? 'map-section' : id);
  if (!target) return;
  for (let parent = target; parent; parent = parent.parentElement) {
   if (parent.tagName === 'DETAILS') parent.open = true;
  }
  const details = target.querySelector(':scope > details');
  if (details) details.open = true;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({behavior: id === 'map' || reduced ? 'auto' : 'smooth', block: 'start'});
  if (id === 'map') requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  if (focus) {
   const heading = details?.querySelector('summary') || target;
   if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
   heading.focus({preventScroll: true});
  }
  const activeId = navParents[id] || id;
  nav?.querySelectorAll('a').forEach(link => {
   if (link.getAttribute('href') === '#' + activeId) link.setAttribute('aria-current', 'location');
   else link.removeAttribute('aria-current');
  });
 }
 document.addEventListener('click', event => {
  const link = event.target.closest?.('a[href^="#"]');
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const id = link.getAttribute('href').slice(1);
  if (!$(id)) return;
  event.preventDefault();
  if (link.id === 'home-favourites-link') {
   const filter = $('camera-favourites-only');
   if (filter) { filter.checked = true; filter.dispatchEvent(new Event('change')); }
   // Saved cameras should not be hidden by an earlier search or area filter.
   if ($('camera-search')) { $('camera-search').value = ''; $('camera-search').dispatchEvent(new Event('input')); }
   if ($('camera-area')) { $('camera-area').value = 'all'; $('camera-area').dispatchEvent(new Event('change')); }
  }
  history.replaceState(null, '', '#' + id);
  reveal(id);
 });
 window.addEventListener('hashchange', () => reveal(location.hash.slice(1) || 'home-dashboard', false));
 window.addEventListener('storage', update);
 if (!$('map').classList.contains('leaflet-container')) {
  text('map-tile-status', 'Map unavailable. Check your connection and tap Retry map.');
  text('gps', 'Unavailable');
  text('status', 'GPS controls are unavailable until the map loads.');
  for (const id of ['locate', 'watch', 'stop', 'clear', 'retry-traffic', 'refresh-cameras']) $(id).disabled = true;
  for (const id of ['camera-health', 'incident-health', 'speed-health']) $(id).dataset.state = 'unavailable';
  for (const id of ['camera-status', 'incident-status', 'bands-status', 'camera-health', 'incident-health', 'speed-health']) {
   text(id, 'Unavailable until the map loads.');
  }
  $('retry-map').addEventListener('click', () => location.reload());
 }
 const observer = new MutationObserver(update);
 for (const id of ['gps', 'incident-health', 'speed-health', 'camera-grid', 'destination-list']) {
  if ($(id)) observer.observe($(id), {
   childList: true, characterData: true, subtree: true,
   attributes: true, attributeFilter: ['data-state', 'data-updated-at'],
  });
 }
 update();
 if (location.hash) requestAnimationFrame(() => reveal(location.hash.slice(1), false));
})();
