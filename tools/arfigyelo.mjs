// Ár-figyelő híd a karácsonyi ajándéktervezőhöz.
//  export : Firebase → az "Ötlet" állapotú idei ajándékok listája → arfigyelo/lista.enc  (GitHub Action, KARI_KOD + ARF_KULCS)
//  merge  : arfigyelo/arak.enc → az ajándékok auto* mezői a Firebase-ben               (GitHub Action, KARI_KOD + ARF_KULCS)
//  lista  : arfigyelo/lista.enc visszafejtése a képernyőre                              (Claude ütemezett feladat, ARF_KULCS)
//  arak <fajl.json> : találatok titkosítása → arfigyelo/arak.enc                       (Claude ütemezett feladat, ARF_KULCS)
// A repó nyilvános: ide csak az erős, véletlen ARF_KULCS-csal titkosított adat kerül.
import fs from 'node:fs';
const { subtle } = globalThis.crypto;
const te = new TextEncoder(), td = new TextDecoder();
const DB = 'https://teglarol-teglara-voting-default-rtdb.europe-west1.firebasedatabase.app/ajandek';
const LISTA = 'arfigyelo/lista.enc', ARAK = 'arfigyelo/arak.enc';
const b64 = u8 => Buffer.from(u8).toString('base64'), unb64 = s => new Uint8Array(Buffer.from(s, 'base64'));
const hex = buf => Buffer.from(buf).toString('hex');
const need = n => { const v = process.env[n]; if (!v) { console.error(`Hiányzó környezeti változó: ${n}`); process.exit(2); } return v; };

async function codeKey(code) {           // ugyanaz, mint az oldalon (PBKDF2 → AES-GCM)
  const base = await subtle.importKey('raw', te.encode(code), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', salt: te.encode('ajandek-kdf-2026'), iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const arfKey = () => subtle.importKey('raw', unb64(need('ARF_KULCS')), 'AES-GCM', false, ['encrypt', 'decrypt']);
async function enc(key, obj) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(obj)))); const o = new Uint8Array(12 + ct.length); o.set(iv); o.set(ct, 12); return b64(o); }
async function dec(key, s) { const u = unb64(s); return JSON.parse(td.decode(await subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, key, u.subarray(12)))); }
const seasonYear = d => (d.getMonth() === 0 && d.getDate() <= 6) ? d.getFullYear() - 1 : d.getFullYear();

async function fb(method, path, body) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(`${DB}/${path}.json`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { if (i === 2) throw e; await new Promise(r => setTimeout(r, 1500 * (i + 1))); }
  }
}
async function fbCtx() {
  const code = need('KARI_KOD').trim().toLowerCase();
  const path = hex(await subtle.digest('SHA-256', te.encode('ajandek-path|' + code))).slice(0, 32);
  return { key: await codeKey(code), path };
}

async function exportList() {
  const { key, path } = await fbCtx();
  const tree = await fb('GET', `${path}/persons`) || {};
  const cur = seasonYear(new Date()), items = [];
  for (const [pid, p] of Object.entries(tree)) {
    let name = ''; try { name = (await dec(key, p.d)).name; } catch { continue; }
    for (const [gid, gEnc] of Object.entries(p.gifts || {})) {
      let g; try { g = await dec(key, gEnc); } catch { continue; }
      const y = +(g.year || seasonYear(new Date(g.created || Date.now())));
      const grp = g.group && Array.isArray(g.group.m) && g.group.m.length > 1 ? g.group : null;
      if (grp && !(grp.m[0][0] === pid && grp.m[0][1] === gid)) continue;   // közös ajándék: csak egyszer keressük
      if (g.status === 'otlet' && y === cur && g.title) items.push({ pid, gid, title: g.title, price: grp ? (grp.total ?? '') : (g.price ?? ''), link: g.link || '', kinek: name + (grp ? ' (közös)' : '') });
    }
  }
  fs.mkdirSync('arfigyelo', { recursive: true });
  fs.writeFileSync(LISTA, await enc(await arfKey(), { exported: new Date().toISOString(), items }));
  console.log(`Exportálva: ${items.length} ötlet`);
}

async function mergePrices() {
  if (!fs.existsSync(ARAK)) { console.log('Nincs arak.enc – nincs mit beolvasztani.'); return; }
  const data = await dec(await arfKey(), fs.readFileSync(ARAK, 'utf8').trim());
  const { key, path } = await fbCtx(); let n = 0;
  for (const r of data.results || []) {
    if (!r.pid || !r.gid || !(+r.price > 0) || !r.at) continue;
    const gEnc = await fb('GET', `${path}/persons/${r.pid}/gifts/${r.gid}`);
    if (!gEnc) continue;                                   // időközben törölt ajándék
    const g = await dec(key, gEnc);
    if ((g.autoAt || 0) >= r.at) continue;                 // csak újabb találat írhat felül
    Object.assign(g, { autoPrice: +r.price, autoShop: r.shop || '', autoUrl: /^https?:\/\//i.test(r.url || '') ? r.url : '', autoAt: r.at, autoNote: r.note || '' });
    const val = await enc(key, g), upd = { [`${r.pid}/gifts/${r.gid}`]: val };
    if (g.group && Array.isArray(g.group.m)) for (const [pp, gg] of g.group.m) if (await fb('GET', `${path}/persons/${pp}/gifts/${gg}`)) upd[`${pp}/gifts/${gg}`] = val;   // közös: minden MEGLÉVŐ másolat (törölt nem éled újra)
    await fb('PATCH', `${path}/persons`, upd);
    n++;
  }
  console.log(`Beolvasztva: ${n} ár`);
}

const [mode, arg] = process.argv.slice(2);
if (mode === 'export') await exportList();
else if (mode === 'merge') await mergePrices();
else if (mode === 'lista') { const d = await dec(await arfKey(), fs.readFileSync(LISTA, 'utf8').trim()); console.log(JSON.stringify(d, null, 2)); }
else if (mode === 'arak') {
  const res = JSON.parse(fs.readFileSync(arg, 'utf8'));
  const results = (Array.isArray(res) ? res : res.results).map(r => ({ ...r, at: r.at || Date.now() }));
  fs.writeFileSync(ARAK, await enc(await arfKey(), { written: new Date().toISOString(), results }));
  console.log(`Titkosítva: ${results.length} találat → ${ARAK}`);
}
else { console.error('Használat: node tools/arfigyelo.mjs export|merge|lista|arak <fajl.json>'); process.exit(1); }
