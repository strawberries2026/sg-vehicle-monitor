if (typeof L !== 'undefined') {
const map=L.map('map').setView([1.3521,103.8198],11);const baseTiles=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'});const tileStatus=document.getElementById('map-tile-status');
const retryTiles=document.getElementById('retry-map');
let tileErrors=0;let lastRetry=0;baseTiles.on('loading',()=>{tileErrors=0;tileStatus.textContent='Map tiles: loading'});baseTiles.on('tileerror',()=>{tileErrors++;tileStatus.textContent='Map tiles incomplete. Tap Retry map.'});baseTiles.on('load',()=>{tileStatus.textContent=tileErrors?'Map tiles incomplete. Retry if needed.':'Map tiles loaded'});retryTiles.onclick=()=>{if(Date.now()-lastRetry<10000){tileStatus.textContent='Please wait a few seconds before retrying.';return}lastRetry=Date.now();map.invalidateSize();baseTiles.redraw()};document.addEventListener('visibilitychange',()=>{if(!document.hidden)map.invalidateSize()});baseTiles.addTo(map);let marker,circle,watchId=null,followMap=true,points=[],meters=0,lastGpsAt=null,journeyStarted=null,journeyStopped=null,movingMs=0,previousAcceptedAt=null,segments=[],routeGap=true,signalLost=false,watchStartedAt=null;const line=L.polyline([],{color:'#10bfa8',weight:4}).addTo(map),el=id=>document.getElementById(id);let diagnostics={accepted:0,rejected:0,errors:0,recoveries:0,gaps:0,gapAt:null,gapMs:0,accuracy:null,rejectedAccuracy:null};function beginGap(){if(diagnostics.gapAt===null){diagnostics.gapAt=Date.now();diagnostics.gaps++}}function closeGap(recovered=false){if(diagnostics.gapAt!==null){diagnostics.gapMs+=Math.max(0,Date.now()-diagnostics.gapAt);diagnostics.gapAt=null;if(recovered)diagnostics.recoveries++}}const intelligence=document.createElement('section');intelligence.id='gps-intelligence';intelligence.style.cssText='padding:12px;margin:12px 0;border:1px solid #64748b;border-radius:12px';const heading=document.createElement('h3');heading.textContent='GPS Location Intelligence';const summary=document.createElement('p');summary.style.cssText='white-space:pre-line;font-size:0.88rem;line-height:1.45;margin:8px 0';heading.style.cssText='font-size:1rem;margin:0 0 6px';intelligence.append(heading,summary);el('journey-summary').before(intelligence);function renderIntelligence(){const d=diagnostics,age=lastGpsAt===null?null:Math.max(0,Math.floor((Date.now()-lastGpsAt)/1000));const quality=watchId===null?'Tracking off / one-time mode':signalLost?'Weak or unavailable':age===null?'Waiting for location':age>120?'Stale':d.accuracy<=25?'Good':d.accuracy<=50?'Moderate':'Approximate';summary.textContent='Location quality: '+quality+'\nLast accepted accuracy: '+(d.accuracy===null?'—':'±'+Math.round(d.accuracy)+' m')+'\nLast accepted fix: '+(age===null?'None':age+' sec ago')+'\nLatest rejected accuracy: '+(d.rejectedAccuracy===null?'—':'±'+Math.round(d.rejectedAccuracy)+' m')+'\nAccepted: '+d.accepted+' · Rejected: '+d.rejected+' · Errors: '+d.errors+'\nInterruptions: '+d.gaps+' · Recoveries: '+d.recoveries+'\nObserved interruption time: '+Math.floor((d.gapMs+(d.gapAt===null?0:Math.max(0,Date.now()-d.gapAt)))/1000)+' sec\nSession only · No diagnostic upload';}function msg(s){el('status').textContent=s;renderIntelligence();showGpsFix()}setInterval(renderIntelligence,1000);renderIntelligence();function hav(a,b){const r=Math.PI/180,dlat=(b[0]-a[0])*r,dlon=(b[1]-a[1])*r,x=Math.sin(dlat/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin(dlon/2)**2;return 12742000*Math.atan2(Math.sqrt(x),Math.sqrt(1-x))}
function showGpsFix(now = Date.now()) {
 const status = el('gps-freshness');
 if (lastGpsAt === null) {
  status.textContent = 'No location fix yet';
  status.dataset.state = 'empty';
  return;
 }

 const seconds = Math.max(0, Math.floor((now - lastGpsAt) / 1000));
 const minutes = Math.floor(seconds / 60);
 const age = seconds === 0 ? 'just now'
  : seconds < 60 ? seconds + (seconds === 1 ? ' second ago' : ' seconds ago')
  : minutes + (minutes === 1 ? ' minute ago' : ' minutes ago');
 const lastKnown = signalLost || now - lastGpsAt > 120000 || (watchStartedAt !== null && lastGpsAt < watchStartedAt);
 status.dataset.state = lastKnown ? 'last-known' : 'recent';
 const label = lastKnown ? 'Last known position' : 'Location fix';
 status.textContent = label + ' · ' + age + ' · ±' + Math.round(diagnostics.accuracy) + ' m · This device only';
}

function gpsFreshness() {
 const now = Date.now();
 const latestWatchTime = Math.max(watchStartedAt ?? 0, lastGpsAt ?? 0);
 if (watchId !== null && !signalLost && now - latestWatchTime > 120000) {
  signalLost = true;
  routeGap = true;
  beginGap();
  el('gps').textContent = 'Signal stale';
  msg(lastGpsAt === null
   ? 'Still waiting for a reliable location. Keep this app open while GPS is active.'
   : 'No recent location update. The map shows your last known position.');
 }
 showGpsFix(now);
}
setInterval(gpsFreshness, 15000);
function journeySummary(){const duration=journeyStarted?Math.max(0,(journeyStopped||Date.now())-journeyStarted):0;el("journey-time").textContent=duration<60000?Math.floor(duration/1000)+" sec":Math.floor(duration/60000)+" min";el("journey-speed").textContent=movingMs>0?(meters/movingMs*3600).toFixed(1)+" km/h":"—";el("journey-samples").textContent=String(points.length);el("journey-state").textContent=!journeyStarted?"Not started":watchId!==null?"GPS active":journeyStopped?"Stopped":"Location captured";}setInterval(journeySummary,15000);function update(p){const {latitude:lat,longitude:lng,accuracy}=p.coords;const at=p.timestamp;if(!Number.isFinite(lat)||!Number.isFinite(lng)||!Number.isFinite(accuracy)||accuracy<0||!Number.isFinite(at)||Date.now()-at>120000){routeGap=true;signalLost=true;if(watchId!==null)beginGap();diagnostics.rejected++;msg('Stale or invalid location ignored.' + (lastGpsAt === null ? '' : ' Last known position retained.'));return}if(lastGpsAt&&at<=lastGpsAt)return;const ll=[lat,lng];const previous=points[points.length-1];const delta=previous?hav(previous,ll):0;const elapsed=previousAcceptedAt?at-previousAcceptedAt:0;if(accuracy>100||(previous&&!routeGap&&elapsed>0&&elapsed<120000&&delta>Math.max(200,elapsed/1000*100))){routeGap=true;signalLost=true;if(watchId!==null)beginGap();diagnostics.rejected++;diagnostics.rejectedAccuracy=accuracy;el('gps').textContent='Low accuracy';msg('Approximate or implausible location ignored (±'+Math.round(accuracy)+' m).' + (lastGpsAt === null ? '' : ' Last known position retained.'));return}const recovered=signalLost;closeGap(watchId!==null);diagnostics.accepted++;diagnostics.accuracy=accuracy;if(lastGpsAt&&at-lastGpsAt>120000)routeGap=true;lastGpsAt=at;if(!journeyStarted)journeyStarted=at;journeyStopped=null;signalLost=false;if (!marker) {
 marker = L.marker(ll, {icon: makeDeviceLocationIcon(), title: 'Your device position'})
  .addTo(map).bindPopup('Your device position');
} else {
 marker.setLatLng(ll);
}
if(!circle)circle=L.circle(ll,{radius:accuracy,color:'#10bfa8',fillOpacity:.08}).addTo(map);else circle.setLatLng(ll).setRadius(accuracy);if(routeGap||!segments.length){segments.push([]);routeGap=false}else if(delta>8&&delta<1000){meters+=delta;if(elapsed>0)movingMs+=Math.min(60000,elapsed)}previousAcceptedAt=at;points.push(ll);segments[segments.length-1].push(ll);if(points.length>1000){points.shift();segments[0].shift();if(!segments[0].length)segments.shift()}line.setLatLngs(segments);journeySummary();if(followMap)map.setView(ll,Math.max(map.getZoom(),15));window.dispatchEvent(new CustomEvent('sg-gps-update',{detail:{lat,lng,accuracy,at:lastGpsAt}}));el('gps').textContent=watchId!==null?'GPS active':'Location captured';el('pos').textContent=lat.toFixed(4)+', '+lng.toFixed(4);el('accuracy').textContent='±'+Math.round(accuracy)+' m';el('distance').textContent=(meters/1000).toFixed(2)+' km';msg((recovered?'Location recovered · ':'Updated ')+new Date(at).toLocaleTimeString()+' · '+diagnostics.accepted+(diagnostics.accepted===1?' GPS reading':' GPS readings'))}function fail(error) {
 diagnostics.errors++;
 signalLost = true;
 routeGap = true;
 if (watchId !== null) beginGap();
 const reason = error.code === 1
  ? 'Location permission denied. Open the installed app or Chrome and allow location access, then try again.'
  : error.code === 3 ? 'Location check timed out. Try again where reception is stronger.'
  : 'Location is currently unavailable. Reception can be weaker indoors.';
 const position = lastGpsAt === null ? ' No location fix yet.' : ' Last known position retained.';
 msg(reason + position + (watchId !== null && error.code !== 1 ? ' Tracking may resume when signal returns.' : ''));
 el('gps').textContent = watchId !== null ? 'GPS signal unavailable' : 'Unavailable';
}
function supported(){if(!navigator.geolocation){msg('GPS not supported');return false}if(!isSecureContext){msg('GPS requires HTTPS');return false}return true}const followButton=document.createElement('button');followButton.type='button';followButton.className='secondary';followButton.setAttribute('aria-pressed','true');followButton.textContent='Follow map: ON';followButton.addEventListener('click',()=>{followMap=!followMap;followButton.textContent='Follow map: '+(followMap?'ON':'OFF');followButton.setAttribute('aria-pressed',String(followMap));if(followMap&&marker)map.setView(marker.getLatLng(),Math.max(map.getZoom(),15));});el('watch').insertAdjacentElement('afterend',followButton);const initialsStorageKey = 'sg-vehicle-device-initials-v1';
const initialsInput = el('device-initials');
const initialsLabel = el('device-initials-label');
const initialsStatus = el('device-initials-status');
let deviceInitials = 'ME';
try {
 const saved = localStorage.getItem(initialsStorageKey);
 if (/^[A-Z]{1,2}$/.test(saved ?? '')) deviceInitials = saved;
} catch {
 // The marker remains usable when browser storage is unavailable.
}
initialsInput.value = deviceInitials;
initialsLabel.textContent = deviceInitials;

function makeDeviceLocationIcon() {
 const label = document.createElement('span');
 label.textContent = deviceInitials;
 label.setAttribute('aria-hidden', 'true');
 return L.divIcon({
  className: 'device-location-marker',
  html: label,
  iconSize: [36, 36],
  iconAnchor: [18, 18],
  popupAnchor: [0, -18],
 });
}

el('device-initials-form').addEventListener('submit', event => {
 event.preventDefault();
 const initials = initialsInput.value.trim().toUpperCase() || 'ME';
 if (!/^[A-Z]{1,2}$/.test(initials)) {
  initialsStatus.textContent = 'Enter one or two letters.';
  return;
 }
 deviceInitials = initials;
 initialsInput.value = initials;
 initialsLabel.textContent = initials;
 if (marker) marker.setIcon(makeDeviceLocationIcon());
 try {
  localStorage.setItem(initialsStorageKey, initials);
  initialsStatus.textContent = 'Saved in this app on this device.';
 } catch {
  initialsStatus.textContent = 'Updated for this session.';
 }
});

const locateButton = el('locate');
locateButton.title = 'One-time location fix; use Start GPS for continuous tracking';
function setLocateState(state, label) {
 locateButton.dataset.state = state;
 locateButton.textContent = label;
 if (state === 'pending') locateButton.setAttribute('aria-disabled', 'true');
 else locateButton.removeAttribute('aria-disabled');
}
locateButton.onclick = () => {
 if (locateButton.dataset.state === 'pending' || !supported()) return;
 setLocateState('pending', 'Locating…');
 msg('Checking your current location…');
 navigator.geolocation.getCurrentPosition(position => {
  update(position);
  if (lastGpsAt === position.timestamp) {
   setLocateState('success', 'Locate again');
  } else {
   setLocateState('error', 'Retry location');
  }
 }, error => {
  fail(error);
  setLocateState('error', 'Retry location');
 }, {enableHighAccuracy: true, timeout: 15000, maximumAge: 0});
};
el('watch').onclick=()=>{if(!supported()||watchId!==null)return;routeGap=true;watchStartedAt=Date.now();watchId=navigator.geolocation.watchPosition(update,fail,{enableHighAccuracy:true,maximumAge:5000,timeout:20000});el('gps').textContent='Waiting for signal';msg('GPS requested. Keep this app open.')};el('stop').onclick=()=>{if(watchId!==null)navigator.geolocation.clearWatch(watchId);watchId=null;watchStartedAt=null;closeGap();routeGap=true;el('gps').textContent='Stopped';journeyStopped=Date.now();journeySummary();msg('GPS tracking stopped')};el('clear').onclick=()=>{diagnostics={accepted:0,rejected:0,errors:0,recoveries:0,gaps:0,gapAt:null,gapMs:0,accuracy:null,rejectedAccuracy:null};if(watchId!==null)watchStartedAt=Date.now();points=[];segments=[];routeGap=true;signalLost=false;meters=0;lastGpsAt=null;journeyStarted=null;journeyStopped=null;movingMs=0;previousAcceptedAt=null;journeySummary();gpsFreshness();line.setLatLngs([]);if(marker){map.removeLayer(marker);marker=null}if(circle){map.removeLayer(circle);circle=null}el('pos').textContent='—';el('accuracy').textContent='—';el('distance').textContent='0.00 km';msg('Session journey cleared')};
window.addEventListener('load',()=>setTimeout(()=>map.invalidateSize(),300));const camLayer=L.layerGroup().addTo(map);let loading=false,allCameras=[],lastStamp='',selectedCameraId=null,lastCameraPollAt=null;function cameraAge(stamp){const t=Date.parse(stamp);if(!Number.isFinite(t))return 'Timestamp unavailable';const m=Math.max(0,Math.floor((Date.now()-t)/60000));return (m>5?'⚠️ Older snapshot':'📷 Snapshot')+' · '+m+' min old'}function updateSelectedCamera(){if(!selectedCameraId)return;const cam=allCameras.find(c=>String(c.camera_id)===selectedCameraId);if(!cam)return;const stamp=cam.timestamp||lastStamp;el('camera-dialog-title').textContent=cameraName(cam)+' · #'+cam.camera_id;el('camera-dialog-image').src=cam.image;el('camera-dialog-time').textContent='Captured: '+(Number.isFinite(Date.parse(stamp))?new Date(stamp).toLocaleString('en-SG',{timeZone:'Asia/Singapore'}):'unknown');el('camera-dialog-freshness').textContent=cameraAge(stamp)+' · Refreshed still image, not live video';}
const cameraNames={'2701':'Woodlands Causeway','2702':'Woodlands Checkpoint / BKE','2704':'Woodlands Avenue 3','4703':'Tuas Second Link','4712':'Tuas Checkpoint approach','4713':'AYE / Tuas approach','4798':'Telok Blangah Road','4799':'Sentosa Gateway'};function cameraName(c){return cameraNames[String(c.camera_id)]||'Camera '+c.camera_id}function areaFor(c){const p=c.location||{},lat=+p.latitude,lng=+p.longitude;if(!Number.isFinite(lat)||!Number.isFinite(lng))return 'unknown';if(lat>=1.42)return 'north';if(lat<1.30)return 'south';if(lng>=103.92)return 'east';if(lng<=103.76)return 'west';return 'central'}
const favouriteKey='sg-vehicle-favourite-cameras-v1';let favourites=new Set();try{const saved=JSON.parse(localStorage.getItem(favouriteKey)||'[]');if(Array.isArray(saved))favourites=new Set(saved.filter(x=>typeof x==='string').slice(0,100))}catch{}function saveFavourite(id){const next=new Set(favourites);if(next.has(id))next.delete(id);else if(next.size<100)next.add(id);else{el('camera-favourites-status').textContent='You can save up to 100 favourite cameras.';return}favourites=next;try{localStorage.setItem(favouriteKey,JSON.stringify([...favourites]));el('camera-favourites-status').textContent=favourites.size+' favourite camera(s) saved in this browser.'}catch{el('camera-favourites-status').textContent='Storage unavailable. Favourites will last for this page session only.'}renderCameras()}el('camera-favourites-only').addEventListener('change',renderCameras);
function renderCameras(){const activeLabel=document.activeElement?.getAttribute('aria-label')||'';const focusedFavourite=/^(Save favourite |Remove favourite )/.test(activeLabel)?activeLabel:null;const q=el('camera-search').value.trim().toLowerCase(),area=el('camera-area').value,grid=el('camera-grid');grid.replaceChildren();camLayer.clearLayers();let mapped=0;const filtered=allCameras.filter(c=>(!el('camera-favourites-only').checked||favourites.has(String(c.camera_id)))&&(area==='all'||areaFor(c)===area)&&(!q||String(c.camera_id).toLowerCase().includes(q)||cameraName(c).toLowerCase().includes(q)||areaFor(c).includes(q)));for(const cam of filtered){if(!cam.image||!cam.image.startsWith('https://'))continue;const card=document.createElement('article');card.className='camera';const img=document.createElement('img');img.src=cam.image;img.loading='lazy';img.alt='Traffic camera '+cam.camera_id;const title=document.createElement('p');title.textContent=cameraName(cam)+' · #'+cam.camera_id+' · '+areaFor(cam);const time=document.createElement('small');const stamp=cam.timestamp||lastStamp;time.textContent=stamp?'Image timestamp: '+new Date(stamp).toLocaleString('en-SG',{timeZone:'Asia/Singapore'}):'Image timestamp unavailable';const freshness=document.createElement('p');freshness.className='muted';freshness.textContent=cameraAge(stamp);const actions=document.createElement('div');actions.className='camera-actions';const enlarge=document.createElement('button');enlarge.type='button';enlarge.textContent='🔎 Enlarge';enlarge.setAttribute('aria-label','Enlarge '+cameraName(cam));enlarge.addEventListener('click',()=>{const dialog=el('camera-dialog');selectedCameraId=String(cam.camera_id);updateSelectedCamera();if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');});actions.append(enlarge);const favourite=document.createElement('button');favourite.type='button';favourite.className='secondary';const saved=favourites.has(String(cam.camera_id));favourite.textContent=saved?'★ Saved':'☆ Favourite';favourite.setAttribute('aria-pressed',String(saved));favourite.setAttribute('aria-label',(saved?'Remove favourite ':'Save favourite ')+cameraName(cam));favourite.addEventListener('click',()=>saveFavourite(String(cam.camera_id)));actions.append(favourite);const p=cam.location;if(p&&Number.isFinite(+p.latitude)&&Number.isFinite(+p.longitude)){const locate=document.createElement('button');locate.type='button';locate.className='secondary';locate.textContent='🗺️ Show on map';locate.addEventListener('click',()=>{map.setView([+p.latitude,+p.longitude],15);el('map').scrollIntoView({behavior:'smooth'});});actions.append(locate);}card.append(img,title,time,freshness,actions);grid.append(card);if(focusedFavourite&&focusedFavourite.endsWith(cameraName(cam)))favourite.focus({preventScroll:true});if(p&&Number.isFinite(+p.latitude)&&Number.isFinite(+p.longitude)){const popup=document.createElement('div');popup.append(document.createTextNode(cameraName(cam)+' (#'+cam.camera_id+')'),document.createElement('br'));const preview=document.createElement('img');preview.src=cam.image;preview.alt='Traffic camera '+cam.camera_id;preview.style.width='200px';popup.append(preview);L.marker([+p.latitude,+p.longitude]).addTo(camLayer).bindPopup(popup);mapped++}}if(!filtered.length){const empty=document.createElement('p');empty.textContent=el('camera-favourites-only').checked?'No favourite cameras match. Uncheck Favourites only to save cameras, or clear the search and area filters.':'No cameras match. Clear the search or change the area filter.';grid.append(empty)}el('camera-status').textContent=filtered.length+' of '+allCameras.length+' cameras shown · '+mapped+' map markers · '+(lastStamp?'Feed timestamp: '+new Date(lastStamp).toLocaleString('en-SG',{timeZone:'Asia/Singapore'}):'Timestamp unavailable')}
el('camera-dialog-close').addEventListener('click',()=>{const d=el('camera-dialog');selectedCameraId=null;if(typeof d.close==='function')d.close();else d.removeAttribute('open');});el('camera-search').addEventListener('input',renderCameras);el('camera-area').addEventListener('change',renderCameras);
async function loadCameras(){if(loading)return;loading=true;el('camera-status').textContent='Connecting to official camera feed…';const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);try{const res=await fetch('https://api.data.gov.sg/v1/transport/traffic-images',{cache:'no-store',signal:controller.signal});if(!res.ok)throw Error('HTTP '+res.status);const json=await res.json();const items=Array.isArray(json.items)?json.items:[];const cameras=items.flatMap(i=>i.cameras||[]).filter(c=>typeof c.image==='string'&&c.image.startsWith('https://'));if(!cameras.length)throw Error('No cameras returned');allCameras=cameras;lastStamp=items[0]?.timestamp||'';lastCameraPollAt=Date.now();feedStatus('camera-health',lastStamp);renderCameras();updateSelectedCamera();el('camera-monitor-status').textContent='Last API check: '+new Date(lastCameraPollAt).toLocaleTimeString('en-SG',{timeZone:'Asia/Singapore'})+' · Auto-check every 30 sec while visible · Still images only'}catch(e){feedStatus('camera-health',null,e.message);el('camera-status').textContent='⚠️ Camera feed unavailable: '+(e.name==='AbortError'?'Request timed out after 12 seconds':e.message)+(allCameras.length?' · Showing previously loaded images.':' · Tap Refresh cameras to retry. Check internet access.')}finally{clearTimeout(timeout);loading=false}}
el('refresh-cameras').addEventListener('click',loadCameras);loadCameras();setInterval(()=>{if(!document.hidden)loadCameras()},30000);

const incidentLayer=L.layerGroup().addTo(map);let showCameras=true,showIncidents=true;const mapControls=L.control({position:'topright'});mapControls.onAdd=function(){const box=L.DomUtil.create('div','leaflet-bar');box.style.cssText='background:#fff;padding:7px;color:#15243c;border-radius:7px;font:13px system-ui';box.innerHTML='<label style="display:block"><input type="checkbox" id="toggle-cameras" checked> Cameras</label><label style="display:block"><input type="checkbox" id="toggle-incidents" checked> Incidents</label>';L.DomEvent.disableClickPropagation(box);return box};mapControls.addTo(map);document.getElementById('toggle-cameras').onchange=e=>{showCameras=e.target.checked;if(showCameras)map.addLayer(camLayer);else map.removeLayer(camLayer)};document.getElementById('toggle-incidents').onchange=e=>{showIncidents=e.target.checked;if(showIncidents)map.addLayer(incidentLayer);else map.removeLayer(incidentLayer)};
async function trafficSnapshot(file){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);try{const res=await fetch('./data/'+file+'.json?t='+Date.now(),{cache:'no-store',signal:controller.signal});if(!res.ok)throw Error('Snapshot not yet published (HTTP '+res.status+')');return await res.json()}finally{clearTimeout(timer)}}
function feedStatus(id, stamp, error) {
 const node = el(id);
 if (!node) return;
 const name = id === 'camera-health' ? 'Traffic cameras' : id === 'incident-health' ? 'Traffic incidents' : 'Road speed bands';
 const time = Date.parse(stamp);
 if (error || !Number.isFinite(time)) {
  node.dataset.state = 'unavailable';
  delete node.dataset.updatedAt;
  node.textContent = error ? name + ': unavailable · ' + error : name + ': timestamp unavailable';
  return;
 }
 const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
 const stale = minutes > 45;
 node.dataset.state = stale ? 'stale' : 'current';
 node.dataset.updatedAt = String(time);
 const formatted = new Date(time).toLocaleString('en-SG', {timeZone: 'Asia/Singapore', hour12: true});
 node.textContent = name + ': ' + (stale ? '⚠️ Stale' : '✅ Current') + ' · ' + minutes + ' min old · Last successful snapshot: ' + formatted;
}
function ageLabel(iso){const t=Date.parse(iso);if(!Number.isFinite(t))return 'timestamp unavailable';const min=Math.max(0,Math.round((Date.now()-t)/60000));return min+' minutes old'+(min>45?' · STALE — historical snapshot, not current road conditions':'')}
let cachedIncidents=[];function renderIncidentList(){const filter=el('incident-filter')?.value||'all',list=el('incident-list');list.replaceChildren();const filtered=cachedIncidents.filter(item=>{const type=String(item.Type||'').toLowerCase(),message=String(item.Message||'').toLowerCase(),combined=type+' '+message;if(filter==='all')return true;if(filter==='accident')return /accident|collision/.test(combined);if(filter==='breakdown')return /breakdown/.test(combined);if(filter==='heavy')return /heavy traffic|congestion/.test(combined);if(filter==='roadwork')return /roadwork|road work/.test(combined);return !/accident|collision|breakdown|heavy traffic|congestion|roadwork|road work/.test(combined)});for(const item of filtered.slice(0,30)){const p=document.createElement('p'),kind=String(item.Type||'Incident');p.className='incident-item';p.style.borderLeft='4px solid '+(/accident|breakdown|roadblock/i.test(kind)?'#f87171':/roadwork/i.test(kind)?'#fbbf24':'#65d6c1');p.textContent=kind+': '+(item.Message||'No details supplied');list.append(p)}if(!filtered.length){const p=document.createElement('p');p.textContent='No incidents match this filter in the latest snapshot.';list.append(p)}}el('incident-filter')?.addEventListener('change',renderIncidentList);async function loadTraffic(){
try{const data=await trafficSnapshot('incidents');const items=Array.isArray(data.items)?data.items:[];el('incident-status').textContent=items.length+' incidents in latest LTA snapshot · '+ageLabel(data.updated_at);incidentLayer.clearLayers();feedStatus('incident-health',data.updated_at);cachedIncidents=items;window.dispatchEvent(new CustomEvent('sg-incidents-update',{detail:{items,updated_at:data.updated_at}}));renderIncidentList();for(const item of items.slice(0,100)){const lat=Number(item.Latitude),lng=Number(item.Longitude);if(lat>1.1&&lat<1.5&&lng>103.5&&lng<104.2){L.circleMarker([lat,lng],{radius:7,color:'#f59e0b'}).addTo(incidentLayer).bindPopup(String(item.Type||'Incident')+': '+String(item.Message||''))}}}catch(e){feedStatus('incident-health',null,e.message);el('incident-status').textContent='Traffic incidents unavailable: '+e.message}
try{const data=await trafficSnapshot('speed-bands');const items=Array.isArray(data.items)?data.items:[];feedStatus('speed-health',data.updated_at);const counts={};for(const x of items){const n=Number(x.SpeedBand);if(n>=1&&n<=8)counts[n]=(counts[n]||0)+1}const low=(counts[1]||0)+(counts[2]||0),moderate=(counts[3]||0)+(counts[4]||0),fast=items.length-low-moderate;el('bands-status').textContent=items.length+' road speed-band records · '+ageLabel(data.updated_at)+' · Slow (bands 1–2): '+low+' · Moderate (3–4): '+moderate+' · Faster (5–8): '+fast+' · Sample only; not a congestion forecast.';}catch(e){feedStatus('speed-health',null,e.message);el('bands-status').textContent='Speed bands unavailable: '+e.message}}
if (location.hostname === 'sg-vehicle-gps-pr11-preview.pages.dev') {
 const note = document.createElement('p');
 note.className = 'muted';
 note.textContent = 'Preview traffic snapshots were packaged when this build was uploaded.';
 el('incident-status').after(note);
}
const refreshTrafficButton = el('retry-traffic');
const trafficRefreshStatus = el('traffic-refresh-status');
async function refreshTraffic(manual = false) {
 if (refreshTrafficButton.disabled) return;
 refreshTrafficButton.disabled = true;
 if (manual) trafficRefreshStatus.textContent = 'Checking snapshots…';
 try {
  await loadTraffic();
  const state = ['incident-health', 'speed-health'].map(id => el(id).dataset.state);
  if (manual) {
   trafficRefreshStatus.textContent = state.includes('unavailable')
    ? 'A feed is unavailable. You can retry.'
    : state.includes('stale') ? 'The latest published snapshot is delayed.' : 'Traffic snapshots checked.';
  }
 } finally {
  refreshTrafficButton.disabled = false;
 }
}
refreshTrafficButton.addEventListener('click', () => refreshTraffic(true));
refreshTraffic();
setInterval(() => {
 if (!document.hidden) refreshTraffic();
}, 300000);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
