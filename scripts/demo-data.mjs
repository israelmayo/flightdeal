// Generates sample data (same format as fetch-prices.mjs) so the site can be previewed without a token.
// Run: node scripts/demo-data.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'data');

const dests = [
  ['ATH', 'Athens', 'GR', 220], ['LCA', 'Larnaca', 'CY', 160], ['RHO', 'Rhodes', 'GR', 260],
  ['ROM', 'Rome', 'IT', 330], ['MIL', 'Milan', 'IT', 300], ['BCN', 'Barcelona', 'ES', 380],
  ['PAR', 'Paris', 'FR', 420], ['LON', 'London', 'GB', 450], ['BER', 'Berlin', 'DE', 360],
  ['PRG', 'Prague', 'CZ', 310], ['BUD', 'Budapest', 'HU', 250], ['TBS', 'Tbilisi', 'GE', 290],
  ['DXB', 'Dubai', 'AE', 350], ['BKK', 'Bangkok', 'TH', 780], ['NYC', 'New York', 'US', 950],
];
const HE = {"ATH": "אתונה", "LCA": "לרנקה", "RHO": "רודוס", "ROM": "רומא", "MIL": "מילאנו", "BCN": "ברצלונה", "PAR": "פריז", "LON": "לונדון", "BER": "ברלין", "PRG": "פראג", "BUD": "בודפשט", "TBS": "טביליסי", "DXB": "דובאי", "BKK": "בנגקוק", "NYC": "ניו יורק"};
const airlines = [['LY', 'El Al'], ['W6', 'Wizz Air'], ['FR', 'Ryanair'], ['A3', 'Aegean'], ['IZ', 'Arkia'], ['6H', 'Israir']];
const rnd = (a, b) => a + Math.random() * (b - a);
const flights = [];
const now = new Date();

for (let m = 0; m < 6; m++) {
  for (const [code, name, cc, typical] of dests) {
    for (const [al, alName] of airlines) {
      if (Math.random() < 0.5) continue;
      const depart = new Date(now.getFullYear(), now.getMonth() + m, Math.floor(rnd(1, 28)));
      if (depart < now) depart.setDate(now.getDate() + Math.floor(rnd(3, 20)));
      const len = Math.floor(rnd(2, 10));
      const ret = new Date(depart); ret.setDate(depart.getDate() + len);
      const premium = ['LY', 'A3'].includes(al) ? 1.4 : ['IZ', '6H'].includes(al) ? 1.15 : 1;
      const baseline = Math.round(typical * premium * rnd(0.95, 1.05));
      const isDeal = Math.random() < 0.25;
      const price = Math.round(baseline * (isDeal ? rnd(0.4, 0.74) : rnd(0.85, 1.2)));
      const discount = Math.max(0, Math.round((1 - price / baseline) * 100) / 100);
      const transfers = typical > 600 && al !== 'LY' ? 1 : 0;
      const f = {
        destination: code, destName: name, nameHe: HE[code], country: cc, countryCode: cc,
        departDate: depart.toISOString().slice(0, 10), returnDate: ret.toISOString().slice(0, 10),
        price, baseline, baselineSource: 'history', discount,
        transfers, returnTransfers: transfers, airline: al, airlineName: alName,
      };
      f.deal = discount >= 0.25;
      const tags = [];
      if (transfers === 0) tags.push('direct');
      if (price <= 150) tags.push('cheap');
      if (discount >= 0.5) tags.push('hot');
      if ([4, 5].includes(depart.getDay()) && len <= 4) tags.push('weekend');
      f.tags = tags;
      flights.push(f);
    }
  }
}

await fs.rm(path.join(OUT, 'o'), { recursive: true, force: true });
await fs.mkdir(path.join(OUT, 'o'), { recursive: true });
await fs.writeFile(path.join(OUT, 'o', 'TLV.json'), JSON.stringify({ origin: 'TLV', flights }));
await fs.writeFile(path.join(OUT, 'names-he.json'), JSON.stringify({ ...HE, TLV: 'תל אביב', RAK: 'מרקש' }));
await fs.writeFile(path.join(OUT, 'index.json'), JSON.stringify({
  generatedAt: new Date().toISOString(), currency: 'usd', roundTrip: true, minDiscount: 0.25, marker: '', demo: true,
  origins: [{ code: 'TLV', name: 'Tel Aviv Yafo', nameHe: 'תל אביב', countryCode: 'IL', lat: 32.0853, lon: 34.7818, flights: flights.length, deals: flights.filter((f) => f.deal).length }],
}));
console.log(`Demo data: ${flights.length} flights, ${flights.filter((f) => f.deal).length} deals.`);
