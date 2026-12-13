// Pulls the cheapest prices from Travelpayouts (Aviasales Data API), stores price history,
// and builds public/data/deals.json for the frontend.
//
// Run:  TP_TOKEN=xxx TP_MARKER=123456 node scripts/fetch-prices.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'config.json'), 'utf8'));
const TOKEN = process.env.TP_TOKEN;
const MARKER = process.env.TP_MARKER || '';

if (!TOKEN) {
  console.error('Missing TP_TOKEN environment variable (Travelpayouts API token).');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = new Date().toISOString().slice(0, 10);

// ---------- API ----------
async function pricesForDates(params) {
  const url = new URL('https://api.travelpayouts.com/aviasales/v3/prices_for_dates');
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  }
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(url, { headers: { 'X-Access-Token': TOKEN } });
    if (res.status === 429 || res.status >= 500) {
      await sleep(1500 * attempt);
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
  // Reference data (city / country / airline names). The Hebrew files have name=null, so use English.
  for (const lang of ['en']) {
    try {
      const res = await fetch(`https://api.travelpayouts.com/data/${lang}/${kind}.json`);
      if (!res.ok) continue;
      const arr = await res.json();
      if (Array.isArray(arr) && arr.length) return arr;
    } catch { /* try next */ }
  }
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

function daysBetween(a, b) {
  return Math.round((new Date(b) - new Date(a)) / 86400000);
}

function buildLink(item) {
  if (!item.link) return null;
  const u = new URL(item.link, 'https://www.aviasales.com');
  if (MARKER) u.searchParams.set('marker', MARKER);
  return u.toString();
}

function tagsFor(f) {
  const tags = [];
  if (f.transfers === 0 && (f.returnTransfers ?? 0) === 0) tags.push('direct');
  if (f.price <= cfg.cheapThreshold) tags.push('cheap');
  if (f.discount != null && f.discount >= 0.5) tags.push('hot');
  if (f.returnDate) {
    const dow = new Date(f.departDate).getUTCDay(); // 4=Thu 5=Fri
    const len = daysBetween(f.departDate, f.returnDate);
    if ((dow === 4 || dow === 5) && len >= 2 && len <= 4) tags.push('weekend');
  }
  return tags;
}

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}

// ---------- main ----------
const [cities, countries, airlines] = await Promise.all([
  loadRef('cities'), loadRef('countries'), loadRef('airlines'),
]);
const nameOf = (x) => x?.name || x?.name_translations?.en || null;
const cityMap = new Map(cities.map((c) => [c.code, c]));
const countryMap = new Map(countries.map((c) => [c.code, nameOf(c)]));
const airlineMap = new Map(airlines.map((a) => [a.code, a.name || a.name_translations?.en]));

const months = monthsAhead(cfg.monthsAhead);
const allFlights = [];
const originsOut = [];
const cutoff = new Date(Date.now() - cfg.historyDays * 86400000).toISOString().slice(0, 10);

for (const origin of cfg.origins) {
  const oc = cityMap.get(origin);
  originsOut.push({
    code: origin,
    name: nameOf(oc) || origin,
    lat: oc?.coordinates?.lat ?? null,
    lon: oc?.coordinates?.lon ?? null,
  });

  const histFile = path.join(ROOT, 'data', 'history', `${origin}.json`);
  const history = await readJson(histFile, {});
  const snapshot = []; // flights found in this run for this origin

  for (const month of months) {
    try {
      const data = await pricesForDates({
        origin,
        departure_at: month,
        unique: true,
        sorting: 'price',
        direct: false,
        one_way: !cfg.roundTrip,
        currency: cfg.currency,
        limit: 1000,
        page: 1,
      });
      console.log(`${origin} ${month}: ${data.length} results`);
      for (const it of data) {
        if (!it.destination || !it.price || !it.departure_at) continue;
        snapshot.push({ ...it, month });
      }
    } catch (err) {
      console.warn(`${origin} ${month}: ${err.message}`);
    }
    await sleep(300);
  }

  // Update history: one point per day per (destination, month) – the day's minimum.
  for (const it of snapshot) {
    const key = `${it.destination}|${it.month}`;
    const pts = history[key] || [];
    const todayPt = pts.find((p) => p[0] === today);
    if (todayPt) todayPt[1] = Math.min(todayPt[1], it.price);
    else pts.push([today, it.price]);
    history[key] = pts;
  }
  for (const key of Object.keys(history)) {
    history[key] = history[key].filter((p) => p[0] >= cutoff);
    if (!history[key].length) delete history[key];
  }
  await fs.writeFile(histFile, JSON.stringify(history));

  // Prices per destination across months in this snapshot (fallback baseline).
  const byDest = new Map();
  for (const it of snapshot) {
    if (!byDest.has(it.destination)) byDest.set(it.destination, []);
    byDest.get(it.destination).push(it.price);
  }

  for (const it of snapshot) {
    const prior = (history[`${it.destination}|${it.month}`] || [])
      .filter((p) => p[0] !== today)
      .map((p) => p[1]);
    let baseline = null;
    let baselineSource = null;
    if (prior.length >= cfg.minHistoryPoints) {
      baseline = median(prior);
      baselineSource = 'history';
    } else {
      const others = byDest.get(it.destination) || [];
      if (others.length >= 3) {
        baseline = median(others);
        baselineSource = 'months';
      }
    }
    const discount = baseline && baseline > it.price ? 1 - it.price / baseline : baseline ? 0 : null;

    const dc = cityMap.get(it.destination);
    const f = {
      origin,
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
      duration: it.duration ?? null,
      link: buildLink(it),
    };
    f.deal = f.discount != null && f.discount >= cfg.minDiscount;
    f.tags = tagsFor(f);
    allFlights.push(f);
  }
}

const out = {
  generatedAt: new Date().toISOString(),
  currency: cfg.currency,
  roundTrip: cfg.roundTrip,
  minDiscount: cfg.minDiscount,
  origins: originsOut,
  flights: allFlights,
};
await fs.mkdir(path.join(ROOT, 'public', 'data'), { recursive: true });
await fs.writeFile(path.join(ROOT, 'public', 'data', 'deals.json'), JSON.stringify(out));
console.log(`Done: ${allFlights.length} flights, ${allFlights.filter((f) => f.deal).length} deals.`);

if (!allFlights.length) {
  console.error('No flights returned – check the token and the origins in config.json.');
  process.exit(1);
}
