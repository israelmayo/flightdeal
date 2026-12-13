// Pulls cheap prices from Travelpayouts (Aviasales Data API) for every origin in config.json,
// keeps the cheapest flight per (destination, month, airline), stores daily price history,
// and writes:
//   public/data/index.json        – origins list + metadata
//   public/data/o/<ORIGIN>.json   – flights for one origin
//
// Run:  TP_TOKEN=xxx TP_MARKER=123456 [HISTORY_DIR=data/history] node scripts/fetch-prices.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hebrewNames } from './hebrew-names.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'config.json'), 'utf8'));
const TOKEN = process.env.TP_TOKEN;
const MARKER = process.env.TP_MARKER || '';
const HISTORY_DIR = path.resolve(ROOT, process.env.HISTORY_DIR || 'data/history');
const OUT_DIR = path.join(ROOT, 'public', 'data');

if (!TOKEN) {
  console.error('Missing TP_TOKEN environment variable (Travelpayouts API token).');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 86400000;
const todayNum = Math.floor(Date.now() / DAY); // history dates are stored as day numbers (compact)

// ---------- API ----------
async function pricesForDates(params) {
  const url = new URL('https://api.travelpayouts.com/aviasales/v3/prices_for_dates');
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  }
  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await fetch(url, { headers: { 'X-Access-Token': TOKEN } });
    if (res.status === 429 || res.status >= 500) {
      await sleep(2000 * attempt);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = await res.json();
    if (json.success === false) throw new Error(json.error || 'API returned success=false');
    return Array.isArray(json.data) ? json.data : [];
  }
  throw new Error('Too many retries (rate limit / server errors)');
}

async function loadRef(kind) {
  // The Hebrew reference files have name=null, so English is used (countries are translated in the browser).
  try {
    const res = await fetch(`https://api.travelpayouts.com/data/en/${kind}.json`);
    if (res.ok) return await res.json();
  } catch { /* fall through */ }
  console.warn(`Could not load ${kind}.json – names will fall back to codes.`);
  return [];
}

