// "Search a specific flight" box – opens a live Aviasales search (with the affiliate marker).
// Shared by FlightDeal and GoGuide (copy of this file lives in GoGuide/js/flights/search.js).
//
// mountSearch(container, { names, marker, fromLabel })
//   names  – { IATA city code: Hebrew name }, used for Hebrew autocomplete
//   marker – Travelpayouts partner id

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ddmm = (iso) => iso.slice(8, 10) + iso.slice(5, 7);
const todayISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

let uid = 0;

export function mountSearch(container, { names = {}, marker = '', fromLabel = 'תל אביב (TLV)' } = {}) {
  const id = `fs${++uid}`;
  const heList = Object.entries(names).filter(([, he]) => he);
  container.innerHTML = `
    <form class="fs-form" autocomplete="off" novalidate>
      <div class="fs-title">🔎 חיפוש טיסה ספציפית <span class="fs-sub">כל הטיסות וכל החברות, מחיר חי</span></div>
      <div class="fs-grid">
        <label class="fs-field">מ־<input name="from" list="${id}-list" value="${esc(fromLabel)}" placeholder="עיר או קוד"></label>
        <label class="fs-field">אל<input name="to" list="${id}-list" placeholder="למשל מרקש / Marrakech"></label>
        <label class="fs-field">יציאה<input name="depart" type="date" min="${todayISO()}"></label>
        <label class="fs-field">חזרה (לא חובה)<input name="ret" type="date" min="${todayISO()}"></label>
        <label class="fs-field">נוסעים<select name="pax">${[1, 2, 3, 4, 5, 6].map((n) => `<option>${n}</option>`).join('')}</select></label>
        <button type="submit" class="fs-btn">חיפוש ←</button>
      </div>
      <p class="fs-error" hidden></p>
      <datalist id="${id}-list"></datalist>
    </form>`;

  const form = container.querySelector('form');
  const list = container.querySelector('datalist');
  const err = container.querySelector('.fs-error');
  let reqSeq = 0;

  // Value shown as "מרקש · Marrakech (RAK)" – the code in brackets is what we use.
  const codeOf = (input) => {
    const v = input.value.trim();
    const m = v.match(/\(([A-Za-z]{3})\)\s*$/) || v.match(/^([A-Za-z]{3})$/);
    if (m) return m[1].toUpperCase();
    const exact = heList.find(([, he]) => he === v);
    return exact ? exact[0] : null;
  };

  async function suggest(input) {
    const q = input.value.trim();
    if (q.length < 2 || /\([A-Za-z]{3}\)\s*$/.test(q)) return;
    const seq = ++reqSeq;
    const opts = [];
    if (/[֐-׿]/.test(q)) {
      for (const [code, he] of heList) if (he.includes(q)) opts.push(`${he} (${code})`);
    } else {
      try {
        const u = `https://autocomplete.travelpayouts.com/places2?locale=en&types[]=city&term=${encodeURIComponent(q)}`;
        const res = await fetch(u);
        for (const p of (await res.json()).slice(0, 8)) {
          const he = names[p.code];
          opts.push(`${he ? `${he} · ` : ''}${p.name}, ${p.country_name} (${p.code})`);
        }
      } catch { /* offline – keep typing works with a 3-letter code */ }
    }
    if (seq !== reqSeq) return;
    list.innerHTML = opts.slice(0, 10).map((o) => `<option value="${esc(o)}"></option>`).join('');
  }

  let t;
  for (const name of ['from', 'to']) {
    form[name].addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => suggest(e.target), 200); });
    form[name].addEventListener('focus', (e) => e.target.select());
  }
  form.depart.addEventListener('change', () => {
    form.ret.min = form.depart.value || todayISO();
    if (form.ret.value && form.ret.value < form.depart.value) form.ret.value = '';
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const from = codeOf(form.from);
    const to = codeOf(form.to);
    const dep = form.depart.value;
    const ret = form.ret.value;
    const problem = !from ? 'בחרו שדה מוצא מהרשימה' : !to ? 'בחרו יעד מהרשימה' : !dep ? 'בחרו תאריך יציאה'
      : dep < todayISO() ? 'תאריך היציאה כבר עבר' : ret && ret < dep ? 'תאריך החזרה לפני היציאה' : '';
    err.hidden = !problem;
    err.textContent = problem;
    if (problem) return;
    const u = new URL(`https://www.aviasales.com/search/${from}${ddmm(dep)}${to}${ret ? ddmm(ret) : ''}${form.pax.value}`);
    if (marker) u.searchParams.set('marker', marker);
    window.open(u.toString(), '_blank', 'noopener');
  });
}
