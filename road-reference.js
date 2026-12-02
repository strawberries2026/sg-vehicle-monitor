(() => {
  'use strict';
  const panel = document.getElementById('road-reference');
  if (!panel) return;
  const core = window.SGRoadReference;
  const $ = id => document.getElementById(id);
  const kinds = {fixed: 'Fixed speed camera', mobile: 'Published mobile camera site',
    average: 'Average-speed camera point', laser: 'Published laser-camera site', erp: 'ERP gantry'};
  const approachTracker = core.createApproachTracker();
  let audio = null;
  let soundEnabled = false;
  let bannerTimer = null;
  const tones = new Set();
  function hideApproach() {
    clearTimeout(bannerTimer);
    $('road-approach-alert').hidden = true;
  }
  function stopTones() {
    for (const tone of tones) { try { tone.stop(); } catch {} }
    tones.clear();
  }
  function muteSound(message = 'Sound is off. Visual alerts remain available.') {
    soundEnabled = false;
    stopTones();
    $('road-sound').textContent = 'Enable sound & test beep';
    $('road-sound').setAttribute('aria-pressed', 'false');
    $('road-sound-test').disabled = true;
    text('road-sound-status', message);
  }
  function beep() {
    if (!soundEnabled || document.hidden || audio?.state !== 'running') return false;
    try {
      const start = audio.currentTime;
      for (const [offset, frequency] of [[0, 880], [0.2, 1040]]) {
        const oscillator = audio.createOscillator();
        const volume = audio.createGain();
        oscillator.frequency.value = frequency;
        volume.gain.setValueAtTime(0, start + offset);
        volume.gain.linearRampToValueAtTime(0.08, start + offset + 0.02);
        volume.gain.linearRampToValueAtTime(0, start + offset + 0.15);
        oscillator.connect(volume);
        volume.connect(audio.destination);
        tones.add(oscillator);
        oscillator.onended = () => { tones.delete(oscillator); oscillator.disconnect(); volume.disconnect(); };
        oscillator.start(start + offset);
        oscillator.stop(start + offset + 0.16);
      }
      return true;
    } catch { muteSound('Sound unavailable. Visual alerts remain available.'); return false; }
  }
  function showApproach(results) {
    text('road-approach-text', results.slice(0, 3).map(({item, distance}) =>
      (item.kind === 'erp' ? 'ERP gantry nearby' : kinds[item.kind] + ' nearby') +
      ' · approximately ' + Math.round(distance / 10) * 10 + ' m · ' + item.name).join(' / ') +
      (results.length > 3 ? ' · ' + (results.length - 3) + ' more published points nearby.' : ''));
    $('road-approach-alert').hidden = false;
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(hideApproach, 15000);
    if (soundEnabled && !beep()) text('road-sound-status', 'Sound paused or unavailable. Tap Test beep to resume. Visual alerts remain available.');
  }
  let data = null;
  let position = null;
  let visibleLimit = 20;
  let loading = false;
  let layer = null;
  let leafletMap = null;
  let markers = new Map();
  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  function link(text, href) {
    const element = node('a', text);
    element.href = href;
    element.target = '_blank';
    element.rel = 'noopener noreferrer';
    return element;
  }
  function text(id, value) {
    if ($(id).textContent !== value) $(id).textContent = value;
  }
  function items() { return data ? [...data.cameras, ...data.gantries] : []; }
  function filteredItems() {
    const query = $('road-search').value.trim().toLowerCase();
    const kind = $('road-kind').value;
    const filtered = items().filter(item => (kind === 'all' || item.kind === kind ||
      (kind === 'speed' && item.kind !== 'erp')) &&
      [item.name, item.reference, item.road_code, kinds[item.kind]].join(' ').toLowerCase().includes(query));
    if ($('road-sort').value === 'nearby' && core.freshPosition(position)) {
      filtered.sort((a, b) => core.distanceMeters(position, a) - core.distanceMeters(position, b));
    }
    return filtered;
  }
  function popup(item) {
    const box = node('div', '', 'road-popup-body');
    box.append(node('p', kinds[item.kind], 'road-popup-kind'), node('strong', item.name),
      node('p', 'Source published ' + item.published + ' · checked ' + data.checked),
      link('Official source', data.sources[item.source].url));
    if (item.kind === 'erp') {
      box.append(node('p', item.ambiguous_reference ?
        'This reference appears at multiple published locations. Confirm the location in the LTA rate table.' :
        'Use the ERP rate lookup and confirm the gantry location before planning.'));
    }
    return box;
  }
  function renderMap() {
    if (!leafletMap || !layer) return;
    layer.clearLayers();
    markers = new Map();
    const speed = $('road-layer-speed').checked;
    const erp = $('road-layer-erp').checked;
    for (const item of filteredItems()) {
      if ((item.kind === 'erp' && !erp) || (item.kind !== 'erp' && !speed)) continue;
      const marker = L.circleMarker([item.lat, item.lng], {
        radius: item.kind === 'erp' ? 7 : 6, weight: 2,
        color: item.kind === 'erp' ? '#0e7490' : '#7e22ce',
        fillColor: item.kind === 'erp' ? '#67e8f9' : '#e9d5ff', fillOpacity: 0.9
      }).addTo(layer).bindPopup(popup(item), {
        className: 'road-popup', minWidth: 120,
        maxWidth: Math.max(120, Math.min(300, leafletMap.getSize().x - 96)),
        maxHeight: Math.max(100, Math.min(280, leafletMap.getSize().y - 100)),
        autoPanPadding: [24, 24], keepInView: true
      });
      marker.on('popupopen', () => {
        leafletMap.getContainer().classList.add('road-popup-open');
        marker.closeTooltip();
      });
      marker.on('popupclose', () => {
        leafletMap.getContainer().classList.remove('road-popup-open');
      });
      marker.bindTooltip(node('span', kinds[item.kind] + ' · ' + item.name));
      markers.set(item.id, marker);
    }
    text('road-map-status', markers.size + ' road-reference markers shown on the existing map.');
  }
  function showOnMap(item) {
    if (!leafletMap) { text('road-map-status', 'Map unavailable. The directory and rate lookup remain available.'); return; }
    $(item.kind === 'erp' ? 'road-layer-erp' : 'road-layer-speed').checked = true;
    renderMap();
    location.hash = 'map';
    document.getElementById('map').scrollIntoView({behavior: 'auto', block: 'start'});
    leafletMap.invalidateSize();
    leafletMap.setView([item.lat, item.lng], 16);
    markers.get(item.id)?.openPopup();
  }
  function renderDirectory() {
    if (!data) return;
    const filtered = filteredItems();
    const fragment = document.createDocumentFragment();
    for (const item of filtered.slice(0, visibleLimit)) {
      const article = node('article', '', 'road-point');
      article.append(node('span', kinds[item.kind], 'road-kind'), node('h3', item.name));
      let detail = 'Published ' + item.published + ' · checked ' + data.checked;
      if (core.freshPosition(position)) detail += ' · approximately ' +
        (core.distanceMeters(position, item) / 1000).toFixed(2) + ' km away';
      article.append(node('p', detail, 'muted'));
      if (item.kind === 'erp' && item.ambiguous_reference) article.append(node('p',
        'Multiple published locations share this reference. Confirm the location in the official rate table.', 'muted'));
      const actions = node('div', '', 'controls');
      const show = node('button', 'Show on map', 'secondary');
      show.type = 'button';
      show.disabled = !leafletMap;
      show.addEventListener('click', () => showOnMap(item));
      actions.append(show, link('Official source', data.sources[item.source].url));
      if (item.kind === 'erp') {
        const rates = node('button', 'View rate lookup', 'secondary');
        rates.type = 'button';
        rates.addEventListener('click', () => {
          $('erp-group').value = item.ambiguous_reference ? '' : item.group;
          $('erp-lookup').open = true;
          renderRate();
          $('erp-lookup').scrollIntoView({behavior: 'auto', block: 'start'});
          $('erp-group').focus({preventScroll: true});
        });
        actions.append(rates);
      }
      article.append(actions);
      fragment.append(article);
    }
    if (!filtered.length) fragment.append(node('p', 'No locations match. Clear the search or change the category.'));
    $('road-results').replaceChildren(fragment);
    $('road-more').hidden = filtered.length <= visibleLimit;
    text('road-result-status', Math.min(visibleLimit, filtered.length) + ' of ' + filtered.length + ' matching locations shown.');
    text('road-location-status', $('road-sort').value === 'nearby' && !core.freshPosition(position) ?
      'Nearby sorting needs a recent reliable position. Use Locate me or Start GPS in the existing GPS controls.' :
      'Distances are approximate straight-line distances. Direction of travel is not checked.');
  }
  function renderRate() {
    if (!data) return;
    const result = core.rateFor(data.rates, {
      groupId: $('erp-group').value, vehicle: $('erp-vehicle').value,
      date: $('erp-date').value, time: $('erp-time').value,
      holiday: $('erp-holiday').checked, eve: $('erp-eve').checked
    });
    const messages = {invalid: 'Select a valid location, vehicle type, date and time.',
      'out-of-date': 'This date is outside the published rate period. Open the latest LTA rate table.'};
    text('erp-rate-result', result.status === 'listed' ?
      'S$' + result.amount.toFixed(2) + ' in the published schedule for your selection.' : messages[result.status]);
    const current = core.singaporeDateTime().date;
    text('erp-source-status', 'Rates effective ' + data.rates.effective_from + ' to ' + data.rates.effective_until +
      ' · checked ' + data.checked + (current > data.rates.effective_until ? ' · EXPIRED: check the latest LTA table.' : ''));
  }
  function renderReminders() {
    if (!$('road-reminders').checked) { hideApproach(); stopTones(); text('road-reminder-status', 'Nearby reminders are off.'); return; }
    if (document.hidden) { hideApproach(); stopTones(); text('road-reminder-status', 'Nearby reminders paused while the app is hidden.'); return; }
    if (!data || !core.freshPosition(position)) {
      hideApproach(); stopTones();
      text('road-reminder-status', 'Waiting for a recent reliable phone position. Use Locate me or Start GPS.');
      return;
    }
    const radius = Number($('road-radius').value);
    const nearby = core.nearbyItems(items(), position, radius);
    text('road-reminder-status', nearby.length ?
      'Nearby within ' + radius + ' m · ' + nearby.slice(0, 3).map(result =>
        kinds[result.item.kind] + ' · ' + result.item.name).join(' / ') :
      'No published reference points within ' + radius + ' m of the latest phone position.');
  }
  function validData(value) {
    return value?.schema_version === 1 && Array.isArray(value.cameras) && Array.isArray(value.gantries) &&
      value.cameras.length + value.gantries.length <= 500 && value.rates?.groups?.length > 0 &&
      [...value.cameras, ...value.gantries].every(item => core.validPoint(item) &&
        item.lat > 1.1 && item.lat < 1.6 && item.lng > 103.5 && item.lng < 104.2 &&
        typeof item.id === 'string' && typeof item.name === 'string' && Object.hasOwn(kinds, item.kind) &&
        ['spf', 'lta'].includes(item.source));
  }
  async function load() {
    if (loading) return;
    loading = true;
    $('road-retry').disabled = true;
    text('road-data-status', 'Loading published road-reference data…');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch('./data/road-reference.json', {signal: controller.signal});
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const value = await response.json();
      if (!validData(value)) throw new Error('Invalid reference data');
      data = value;
      const placeholder = node('option', 'Choose a charging location');
      placeholder.value = '';
      $('erp-group').replaceChildren(placeholder, ...data.rates.groups.map(group => {
        const option = node('option', group.name + ' · ' + group.gantries.join(', '));
        option.value = group.id;
        return option;
      }));
      text('road-data-status', data.cameras.length + ' published speed-camera points · ' +
        data.gantries.length + ' mapped ERP features · source check ' + data.checked +
        '. Gantry coordinates are from September 2026; physical structures and charging arrangements may change.');
      renderDirectory();
      renderMap();
      renderRate();
      renderReminders();
    } catch (error) {
      text('road-data-status', 'Road-reference data unavailable. Tap Retry reference data. ' +
        (data ? 'Previously loaded entries remain available.' : 'Official source links remain available.'));
    } finally {
      clearTimeout(timer);
      loading = false;
      $('road-retry').disabled = false;
    }
  }
  function changedFilters() {
    visibleLimit = 20;
    renderDirectory();
    renderMap();
  }
  for (const id of ['road-kind', 'road-sort']) $(id).addEventListener('change', changedFilters);
  $('road-search').addEventListener('input', changedFilters);
  for (const id of ['road-layer-speed', 'road-layer-erp']) $(id).addEventListener('change', renderMap);
  for (const id of ['road-reminders', 'road-radius']) $(id).addEventListener('change', () => {
    hideApproach();
    renderReminders();
  });
  $('road-approach-dismiss').addEventListener('click', hideApproach);
  $('road-sound').addEventListener('click', async () => {
    if (soundEnabled) { muteSound(); return; }
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) { muteSound('Sound is unsupported in this browser. Visual alerts remain available.'); return; }
    $('road-sound').disabled = true;
    try {
      audio ||= new Audio();
      await audio.resume();
      if (document.hidden || audio.state !== 'running') throw Error('Sound paused');
      soundEnabled = true;
      $('road-sound').textContent = 'Mute sound';
      $('road-sound').setAttribute('aria-pressed', 'true');
      $('road-sound-test').disabled = false;
      text('road-sound-status', 'Sound enabled for this session. A test beep was requested; check your phone media volume.');
      beep();
    } catch { muteSound('Sound could not start. Tap Enable sound to retry. Visual alerts remain available.'); }
    finally { $('road-sound').disabled = false; }
  });
  $('road-sound-test').addEventListener('click', async () => {
    if (!soundEnabled) return;
    try {
      await audio.resume();
      if (!beep()) throw Error('Sound paused');
      text('road-sound-status', 'Test beep requested. Check your phone media volume.');
    } catch { muteSound('Sound could not resume. Tap Enable sound to retry. Visual alerts remain available.'); }
  });
  for (const id of ['erp-group', 'erp-vehicle', 'erp-date', 'erp-time', 'erp-holiday', 'erp-eve']) {
    $(id).addEventListener('change', renderRate);
  }
  $('road-clear').addEventListener('click', () => {
    $('road-search').value = '';
    $('road-kind').value = 'all';
    changedFilters();
  });
  $('road-more').addEventListener('click', () => { visibleLimit += 20; renderDirectory(); });
  $('road-retry').addEventListener('click', load);
  $('road-reminder-gps').addEventListener('click', () => {
    location.hash = 'status';
    $('locate').scrollIntoView({behavior: 'auto', block: 'center'});
    $('locate').focus({preventScroll: true});
  });
  window.addEventListener('sg-gps-update', event => {
    if (document.hidden || !core.freshPosition(event.detail)) return;
    position = {...event.detail};
    renderReminders();
    if ($('road-reminders').checked && !document.hidden && data) {
      const alerts = approachTracker.next(items(), position, Number($('road-radius').value));
      if (alerts.length) showApproach(alerts);
    }
    if ($('road-sort').value === 'nearby') renderDirectory();
  });
  window.addEventListener('sg-gps-state', () => {
    position = null;
    renderReminders();
    renderDirectory();
  });
  document.addEventListener('visibilitychange', () => {
    position = null;
    hideApproach();
    stopTones();
    renderReminders();
  });
  window.addEventListener('pagehide', () => { position = null; hideApproach(); stopTones(); });
  setInterval(() => {
    if (position && !core.freshPosition(position)) {
      position = null;
      renderReminders();
      renderDirectory();
    }
  }, 5000);
  const now = core.singaporeDateTime();
  $('erp-date').value = now.date;
  $('erp-time').value = now.time;
  if (window.L && window.sgVehicleMap) {
    leafletMap = window.sgVehicleMap;
    layer = L.layerGroup().addTo(leafletMap);
  } else text('road-map-status', 'Map unavailable. The directory and rate lookup remain available.');
  load();
})();