// ---------- helpers ----------
function monthsAhead(n) {
  const out = [];
  const d = new Date();
  d.setUTCDate(1);
  for (let i = 0; i < n; i++) {
    out.push(d.toISOString().slice(0, 7));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function tagsFor(f) {
  const tags = [];
  if (f.transfers === 0 && (f.returnTransfers ?? 0) === 0) tags.push('direct');
  if (f.price <= cfg.cheapThreshold) tags.push('cheap');
  if (f.discount != null && f.discount >= 0.5) tags.push('hot');
  if (f.returnDate) {
    const dow = new Date(f.departDate).getUTCDay(); // 4=Thu 5=Fri
    const len = Math.round((new Date(f.returnDate) - new Date(f.departDate)) / DAY);
    if ((dow === 4 || dow === 5) && len >= 2 && len <= 4) tags.push('weekend');
  }
  return tags;
}

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}

// ---------- main ----------
const [cities, countries, airlines, airports] = await Promise.all([loadRef('cities'), loadRef('countries'), loadRef('airlines'), loadRef('airports')]);
const nameOf = (x) => x?.name || x?.name_translations?.en || null;
const cityMap = new Map(cities.map((c) => [c.code, c]));
const countryMap = new Map(countries.map((c) => [c.code, nameOf(c)]));
const airlineMap = new Map(airlines.map((a) => [a.code, nameOf(a)]));

const months = monthsAhead(cfg.monthsAhead);
await fs.mkdir(HISTORY_DIR, { recursive: true });
await fs.rm(path.join(OUT_DIR, 'o'), { recursive: true, force: true });
await fs.mkdir(path.join(OUT_DIR, 'o'), { recursive: true });

const originsOut = [];
const perOrigin = []; // [origin, flights] – written after Hebrew names are added
let total = 0, totalDeals = 0;

for (const origin of cfg.origins) {
  // 1) Fetch: cheapest flights per month (several pages so more airlines per destination show up).
  const best = new Map(); // dest|month|airline -> cheapest item
  for (const month of months) {
    for (let page = 1; page <= cfg.pagesPerMonth; page++) {
      let data = [];
      try {
        data = await pricesForDates({
          origin, departure_at: month, unique: false, sorting: 'price', direct: false,
          one_way: !cfg.roundTrip, currency: cfg.currency, limit: 1000, page,
        });
      } catch (err) {
        console.warn(`${origin} ${month} p${page}: ${err.message}`);
      }
      for (const it of data) {
        if (!it.destination || !it.price || !it.departure_at) continue;
        const key = `${it.destination}|${month}|${it.airline || '??'}`;
        const cur = best.get(key);
        if (!cur || it.price < cur.price) best.set(key, { ...it, month });
      }
      await sleep(250);
      if (data.length < 1000) break;
    }
  }
  console.log(`${origin}: ${best.size} routes`);
  if (!best.size) continue;

  // 2) History: one point per day per key (the day's minimum), pruned to historyDays.
  const histFile = path.join(HISTORY_DIR, `${origin}.json`);
  const history = await readJson(histFile, {});
  for (const [key, it] of best) {
    const pts = history[key] || [];
    const last = pts[pts.length - 1];
    if (last && last[0] === todayNum) last[1] = Math.min(last[1], Math.round(it.price));
    else pts.push([todayNum, Math.round(it.price)]);
    history[key] = pts;
  }
  for (const key of Object.keys(history)) {
    history[key] = history[key].filter((p) => p[0] > todayNum - cfg.historyDays);
    if (!history[key].length) delete history[key];
  }
  await fs.writeFile(histFile, JSON.stringify(history));

  // Fallback baseline: same destination + airline across the other months in this run.
  const byDestAirline = new Map();
  for (const it of best.values()) {
    const k = `${it.destination}|${it.airline}`;
    if (!byDestAirline.has(k)) byDestAirline.set(k, []);
    byDestAirline.get(k).push(it.price);
  }

  // 3) Build flights + deal detection.
  const flights = [];
  for (const [key, it] of best) {
    const prior = (history[key] || []).filter((p) => p[0] !== todayNum).map((p) => p[1]);
    let baseline = null, baselineSource = null;
    if (prior.length >= cfg.minHistoryPoints) {
      baseline = median(prior); baselineSource = 'history';
    } else {
      const others = byDestAirline.get(`${it.destination}|${it.airline}`) || [];
      if (others.length >= 3) { baseline = median(others); baselineSource = 'months'; }
    }
    const discount = baseline ? Math.max(0, 1 - it.price / baseline) : null;
    const dc = cityMap.get(it.destination);
    const f = {
      destination: it.destination,
      destName: nameOf(dc) || it.destination,
      country: countryMap.get(dc?.country_code) || dc?.country_code || '',
      countryCode: dc?.country_code || null,
      departDate: it.departure_at.slice(0, 10),
      returnDate: it.return_at ? it.return_at.slice(0, 10) : null,
      price: Math.round(it.price),
      baseline: baseline ? Math.round(baseline) : null,
      baselineSource,
      discount: discount != null ? Math.round(discount * 100) / 100 : null,
      transfers: it.transfers ?? null,
      returnTransfers: it.return_transfers ?? null,
      airline: it.airline || null,
      airlineName: airlineMap.get(it.airline) || it.airline || null,
    };
    f.deal = f.discount != null && f.discount >= cfg.minDiscount;
    f.tags = tagsFor(f);
    flights.push(f);
  }

  const deals = flights.filter((f) => f.deal).length;
  total += flights.length; totalDeals += deals;
  perOrigin.push([origin, flights]);
  const oc = cityMap.get(origin);
  originsOut.push({
    code: origin, name: nameOf(oc) || origin, countryCode: oc?.country_code || null,
    lat: oc?.coordinates?.lat ?? null, lon: oc?.coordinates?.lon ?? null,
    flights: flights.length, deals,
  });
}

// Hebrew names (cached on the data branch, so only new cities are looked up).
const he = await hebrewNames(
  [...cfg.origins, ...perOrigin.flatMap(([, fl]) => fl.map((f) => f.destination))], cityMap, airports, HISTORY_DIR);
for (const o of originsOut) o.nameHe = he[o.code] || null;
await fs.writeFile(path.join(OUT_DIR, 'names-he.json'), JSON.stringify(Object.fromEntries(Object.entries(he).filter(([, v]) => v))));
for (const [origin, flights] of perOrigin) {
  for (const f of flights) f.nameHe = he[f.destination] || null;
  await fs.writeFile(path.join(OUT_DIR, 'o', `${origin}.json`), JSON.stringify({ origin, flights }));
}

await fs.writeFile(path.join(OUT_DIR, 'index.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  currency: cfg.currency,
  roundTrip: cfg.roundTrip,
  minDiscount: cfg.minDiscount,
  marker: MARKER,
  origins: originsOut,
}));
console.log(`Done: ${originsOut.length} origins, ${total} flights, ${totalDeals} deals.`);

if (!total) {
  console.error('No flights returned – check the token and the origins in config.json.');
  process.exit(1);
}
