'use strict';
/* Test de echte codepaden van server.js tegen een nagebootste Homebridge UI en een nagebootste Sonos.
   De vormen van de Homebridge-antwoorden volgen de broncode van homebridge-config-ui-x en hap-client. */
const http = require('http');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const os = require('os');

const log = [];
let lights = { On: false, Brightness: 40 };
let logins = 0;
let target = 19.5;
/* Zoals de echte webinterface: na een herstart soms 0 accessoires, tot de pagina Accessoires (socket.io) opnieuw laat zoeken. */
let forgotten = false, nudges = [], broken = false;

function svc(id, type, name, chars) {
  return {
    uniqueId: id, nameBasedUniqueId: 'n-' + id, type, humanType: type, serviceName: name, aid: 1, iid: 1, uuid: 'x',
    serviceCharacteristics: Object.keys(chars).map((k) => ({ type: k, value: chars[k].v, canWrite: !!chars[k].w, perms: chars[k].w ? ['pr', 'pw'] : ['pr'], format: 'bool' })),
    values: Object.keys(chars).reduce((o, k) => { o[k] = chars[k].v; return o; }, {}),
    accessoryInformation: {}, instance: { username: 'AA:BB' },
  };
}
function services() {
  return [
    svc('a1', 'Lightbulb', 'Staande lamp', { On: { v: lights.On, w: 1 }, Brightness: { v: lights.Brightness, w: 1 } }),
    svc('a2', 'Switch', 'Art Frame', { On: { v: 1, w: 1 } }),
    svc('a3', 'TemperatureSensor', 'Temperatuur', { CurrentTemperature: { v: 20.46 } }),
    svc('a4', 'Television', 'Woonkamer TV', { Active: { v: 0, w: 1 } }),
    svc('a5', 'InputSource', 'HDMI 1', { ConfiguredName: { v: 'HDMI 1' } }),
    svc('a6', 'Outlet', 'Verborgen stekker', { On: { v: false, w: 1 } }),
    svc('a7', 'Switch', 'Los schakelaartje', { On: { v: false, w: 1 } }),
    svc('a9', 'Lightbulb', 'Hue lamp via HB', { On: { v: false, w: 1 }, Resource: { v: '/lights/1' } }),
    Object.assign(svc('a8', 'Thermostat', 'Thermostaat', { CurrentHeatingCoolingState: { v: 0 }, CurrentTemperature: { v: 19.5 }, TargetTemperature: { v: target, w: 1 } }), {}),
  ].map((s) => { s.serviceCharacteristics.forEach((ch) => { if (ch.type === 'TargetTemperature') { ch.minValue = 5; ch.maxValue = 35; ch.format = 'float'; } }); return s; });
}
const layout = [
  { name: 'Default Room', isDefault: true, services: [{ uniqueId: 'a3' }] },
  { name: 'Woonkamer', services: [{ uniqueId: 'a1', customName: 'Leeslamp' }, { uniqueId: 'stale', nameBasedUniqueId: 'n-a2' }, { uniqueId: 'a4' }, { uniqueId: 'a6', hidden: true }] },
];

const hbMock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (s, o) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/api/auth/login') {
      const b = JSON.parse(body);
      logins++;
      if (b.username !== 'admin' || b.password !== 'geheim') return send(401, { message: 'Unauthorized' });
      return send(201, { access_token: 'tok' + logins, token_type: 'Bearer', expires_in: 28800 });
    }
    if (req.headers.authorization !== 'Bearer tok' + logins) return send(401, { message: 'Unauthorized' });
    if (req.method === 'GET' && req.url === '/api/accessories') return send(200, forgotten ? [] : services().filter((x) => !(broken && x.uniqueId === 'a1')));
    if (req.method === 'GET' && req.url === '/api/accessories/layout') return send(200, layout);
    if (req.method === 'PUT' && req.url.indexOf('/api/accessories/') === 0) {
      const b = JSON.parse(body);
      log.push(req.url.split('/').pop() + ' ' + b.characteristicType + '=' + b.value);
      if (req.url.endsWith('/a1')) lights[b.characteristicType] = b.value;
      if (req.url.endsWith('/a8')) target = b.value;
      return send(200, {});
    }
    send(404, {});
  });
});

/* Nagebootste Sonos op poort 1400 (alleen op een eigen loopback-adres). */
const sonosLog = [];
let volume = 31;
let radioNow = false; // NPO Radio 2 zoals de Sonos het doorgeeft: streamnaam als titel, geen hoes bij het nummer
function soapOut(action, inner) {
  return '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:' + action + 'Response xmlns:u="urn:x">' + inner + '</u:' + action + 'Response></s:Body></s:Envelope>';
}
const didl = '&lt;DIDL-Lite xmlns:dc=&quot;http://purl.org/dc/elements/1.1/&quot; xmlns:upnp=&quot;urn:schemas-upnp-org:metadata-1-0/upnp/&quot;&gt;&lt;item id=&quot;-1&quot;&gt;&lt;res protocolInfo=&quot;x&quot; duration=&quot;0:03:20&quot;&gt;x-sonos-spotify:spotify%3atrack%3a1&lt;/res&gt;&lt;upnp:albumArtURI&gt;/getaa?s=1&amp;amp;u=x-sonos-spotify%3aspotify&lt;/upnp:albumArtURI&gt;&lt;dc:title&gt;Rock &amp;amp; Roll&lt;/dc:title&gt;&lt;dc:creator&gt;De Band&lt;/dc:creator&gt;&lt;upnp:album&gt;Het Album&lt;/upnp:album&gt;&lt;/item&gt;&lt;/DIDL-Lite&gt;';
const zones = '&lt;ZoneGroupState&gt;&lt;ZoneGroups&gt;&lt;ZoneGroup Coordinator=&quot;RINCON_A&quot; ID=&quot;RINCON_A:1&quot;&gt;&lt;ZoneGroupMember UUID=&quot;RINCON_A&quot; Location=&quot;http://127.0.0.1:1400/xml/device_description.xml&quot; ZoneName=&quot;Woonkamer&quot; HTSatChanMapSet=&quot;x&quot;&gt;&lt;Satellite UUID=&quot;RINCON_B&quot; Location=&quot;http://127.0.0.9:1400/xml/device_description.xml&quot; ZoneName=&quot;Woonkamer&quot; Invisible=&quot;1&quot;/&gt;&lt;/ZoneGroupMember&gt;&lt;/ZoneGroup&gt;&lt;/ZoneGroups&gt;&lt;/ZoneGroupState&gt;';
const escx = (x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NS = 'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/"';
const metaPl = '<DIDL-Lite ' + NS + '><item id="1006206cplaylist"><dc:title>Focus</dc:title><upnp:class>object.container.playlistContainer</upnp:class><desc id="cdudn">SA_RINCON52231_X_#Svc52231-0-Token</desc></item></DIDL-Lite>';
const metaRadio = '<DIDL-Lite ' + NS + '><item id="F00092020s6707"><dc:title>NPO Radio 2</dc:title><upnp:class>object.item.audioItem.audioBroadcast</upnp:class></item></DIDL-Lite>';
const favDidl = '<DIDL-Lite ' + NS + '>' +
  '<item id="FV:2/3" parentID="FV:2"><dc:title>Focus &amp; rust</dc:title><upnp:class>object.itemobject.item.sonos-favorite</upnp:class><res protocolInfo="x-rincon-cpcontainer:*:*:*">x-rincon-cpcontainer:1006206cplaylist</res><upnp:albumArtURI>/getaa?s=1&amp;u=fav</upnp:albumArtURI><r:description>Apple Music</r:description><r:resMD>' + escx(metaPl) + '</r:resMD></item>' +
  '<item id="FV:2/4" parentID="FV:2"><dc:title>NPO Radio 2</dc:title><upnp:class>object.itemobject.item.sonos-favorite</upnp:class><res protocolInfo="x-sonosapi-stream:*:*:*">x-sonosapi-stream:s6707?sid=303&amp;flags=8224</res><r:description>Sonos Radio</r:description><r:resMD>' + escx(metaRadio) + '</r:resMD></item>' +
  '</DIDL-Lite>';
const radioDidl = '<DIDL-Lite ' + NS + '><item id="R:0/0/0" parentID="R:0/0"><dc:title>Eigen zender</dc:title><upnp:class>object.item.audioItem.audioBroadcast</upnp:class><res protocolInfo="x-rincon-mp3radio:*:*:*">x-rincon-mp3radio://stream.example/radio</res></item></DIDL-Lite>';
/* Nagebootste TuneIn-muziekdienst (SMAPI) */
const tuneinMock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const coll = '<mediaCollection><id>r0--abc</id><itemType>container</itemType><title>Location</title></mediaCollection>';
    const st = '<mediaMetadata><id>s6707</id><itemType>stream</itemType><title>NPO 3FM</title></mediaMetadata><mediaMetadata><id>p123</id><itemType>program</itemType><title>Een show</title></mediaMetadata>';
    const out = /<search /.test(body) && /<term>NPO<\/term>/.test(body) ? st : (/<id>r0--abc<\/id>/.test(body) ? st : coll);
    res.writeHead(200, { 'Content-Type': 'text/xml' });
    res.end('<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><x>' + out + '</x></s:Body></s:Envelope>');
  });
});
const sqDidl = '<DIDL-Lite ' + NS + '><container id="SQ:1" parentID="SQ:"><dc:title>Feestje</dc:title><upnp:class>object.container.playlistContainer</upnp:class><res protocolInfo="file:*:audio/mpegurl:*">file:///jffs/settings/savedqueues.rsq#1</res></container></DIDL-Lite>';
/* Minimale WebSocket-server voor socket.io (EIO 4, alleen tekstframes). */
hbMock.on('upgrade', (req, sock) => {
  const crypto = require('crypto');
  const key = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + key + '\r\n\r\n');
  const out = (t) => { const b = Buffer.from(t); sock.write(Buffer.concat([Buffer.from([0x81, b.length]), b])); };
  const token = new URL(req.url, 'http://x').searchParams.get('token');
  out('0{"sid":"s1","upgrades":[],"pingInterval":25000,"pingTimeout":20000}');
  sock.on('data', (d) => {
    if ((d[0] & 0x0f) === 8) { sock.end(); return; }
    const len = d[1] & 0x7f, mask = d.slice(2, 6), msg = Buffer.from(d.slice(6, 6 + len).map((x, i) => x ^ mask[i % 4])).toString();
    if (msg.indexOf('40/accessories,') === 0) { nudges.push({ token, auth: JSON.parse(msg.slice(15)).token }); out('40/accessories,{"sid":"n1"}'); }
    if (msg === '42/accessories,["get-accessories"]') { forgotten = false; out('42/accessories,["accessories-data",[]]'); }
  });
  sock.on('error', () => {});
});

