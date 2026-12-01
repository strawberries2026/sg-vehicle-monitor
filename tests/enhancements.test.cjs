const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
class Element {
 constructor(){this.value='';this.textContent='';this.children=[];this.events={};this.attrs={};this.hidden=false;this.disabled=false;this.checked=false;this.classList={toggle(){}};this.style={};this.dataset={};}
 addEventListener(event, fn){(this.events[event] ||= []).push(fn);}
 async fire(event){await this['on'+event]?.({target:this});for(const fn of this.events[event] || []) await fn({target:this,preventDefault(){}});}
 append(...items){this.children.push(...items);}
 before(){}
 insertAdjacentElement(_, node){this.adjacent = node;}
 dispatchEvent(event){return this.fire(event.type);}
 replaceChildren(...items){this.children=items;}
 setAttribute(key,value){this.attrs[key]=value;}
 getAttribute(key){return this.attrs[key] || null;}
 removeAttribute(key){delete this.attrs[key];}
 focus(){}
}
function harness(storageFails=false){
 const elements=new Map(), stored=new Map(), events={};
 const get=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
 const document={getElementById:get,createElement:()=>new Element(),createTextNode:text=>text,hidden:false,addEventListener:(name,fn)=>{events[name]=fn;}};
 const winEvents={};
 const window={addEventListener:(name,fn)=>{(winEvents[name] ||= []).push(fn);},dispatchEvent:event=>{for(const fn of winEvents[event.type] || [])fn(event);},open:()=>{throw Error('Unexpected external navigation');}};
 const context={document,window,localStorage:{getItem:key=>stored.get(key)||null,setItem:(key,value)=>{if(storageFails)throw Error('blocked');stored.set(key,value);}},console,Date,URL,Event,CustomEvent:class extends Event{constructor(name,options){super(name);this.detail=options.detail;}},setInterval(){},setTimeout,clearTimeout,AbortController,navigator:{},location:{href:'https://example.test/'},isSecureContext:true};
 vm.createContext(context);
 return {get,stored,context,window,events,run:name=>vm.runInContext(read(name),context)};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('destinations save, select, update, remove and cap at six without opening Maps',async()=>{
 const h=harness();h.run('smart-traffic.js');
 h.get('route-destination').value='Changi Airport';h.get('destination-label').value='Airport';await h.get('destination-save').fire('click');
 assert.equal(JSON.parse(h.stored.get('sg-vehicle-destinations-v1'))[0].destination,'Changi Airport');
 h.get('route-destination').value='';await h.get('destination-list').children[0].children[1].fire('click');assert.equal(h.get('route-destination').value,'Changi Airport');
 h.get('destination-label').value='Airport';h.get('route-destination').value='Terminal 3';await h.get('destination-save').fire('click');assert.equal(h.get('destination-list').children.length,1);
 for(let i=0;i<6;i++){h.get('destination-label').value='Place '+i;await h.get('destination-save').fire('click');}
 assert.equal(h.get('destination-list').children.length,6);assert.match(h.get('destination-status').textContent,/Six shortcuts/);
 await h.get('destination-list').children[0].children[2].fire('click');assert.equal(JSON.parse(h.stored.get('sg-vehicle-destinations-v1')).length,5);
});
test('storage denial keeps destination controls usable and reports session-only saving',async()=>{
 const h=harness(true);h.run('smart-traffic.js');h.get('destination-label').value='Airport';h.get('route-destination').value='Changi';await h.get('destination-save').fire('click');
 assert.match(h.get('destination-status').textContent,/session only/);assert.equal(h.get('destination-list').children.length,1);
});
function authHarness(){
 const h=harness();const auth={currentUser:null,useDeviceLanguage(){}};let observer,mode='success',resolveRefresh,calls=0;
 Object.assign(h.context,{initializeApp:()=>({}),getAuth:()=>auth,GoogleAuthProvider:class{setCustomParameters(){}},onAuthStateChanged:(_,fn)=>{observer=fn;fn(null);},getRedirectResult:()=>Promise.resolve(null),signInWithPopup:async()=>{},signInWithRedirect:async()=>{},signOut:async()=>{auth.currentUser=null;observer(null);},getIdTokenResult:(user,force)=>{calls++;assert.equal(force,true);if(mode==='pending')return new Promise(resolve=>{resolveRefresh=resolve;});if(mode==='failure')return Promise.reject({code:'auth/network-request-failed'});return Promise.resolve({expirationTime:new Date(Date.now()+3600000).toISOString()});}});
 vm.runInContext(read('firebase-init.js').replace(/^import .*;$/gm,''),h.context);
 return {...h,auth,setMode:value=>{mode=value;},signIn:()=>{auth.currentUser={email:'test@example.test',displayName:'Test'};observer(auth.currentUser);},finish:()=>resolveRefresh({expirationTime:new Date().toISOString()}),calls:()=>calls};
}
test('session check forces a refresh, reports network errors and works after retry',async()=>{
 const h=authHarness();assert.equal(h.get('session-check').disabled,true);h.signIn();await flush();assert.match(h.get('session-health').textContent,/verified at/);assert.equal(h.calls(),1);
 h.setMode('failure');await h.get('session-check').fire('click');assert.match(h.get('session-health').textContent,/not verified.*network-request-failed/);assert.equal(h.get('session-check').disabled,false);
 h.setMode('success');await h.get('session-check').fire('click');assert.match(h.get('session-health').textContent,/verified at/);
});
test('an old refresh cannot overwrite signed-out session state',async()=>{
 const h=authHarness();h.setMode('pending');h.signIn();await h.get('google-logout').fire('click');h.finish();await flush();assert.equal(h.get('session-health').textContent,'Session refresh: sign in to check.');assert.equal(h.get('session-check').disabled,true);
});
test('favourite cameras survive reload and combine with search filters',async()=>{
 const h=harness();h.get('camera-area').value='all';h.get('incident-filter').value='all';
 const layer=()=>new Proxy({onAdd:null},{get:(o,k)=>k in o?o[k]:(()=>layer())});
 h.context.L={map:layer,tileLayer:layer,polyline:layer,layerGroup:layer,control:()=>({onAdd:null,addTo(){}}),marker:layer,circle:layer,circleMarker:layer,DomUtil:{create:()=>new Element()},DomEvent:{disableClickPropagation(){}}};
 h.context.fetch=async url=>({ok:true,json:async()=>String(url).includes('traffic-images')?{items:[{timestamp:new Date().toISOString(),cameras:[{camera_id:'2701',image:'https://example.test/cam.jpg',location:{latitude:1.45,longitude:103.8}},{camera_id:'4703',image:'https://example.test/cam2.jpg',location:{latitude:1.3,longitude:103.7}}]}]}:{updated_at:new Date().toISOString(),items:[]}});
 h.run('app.js');await flush();
 await h.get('camera-grid').children[0].children[4].children[1].fire('click');assert.equal(JSON.parse(h.stored.get('sg-vehicle-favourite-cameras-v1'))[0],'2701');
 h.get('camera-favourites-only').checked=true;await h.get('camera-favourites-only').fire('change');assert.equal(h.get('camera-grid').children.length,1);assert.match(h.get('camera-grid').children[0].children[1].textContent,/2701/);
 h.get('camera-search').value='does-not-exist';await h.get('camera-search').fire('input');assert.match(h.get('camera-grid').children[0].textContent,/No favourite cameras match/);
 const next=harness();for(const [key,value] of h.stored)next.stored.set(key,value);next.get('camera-area').value='all';next.context.L=h.context.L;next.context.fetch=h.context.fetch;next.run('app.js');await flush();assert.match(next.get('camera-grid').children[0].children[4].children[1].textContent,/Saved/);
});

function dashboardHarness(mapLoaded) {
 const h = harness();
 const {context, get, events} = h;
 const navLinks = ['home-dashboard', 'map', 'cameras', 'hospitals', 'family-find-dashboard', 'account-panel']
  .map(id => {
   const link = new Element();
   link.setAttribute('href', '#' + id);
   link.removeAttribute = name => delete link.attrs[name];
   return link;
  });
 const nav = {querySelectorAll: () => navLinks};
 context.document.querySelector = () => nav;
 context.requestAnimationFrame = fn => fn();
 context.history = {replaceState: (_, __, hash) => { context.location.hash = hash; }};
 context.location.reload = () => { context.reloaded = true; };
 let refresh;
 context.MutationObserver = class {
  constructor(callback) { refresh = callback; }
  observe() {}
 };
 get('map').classList.contains = () => mapLoaded;
 for (const id of ['map-section', 'lost-phone-assistance', 'cameras']) {
  const target = get(id);
  target.hasAttribute = name => target.getAttribute(name) !== null;
  target.scrollIntoView = () => { target.scrolled = true; };
  target.focus = () => { target.focused = true; };
  target.querySelector = () => null;
 }
 h.run('dashboard-ux.js');
 function navigate(id, linkId) {
  const link = new Element();
  link.id = linkId;
  link.setAttribute('href', '#' + id);
  events.click({target: {closest: () => link}, preventDefault() {}});
 }
 return {...h, navLinks, navigate, refresh};
}

test('Home shows current and stale snapshot ages and reports mixed feed failures', () => {
 const {get, refresh, stored} = dashboardHarness(true);
 assert.equal(get('home-traffic').textContent, 'Checking…');
 const incidents = get('incident-health').dataset;
 const speeds = get('speed-health').dataset;
 Object.assign(incidents, {state: 'current', updatedAt: String(Date.now() - 12.1 * 60_000)});
 Object.assign(speeds, {state: 'current', updatedAt: String(Date.now() - 4 * 60_000)});
 get('gps').textContent = 'Waiting for signal';
 stored.set('sg-vehicle-favourite-cameras-v1', '["2701"]');
 refresh();
 assert.equal(get('home-traffic').textContent, 'Current snapshots');
 assert.equal(get('home-traffic-age').textContent, 'Oldest snapshot: 12 min ago');
 assert.equal(get('home-gps').textContent, 'Waiting for signal');
 assert.equal(get('home-favourites').textContent, '1 saved');
 incidents.state = 'stale';
 incidents.updatedAt = String(Date.now() - 1291.1 * 60_000);
 refresh();
 assert.equal(get('home-traffic').textContent, 'Delayed');
 assert.equal(get('home-traffic-age').textContent, 'Incidents: 21 h 31 min ago');
 speeds.state = 'unavailable';
 delete speeds.updatedAt;
 refresh();
 assert.equal(get('home-traffic').textContent, 'Feed unavailable');
 assert.equal(get('home-traffic-age').textContent, 'Road speeds unavailable · Incidents delayed');
 incidents.state = 'unavailable';
 delete incidents.updatedAt;
 refresh();
 assert.equal(get('home-traffic-age').textContent, 'Incidents and road speeds unavailable');
});

test('Map and lost phone links focus their destinations and select the right tab', () => {
 const {get, navLinks, navigate, context} = dashboardHarness(true);
 navigate('map');
 assert.equal(context.location.hash, '#map');
 assert.equal(get('map-section').scrolled, true);
 assert.equal(get('map-section').focused, true);
 assert.equal(navLinks[1].getAttribute('aria-current'), 'location');
 navigate('lost-phone-assistance');
 assert.equal(get('lost-phone-assistance').focused, true);
 assert.equal(navLinks[4].getAttribute('aria-current'), 'location');
 assert.equal(navLinks[1].getAttribute('aria-current'), null);

 get('camera-search').value = 'previous filter';
 get('camera-area').value = 'east';
 navigate('cameras', 'home-favourites-link');
 assert.equal(get('camera-favourites-only').checked, true);
 assert.equal(get('camera-search').value, '');
 assert.equal(get('camera-area').value, 'all');
});

test('Missing map library keeps navigation available and offers a working retry', async () => {
 const {get, navigate, context} = dashboardHarness(false);
 assert.match(get('map-tile-status').textContent, /Retry map/);
 assert.equal(get('home-gps').textContent, 'Unavailable');
 assert.equal(get('watch').disabled, true);
 navigate('lost-phone-assistance');
 assert.equal(get('lost-phone-assistance').focused, true);
 await get('retry-map').fire('click');
 assert.equal(context.reloaded, true);
});

test('GPS controls, map retry and traffic retry use their existing services', async () => {
 const h = harness();
 let now = Date.now();
 h.context.Date = class extends Date { static now() { return now; } };
 let refreshGps;
 h.context.setInterval = fn => { if (fn.name === 'gpsFreshness') refreshGps = fn; };
 const calls = {locate: 0, watch: 0, redraw: 0, traffic: 0};
 const layer = () => new Proxy({redraw: () => calls.redraw++, getZoom: () => 11}, {get: (object, key) => object[key] ?? layer});
 let deviceMarker;
 h.context.L = {
  map: layer, tileLayer: layer, polyline: layer, layerGroup: layer, circle: layer, control: () => ({addTo(){}}),
  divIcon: options => options,
  marker: (point, options) => {
   deviceMarker = {point, ...options};
   const marker = layer();
   marker.addTo = marker.bindPopup = () => marker;
   marker.setIcon = icon => { deviceMarker.icon = icon; };
   return marker;
  },
 };
 let locateSuccess;
 let locateError;
 let watchSuccess;
 let watchError;
 h.context.navigator.geolocation = {
  getCurrentPosition(success, error) { calls.locate++; locateSuccess = success; locateError = error; },
  watchPosition(success, error) { calls.watch++; watchSuccess = success; watchError = error; return 14; },
  clearWatch(id) { calls.stopped = id; },
 };
 let requestFails = true;
 h.context.fetch = async url => {
  if (!String(url).includes('traffic-images')) {
   calls.traffic++;
   if (requestFails) throw new Error('offline');
   return {ok: true, json: async () => ({updated_at: new Date().toISOString(), items: []})};
  }
  return {ok: true, json: async () => ({items: []})};
 };
 h.run('app.js');
 await flush();
 assert.equal(h.get('incident-health').dataset.state, 'unavailable');
 const locate = h.get('locate');
 await locate.fire('click');
 assert.equal(locate.textContent, 'Locating…');
 assert.equal(locate.dataset.state, 'pending');
 assert.equal(locate.getAttribute('aria-disabled'), 'true');
 await locate.fire('click');
 locateError({code: 1, message: 'Permission denied'});
 assert.match(h.get('status').textContent, /Location permission denied.*No location fix yet/);
 assert.equal(locate.textContent, 'Retry location');
 assert.equal(locate.dataset.state, 'error');
 assert.equal(locate.getAttribute('aria-disabled'), null);
 await locate.fire('click');
 locateSuccess({timestamp: now, coords: {latitude: 1.35, longitude: 103.8, accuracy: 12}});
 assert.equal(locate.textContent, 'Locate again');
 assert.equal(locate.dataset.state, 'success');
 assert.match(h.get('status').textContent, /1 GPS reading$/);
 assert.equal(h.get('gps-freshness').textContent, 'Location fix · just now · ±12 m · This device only');
 assert.equal(deviceMarker.title, 'Your device position');
 assert.equal(deviceMarker.icon.className, 'device-location-marker');
 assert.equal(deviceMarker.icon.html.textContent, 'ME');
 h.get('device-initials').value = 'ds';
 await h.get('device-initials-form').fire('submit');
 assert.equal(deviceMarker.icon.html.textContent, 'DS');
 assert.equal(h.get('device-initials-label').textContent, 'DS');
 assert.equal(h.stored.get('sg-vehicle-device-initials-v1'), 'DS');
 h.get('device-initials').value = '<x';
 await h.get('device-initials-form').fire('submit');
 assert.equal(deviceMarker.icon.html.textContent, 'DS');
 assert.match(h.get('device-initials-status').textContent, /letters/);
 assert.equal(deviceMarker.icon.iconAnchor.join(','), '18,18');
 assert.equal(locate.getAttribute('aria-disabled'), null);
 now += 1000;
 await h.get('watch').fire('click');
 await h.get('watch').fire('click');
 assert.equal(h.get('gps').textContent, 'Waiting for signal');
 assert.match(h.get('gps-freshness').textContent, /Last known position · 1 second ago/);
 now += 121000;
 refreshGps();
 assert.equal(h.get('gps').textContent, 'Signal stale');
 assert.equal(h.get('gps-freshness').dataset.state, 'last-known');
 assert.match(h.get('status').textContent, /last known position/);
 watchError({code: 3});
 assert.match(h.get('status').textContent, /Location check timed out/);
 now += 1000;
 watchSuccess({timestamp: now, coords: {latitude: 1.35, longitude: 103.8, accuracy: 20}});
 assert.equal(h.get('gps').textContent, 'GPS active');
 assert.match(h.get('status').textContent, /Location recovered.*2 GPS readings/);
 assert.equal(h.get('gps-freshness').textContent, 'Location fix · just now · ±20 m · This device only');
 await h.get('watch').adjacent.fire('click');
 assert.equal(h.get('watch').adjacent.getAttribute('aria-pressed'), 'false');
 await h.get('stop').fire('click');
 assert.equal(h.get('gps').textContent, 'Stopped');
 await h.get('clear').fire('click');
 assert.equal(h.get('gps-freshness').textContent, 'No location fix yet');
 await h.get('retry-map').fire('click');
 requestFails = false;
 await Promise.all([h.get('retry-traffic').fire('click'), h.get('retry-traffic').fire('click')]);
 await flush();
 assert.deepEqual(calls, {locate: 2, watch: 1, redraw: 1, traffic: 4, stopped: 14});
 assert.equal(h.get('incident-health').dataset.state, 'current');
 assert.equal(h.get('traffic-refresh-status').textContent, 'Traffic snapshots checked.');
});

test('Android install assets and dashboard stylesheet are linked and precached', () => {
 const manifest = JSON.parse(read('manifest.webmanifest'));
 const sw = read('sw.js');
 for (const name of ['index.html', 'pwa-check.html']) {
  const tag = read(name).match(/<link rel="manifest"[^>]+>/)[0];
  assert.match(tag, /crossorigin="use-credentials"/);
  const manifestUrl = tag.match(/href="([^"]+)"/)[1];
  assert.ok(sw.includes("'" + manifestUrl + "'"));
 }
 const css = read('index.html').match(/<link rel="stylesheet" href="(\.\/dashboard\.css\?[^"]+)"/)[1];
 assert.ok(sw.includes("'" + css + "'"));
 assert.equal(manifest.id, './');
 assert.equal(manifest.scope, './');
 assert.equal(manifest.start_url, './');
 assert.equal(manifest.display, 'standalone');
 for (const size of [192, 512]) {
  const icon = manifest.icons.find(item => item.sizes === size + 'x' + size && item.type === 'image/png');
  assert.ok(icon, 'Missing PNG icon at ' + size);
  const bytes = fs.readFileSync(path.join(__dirname, '..', icon.src));
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
  assert.equal(bytes.readUInt32BE(16), size);
  assert.equal(bytes.readUInt32BE(20), size);
  assert.ok(sw.includes("'" + icon.src + "'"));
 }
});

test('Service worker still registers when the map library is unavailable', () => {
 const h = harness();
 let registered;
 h.context.navigator.serviceWorker = {register: async url => { registered = url; }};
 h.run('app.js');
 assert.equal(registered, './sw.js');
});
