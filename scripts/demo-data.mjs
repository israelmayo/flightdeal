// Generates sample data so the site can be previewed without an API token.
// Run: node scripts/demo-data.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const dests = [
  ['ATH', 'אתונה', 'יוון', 220], ['LCA', 'לרנקה', 'קפריסין', 160], ['RHO', 'רודוס', 'יוון', 260],
  ['ROM', 'רומא', 'איטליה', 330], ['MIL', 'מילאנו', 'איטליה', 300], ['BCN', 'ברצלונה', 'ספרד', 380],
  ['MAD', 'מדריד', 'ספרד', 390], ['PAR', 'פריז', 'צרפת', 420], ['LON', 'לונדון', 'בריטניה', 450],
  ['BER', 'ברלין', 'גרמניה', 360], ['PRG', 'פראג', "צ'כיה", 310], ['BUD', 'בודפשט', 'הונגריה', 250],
  ['VIE', 'וינה', 'אוסטריה', 340], ['AMS', 'אמסטרדם', 'הולנד', 430], ['BUH', 'בוקרשט', 'רומניה', 210],
  ['SOF', 'סופיה', 'בולגריה', 230], ['TBS', 'טביליסי', 'גאורגיה', 290], ['BAK', 'באקו', "אזרבייג'ן", 330],
  ['DXB', 'דובאי', 'איחוד האמירויות', 350], ['BKK', 'בנגקוק', 'תאילנד', 780], ['NYC', 'ניו יורק', 'ארה"ב', 950],
  ['LIS', 'ליסבון', 'פורטוגל', 470], ['KRK', 'קרקוב', 'פולין', 240], ['IST', 'איסטנבול', 'טורקיה', 280],
];
const airlines = [['LY', 'El Al'], ['W6', 'Wizz Air'], ['FR', 'Ryanair'], ['A3', 'Aegean'], ['IZ', 'Arkia'], ['6H', 'Israir']];

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const flights = [];
const start = new Date();

for (let m = 0; m < 6; m++) {
  for (const [code, name, country, typical] of dests) {
    if (Math.random() < 0.15) continue;
    const depart = new Date(start.getFullYear(), start.getMonth() + m, Math.floor(rnd(1, 28)));
    if (depart < start) depart.setDate(start.getDate() + Math.floor(rnd(3, 20)));
    const len = Math.floor(rnd(2, 10));
    const ret = new Date(depart); ret.setDate(depart.getDate() + len);
    const isDeal = Math.random() < 0.3;
    const price = Math.round(typical * (isDeal ? rnd(0.35, 0.74) : rnd(0.8, 1.25)));
    const baseline = Math.round(typical * rnd(0.95, 1.05));
    const discount = baseline > price ? Math.round((1 - price / baseline) * 100) / 100 : 0;
    const [al, alName] = pick(airlines);
    const transfers = typical > 600 ? 1 : Math.random() < 0.7 ? 0 : 1;
    const f = {
      origin: 'TLV', destination: code, destName: name, country,
      departDate: depart.toISOString().slice(0, 10), returnDate: ret.toISOString().slice(0, 10),
      price, baseline, baselineSource: 'history', discount,
      transfers, returnTransfers: transfers, airline: al, airlineName: alName,
      duration: Math.round(rnd(120, 900)),
      link: `https://www.aviasales.com/search/TLV${code}`,
    };
    f.deal = discount >= 0.25;
    const tags = [];
    if (transfers === 0) tags.push('direct');
    if (price <= 150) tags.push('cheap');
    if (discount >= 0.5) tags.push('hot');
    const dow = depart.getDay();
    if ((dow === 4 || dow === 5) && len <= 4) tags.push('weekend');
    f.tags = tags;
    flights.push(f);
  }
}

const out = {
  generatedAt: new Date().toISOString(), currency: 'usd', roundTrip: true, minDiscount: 0.25, demo: true,
  origins: [{ code: 'TLV', name: 'תל אביב', lat: 32.0114, lon: 34.8867 }],
  flights,
};
await fs.mkdir(path.join(ROOT, 'public', 'data'), { recursive: true });
await fs.writeFile(path.join(ROOT, 'public', 'data', 'deals.json'), JSON.stringify(out));
console.log(`Demo data: ${flights.length} flights, ${flights.filter((f) => f.deal).length} deals.`);