let nightMode = 0;
const sonosMock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url.indexOf('/getaa') === 0) { sonosLog.push('getaa ' + decodeURIComponent((req.url.split('u=')[1] || '').split('&')[0]).slice(0, 26)); res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(Buffer.from([255, 216, 255])); }
    const action = /#(\w+)"/.exec(req.headers.soapaction || '')[1];
    sonosLog.push(action + (/<DesiredVolume>(\d+)/.exec(body) ? '=' + /<DesiredVolume>(\d+)/.exec(body)[1] : '') +
      (/<CurrentURI>([^<]*)/.exec(body) ? '=' + /<CurrentURI>([^<]*)/.exec(body)[1] : '') + (/<EnqueuedURI>([^<]*)/.exec(body) ? '=' + /<EnqueuedURI>([^<]*)/.exec(body)[1] : '') +
      (action === 'SetAVTransportURI' && /<CurrentURIMetaData>&lt;DIDL/.test(body) ? ' +meta' : '') + (action === 'AddURIToQueue' && /<EnqueuedURIMetaData>&lt;DIDL/.test(body) ? ' +meta' : ''));
    const map = {
      GetZoneGroupState: '<ZoneGroupState>' + zones + '</ZoneGroupState>',
      GetTransportInfo: '<CurrentTransportState>PLAYING</CurrentTransportState>',
      GetPositionInfo: radioNow
        ? '<Track>1</Track><TrackURI>aac://https://icecast.example/radio2-bb-aac</TrackURI><TrackMetaData>' + escx('<DIDL-Lite ' + NS + '><item id="-1"><dc:title>radio2-bb-aac</dc:title><r:streamContent></r:streamContent></item></DIDL-Lite>') + '</TrackMetaData>'
        : '<Track>1</Track><TrackURI>x-sonos-spotify:spotify%3atrack%3a1</TrackURI><TrackMetaData>' + didl + '</TrackMetaData>',
      GetMediaInfo: radioNow
        ? '<CurrentURI>x-sonosapi-stream:s6707?sid=303&amp;flags=8224</CurrentURI><CurrentURIMetaData>' + escx(metaRadio) + '</CurrentURIMetaData>'
        : '<CurrentURI>x-rincon-queue:RINCON_A#0</CurrentURI><CurrentURIMetaData></CurrentURIMetaData>',
      GetVolume: '<CurrentVolume>' + volume + '</CurrentVolume>',
      GetMute: '<CurrentMute>0</CurrentMute>',
      GetEQ: /<EQType>NightMode</.test(body) ? '<CurrentValue>' + nightMode + '</CurrentValue>' : '',
      SetEQ: '',
      Browse: '<Result>' + escx(/<ObjectID>FV:2/.test(body) ? favDidl : (/<ObjectID>R:0\/0/.test(body) ? radioDidl : sqDidl)) + '</Result><NumberReturned>2</NumberReturned>',
    };
    if (action === 'SetVolume') volume = Number(/<DesiredVolume>(\d+)/.exec(body)[1]);
    if (action === 'SetEQ' && /<EQType>NightMode</.test(body)) { nightMode = Number(/<DesiredValue>(\d)/.exec(body)[1]); sonosLog.push('night=' + nightMode); }
    res.writeHead(200, { 'Content-Type': 'text/xml' });
    res.end(soapOut(action, map[action] || ''));
  });
});

/* Nagebootste Hue Bridge (CLIP v2), vormen volgens de Hue-documentatie. */
const hueLog = [];
let pairTries = 0;
const hueRes = [
  { id: 'dev1', type: 'device', metadata: { name: 'Spot 1' }, services: [{ rid: 'l1', rtype: 'light' }, { rid: 'z1', rtype: 'zigbee_connectivity' }] },
  { id: 'dev2', type: 'device', metadata: { name: 'Spot 2' }, services: [{ rid: 'l2', rtype: 'light' }, { rid: 'z2', rtype: 'zigbee_connectivity' }] },
  { id: 'dev3', type: 'device', metadata: { name: 'Los' }, services: [{ rid: 'l3', rtype: 'light' }, { rid: 'z3', rtype: 'zigbee_connectivity' }] },
  { id: 'l1', type: 'light', owner: { rid: 'dev1', rtype: 'device' }, metadata: { name: 'Zolderkamer spot 1' }, on: { on: false }, dimming: { brightness: 100 }, color_temperature: { mirek: 346, mirek_valid: true, mirek_schema: { mirek_minimum: 250, mirek_maximum: 454 } } },
  { id: 'l2', type: 'light', owner: { rid: 'dev2', rtype: 'device' }, metadata: { name: 'Gang spot 2' }, on: { on: true }, dimming: { brightness: 49.8 } },
  { id: 'l3', type: 'light', owner: { rid: 'dev3', rtype: 'device' }, metadata: { name: 'Losse lamp' }, on: { on: true } },
  { id: 'z1', type: 'zigbee_connectivity', owner: { rid: 'dev1', rtype: 'device' }, status: 'connected' },
  { id: 'z2', type: 'zigbee_connectivity', owner: { rid: 'dev2', rtype: 'device' }, status: 'connected' },
  { id: 'z3', type: 'zigbee_connectivity', owner: { rid: 'dev3', rtype: 'device' }, status: 'connectivity_issue' },
  { id: 'r1', type: 'room', metadata: { name: 'Zolderkamer' }, children: [{ rid: 'dev1', rtype: 'device' }, { rid: 'dev2', rtype: 'device' }], services: [{ rid: 'g1', rtype: 'grouped_light' }] },
  { id: 'zn1', type: 'zone', metadata: { name: 'Beneden' }, children: [{ rid: 'l2', rtype: 'light' }], services: [] },
  { id: 'g1', type: 'grouped_light', owner: { rid: 'r1', rtype: 'room' }, on: { on: true }, dimming: { brightness: 60 } },
  { id: 's2', type: 'scene', metadata: { name: 'Lezen' }, group: { rid: 'r1', rtype: 'room' }, status: { active: 'static' } },
  { id: 's1', type: 'scene', metadata: { name: 'Avond' }, group: { rid: 'r1', rtype: 'room' }, status: { active: 'inactive' } },
];
const hueMock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (st, o) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'GET' && req.url === '/api/0/config') return send(200, { name: 'Hue Bridge', bridgeid: 'ECB5FAFFFE000001', apiversion: '1.78.0' });
    if (req.method === 'POST' && req.url === '/api') {
      pairTries++;
      if (pairTries < 3) return send(200, [{ error: { type: 101, address: '', description: 'link button not pressed' } }]);
      return send(200, [{ success: { username: 'sleutel-123' } }]);
    }
    if (req.headers['hue-application-key'] !== 'sleutel-123') return send(403, { errors: [{ description: 'unauthorized user' }] });
    if (req.method === 'GET' && req.url === '/clip/v2/resource') return send(200, { errors: [], data: hueRes });
    if (req.method === 'PUT' && req.url.indexOf('/clip/v2/resource/') === 0) {
      hueLog.push(req.url.replace('/clip/v2/resource/', '') + ' ' + body);
      return send(200, { errors: [], data: [] });
    }
    send(404, { errors: [{ description: 'not found' }] });
  });
});

