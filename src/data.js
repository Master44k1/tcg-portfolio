import { germanName } from './names-de.js';
// Lädt die täglich erzeugten Cardmarket-Preisdaten (siehe scripts/fetch-cardmarket.mjs).
// Wert = i18n-Schlüssel
export const PRICE_FIELDS = {
  trend: 'priceTrend',
  avg30: 'priceAvg30',
  avg7: 'priceAvg7',
  avg: 'priceAvg',
  low: 'priceLow',
};

let LOCALE = 'de-DE';
export const setLocale = (l) => { LOCALE = l; };
export const fmtDate = (d) => new Date(d).toLocaleDateString(LOCALE);

export async function loadIndex() {
  const res = await fetch('data/index.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('Preisdaten nicht gefunden');
  return res.json();
}

export async function loadGame(game) {
  const res = await fetch(`data/sealed-${game}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error('Preisdaten nicht gefunden');
  const data = await res.json();
  const de = data.key === 'pokemon' || data.game === 6;
  const byId = new Map();
  const list = data.rows.map((r) => {
    const nameDe = de ? germanName(r[1]) : r[1];
    const p = {
      id: r[0],
      game: data.game,
      name: r[1],
      nameDe,
      category: r[2],
      image: r[10] || null,
      prices: { trend: r[4], avg: r[5], low: r[6], avg7: r[7], avg30: r[8] },
      date: r[9] || '',
      search: normSearch(`${r[1]} ${nameDe} ${r[2]}`),
    };
    byId.set(p.id, p);
    return p;
  });
  return { ...data, list, byId };
}

export function priceOf(product, field) {
  if (!product) return null;
  const p = product.prices;
  // Fallback, falls das gewählte Feld für das Produkt leer ist
  return p[field] ?? p.trend ?? p.avg30 ?? p.avg ?? p.low ?? null;
}

// Gängige Abkürzungen aus der Community auf die Cardmarket-Namen abbilden
const ALIASES = {
  etb: ['elite trainer box'],
  upc: ['ultra premium collection'],
  bb: ['booster bundle'],
  display: ['display', 'booster box'],
  sv: ['scarlet & violet', 'scarlet and violet'],
  sp: ['special collection'],
};

// Suchtext vereinheitlichen: klein, ohne Akzente, Bindestriche und Satzzeichen als Leerzeichen
export function normSearch(s) {
  return ` ${s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[’'`]/g, '').replace(/[^a-z0-9&]+/g, ' ').trim()} `;
}

// Weitere Schreibweisen, unter denen Produkte gesucht werden
Object.assign(ALIASES, {
  anniversary: ['celebration', 'jubilaum', '30 jahre'],
  jubilaum: ['celebration', 'anniversary'],
  jubilaeum: ['celebration', 'anniversary'],
  jahre: ['celebration'],
  premium: ['premium'],
  ultrapremium: ['ultra premium'],
  ttb: ['top trainer box'],
});

function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// Tippfehler ausgleichen: Suchwort auf ähnliche Wörter aus dem Katalog (und Alias-Wörter) abbilden
const vocabCache = new WeakMap();
function vocab(list) {
  if (vocabCache.has(list)) return vocabCache.get(list);
  const v = new Set(Object.keys(ALIASES));
  for (const p of list) for (const w of p.search.split(' ')) if (w.length >= 4) v.add(w);
  vocabCache.set(list, v);
  return v;
}
function variantsOf(term, list) {
  const out = new Set([term, ...(ALIASES[term] || [])]);
  if (term.length >= 4) {
    const max = term.length >= 8 ? 2 : 1;
    for (const w of vocab(list)) {
      if (w !== term && editDistance(term, w, max) <= max) {
        out.add(w);
        for (const a of ALIASES[w] || []) out.add(a);
      }
    }
  }
  return [...out];
}

// Suche: alle Wörter müssen passen; findet sich so nichts, werden die besten Teiltreffer gezeigt.
export function search(list, q, limit = 40) {
  const terms = normSearch(q).trim().split(' ').filter(Boolean);
  if (!terms.length) return [];
  const vars = terms.map((t) => variantsOf(t, list));
  const scored = [];
  for (const p of list) {
    let n = 0;
    for (const vs of vars) if (vs.some((v) => p.search.includes(v))) n++;
    if (n) scored.push({ p, n });
  }
  const need = terms.length <= 2 ? terms.length : terms.length - 1;
  const best = scored.filter((x) => x.n === terms.length);
  const pool = best.length ? best : scored.filter((x) => x.n >= need);
  // neuere Produkte zuerst, bei gleicher Trefferzahl
  // Kisten (Case) und Münzen nach hinten, sonst neuere Produkte zuerst
  const extra = (p) => (/ (case|coin|munze|coins|munzen) /.test(p.search) ? 1 : 0);
  pool.sort((a, b) => b.n - a.n || extra(a.p) - extra(b.p) || (b.p.date > a.p.date ? 1 : b.p.date < a.p.date ? -1 : 0));
  return pool.slice(0, limit).map((x) => x.p);
}

export function cardmarketUrl(urlName, name) {
  return `https://www.cardmarket.com/de/${urlName || 'Pokemon'}/Products/Search?searchString=${encodeURIComponent(name)}`;
}

export const eur = (v) =>
  v == null ? '–' : v.toLocaleString(LOCALE, { style: 'currency', currency: 'EUR' });
export const pct = (v) =>
  v == null || !Number.isFinite(v) ? '' : `${v >= 0 ? '+' : ''}${v.toLocaleString(LOCALE, { maximumFractionDigits: 1 })} %`;

// Veränderung des Trendpreises gegenüber einem Durchschnitt, in Prozent
export const change = (now, base) => (now && base ? (now / base - 1) * 100 : null);

