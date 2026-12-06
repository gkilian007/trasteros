// Baja de Tradedoubler los cupones en vigor del sitio «Trasteros» y los deja en coupons.json (src y docs).
// Lo lanza cada día .github/workflows/coupons.yml. Necesita cuatro secretos del repositorio:
//   TD_CLIENT_ID y TD_CLIENT_SECRET (Tradedoubler > Tools > API Info > Add Client), TD_USERNAME y TD_PASSWORD.
// Sin ellos no hace nada y deja el archivo como está. Nunca escribe las claves en la salida.
// API: https://docs.tradedoubler.com/docs/publisher (GET /publisher/vouchers, OAuth 2.0).
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const srcExpiry = new URL('../../src/js/coupon-expiry.mjs', import.meta.url);
const { couponEnd } = await import(existsSync(srcExpiry)
  ? srcExpiry : new URL('../../docs/js/coupon-expiry.mjs', import.meta.url));

const API = 'https://connect.tradedoubler.com';
const SOURCE = process.env.TD_SOURCE_ID || '3508024'; // sitio «Trasteros — juego de subastas»
const TYPES = [1, 2, 4]; // cupón con código, descuento y envío gratis (fuera sorteos y promociones sin descuento)
const DAY = 86400000;

// «2029-12-12T19:27:24.320+0100» → fecha
const when = (s) => Date.parse(String(s || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
const clean = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

// De la respuesta de la API a lo que enseña el juego. El texto va tal cual lo da la marca.
// Condiciones tal como están en Tradedoubler: la descripción corta suele llevar el requisito (compra mínima) que la larga no repite
const terms = (v) => {
  const short = clean(v.shortDescription);
  const long = clean(v.description);
  const both = !short || long.toLowerCase().includes(short.toLowerCase()) ? long : !long || short.toLowerCase().includes(long.toLowerCase()) ? short : `${short}${/[.!?]$/.test(short) ? '' : '.'} ${long}`;
  const info = clean(v.publisherInformation);
  return /^https:\/\/\S+$/.test(info) && !both.includes(info) ? `${both}${/[.!?]$/.test(both) ? '' : '.'} Condiciones: ${info}` : both;
};
// Fecha que la propia marca escribe en el texto («válida hasta el 27 de noviembre de 2026», «Periodos de validez: 07/07/2026 13/07/2026»).
// A veces la oferta sigue abierta en Tradedoubler cuando su texto ya dice que ha terminado: manda la fecha más temprana.
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DATE = String.raw`(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{1,2} de [a-záéíóú]+ (?:de |del )?\d{4})`;
const endOfDay = (d, m, y) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? Date.UTC(y, m - 1, d, 22, 59) : NaN);
const toDate = (t) => {
  const n = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (n) return endOfDay(+n[1], +n[2], +n[3]);
  const w = t.match(/^(\d{1,2}) de ([a-záéíóú]+) (?:de |del )?(\d{4})$/i);
  return w ? endOfDay(+w[1], MONTHS.indexOf(w[2].toLowerCase().replace('setiembre', 'septiembre')) + 1, +w[3]) : NaN;
};
export function textEnd(text) {
  let last = Infinity;
  const re = new RegExp(String.raw`v[aá]lid(?:o|a|os|as|ez)\b([^\d]{0,25})((?:${DATE}[\s,;yal–-]*)+)`, 'gi');
  for (const m of String(text || '').matchAll(re)) {
    const dates = (m[2].match(new RegExp(DATE, 'gi')) || []).map(toDate).filter((x) => x > 0);
    // «válido desde el 1/11/2026» es un comienzo, no un final
    if (!dates.length || (dates.length === 1 && /desde|a partir/i.test(m[1]))) continue;
    last = Math.min(last, Math.max(...dates));
  }
  return last;
}

export function toCoupons(items, now = Date.now()) {
  const seen = new Set();
  const perProgram = {};
  const out = [];
  for (const v of [...items].sort((a, b) => when(a.endDate) - when(b.endDate))) {
    const start = when(v.publishStartDate || v.startDate);
    const id = 'td-' + v.voucherId;
    const end = couponEnd(id, Math.min(when(v.endDate), when(v.publishEndDate) || Infinity, textEnd(`${clean(v.title)}. ${terms(v)}`)));
    if (!TYPES.includes(v.voucherTypeId) || !(end > now + 2 * DAY) || start > now) continue;
    if (v.languageId && v.languageId !== 'es') continue;
    if (!/^https:\/\//.test(v.defaultTrackUri || '') || !v.programName || !v.title) continue;
    const code = clean(v.code);
    if (v.voucherTypeId === 1 && !code) continue;
    const key = v.programId + '|' + (code || clean(v.title));
    if (seen.has(key) || (perProgram[v.programId] || 0) >= 3) continue;
    seen.add(key);
    perProgram[v.programId] = (perProgram[v.programId] || 0) + 1;
    out.push({ id, merchant: clean(v.programName), title: clean(v.title), code, text: terms(v).slice(0, 700), ends: new Date(end).toISOString(), url: v.defaultTrackUri });
    if (out.length >= 60) break;
  }
  return out;
}

async function token() {
  const { TD_CLIENT_ID: id, TD_CLIENT_SECRET: secret, TD_USERNAME: user, TD_PASSWORD: pass } = process.env;
  const r = await fetch(API + '/uaa/oauth/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'password', username: user, password: pass }),
  });
  if (!r.ok) throw new Error('Tradedoubler no da acceso (HTTP ' + r.status + '): revisa los cuatro secretos');
  return (await r.json()).access_token;
}

async function main() {
  const need = ['TD_CLIENT_ID', 'TD_CLIENT_SECRET', 'TD_USERNAME', 'TD_PASSWORD'];
  if (need.some((k) => !process.env[k])) {
    console.log('Cupones: faltan secretos de Tradedoubler; no se toca coupons.json');
    return;
  }
  const auth = { Authorization: 'Bearer ' + (await token()), Accept: 'application/json' };
  const items = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const r = await fetch(`${API}/publisher/vouchers?sourceId=${SOURCE}&limit=100&offset=${offset}`, { headers: auth });
    if (!r.ok) throw new Error('No se pueden leer los cupones (HTTP ' + r.status + ')');
    const body = await r.json();
    const page = Array.isArray(body) ? body : body.items || [];
    // solo nombres de campos, nunca valores: sirve para ver si la API ha cambiado de forma
    if (!offset && !page.length) console.log('Cupones: respuesta sin lista de cupones; campos: ' + Object.keys(body || {}).join(', '));
    items.push(...page);
    if (page.length < 100) break;
  }
  const coupons = toCoupons(items);
  // Si la API no da nada aprovechable, se deja el archivo como está: el juego ya retira solo los caducados
  if (!coupons.length) {
    const types = [...new Set(items.map((v) => v.voucherTypeId))].join(', ');
    console.log(`Cupones: ${items.length} en Tradedoubler y ninguno publicable; no se toca coupons.json` + (items.length ? `. Tipos: ${types}. Campos: ${Object.keys(items[0]).join(', ')}` : ''));
    return;
  }
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const same = (f) => existsSync(f) && JSON.stringify(JSON.parse(readFileSync(f, 'utf8')).coupons) === JSON.stringify(coupons);
  // en el repositorio público solo existe docs/; en el del código, también src/
  for (const f of [root + 'src/coupons.json', root + 'docs/coupons.json']) if (existsSync(f) && !same(f)) writeFileSync(f, JSON.stringify({ updated: new Date().toISOString(), coupons }) + '\n');
  console.log(`Cupones: ${items.length} en Tradedoubler, ${coupons.length} publicados en el juego`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
