(() => {
  const $ = (id) => document.getElementById(id);
  const els = {
    origin: $('origin'), locate: $('locate'), dest: $('dest'), month: $('month'),
    maxPrice: $('maxPrice'), sort: $('sort'), onlyDeals: $('onlyDeals'),
    direct: $('direct'), weekend: $('weekend'), grid: $('grid'), count: $('count'), updated: $('updated'),
  };
  const TAG_LABELS = { direct: '✈️ ישירה', cheap: '💸 זול במיוחד', hot: '🔥 דיל חם', weekend: '🗓️ סופ״ש' };
  let DATA = null;
  let regionNames = null;
  try { regionNames = new Intl.DisplayNames(['he'], { type: 'region' }); } catch { /* old browser */ }
  const countryHe = (f) => (f.countryCode && regionNames && regionNames.of(f.countryCode)) || f.country;
  let money;

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
  };

  const fmtDate = (s) => new Date(s + 'T00:00:00').toLocaleDateString('he-IL', { day: 'numeric', month: 'short', weekday: 'short' });
  const fmtMonth = (ym) => new Date(ym + '-01T00:00:00').toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nights = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

  function stopsText(n) {
    if (n == null) return '';
    return n === 0 ? 'ישירה' : n === 1 ? 'עצירה אחת' : `${n} עצירות`;
  }

  function render() {
    const origin = els.origin.value;
    const q = els.dest.value.trim().toLowerCase();
    const month = els.month.value;
    const max = Number(els.maxPrice.value) || Infinity;
    const today = new Date().toISOString().slice(0, 10);

    let list = DATA.flights.filter((f) =>
      f.origin === origin &&
      f.departDate >= today &&
      (!els.onlyDeals.checked || f.deal) &&
      (!els.direct.checked || f.tags.includes('direct')) &&
      (!els.weekend.checked || f.tags.includes('weekend')) &&
      (!month || f.departDate.startsWith(month)) &&
      f.price <= max &&
      (!q || [f.destName, f.country, countryHe(f), f.destination].some((s) => String(s || '').toLowerCase().includes(q)))
    );

    const sort = els.sort.value;
    list.sort((a, b) =>
      sort === 'price' ? a.price - b.price :
      sort === 'date' ? a.departDate.localeCompare(b.departDate) :
      (b.discount ?? -1) - (a.discount ?? -1) || a.price - b.price
    );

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
              <h2 class="dest">${esc(f.destName)}</h2>
              <div class="country">${esc(countryHe(f))} · ${esc(f.destination)}</div>
            </div>
            ${pct >= 5 ? `<span class="off ${pct >= 50 ? 'hot' : ''}">−${pct}%</span>` : ''}
          </div>
          <div class="dates">
            <b>${fmtDate(f.departDate)}</b>${f.returnDate ? ` ← <b>${fmtDate(f.returnDate)}</b>` : ''} · ${stay}
          </div>
          <div class="prices">
            <span class="price">${money.format(f.price)}</span>
            ${f.baseline && f.baseline > f.price ? `<span class="was" title="מחיר רגיל (חציון)">${money.format(f.baseline)}</span>` : ''}
          </div>
          ${f.tags.length ? `<div class="tags">${f.tags.map((t) => `<span class="tag">${TAG_LABELS[t] || t}</span>`).join('')}</div>` : ''}
          <div class="meta">${esc(f.airlineName || '')}${f.transfers != null ? ` · ${stopsText(f.transfers)}` : ''}</div>
          ${f.link ? `<a class="book" href="${esc(f.link)}" target="_blank" rel="noopener sponsored">להזמנה ←</a>` : ''}
        </article>`;
    }).join('');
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
      const best = DATA.origins
        .filter((o) => o.lat != null)
        .sort((a, b) => distance(me, a) - distance(me, b))[0];
      if (best) { els.origin.value = best.code; store.set('origin', best.code); render(); }
    }, () => {}, { timeout: 8000 });
  }

  async function init() {
    try {
      const res = await fetch('data/deals.json', { cache: 'no-cache' });
      DATA = await res.json();
    } catch {
      els.grid.innerHTML = '<div class="empty">עדיין אין נתונים. הריצו את סקריפט המשיכה (npm run fetch) או את נתוני הדמו (npm run demo).</div>';
      return;
    }

    money = new Intl.NumberFormat('he-IL', { style: 'currency', currency: DATA.currency.toUpperCase(), maximumFractionDigits: 0 });
    const upd = new Date(DATA.generatedAt).toLocaleString('he-IL', { dateStyle: 'medium', timeStyle: 'short' });
    els.updated.textContent = `עודכן לאחרונה: ${upd}${DATA.demo ? ' · נתוני דמו' : ''}`;

    els.origin.innerHTML = DATA.origins.map((o) => `<option value="${esc(o.code)}">${esc(o.name)} (${esc(o.code)})</option>`).join('');
    const saved = store.get('origin');
    if (saved && DATA.origins.some((o) => o.code === saved)) els.origin.value = saved;
    els.locate.hidden = DATA.origins.length < 2;

    const months = [...new Set(DATA.flights.map((f) => f.departDate.slice(0, 7)))].sort();
    els.month.insertAdjacentHTML('beforeend', months.map((m) => `<option value="${m}">${fmtMonth(m)}</option>`).join(''));

    for (const el of [els.dest, els.maxPrice]) el.addEventListener('input', render);
    for (const el of [els.month, els.sort, els.onlyDeals, els.direct, els.weekend]) el.addEventListener('change', render);
    els.origin.addEventListener('change', () => { store.set('origin', els.origin.value); render(); });
    els.locate.addEventListener('click', locate);

    render();
  }

  init();
})();
