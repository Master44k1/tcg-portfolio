// Produkt anhand eines Fotos der Vorderseite erkennen: Texterkennung (Tesseract, läuft im Gerät)
// und Abgleich der erkannten Wörter mit den Produktnamen (englisch und deutsch).
let workerPromise;

function base() {
  return new URL('ocr/', location.href).href;
}

async function getWorker() {
  workerPromise ||= (async () => {
    const { createWorker } = await import('tesseract.js');
    return createWorker(['eng', 'deu'], 1, {
      workerPath: `${base()}worker.min.js`,
      corePath: base(),
      langPath: base(),
      gzip: true,
    });
  })();
  return workerPromise;
}

// Foto laden; Handyfotos tragen die Drehung oft nur in den EXIF-Daten
async function loadBitmap(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return createImageBitmap(file);
  }
}

// Eine Bildvariante für die Texterkennung: gedreht, zugeschnitten, als kontrastreiches Graubild oder invertiert
function variant(bmp, { rotate = 0, invert = false, crop = null, max = 2000, color = false } = {}) {
  const [sx, sy, sw, sh] = crop ? [crop[0] * bmp.width, crop[1] * bmp.height, crop[2] * bmp.width, crop[3] * bmp.height] : [0, 0, bmp.width, bmp.height];
  const scale = Math.min(2.5, max / Math.max(sw, sh));
  const w = Math.round(sw * scale), h = Math.round(sh * scale);
  const c = document.createElement('canvas');
  const side = rotate % 180 !== 0;
  c.width = side ? h : w;
  c.height = side ? w : h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.drawImage(bmp, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (color) return c; // Originalfarben: Tesseract binarisiert selbst
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  // Graustufen mit Kontrastdehnung (Glanz und schwaches Licht ausgleichen)
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const g = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) | 0;
    d[i] = g;
    hist[g]++;
  }
  const n = d.length / 4;
  let lo = 0, hi = 255, acc = 0;
  while (lo < 255 && (acc += hist[lo]) < n * 0.01) lo++;
  acc = 0;
  while (hi > 0 && (acc += hist[hi]) < n * 0.01) hi--;
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    let g = Math.max(0, Math.min(255, ((d[i] - lo) * 255) / span));
    if (invert) g = 255 - g;
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

async function ocrPasses(worker, bmp, passes) {
  let text = '';
  for (const { psm = '11', ...opts } of passes) {
    await worker.setParameters({ tessedit_pageseg_mode: psm });
    const { data } = await worker.recognize(variant(bmp, opts));
    text += `${data.text || ''}\n`;
  }
  return text;
}

// Text lesen und Produkte zuordnen. Findet sich nichts Eindeutiges, wird das Foto gedreht nochmal gelesen.
export async function recognize(file, list, onStep) {
  const worker = await getWorker();
  const bmp = await loadBitmap(file);
  try {
    // Verpackungen haben verstreuten Text: "sparse text" (PSM 11) findet auch kleine Schriftzüge
    let text = await ocrPasses(worker, bmp, [{ color: true }, { invert: true }, { psm: '3', color: true }, { crop: [0, 0, 1, 0.55] }, { crop: [0, 0, 1, 0.55], invert: true }]);
    let best = scoreProducts(list, text);
    if (!best.length || best[0].score < 4) {
      for (const rotate of [90, 270]) {
        onStep?.(rotate);
        const t2 = await ocrPasses(worker, bmp, [{ rotate, color: true }, { rotate, invert: true }]);
        const m2 = scoreProducts(list, t2);
        if (m2.length && (!best.length || m2[0].score > best[0].score)) { best = m2; text = t2; }
      }
    }
    return { text, matches: best.slice(0, 10).map((x) => x.p) };
  } finally {
    bmp.close?.();
  }
}

const STOP = new Set(['the', 'and', 'und', 'der', 'die', 'das', 'pokemon', 'pokémon', 'tcg', 'card', 'cards', 'game', 'karten', 'sammelkartenspiel', 'trading', 'with', 'mit', 'ages', 'contains', 'enthält']);
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
const words = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => (w.length >= 3 || /^\d{2,}$/.test(w)) && !STOP.has(w));

const idfCache = new WeakMap();
function idf(list) {
  if (idfCache.has(list)) return idfCache.get(list);
  const df = new Map();
  for (const p of list) for (const w of new Set(words(`${p.name} ${p.nameDe}`))) df.set(w, (df.get(w) || 0) + 1);
  const out = new Map();
  for (const [w, n] of df) out.set(w, Math.log(1 + list.length / n));
  idfCache.set(list, out);
  return out;
}

// Wie viele Tippfehler ein Wort im erkannten Text haben darf
const allowed = (len) => (len <= 7 ? 1 : len <= 11 ? 2 : 3);

// Kleinste Editierdistanz von "pat" zu irgendeinem Teilstück von "txt" (Sellers-Algorithmus)
function fuzzyFind(pat, txt, maxD) {
  const m = pat.length;
  let prev = new Array(m + 1), cur = new Array(m + 1);
  for (let i = 0; i <= m; i++) prev[i] = i;
  let best = prev[m];
  for (let j = 1; j <= txt.length; j++) {
    cur[0] = 0;
    const c = txt.charCodeAt(j - 1);
    for (let i = 1; i <= m; i++) {
      const sub = prev[i - 1] + (pat.charCodeAt(i - 1) === c ? 0 : 1);
      cur[i] = Math.min(sub, prev[i] + 1, cur[i - 1] + 1);
    }
    if (cur[m] < best) { best = cur[m]; if (best === 0) return 0; }
    [prev, cur] = [cur, prev];
  }
  return best <= maxD ? best : null;
}

// Liefert die wahrscheinlichsten Produkte zum erkannten Text.
// OCR trennt oder verklebt Wörter oft ("St urmischelEunken"), darum wird jedes Wort
// aus den Produktnamen unscharf im zusammenhängenden Text gesucht.
export function matchProducts(list, text, limit = 10) {
  return scoreProducts(list, text).slice(0, limit).map((x) => x.p);
}

export function scoreProducts(list, text) {
  const seen = new Set(words(text));
  const flat = norm(text).replace(/[^a-z0-9]+/g, '');
  if (!flat) return [];
  const w = idf(list);
  const sim = new Map(); // Wort -> Ähnlichkeit 0..1
  const score = (tok) => {
    if (sim.has(tok)) return sim.get(tok);
    let v = 0;
    if (seen.has(tok)) v = 1;
    else if (tok.length >= 6) {
      // kurze Wörter nur als ganzes Wort, sonst gibt es Zufallstreffer in längeren Wörtern
      const d = fuzzyFind(tok, flat, allowed(tok.length));
      if (d != null) v = 0.9 * (1 - d / tok.length);
    }
    sim.set(tok, v);
    return v;
  };
  const scored = [];
  for (const p of list) {
    let best = 0;
    for (const v of [p.name, p.nameDe]) {
      const toks = [...new Set(words(v.replace(/\[[^\]]*\]/g, '')))];
      if (!toks.length) continue;
      let hit = 0, total = 0, missing = 0;
      for (const t of toks) {
        const weight = w.get(t) || 1;
        total += weight;
        const s = score(t);
        hit += weight * s;
        if (s === 0) missing++;
      }
      // fehlende Wörter (z. B. "Case", Sonderausgaben) ziehen ab
      if (hit) best = Math.max(best, hit - 0.35 * (total - hit) - 0.25 * missing);
    }
    if (best > 0) scored.push({ p, score: best + (p.prices.trend ? 0.01 : 0) });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored;
}
