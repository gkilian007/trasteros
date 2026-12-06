// Confirmed campaign dates cap the affiliate feed for these exact voucher IDs.
// Cyber Week ES ends on 6 December (inclusive, Europe/Madrid).
// Kenwood: https://www.kenwoodworld.com/es-es/c/black-friday/black-friday-es?page=9
// De'Longhi: https://www.delonghi.com/es-es/c/black-friday/black-friday-ofertas?page=2
const CYBER_WEEK_END = Date.parse('2026-12-06T23:00:00Z');
const cappedIds = new Set(['td-13577171', 'td-13577177']);

export const couponEnd = (id, end) => cappedIds.has(id) ? Math.min(end, CYBER_WEEK_END) : end;

export function correctCoupon(c) {
  if (!c || !cappedIds.has(c.id)) return c;
  const end = Date.parse(c.ends);
  const corrected = couponEnd(c.id, end);
  return corrected < end ? { ...c, ends: new Date(corrected).toISOString() } : c;
}

export function displayCouponDate(c, locale, options) {
  const end = Date.parse(c.ends);
  // The exclusive cutoff is midnight on the 7th, but the last valid date is the 6th.
  if (cappedIds.has(c.id) && end === CYBER_WEEK_END) {
    return new Date(end - 1).toLocaleDateString(locale, { ...options, timeZone: 'Europe/Madrid' });
  }
  return new Date(end).toLocaleDateString(locale, options);
}

export const publicOfferVisible = (c, now) => Date.parse(c.ends) > now + (cappedIds.has(c.id) ? 86400000 : 0);
