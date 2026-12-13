// Hebrew city names for Travelpayouts city codes, via Wikidata (airport IATA code → "place served" → Hebrew label).
// Results are cached in <historyDir>/names-he.json so each code is looked up only once.
import fs from 'node:fs/promises';
import path from 'node:path';

const UA = 'FlightDeal/1.0 (https://github.com/israelmayo/flightdeal)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Wikidata sometimes points an airport at a region instead of the city – fix the common ones by hand.
const OVERRIDES = {
  OAK: 'אוקלנד', SFO: 'סן פרנסיסקו', LAX: 'לוס אנג\'לס', REK: 'רייקיאוויק', BKK: 'בנגקוק', HRG: 'הורגדה',
  TLV: 'תל אביב', ETM: 'אילת', HFA: 'חיפה', LON: 'לונדון', PAR: 'פריז', NYC: 'ניו יורק', ROM: 'רומא',
  MIL: 'מילאנו', BER: 'ברלין', MOW: 'מוסקבה', STO: 'סטוקהולם', WAS: 'וושינגטון', CHI: 'שיקגו', TYO: 'טוקיו',
  OSA: 'אוסקה', SEL: 'סיאול', BUH: 'בוקרשט', SAO: 'סאו פאולו', RIO: 'ריו דה ז\'ניירו', BJS: 'בייג\'ינג',
  SHA: 'שנגחאי', YTO: 'טורונטו', YMQ: 'מונטריאול', JKT: 'ג\'קרטה', VCE: 'ונציה', DXB: 'דובאי',
};

async function sparql(query) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const url = 'https://query.wikidata.org/sparql?query=' + encodeURIComponent(query);
      const res = await fetch(url, { headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA } });
      if (res.ok) return (await res.json()).results.bindings;
      if (res.status !== 429 && res.status < 500) return [];
    } catch { /* retry */ }
    await sleep(3000 * attempt);
  }
  return [];
}

/**
 * @param {string[]} codes   city codes to name
 * @param {Map} cityMap      Travelpayouts cities (code → city)
 * @param {Array} airports   Travelpayouts airports.json
 * @param {string} historyDir
 * @returns {Promise<Record<string,string|null>>}
 */
export async function hebrewNames(codes, cityMap, airports, historyDir) {
  const file = path.join(historyDir, 'names-he.json');
  let cache = {};
  try { cache = JSON.parse(await fs.readFile(file, 'utf8')); } catch { /* first run */ }
  for (const [code, he] of Object.entries(OVERRIDES)) cache[code] = he;

  const missing = [...new Set(codes)].filter((c) => !(c in cache));
  if (missing.length) {
    // City code → its airport codes (the city code itself is usually also the main airport code).
    const airportsByCity = new Map();
    for (const a of airports) {
      if (!a.city_code || a.flightable === false) continue;
      if (!airportsByCity.has(a.city_code)) airportsByCity.set(a.city_code, []);
      airportsByCity.get(a.city_code).push(a.code);
    }
    const cityOfAirport = new Map();
    for (const c of missing) {
      for (const ap of new Set([c, ...(airportsByCity.get(c) || [])])) cityOfAirport.set(ap, c);
    }

    const candidates = new Map(); // city code → [{he, en}]
    const apCodes = [...cityOfAirport.keys()];
    console.log(`Hebrew names: looking up ${missing.length} cities (${apCodes.length} airports) on Wikidata…`);
    for (let i = 0; i < apCodes.length; i += 150) {
      const batch = apCodes.slice(i, i + 150);
      const rows = await sparql(`SELECT ?code ?he ?en WHERE {
        VALUES ?code { ${batch.map((c) => `"${c}"`).join(' ')} }
        ?a wdt:P238 ?code ; wdt:P931 ?city .
        ?city rdfs:label ?he . FILTER(LANG(?he) = "he")
        OPTIONAL { ?city rdfs:label ?en . FILTER(LANG(?en) = "en") }
      }`);
      for (const r of rows) {
        const city = cityOfAirport.get(r.code.value);
        if (!candidates.has(city)) candidates.set(city, []);
        candidates.get(city).push({ he: r.he.value, en: r.en?.value || '' });
      }
      await sleep(1000);
    }

    for (const c of missing) {
      const list = candidates.get(c) || [];
      const enName = (cityMap.get(c)?.name || cityMap.get(c)?.name_translations?.en || '').toLowerCase();
      const exact = list.find((x) => x.en.toLowerCase() === enName);
      const pick = exact || [...list].sort((a, b) => a.he.length - b.he.length)[0];
      cache[c] = pick ? pick.he : null; // null = not found, don't ask again
    }
    await fs.writeFile(file, JSON.stringify(cache));
    console.log(`Hebrew names: found ${missing.filter((c) => cache[c]).length}/${missing.length}`);
  }
  return cache;
}