/* Nagebootste Open-Meteo: weerbericht en plaatsnamen. */
let meteoUrl = '';
const meteoMock = http.createServer((req, res) => {
  const send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  meteoUrl = req.url;
  if (req.url.indexOf('/v1/search') === 0) {
    if (/name=Tokio/.test(req.url)) return send({ results: [{ name: 'Tokio', latitude: 35.7, longitude: 139.7, country_code: 'JP', timezone: 'Asia/Tokyo' }] });
    return send({});
  }
  const day = (i) => '2026-11-' + (23 + i);
  const hours = [], q = [];
  for (let i = 0; i < 48; i++) hours.push(day(Math.floor(i / 24)) + 'T' + String(i % 24).padStart(2, '0') + ':00');
  for (let i = 0; i < 12; i++) q.push('2026-11-23T' + String(21 + Math.floor((15 + i * 15) / 60)).padStart(2, '0') + ':' + String((15 + i * 15) % 60).padStart(2, '0'));
  send({
    current: { time: '2026-11-23T21:15', temperature_2m: 6.4, apparent_temperature: 3.2, relative_humidity_2m: 88, weather_code: 0, wind_speed_10m: 12.6, wind_direction_10m: 230, wind_gusts_10m: 30.1, precipitation: 0, is_day: 0 },
    hourly: { time: hours, temperature_2m: hours.map((_, i) => i), weather_code: hours.map(() => 61), precipitation_probability: hours.map(() => 40), is_day: hours.map((t) => (Number(t.slice(11, 13)) >= 8 && Number(t.slice(11, 13)) < 17 ? 1 : 0)) },
    daily: { time: [0, 1, 2, 3, 4, 5, 6].map(day), weather_code: [3, 61, 80, 0, 1, 2, 3], temperature_2m_max: [9.6, 8, 7, 10, 11, 9, 8], temperature_2m_min: [2.4, 3, 1, 4, 5, 3, 2], sunrise: [0, 1, 2, 3, 4, 5, 6].map((i) => day(i) + 'T08:12'), sunset: [0, 1, 2, 3, 4, 5, 6].map((i) => day(i) + 'T16:38'), precipitation_sum: [0.4, 6, 2, 0, 0, 1, 0], precipitation_probability_max: [30, 90, 60, 0, 5, 20, 10], wind_speed_10m_max: [20, 30, 25, 10, 12, 18, 22], uv_index_max: [0.6, 0.3, 0.4, 1, 1, 0.8, 0.5] },
    minutely_15: { time: q, precipitation: [0, 0, 0.3, 1.2, 0.5, 0, 0, 0, 0, 0, 0, 0] },
  });
});

