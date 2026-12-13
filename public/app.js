(() => {
  const $ = (id) => document.getElementById(id);
  const els = {
    origin: $('origin'), locate: $('locate'), dest: $('dest'), airline: $('airline'), month: $('month'),
    maxPrice: $('maxPrice'), sort: $('sort'), onlyDeals: $('onlyDeals'),
    direct: $('direct'), weekend: $('weekend'), grid: $('grid'), count: $('count'), updated: $('updated'),
  };
  const TAG_LABELS = { direct: '✈️ ישירה', cheap: '💸 זול במיוחד', hot: '🔥 דיל חם', weekend: '🗓️ סופ״ש' };
  const ORIGIN_HE = {
    TLV: 'תל אביב', ETM: 'אילת (רמון)', HFA: 'חיפה', LON: 'לונדון', PAR: 'פריז', BER: 'ברלין', FRA: 'פרנקפורט',
    MUC: 'מינכן', ROM: 'רומא', MIL: 'מילאנו', BCN: 'ברצלונה', MAD: 'מדריד', LIS: 'ליסבון', AMS: 'אמסטרדם',
    VIE: 'וינה', PRG: 'פראג', BUD: 'בודפשט', WAW: 'ורשה', ATH: 'אתונה', LCA: 'לרנקה', IST: 'איסטנבול',
    DXB: 'דובאי', BKK: 'בנגקוק', NYC: 'ניו יורק',
  };
  const originName = (o) => ORIGIN_HE[o.code] || o.nameHe || o.name;
  const ISRAELI_AIRLINES = ['LY', 'IZ', '6H'];
  let INDEX = null;
  let flights = [];
  let money;
  let regionNames = null;
  try { regionNames = new Intl.DisplayNames(['he'], { type: 'region' }); } catch { /* old browser */ }

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
  };
  const countryHe = (f) => (f.countryCode && regionNames && regionNames.of(f.countryCode)) || f.country;
  const fmtDate = (s) => new Date(s + 'T00:00:00').toLocaleDateString('he-IL', { day: 'numeric', month: 'short', weekday: 'short' });
  const fmtMonth = (ym) => new Date(ym + '-01T00:00:00').toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nights = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  const stopsText = (n) => (n == null ? '' : n === 0 ? 'ישירה' : n === 1 ? 'עצירה אחת' : `${n} עצירות`);
  const ddmm = (iso) => iso.slice(8, 10) + iso.slice(5, 7);

  // Aviasales search link: /search/TLV1305ROM20051  (origin, DDMM, dest, DDMM return, 1 adult)
  function bookLink(origin, f) {
    const u = new URL(`https://www.aviasales.com/search/${origin}${ddmm(f.departDate)}${f.destination}${f.returnDate ? ddmm(f.returnDate) : ''}1`);
    if (INDEX.marker) u.searchParams.set('marker', INDEX.marker);
    return u.toString();
  }

  function render() {
    const origin = els.origin.value;
    const q = els.dest.value.trim().toLowerCase();
    const airline = els.airline.value;
    const month = els.month.value;
    const max = Number(els.maxPrice.value) || Infinity;
    const today = new Date().toISOString().slice(0, 10);

    const list = flights.filter((f) =>
      f.departDate >= today &&
      (!els.onlyDeals.checked || f.deal) &&
      (!els.direct.checked || f.tags.includes('direct')) &&
      (!els.weekend.checked || f.tags.includes('weekend')) &&
      (!airline || f.airline === airline) &&
      (!month || f.departDate.startsWith(month)) &&
      f.price <= max &&
      (!q || [f.nameHe, f.destName, f.country, countryHe(f), f.destination].some((s) => String(s || '').toLowerCase().includes(q)))
    );
    const sort = els.sort.value;
    list.sort((a, b) =>
      sort === 'price' ? a.price - b.price :
      sort === 'date' ? a.departDate.localeCompare(b.departDate) :
      (b.discount ?? -1) - (a.discount ?? -1) || a.price - b.price);

    els.count.textContent = list.length ? `נמצאו ${list.length} טיסות` : '';
    if (!list.length) {
      els.grid.innerHTML = `<div class="empty">לא נמצאו טיסות שמתאימות לסינון.${els.onlyDeals.checked ? ' נסו לבטל את "רק דילים".' : ''}</div>`;
      return;
    }
    els.grid.innerHTML = list.slice(0, 300).map((f) => {
      const pct = f.discount ? Math.round(f.discount * 100) : 0;
      const stay = f.returnDate ? `${nights(f.departDate, f.returnDate)} לילות` : 'כיוון אחד';
      return `
        <article class="card">
          <div class="card-top">
            <div>
              <h2 class="dest">${esc(f.nameHe || f.destName)}</h2>
              <div class="country">${esc(countryHe(f))} · ${f.nameHe ? `${esc(f.destName)} · ` : ''}${esc(f.destination)}</div>
            </div>
            ${pct >= 5 ? `<span class="off ${pct >= 50 ? 'hot' : ''}">−${pct}%</span>` : ''}
          </div>
          <div class="dates"><b>${fmtDate(f.departDate)}</b>${f.returnDate ? ` ← <b>${fmtDate(f.returnDate)}</b>` : ''} · ${stay}</div>
          <div class="prices">
            <span class="price">${money.format(f.price)}</span>
            ${f.baseline && f.baseline > f.price ? `<span class="was" title="המחיר הרגיל של החברה בקו הזה">${money.format(f.baseline)}</span>` : ''}
          </div>
          ${f.tags.length ? `<div class="tags">${f.tags.map((t) => `<span class="tag">${TAG_LABELS[t] || esc(t)}</span>`).join('')}</div>` : ''}
          <div class="meta">${esc(f.airlineName || '')}${f.transfers != null ? ` · ${stopsText(f.transfers)}` : ''}</div>
          <a class="book" href="${esc(bookLink(origin, f))}" target="_blank" rel="noopener sponsored">להזמנה ←</a>
        </article>`;
    }).join('');
  }

  function fillAirlines() {
    const counts = new Map();
    for (const f of flights) if (f.airline) counts.set(f.airline, { name: f.airlineName || f.airline, n: (counts.get(f.airline)?.n || 0) + 1 });
    const keep = els.airline.value;
    const list = [...counts].sort((a, b) =>
      (ISRAELI_AIRLINES.includes(b[0]) - ISRAELI_AIRLINES.includes(a[0])) || a[1].name.localeCompare(b[1].name));
    els.airline.innerHTML = '<option value="">כל החברות</option>' +
      list.map(([code, v]) => `<option value="${esc(code)}">${esc(v.name)} (${v.n})</option>`).join('');
    if (counts.has(keep)) els.airline.value = keep;
  }

  function fillMonths() {
    const keep = els.month.value;
    const months = [...new Set(flights.map((f) => f.departDate.slice(0, 7)))].sort();
    els.month.innerHTML = '<option value="">כל החודשים</option>' + months.map((m) => `<option value="${m}">${fmtMonth(m)}</option>`).join('');
    if (months.includes(keep)) els.month.value = keep;
  }

  async function loadOrigin(code) {
    store.set('origin', code);
    els.grid.innerHTML = '<div class="empty">טוען…</div>';
    try {
      const res = await fetch(`data/o/${code}.json`, { cache: 'no-cache' });
      flights = (await res.json()).flights;
    } catch {
      flights = [];
    }
    fillAirlines();
    fillMonths();
    render();
  }

  function distance(a, b) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function locate() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      const me = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      const best = INDEX.origins.filter((o) => o.lat != null).sort((a, b) => distance(me, a) - distance(me, b))[0];
      if (best) { els.origin.value = best.code; loadOrigin(best.code); }
    }, () => {}, { timeout: 8000 });
  }

  async function init() {
    try {
      const res = await fetch('data/index.json', { cache: 'no-cache' });
      INDEX = await res.json();
    } catch {
      els.grid.innerHTML = '<div class="empty">עדיין אין נתונים. הריצו npm run fetch או npm run demo.</div>';
      return;
    }
    money = new Intl.NumberFormat('he-IL', { style: 'currency', currency: INDEX.currency.toUpperCase(), maximumFractionDigits: 0 });
    const upd = new Date(INDEX.generatedAt).toLocaleString('he-IL', { dateStyle: 'medium', timeStyle: 'short' });
    els.updated.textContent = `עודכן לאחרונה: ${upd}${INDEX.demo ? ' · נתוני דמו' : ''}`;

    const origins = [...INDEX.origins].sort((a, b) => ((b.countryCode === 'IL') - (a.countryCode === 'IL')) ||
      originName(a).localeCompare(originName(b), 'he'));
    els.origin.innerHTML = origins.map((o) => `<option value="${esc(o.code)}">${esc(originName(o))} (${esc(o.code)})</option>`).join('');
    const saved = store.get('origin');
    els.origin.value = saved && origins.some((o) => o.code === saved) ? saved : (origins.find((o) => o.code === 'TLV') || origins[0]).code;
    els.locate.hidden = origins.length < 2;

    for (const el of [els.dest, els.maxPrice]) el.addEventListener('input', render);
    for (const el of [els.airline, els.month, els.sort, els.onlyDeals, els.direct, els.weekend]) el.addEventListener('change', render);
    els.origin.addEventListener('change', () => loadOrigin(els.origin.value));
    els.locate.addEventListener('click', locate);

    loadOrigin(els.origin.value);
  }

  init();
})();