function call(port, method, p, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: { 'Content-Type': 'application/json' } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        let j = null;
        try { j = JSON.parse(buf.toString()); } catch (e) { /* binair */ }
        resolve({ status: res.statusCode, json: j, raw: buf, type: res.headers['content-type'] });
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

(async () => {
  await new Promise((r) => hbMock.listen(0, '127.0.0.1', r));
  await new Promise((r) => hueMock.listen(0, '127.0.0.1', r));
  await new Promise((r) => meteoMock.listen(0, '127.0.0.1', r));
  process.env.HUISPANEEL_METEO = 'http://127.0.0.1:' + meteoMock.address().port;
  process.env.HUISPANEEL_GEO = process.env.HUISPANEEL_METEO;
  process.env.HUISPANEEL_HB_GRACE = '0';
  await new Promise((r) => tuneinMock.listen(0, '127.0.0.1', r));
  process.env.HUISPANEEL_TUNEIN = 'http://127.0.0.1:' + tuneinMock.address().port + '/Radio.asmx';
  let sonosUp = true;
  await new Promise((r) => { sonosMock.once('error', () => { sonosUp = false; r(); }); sonosMock.listen(1400, '127.0.0.1', r); });

  const cfgFile = path.join(os.tmpdir(), 'huispaneel-test-config.json');
  fs.writeFileSync(cfgFile, JSON.stringify({
    port: 0,
    homebridge: { url: 'http://127.0.0.1:' + hbMock.address().port + '/', username: 'admin', password: 'geheim' },
    sonos: { enabled: sonosUp, host: '127.0.0.1' },
    hue: { host: 'http://127.0.0.1:' + hueMock.address().port },
    hide: ['Los schakelaartje'],
    weather: { latitude: 52.09, longitude: 5.12, place: 'Utrecht (NL)' },
  }));
  process.env.HUISPANEEL_CONFIG = cfgFile;
  process.env.HUISPANEEL_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'huispaneel-data-'));
  process.env.HUISPANEEL_ATV_CMD = process.execPath + ' ' + path.join(__dirname, 'atv-mock.js');
  const app = require('../server.js');
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const port = app.server.address().port;

  let r = await call(port, 'GET', '/api/state');
  assert.strictEqual(r.status, 200);
  const st = r.json;
  assert.strictEqual(st.homebridge.ok, true);
  assert.deepStrictEqual(st.rooms.filter((x) => x.key !== 'sonos').map((x) => x.name), ['Overig', 'Woonkamer']);
  const wk = st.rooms[1].tiles;
  assert.deepStrictEqual(wk.map((t) => t.name), ['Leeslamp', 'Art Frame', 'Woonkamer TV'], 'customName, nameBasedUniqueId, hidden');
  assert.deepStrictEqual(st.rooms[0].tiles.map((t) => t.name), ['Temperatuur', 'Hue lamp via HB', 'Thermostaat']);
  assert.strictEqual(wk[0].kind, 'light'); assert.strictEqual(wk[0].on, false); assert.strictEqual(wk[0].level, 40); assert.strictEqual(wk[0].text, 'Uit');
  assert.strictEqual(wk[1].on, true, 'On=1 telt als aan');
  assert.strictEqual(wk[2].kind, 'tv'); assert.strictEqual(wk[2].char, 'Active');
  assert.strictEqual(st.rooms[0].tiles[0].text, '20,5°');
  assert.ok(!JSON.stringify(st).includes('HDMI 1'), 'InputSource wordt niet getoond');
  assert.ok(!JSON.stringify(st).includes('Los schakelaartje'), 'hide uit config');
  console.log('ok  accessoires en kamers');

  r = await call(port, 'POST', '/api/set', { id: 'a1', char: 'On', value: true });
  assert.strictEqual(r.status, 200);
  r = await call(port, 'POST', '/api/set', { id: 'a1', char: 'Brightness', value: 75 });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(log, ['a1 On=true', 'a1 Brightness=75']);
  r = await call(port, 'GET', '/api/state');
  const lamp = r.json.rooms[1].tiles[0];
  assert.strictEqual(lamp.on, true); assert.strictEqual(lamp.text, '75%');
  console.log('ok  schakelen en dimmen komt aan bij Homebridge');

  r = await call(port, 'POST', '/api/set', { id: 'a3', char: 'CurrentTemperature', value: 30 });
  assert.strictEqual(r.status, 502, 'alleen-lezen eigenschap wordt geweigerd');
  r = await call(port, 'POST', '/api/set', { id: 'bestaat-niet', char: 'On', value: true });
  assert.strictEqual(r.status, 502);
  r = await call(port, 'POST', '/api/set', { id: 'a1', char: 'On', value: 'true' });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(log.length, 2, 'geweigerde verzoeken bereiken Homebridge niet');
  console.log('ok  ongeldige verzoeken worden geweigerd');

  r = await call(port, 'POST', '/api/set', { id: 'a8', char: 'TargetTemperature', value: 21.5 });
  assert.strictEqual(r.status, 200);
  r = await call(port, 'POST', '/api/set', { id: 'a8', char: 'TargetTemperature', value: 40 });
  assert.strictEqual(r.status, 502, 'buiten het bereik van de thermostaat');
  assert.strictEqual(target, 21.5);
  r = await call(port, 'GET', '/api/state');
  const th = r.json.rooms[0].tiles.filter((t) => t.name === 'Thermostaat')[0];
  assert.strictEqual(th.text, '19,5° → 21,5°'); assert.strictEqual(th.level, 21.5); assert.strictEqual(th.min, 5); assert.strictEqual(th.max, 35);
  console.log('ok  thermostaat: doeltemperatuur instellen, bereik bewaakt');

  r = await call(port, 'POST', '/api/setup', { username: 'admin', password: 'fout' });
  assert.strictEqual(r.status, 400, 'verkeerde login wordt niet bewaard');
  assert.strictEqual(JSON.parse(fs.readFileSync(cfgFile, 'utf8')).homebridge.password, 'geheim');
  r = await call(port, 'GET', '/api/state');
  assert.strictEqual(r.json.homebridge.ok, true, 'oude login blijft werken na mislukte poging');
  r = await call(port, 'POST', '/api/setup', { username: 'admin', password: 'geheim' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((fs.statSync(cfgFile).mode & 0o777), 0o600, 'config alleen leesbaar voor de eigenaar');
  r = await call(port, 'GET', '/api/setup');
  assert.strictEqual(r.json.homebridge.ok, true); assert.ok(!JSON.stringify(r.json).includes('geheim'), 'wachtwoord komt nooit terug');
  console.log('ok  setup: alleen een werkende login wordt bewaard');

  logins = 99; // maakt het oude token ongeldig: de server moet opnieuw inloggen
  await new Promise((res2) => setTimeout(res2, 2100));
  r = await call(port, 'GET', '/api/state');
  assert.strictEqual(r.json.homebridge.ok, true, 'opnieuw inloggen na 401');
  assert.ok(logins >= 100);
  console.log('ok  opnieuw inloggen na verlopen token');

  if (sonosUp) {
    const s = r.json.sonos;
    assert.strictEqual(s.ok, true, JSON.stringify(s));
    assert.strictEqual(s.room, 'Woonkamer');
    assert.strictEqual(s.state, 'playing');
    assert.strictEqual(s.title, 'Rock & Roll');
    assert.strictEqual(s.artist, 'De Band');
    assert.strictEqual(s.album, 'Het Album');
    assert.strictEqual(s.volume, 31);
    assert.ok(/^\/api\/sonos\/art\?k=/.test(s.art));
    const art = await call(port, 'GET', s.art);
    assert.strictEqual(art.status, 200); assert.strictEqual(art.type, 'image/jpeg'); assert.strictEqual(art.raw.length, 3);
    radioNow = true;
    await new Promise((res) => setTimeout(res, 1600)); // cache verlopen
    r = await call(port, 'GET', '/api/state');
    assert.strictEqual(r.json.sonos.source, 'radio');
    assert.strictEqual(r.json.sonos.title, 'NPO Radio 2', 'zendernaam in plaats van de streamnaam');
    assert.ok(r.json.sonos.art, 'zenderlogo via de Sonos');
    sonosLog.length = 0;
    const logo = await call(port, 'GET', r.json.sonos.art);
    assert.strictEqual(logo.status, 200);
    assert.ok(sonosLog.some((x) => x.indexOf('getaa x-sonosapi-stream:s6707') === 0), 'logo opgevraagd met de zender-URL: ' + sonosLog.join(','));
    radioNow = false; sonosLog.length = 0;
    await new Promise((res) => setTimeout(res, 1600));
    console.log('ok  sonos: radio toont zendernaam en zenderlogo');
    r = await call(port, 'POST', '/api/sonos', { action: 'volume', value: 44.4 });
    assert.strictEqual(r.status, 200);
    r = await call(port, 'POST', '/api/sonos', { action: 'toggle' });
    r = await call(port, 'POST', '/api/sonos', { action: 'next' });
    assert.ok(sonosLog.includes('SetVolume=44')); assert.ok(sonosLog.includes('Pause')); assert.ok(sonosLog.includes('Next'));
    r = await call(port, 'POST', '/api/sonos', { action: 'rm -rf' });
    assert.strictEqual(r.status, 502);
    console.log('ok  sonos: nu speelt, hoes, volume, pauze, volgende');

    /* Nachtgeluid: schakelaar in de 'kamer' Sonos, en via /api/sonos */
    await new Promise((res2) => setTimeout(res2, 1600));
    r = await call(port, 'GET', '/api/state');
    assert.strictEqual(r.json.sonos.night, false);
    let nt = r.json.rooms.filter((x) => x.key === 'sonos')[0].tiles[0];
    assert.deepStrictEqual([nt.id, nt.name, nt.kind, nt.on, nt.text, nt.fault], ['sonos:night', 'Nachtgeluid', 'switch', false, 'Uit', false]);
    r = await call(port, 'POST', '/api/set', { id: 'sonos:night', char: 'on', value: true });
    assert.strictEqual(r.status, 200);
    assert.ok(sonosLog.includes('night=1'), sonosLog.join(','));
    r = await call(port, 'GET', '/api/state');
    nt = r.json.rooms.filter((x) => x.key === 'sonos')[0].tiles[0];
    assert.strictEqual(nt.on, true, 'nieuwe stand meteen zichtbaar');
    r = await call(port, 'POST', '/api/sonos', { action: 'night' });
    assert.strictEqual(nightMode, 0, 'zonder waarde: omzetten');
    r = await call(port, 'POST', '/api/layout', { home: [{ type: 'device', ref: 'sonos:night', x: 0, y: 0, w: 1, h: 0.5 }] });
    assert.strictEqual(r.status, 200, 'als halve tegel te plaatsen');
    await call(port, 'POST', '/api/layout', { home: null });
    console.log('ok  sonos: nachtgeluid aan/uit, als tegel en op de Sonos-pagina');

    await new Promise((res2) => setTimeout(res2, 2100));
    r = await call(port, 'GET', '/api/state');
    const fv = r.json.favorites;
    assert.deepStrictEqual(fv.map((x) => x.title + '|' + x.desc + '|' + x.kind), ['Focus & rust|Apple Music|favorite', 'NPO Radio 2|Sonos Radio|favorite', 'Feestje|Sonos-playlist|playlist']);
    assert.ok(/^\/api\/sonos\/art\?k=/.test(fv[0].art), 'hoes via de Pi'); assert.strictEqual(fv[1].art, '');
    const fart = await call(port, 'GET', fv[0].art);
    assert.strictEqual(fart.status, 200, 'hoes van een favoriet ophalen');
    sonosLog.length = 0;
    assert.strictEqual((await call(port, 'POST', '/api/sonos', { action: 'favorite', value: 'FV:2/3' })).status, 200);
    assert.deepStrictEqual(sonosLog, ['RemoveAllTracksFromQueue', 'AddURIToQueue=x-rincon-cpcontainer:1006206cplaylist +meta', 'SetAVTransportURI=x-rincon-queue:RINCON_A#0', 'Play'], 'playlist via de wachtrij');
    sonosLog.length = 0;
    assert.strictEqual((await call(port, 'POST', '/api/sonos', { action: 'favorite', value: 'FV:2/4' })).status, 200);
    assert.deepStrictEqual(sonosLog, ['SetAVTransportURI=x-sonosapi-stream:s6707?sid=303&amp;flags=8224 +meta', 'Play'], 'zender direct');
    sonosLog.length = 0;
    assert.strictEqual((await call(port, 'POST', '/api/sonos', { action: 'favorite', value: 'SQ:1' })).status, 200);
    assert.deepStrictEqual(sonosLog.slice(0, 2), ['RemoveAllTracksFromQueue', 'AddURIToQueue=file:///jffs/settings/savedqueues.rsq#1'], 'sonos-playlist via de wachtrij');
    assert.strictEqual((await call(port, 'POST', '/api/sonos', { action: 'favorite', value: 'FV:2/999' })).status, 502);
    console.log('ok  sonos: favorieten en playlists ophalen en afspelen');

    /* ---- Sonos-pagina indelen: verbergen, terugzetten, volgorde, radio en TuneIn toevoegen ---- */
    const keys = fv.map((x) => x.id);
    assert.ok(/^fav:/.test(keys[0]) && /^sq:/.test(keys[2]), 'vaste sleutels');
    const titles = async () => (await call(port, 'GET', '/api/state')).json.favorites.map((x) => x.title);
    assert.strictEqual((await call(port, 'POST', '/api/music', { action: 'hide', key: keys[1] })).status, 200);
    assert.deepStrictEqual(await titles(), ['Focus & rust', 'Feestje'], 'verborgen');
    r = await call(port, 'GET', '/api/music/browse?src=sonos');
    assert.deepStrictEqual(r.json.items.map((x) => x.title + ':' + x.shown), ['Focus & rust:true', 'NPO Radio 2:false', 'Feestje:true'], 'verborgen blijft in de kiezer');
    await call(port, 'POST', '/api/music', { action: 'show', key: keys[1] });
    assert.deepStrictEqual(await titles(), ['Focus & rust', 'NPO Radio 2', 'Feestje'], 'teruggezet');
    await call(port, 'POST', '/api/music', { action: 'move', key: keys[2], dir: -1 });
    assert.deepStrictEqual(await titles(), ['Focus & rust', 'Feestje', 'NPO Radio 2'], 'verplaatst');
    assert.strictEqual((await call(port, 'POST', '/api/music', { action: 'move', key: keys[0], dir: -1 })).status, 400);
    await call(port, 'POST', '/api/music', { action: 'order', keys: [keys[1], 'onbekend', keys[0]] });
    assert.deepStrictEqual(await titles(), ['NPO Radio 2', 'Focus & rust', 'Feestje'], 'volgorde na slepen; onbekend genegeerd, rest achteraan');
    await call(port, 'POST', '/api/music', { action: 'order', keys: [keys[0], keys[2], keys[1]] });
    r = await call(port, 'GET', '/api/music/browse?src=radio');
    assert.deepStrictEqual(r.json.items.map((x) => x.title + ':' + x.shown), ['Eigen zender:false']);
    await call(port, 'POST', '/api/music', { action: 'show', key: r.json.items[0].key });
    r = await call(port, 'GET', '/api/music/browse?src=tunein');
    assert.deepStrictEqual(r.json.items, [{ folder: true, id: 'r0--abc', title: 'Location' }], 'tunein: mappen');
    r = await call(port, 'GET', '/api/music/browse?src=tunein&id=r0--abc');
    assert.deepStrictEqual(r.json.items.map((x) => x.title), ['NPO 3FM'], 'alleen zenders, geen shows');
    r = await call(port, 'GET', '/api/music/browse?src=tunein&q=NPO');
    const npo = r.json.items[0];
    assert.ok(/^\/api\/sonos\/art\?k=/.test(npo.art), 'logo via de Pi');
    await call(port, 'POST', '/api/music', { action: 'show', key: npo.key });
    assert.deepStrictEqual(await titles(), ['Focus & rust', 'Feestje', 'NPO Radio 2', 'Eigen zender', 'NPO 3FM'], 'extra zenders achteraan');
    const st2 = (await call(port, 'GET', '/api/state')).json.favorites;
    sonosLog.length = 0;
    assert.strictEqual((await call(port, 'POST', '/api/sonos', { action: 'favorite', value: st2[4].id })).status, 200);
    assert.deepStrictEqual(sonosLog, ['SetAVTransportURI=x-sonosapi-stream:s6707?sid=254&amp;flags=8224&amp;sn=0 +meta', 'Play'], 'tunein-zender afspelen');
    await call(port, 'POST', '/api/music', { action: 'hide', key: npo.key });
    assert.deepStrictEqual(await titles(), ['Focus & rust', 'Feestje', 'NPO Radio 2', 'Eigen zender'], 'extra weg = echt weg');
    assert.ok(JSON.parse(fs.readFileSync(cfgFile, 'utf8')).music.extra.length === 1, 'bewaard in config.json');
    console.log('ok  sonos-pagina: verbergen, terugzetten, volgorde, radio en TuneIn');
  } else {
    console.log('--  sonos-test overgeslagen (poort 1400 bezet)');
  }

  const tv = app.parseZones('<ZoneGroupState>' + zones + '</ZoneGroupState>');
  assert.deepStrictEqual(tv, [{ host: '127.0.0.1', room: 'Woonkamer', uuid: 'RINCON_A' }], 'surrounds worden genegeerd, soundbar is coordinator');
  console.log('ok  sonos-groepen: soundbar gekozen, surrounds genegeerd');

  /* Vormen zoals de echte Homebridge ze teruggeeft (homebridge-hue, Eve-thermostaat, eigen schakelaars)
     en een oude kamerindeling met verlopen id's en zonder nameBasedUniqueId of isDefault. */
  const c = (type, value, canWrite) => ({ type, value, canWrite: !!canWrite });
  const real = {
    services: [
      { uniqueId: 'p1', type: 'ProtocolInformation', serviceName: 'Homebridge', values: { Version: '1.1.0' }, serviceCharacteristics: [c('Version', '1.1.0')] },
      { uniqueId: 's1', type: 'Switch', serviceName: 'Poster op frame', values: { On: 0 }, serviceCharacteristics: [c('On', 0, 1)] },
      { uniqueId: 's2', type: 'Switch', serviceName: 'Surrounds', values: { On: 0 }, serviceCharacteristics: [c('On', 0, 1)] },
      { uniqueId: 'h1', type: 'History', serviceName: 'Woonkamer Thermostat History', values: {}, serviceCharacteristics: [c('HistoryRequest', undefined, 1), c('SetTime', undefined, 1)] },
      { uniqueId: 't1', type: 'Thermostat', serviceName: 'Woonkamer', values: { CurrentHeatingCoolingState: 0, TargetHeatingCoolingState: 1, CurrentTemperature: 19.5, TargetTemperature: 19.5 }, serviceCharacteristics: [Object.assign(c('TargetTemperature', 19.5, 1), { minValue: 5, maxValue: 35 }), c('CurrentTemperature', 19.5)] },
      { uniqueId: 'b1', type: 'Battery', serviceName: 'Woonkamer Battery', values: { BatteryLevel: 100 }, serviceCharacteristics: [c('BatteryLevel', 100)] },
      { uniqueId: 'hb', type: 'HueBridge', serviceName: 'Hue Bridge', values: { Heartrate: 5, Restart: 0, Search: 0 }, serviceCharacteristics: [c('Heartrate', 5, 1), c('Restart', 0, 1), c('Search', 0, 1)] },
      { uniqueId: 'l1', type: 'Lightbulb', serviceName: 'Gang spot 2', values: { Brightness: 50, StatusFault: 0, On: 0 }, serviceCharacteristics: [c('Brightness', 50, 1), c('BrightnessChange', 0, 1), c('StatusFault', 0), c('On', 0, 1)] },
      { uniqueId: 'l2', type: 'Lightbulb', serviceName: 'Innr spot 2', values: { Brightness: 100, StatusFault: 1, On: 1 }, serviceCharacteristics: [c('Brightness', 100, 1), c('StatusFault', 1), c('On', 1, 1)] },
      { uniqueId: 'l3', type: 'Lightbulb', serviceName: 'Zolderkamer spot 1', values: { Brightness: 100, ColorTemperature: 346, StatusFault: 1, On: 0 }, serviceCharacteristics: [c('Brightness', 100, 1), c('ColorTemperature', 346, 1), c('StatusFault', 1), c('On', 0, 1)] },
    ],
    layout: [{ name: 'Default Room', services: [{ uniqueId: 'verlopen-1', name: 'Energy Socket' }, { uniqueId: 'verlopen-2', name: 'Zolderkamer spot 1' }, { uniqueId: 'verlopen-3', name: 'Gang spot 2' }] }],
  };
  const rr = app.buildRooms(real);
  assert.strictEqual(rr.length, 1); assert.strictEqual(rr[0].name, 'Thuis');
  assert.deepStrictEqual(rr[0].tiles.map((t) => t.name), ['Zolderkamer spot 1', 'Gang spot 2', 'Poster op frame', 'Surrounds', 'Woonkamer', 'Innr spot 2'], 'alleen bedienbare/zinvolle services, oude indeling op naam');
  const by = {}; rr[0].tiles.forEach((t) => { by[t.name] = t; });
  assert.strictEqual(by['Woonkamer'].text, '19,5°'); assert.strictEqual(by['Woonkamer'].readonly, false);
  assert.strictEqual(by['Woonkamer'].stepper, true); assert.strictEqual(by['Woonkamer'].level, 19.5); assert.strictEqual(by['Woonkamer'].levelChar, 'TargetTemperature');
  assert.strictEqual(by['Gang spot 2'].text, 'Uit'); assert.strictEqual(by['Gang spot 2'].level, 50);
  assert.strictEqual(by['Innr spot 2'].fault, true); assert.strictEqual(by['Innr spot 2'].on, false); assert.strictEqual(by['Innr spot 2'].text, 'Geen contact');
  assert.strictEqual(by['Poster op frame'].char, 'On');
  console.log('ok  vormen uit de echte Homebridge: 6 van 10 services worden tegels, storing herkend');

  /* ---- indeling, schermen, thema, achtergrond ---- */
  r = await call(port, 'GET', '/api/state');
  assert.strictEqual(r.json.layout.custom, false);
  assert.ok(r.json.layout.home.length >= 4, 'standaardindeling');
  assert.deepStrictEqual(r.json.layout.home[0], { type: 'device', ref: 'a8', x: 0, y: 0, w: 2, h: 2 }, 'thermostaat groot linksboven');
  r = await call(port, 'POST', '/api/layout', { home: [
    { type: 'clock', variant: 'digital', x: 0, y: 0, w: 2, h: 2 },
    { type: 'weather', x: 1, y: 1, w: 1, h: 1 },          // overlapt de klok
    { type: 'nowplaying', x: 3, y: 2, w: 2, h: 1 },       // valt buiten het raster
    { type: 'script', x: 3, y: 0 },                        // onbekend soort
    { type: 'device', x: 2, y: 0 },                        // zonder apparaat
    { type: 'device', ref: 'a1', x: 2, y: 0, w: 2, h: 1, extra: 'weg' },
  ] });
  assert.strictEqual(r.status, 200);
  r = await call(port, 'GET', '/api/state');
  assert.deepStrictEqual(r.json.layout.home, [{ type: 'clock', x: 0, y: 0, w: 2, h: 2, variant: 'digital' }, { type: 'device', x: 2, y: 0, w: 2, h: 1, ref: 'a1' }], 'alleen geldige tegels');
  assert.strictEqual(r.json.layout.custom, true);
  // Halve tegels: twee scènes in één vak, een derde overlapt, een halve klok wordt heel.
  r = await call(port, 'POST', '/api/layout', { home: [
    { type: 'device', ref: 's1', x: 0, y: 2, w: 1, h: 0.5 },
    { type: 'device', ref: 's2', x: 0, y: 2.5, w: 1, h: 0.5 },
    { type: 'device', ref: 's3', x: 0, y: 2.5, w: 1, h: 0.5 },   // overlapt s2
    { type: 'device', ref: 's4', x: 1, y: 2.5, w: 1, h: 1 },     // valt half buiten het raster
    { type: 'clock', x: 2, y: 0, w: 1, h: 0.5 },                 // alleen apparaten mogen half
  ] });
  assert.strictEqual(r.status, 200);
  r = await call(port, 'GET', '/api/state');
  assert.deepStrictEqual(r.json.layout.home, [
    { type: 'device', x: 0, y: 2, w: 1, h: 0.5, ref: 's1' },
    { type: 'device', x: 0, y: 2.5, w: 1, h: 0.5, ref: 's2' },
    { type: 'clock', x: 2, y: 0, w: 1, h: 1, variant: 'analog' },
  ], 'halve tegels');
  await call(port, 'POST', '/api/layout', { home: [
    { type: 'clock', variant: 'digital', x: 0, y: 0, w: 2, h: 2 },
    { type: 'device', ref: 'a1', x: 2, y: 0, w: 2, h: 1 },
  ] });
  /* Overstap: kamerschermen die aan stonden worden kamerknoppen op een scherm 'Kamers'. */
  r = await call(port, 'POST', '/api/layout', { screens: [{ key: 'clock', on: true }, { key: 'hb:Woonkamer', on: true }, { key: 'hb:Overig', on: false }] });
  r = await call(port, 'GET', '/api/state');
  assert.deepStrictEqual(r.json.layout.pages, [{ id: 'kamers', name: 'Kamers', tiles: [{ type: 'room', ref: 'hb:Woonkamer', x: 0, y: 0, w: 1, h: 1 }] }], 'oude kamerschermen worden kamerknoppen');
  r = await call(port, 'POST', '/api/layout', { pages: [
    { id: 'kamers', name: '  Beneden  ', tiles: [
      { type: 'room', ref: 'hb:Woonkamer', x: 0, y: 0, w: 2, h: 0.5 },
      { type: 'room', x: 1, y: 1, w: 1, h: 1 },                         // zonder kamer: weg
      { type: 'device', ref: 'a1', x: 0, y: 0.5, w: 1, h: 0.5 },
      { type: 'clock', x: 3, y: 2, w: 1, h: 1, variant: 'digital' },
    ] },
    { name: '', tiles: [] },
    { id: 'kamers', name: 'Dubbel', tiles: 'geen lijst' },
  ] });
  assert.strictEqual(r.status, 200);
  r = await call(port, 'GET', '/api/state');
  const pg = r.json.layout.pages;
  assert.strictEqual(pg.length, 3); assert.strictEqual(pg[0].name, 'Beneden'); assert.strictEqual(pg[1].name, 'Scherm 2');
  assert.ok(pg[1].id && pg[2].id && pg[2].id !== 'kamers', 'eigen id voor elk scherm');
  assert.deepStrictEqual(pg[0].tiles.map((t) => t.type + (t.ref ? ':' + t.ref : '') + '@' + t.x + ',' + t.y + ' ' + t.w + 'x' + t.h),
    ['room:hb:Woonkamer@0,0 2x0.5', 'device:a1@0,0.5 1x0.5', 'clock@3,2 1x1'], 'scherm-tegels opgeschoond');
  assert.deepStrictEqual(pg[2].tiles, []);
  assert.strictEqual((await call(port, 'POST', '/api/layout', { pages: 'x' })).status, 400);
  console.log('ok  schermen: kamerknoppen, eigen schermen, overstap van kamerschermen');
  assert.strictEqual((await call(port, 'POST', '/api/layout', { theme: 'roze' })).status, 400);
  // Weergave los van het thema
  assert.strictEqual(r.json.layout.mode, 'light', 'standaard licht');
  assert.strictEqual((await call(port, 'POST', '/api/layout', { mode: 'auto', darkFrom: '22:30', darkTo: '06:45' })).status, 200);
  assert.strictEqual((await call(port, 'POST', '/api/layout', { mode: 'schemer' })).status, 400);
  assert.strictEqual(r.json.layout.schedule, 'sun', 'standaard zon onder tot zon op, zoals iOS');
  assert.strictEqual((await call(port, 'POST', '/api/layout', { schedule: 'maan' })).status, 400);
  assert.strictEqual((await call(port, 'POST', '/api/layout', { darkFrom: '25:00' })).status, 400);
  assert.strictEqual((await call(port, 'POST', '/api/layout', { darkFrom: '08:00', darkTo: '08:00' })).status, 400);
  r = await call(port, 'GET', '/api/state');
  assert.deepStrictEqual([r.json.layout.mode, r.json.layout.darkFrom, r.json.layout.darkTo], ['auto', '22:30', '06:45'], 'weergave bewaard');
  assert.strictEqual((await call(port, 'POST', '/api/layout', { schedule: 'custom' })).status, 200);
  assert.strictEqual((await call(port, 'GET', '/api/state')).json.layout.schedule, 'custom');
  await call(port, 'POST', '/api/layout', { mode: 'light', schedule: 'sun', darkFrom: '21:00', darkTo: '07:00' });
  for (const th of ['eigen', 'donker', 'nacht']) assert.strictEqual((await call(port, 'POST', '/api/layout', { theme: th })).status, 400, th + ' bestaat niet meer');
  for (const th of ['bos', 'zand', 'oceaan', 'warm']) assert.strictEqual((await call(port, 'POST', '/api/layout', { theme: th })).status, 200, th);
  assert.strictEqual((await call(port, 'POST', '/api/background', { remove: true })).status, 404, 'eigen achtergrond is weg');
  assert.strictEqual((await call(port, 'GET', '/bg')).status, 404);
  r = await call(port, 'GET', '/api/state');
  assert.strictEqual(r.json.layout.theme, 'warm'); assert.strictEqual(r.json.bg, undefined);
  const saved = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  assert.strictEqual(saved.layout.home.length, 2, 'indeling bewaard in config.json');
  await call(port, 'POST', '/api/layout', { home: null, screens: [] });
  for (const pg of ['/editor', '/editor.js', '/setup']) assert.strictEqual((await call(port, 'GET', pg)).status, 200, pg);
  console.log('ok  indeling: controle, schermen, thema\'s en weergave');

  /* ---- Hue rechtstreeks ---- */
  r = await call(port, 'POST', '/api/setup', { hue: 'pair' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.hue.pairing.active, true);
  let done = false;
  for (let i = 0; i < 20 && !done; i++) {
    await new Promise((res2) => setTimeout(res2, 750));
    r = await call(port, 'GET', '/api/setup');
    done = r.json.hue.pairing && r.json.hue.pairing.done;
  }
  assert.ok(done, 'koppelen gelukt na knopdruk');
  assert.strictEqual(pairTries, 3, 'bleef vragen tot de knop ingedrukt was');
  assert.strictEqual(JSON.parse(fs.readFileSync(cfgFile, 'utf8')).hue.key, 'sleutel-123');
  assert.strictEqual(r.json.hue.paired, true); assert.strictEqual(r.json.hue.ok, true, JSON.stringify(r.json.hue));
  assert.ok(!JSON.stringify(r.json).includes('sleutel-123'), 'sleutel komt nooit terug naar de browser');
  console.log('ok  hue: koppelen wacht op de knop en bewaart de sleutel');

  await new Promise((res2) => setTimeout(res2, 2100)); // homebridge-cache laten verlopen
  r = await call(port, 'GET', '/api/state');
  const hr = r.json.rooms.filter((x) => x.key !== 'sonos');
  assert.deepStrictEqual(hr.map((x) => x.name), ['Zolderkamer', 'Beneden', 'Overig', 'Woonkamer']);
  assert.strictEqual(hr[1].zone, true); assert.strictEqual(hr[1].key, 'hue:zone:zn1');
  assert.strictEqual(hr[0].tiles.filter((t) => t.name === 'Gang spot 2')[0].room, 'Zolderkamer', 'kamer gaat voor zone');
  assert.deepStrictEqual(hr[0].tiles.map((t) => t.name), ['Alle lampen', 'Zolderkamer spot 1', 'Gang spot 2', 'Avond', 'Lezen']);
  const ht = {}; hr[0].tiles.forEach((t) => { ht[t.name] = t; });
  assert.strictEqual(ht['Zolderkamer spot 1'].ct, 53); assert.strictEqual(ht['Zolderkamer spot 1'].text, 'Uit');
  assert.strictEqual(ht['Gang spot 2'].level, 50); assert.strictEqual(ht['Gang spot 2'].ct, undefined);
  assert.strictEqual(ht['Alle lampen'].on, true); assert.strictEqual(ht['Alle lampen'].level, 60);
  assert.strictEqual(ht['Lezen'].on, true); assert.strictEqual(ht['Avond'].on, false); assert.strictEqual(ht['Lezen'].kind, 'scene');
  const overig = hr[2].tiles.map((t) => t.name);
  assert.ok(overig.indexOf('Hue lamp via HB') === -1, 'Hue-lamp niet dubbel via Homebridge');
  assert.ok(overig.indexOf('Thermostaat') !== -1, 'Homebridge-tegels blijven');
  const los = hr[2].tiles.filter((t) => t.name === 'Losse lamp')[0];
  assert.ok(los && los.fault && los.text === 'Geen contact', 'lamp zonder kamer en zonder verbinding');
  console.log('ok  hue: kamers, groep, scènes, kleurtemperatuur, storing, geen dubbele lampen');

  const set = (id, ch, value) => call(port, 'POST', '/api/set', { id, char: ch, value });
  assert.strictEqual((await set('hue:light:l1', 'on', true)).status, 200);
  assert.strictEqual((await set('hue:light:l1', 'brightness', 35)).status, 200);
  assert.strictEqual((await set('hue:light:l1', 'ct', 0)).status, 200);
  assert.strictEqual((await set('hue:light:l1', 'ct', 100)).status, 200);
  assert.strictEqual((await set('hue:group:g1', 'on', false)).status, 200);
  assert.strictEqual((await set('hue:scene:s1', 'recall', true)).status, 200);
  assert.strictEqual((await set('hue:light:l2', 'ct', 50)).status, 502, 'lamp zonder kleurtemperatuur');
  assert.strictEqual((await set('hue:light:g1', 'on', true)).status, 502, 'verkeerd soort id');
  assert.strictEqual((await set('hue:light:bestaat-niet', 'on', true)).status, 502);
  assert.deepStrictEqual(hueLog, [
    'light/l1 {"on":{"on":true}}',
    'light/l1 {"dimming":{"brightness":35}}',
    'light/l1 {"color_temperature":{"mirek":454}}',
    'light/l1 {"color_temperature":{"mirek":250}}',
    'grouped_light/g1 {"on":{"on":false}}',
    'scene/s1 {"recall":{"action":"active"}}',
  ]);
  console.log('ok  hue: schakelen, dimmen, kleurtemperatuur, kamer uit, scène');

  /* ---- lampgroepen ---- */
  assert.strictEqual((await call(port, 'POST', '/api/layout', { groups: [{ name: 'Spots', members: ['hue:light:l1'] }] })).status, 400, 'minstens twee lampen');
  assert.strictEqual((await call(port, 'POST', '/api/layout', { groups: [{ name: ' ', members: ['hue:light:l1', 'hue:light:l2'] }] })).status, 400, 'naam verplicht');
  r = await call(port, 'POST', '/api/layout', { groups: [{ name: 'A', members: ['hue:light:l1', 'hue:light:l2'] }, { name: 'B', members: ['hue:light:l1', 'hue:light:l3'] }] });
  assert.strictEqual(r.status, 400, 'een lamp in twee groepen');
  const homeBefore = (await call(port, 'GET', '/api/state')).json.layout.home;
  r = await call(port, 'POST', '/api/layout', { home: [], groups: [{ name: 'A', members: ['hue:light:l1'] }] });
  assert.strictEqual(r.status, 400);
  assert.deepStrictEqual((await call(port, 'GET', '/api/state')).json.layout.home, homeBefore, 'een fout laat het beginscherm ongemoeid');
  r = await call(port, 'POST', '/api/layout', { groups: [{ id: 'gabc123', name: 'Plafond spots', members: ['hue:light:l1', 'hue:light:l2', 'hue:light:l1', 'grp:x'] }] });
  assert.strictEqual(r.status, 200);
  await new Promise((res2) => setTimeout(res2, 2100));
  r = await call(port, 'GET', '/api/state');
  const zk = r.json.rooms.filter((x) => x.name === 'Zolderkamer')[0].tiles;
  assert.deepStrictEqual(zk.map((t) => t.name), ['Alle lampen', 'Plafond spots', 'Avond', 'Lezen'], 'groep staat op de plek van de lampen');
  const gt = zk[1];
  assert.ok(/^grp:/.test(gt.id) && gt.kind === 'light' && gt.levelChar === 'level' && gt.ctChar === 'ct', JSON.stringify(gt));
  assert.strictEqual(gt.id, 'grp:gabc123', 'id van de editor blijft staan');
  assert.ok(r.json.lights.some((x) => x.id === 'hue:light:l1'), 'losse lampen blijven kiesbaar voor groepen');
  assert.ok(!r.json.lights.some((x) => x.name === 'Alle lampen'), 'Hue-kamers niet in de groepenlijst');
  assert.deepStrictEqual(r.json.layout.groups.map((g) => g.members), [['hue:light:l1', 'hue:light:l2']]);
  hueLog.length = 0;
  assert.strictEqual((await set(gt.id, 'on', true)).status, 200);
  assert.strictEqual((await set(gt.id, 'level', 40)).status, 200);
  assert.strictEqual((await set(gt.id, 'ct', 0)).status, 200);
  assert.deepStrictEqual(hueLog.slice().sort(), [
    'light/l1 {"color_temperature":{"mirek":454}}', 'light/l1 {"dimming":{"brightness":40}}', 'light/l1 {"on":{"on":true}}',
    'light/l2 {"dimming":{"brightness":40}}', 'light/l2 {"on":{"on":true}}',
  ], 'elke lamp in de groep krijgt de opdracht (l2 heeft geen kleurtemperatuur)');
  assert.strictEqual((await set('grp:bestaatniet', 'on', true)).status, 502);
  await call(port, 'POST', '/api/layout', { groups: [] });
  console.log('ok  lampgroepen: als één lamp, schakelen naar alle lampen');

  r = await call(port, 'POST', '/api/setup', { hue: 'unpair' });
  assert.strictEqual(r.json.hue.paired, false);
  await new Promise((res2) => setTimeout(res2, 2100));
  r = await call(port, 'GET', '/api/state');
  assert.ok(r.json.rooms.some((x) => x.tiles.some((t) => t.name === 'Hue lamp via HB')), 'na ontkoppelen weer via Homebridge');
  console.log('ok  hue: ontkoppelen valt terug op Homebridge');

  /* ---- Apple TV ---- */
  const wait = (ms) => new Promise((res) => setTimeout(res, ms));
  r = await call(port, 'GET', '/api/setup');
  assert.strictEqual(r.json.atv.installed, true); assert.strictEqual(r.json.atv.device, null);
  assert.strictEqual((await call(port, 'GET', '/api/state')).json.atv, null, 'zonder koppeling geen Apple TV');
  assert.strictEqual((await call(port, 'POST', '/api/atv', { action: 'key', key: 'up' })).status, 502, 'niets gekoppeld');
  r = await call(port, 'POST', '/api/setup', { atv: 'scan' });
  assert.deepStrictEqual(r.json.result.map((d) => d.id), ['ATV1']);
  assert.strictEqual((await call(port, 'POST', '/api/setup', { atv: 'pin', pin: '1234' })).status, 400, 'eerst koppelen');
  r = await call(port, 'POST', '/api/setup', { atv: 'pair', device: 'ATV1', name: 'Woonkamer' });
  assert.strictEqual(r.json.atv.pairing.step, 'companion');
  assert.strictEqual((await call(port, 'POST', '/api/setup', { atv: 'pin', pin: '12a4' })).status, 400, 'alleen 4 cijfers');
  r = await call(port, 'POST', '/api/setup', { atv: 'pin', pin: '0000' });
  assert.strictEqual(r.status, 400, 'verkeerde code'); assert.ok(/nieuwe code/.test(r.json.error), 'na een fout start meteen een nieuwe koppeling');
  r = await call(port, 'GET', '/api/setup');
  assert.strictEqual(r.json.atv.pairing.step, 'companion', 'koppeling loopt nog');
  const twee = await Promise.all([call(port, 'POST', '/api/setup', { atv: 'pin', pin: '1234' }), call(port, 'POST', '/api/setup', { atv: 'pin', pin: '1234' })]);
  assert.deepStrictEqual(twee.map((x) => x.status).sort(), [200, 400], 'tweede gelijktijdige code wordt geweigerd');
  r = await call(port, 'POST', '/api/setup', { atv: 'cancel' });
  r = await call(port, 'POST', '/api/setup', { atv: 'pair', device: 'ATV1', name: 'Woonkamer' });
  r = await call(port, 'POST', '/api/setup', { atv: 'pin', pin: '1234' });
  assert.strictEqual(r.json.atv.pairing.step, 'airplay', 'tweede code voor AirPlay');
  r = await call(port, 'POST', '/api/setup', { atv: 'pin', pin: '5678' });
  assert.strictEqual(r.json.atv.pairing, null); assert.deepStrictEqual(r.json.atv.device, { id: 'ATV1', name: 'Woonkamer' });
  await wait(300);
  r = await call(port, 'GET', '/api/state');
  assert.strictEqual(r.json.atv.ok, true); assert.strictEqual(r.json.atv.title, 'Film'); assert.strictEqual(r.json.atv.app, 'Netflix');
  assert.ok(/^\/api\/atv\/art\?k=h1$/.test(r.json.atv.art), 'afbeelding');
  const art = await call(port, 'GET', r.json.atv.art);
  assert.strictEqual(art.status, 200); assert.strictEqual(art.type, 'image/jpeg');
  assert.strictEqual((await call(port, 'POST', '/api/atv', { action: 'key', key: 'up' })).status, 200);
  assert.strictEqual((await call(port, 'POST', '/api/atv', { action: 'launch', app: 'com.netflix.Netflix' })).status, 200);
  assert.strictEqual((await call(port, 'POST', '/api/atv', { action: 'key', key: 'rm -rf' })).status, 502, 'onbekende toets');
  r = await call(port, 'POST', '/api/layout', { home: [{ type: 'atv', x: 0, y: 0, w: 2, h: 1 }] });
  assert.strictEqual((await call(port, 'GET', '/api/state')).json.layout.home[0].type, 'atv', 'Apple TV-tegel op het beginscherm');
  await call(port, 'POST', '/api/layout', { home: null });
  assert.strictEqual(JSON.parse(fs.readFileSync(cfgFile, 'utf8')).atv.id, 'ATV1', 'koppeling bewaard');
  r = await call(port, 'POST', '/api/setup', { atv: 'unpair' });
  assert.strictEqual(r.json.atv.device, null);
  r = await call(port, 'GET', '/api/state');
  assert.strictEqual(r.json.atv, null);
  console.log('ok  apple tv: zoeken, koppelen in twee stappen, bediening, afbeelding, ontkoppelen');

  /* ---- Homebridge-webinterface die de bridge kwijt is ---- */
  forgotten = true; nudges = [];
  await new Promise((res) => setTimeout(res, 2100)); // cache verlopen
  r = await call(port, 'GET', '/api/state');
  for (let i = 0; i < 20 && !nudges.length; i++) await new Promise((res) => setTimeout(res, 100));
  assert.strictEqual(nudges.length, 1, 'paneel laat de webinterface opnieuw zoeken');
  assert.ok(nudges[0].token && nudges[0].token === nudges[0].auth, 'met het eigen token');
  await new Promise((res) => setTimeout(res, 300));
  r = await call(port, 'GET', '/api/state');
  assert.ok(r.json.rooms.some((x) => x.tiles.some((t) => t.id === 'a8')), 'thermostaat weer terug');
  forgotten = true;
  await new Promise((res) => setTimeout(res, 2100));
  await call(port, 'GET', '/api/state');
  await new Promise((res) => setTimeout(res, 300));
  assert.strictEqual(nudges.length, 1, 'hooguit eens per 2 minuten');
  forgotten = false;
  console.log('ok  homebridge: webinterface die de bridge kwijt is, wordt opnieuw aan het zoeken gezet');

  /* ---- melding als Homebridge een apparaat van een scherm niet meer doorgeeft ---- */
  await call(port, 'POST', '/api/layout', { home: [{ type: 'device', ref: 'a1', x: 0, y: 0, w: 1, h: 1 }] });
  await new Promise((res) => setTimeout(res, 2100));
  r = await call(port, 'GET', '/api/state');
  assert.strictEqual(r.json.homebridge.missing, undefined, 'alles aanwezig: geen melding');
  broken = true;
  await new Promise((res) => setTimeout(res, 2100));
  r = await call(port, 'GET', '/api/state');
  const ms = r.json.homebridge.missing;
  assert.ok(ms, 'melding');
  assert.deepStrictEqual([ms.names, ms.unknown, ms.count, ms.reached], [['Leeslamp'], 0, 1, true]);
  broken = false;
  await new Promise((res) => setTimeout(res, 2100));
  r = await call(port, 'GET', '/api/state');
  assert.strictEqual(r.json.homebridge.missing, undefined, 'weer terug: melding weg');
  await call(port, 'POST', '/api/layout', { home: null });
  console.log('ok  homebridge: melding als een apparaat van een scherm wegvalt');

  r = await call(port, 'GET', '/');
  assert.strictEqual(r.status, 200);
  r = await call(port, 'GET', '/../server.js');
  assert.strictEqual(r.status, 404);
  console.log('ok  statische bestanden');

  /* ---- weerbericht en wereldklok ---- */
  for (let i = 0; i < 30 && !(r = await call(port, 'GET', '/api/state')).json.weather; i++) await new Promise((res2) => setTimeout(res2, 100));
  assert.ok(/forecast_days=7/.test(meteoUrl) || /search/.test(meteoUrl), meteoUrl);
  assert.deepStrictEqual(r.json.weather, { temp: 6, text: 'Helder', night: true, wind: 13, max: 10, min: 2, sunrise: '08:12', sunset: '16:38' }, 'overzicht blijft klein');
  r = await call(port, 'GET', '/api/weather');
  const wd = r.json.weather;
  assert.strictEqual(r.json.place, 'Utrecht (NL)');
  assert.deepStrictEqual(wd.now, { temp: 6, feels: 3, hum: 88, wind: 13, gust: 30, dir: 230, mm: 0, text: 'Helder', night: true });
  assert.strictEqual(wd.hours.length, 25);
  assert.deepStrictEqual(wd.hours[0], { t: '21:00', temp: 21, pop: 40, text: 'Lichte regen', night: true }, 'begint bij het huidige uur');
  assert.strictEqual(wd.hours[24].t, '21:00');
  assert.deepStrictEqual(wd.rain.map((x) => x.t), ['21:15', '21:30', '21:45', '22:00', '22:15', '22:30', '22:45', '23:00'], 'regen in kwartieren vanaf nu');
  assert.deepStrictEqual(wd.rain.map((x) => x.mm), [0, 0, 0.3, 1.2, 0.5, 0, 0, 0]);
  assert.strictEqual(wd.days.length, 7);
  assert.deepStrictEqual(wd.days[1], { date: '2026-11-24', max: 8, min: 3, pop: 90, mm: 6, wind: 30, uv: 0, sunrise: '08:12', sunset: '16:38', text: 'Lichte regen', night: false });
  assert.deepStrictEqual(r.json.weather.days[0].text, 'Bewolkt');
  console.log('ok  weerbericht: nu, 24 uur, regen per kwartier, 7 dagen');

  r = await call(port, 'GET', '/api/state');
  assert.deepStrictEqual(r.json.clocks.map((c) => c.name), ['Londen', 'New York', 'Tokio', 'Sydney'], 'standaardsteden');
  assert.strictEqual(r.json.clocks[2].off, 540, 'Tokio is UTC+9');
  r = await call(port, 'POST', '/api/setup', { clock: 'remove', index: 2 });
  assert.deepStrictEqual(r.json.clocks.map((c) => c.name), ['Londen', 'New York', 'Sydney']);
  r = await call(port, 'POST', '/api/setup', { clock: 'add', name: 'Tokio' });
  assert.deepStrictEqual(r.json.clocks.map((c) => c.name), ['Londen', 'New York', 'Sydney', 'Tokio'], 'stad gevonden met tijdzone');
  r = await call(port, 'POST', '/api/setup', { clock: 'move', index: 3, dir: -1 });
  assert.deepStrictEqual(r.json.clocks.map((c) => c.name), ['Londen', 'New York', 'Tokio', 'Sydney']);
  assert.strictEqual((await call(port, 'POST', '/api/setup', { clock: 'add', name: 'Nergenshuizen' })).status >= 400, true, 'onbekende stad');
  assert.strictEqual((await call(port, 'POST', '/api/setup', { clock: 'move', index: 0, dir: -1 })).status >= 400, true);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(cfgFile, 'utf8')).clocks.map((c) => c.tz), ['Europe/London', 'America/New_York', 'Asia/Tokyo', 'Australia/Sydney'], 'bewaard in config.json');
  console.log('ok  wereldklok: tijdzones, toevoegen, verplaatsen, weghalen');

  r = await call(port, 'POST', '/api/clientlog', { where: 'render', msg: 'x is undefined', face: 'music', stack: 'at render' });
  assert.strictEqual(r.status, 200);
  for (let i = 0; i < 40; i++) await call(port, 'POST', '/api/clientlog', { where: 'test', msg: 'nr ' + i });
  r = await call(port, 'GET', '/api/clientlog');
  assert.strictEqual(r.json.log.length, 30, 'hooguit 30 meldingen bewaard');
  assert.strictEqual(r.json.log[29].msg, 'nr 39');
  console.log('ok  foutmeldingen van het paneel komen in het logboek');

  app.server.close(); hbMock.close(); sonosMock.close(); hueMock.close(); meteoMock.close(); tuneinMock.close();
  console.log('\nAlle tests geslaagd.');
})().catch((e) => { console.error('MISLUKT:', e); process.exit(1); });
