export const TIME_ZONE = 'Africa/Cairo';
export const HOUR = 3_600_000;
export const STATUSES = {
  confirmed: 'مؤكد (بانتظار الاستلام)', picked_up: 'تم استلام الجهاز',
  setup: 'تم التركيب والتجهيز', live: 'شغال الآن', done: 'تم الانتهاء', cancelled: 'ملغي'
};
export const STAGES = ['confirmed', 'picked_up', 'setup', 'live', 'done'];
export const ROLES = { admin: 'مدير النظام', sales: 'المبيعات', operations: 'الأوبريشن' };
export const LEADS = { instagram: 'إنستجرام', facebook: 'فيسبوك', tiktok: 'تيك توك', whatsapp: 'واتساب', referral: 'ترشيح', other: 'أخرى' };
export const EVENTS = { wedding: 'زفاف', engagement: 'خطوبة', birthday: 'عيد ميلاد', corporate: 'شركات', other: 'أخرى' };
export const METHODS = { instapay: 'إنستاباي', vodafone_cash: 'فودافون كاش', cash: 'كاش', bank: 'تحويل بنكي' };
const numberFormat = new Intl.NumberFormat('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const partsFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = amount => `${numberFormat.format(Number(amount) || 0)} ج.م`;
export const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
export const toMillis = value => typeof value?.toMillis === 'function' ? value.toMillis() : value instanceof Date ? value.getTime() : Number(value);
function localParts(value) {
  return Object.fromEntries(partsFormat.formatToParts(new Date(toMillis(value))).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
}
export function dateKey(value = Date.now()) {
  const p = localParts(value); return `${p.year}-${p.month}-${p.day}`;
}
export function timeKey(value) { const p = localParts(value); return `${p.hour}:${p.minute}`; }
export function dateLabel(value, options = {}) {
  return new Intl.DateTimeFormat('ar-EG', { timeZone: TIME_ZONE, day: 'numeric', month: 'long', year: 'numeric', ...options }).format(new Date(toMillis(value)));
}
export function timeLabel(value) {
  return new Intl.DateTimeFormat('ar-EG', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' }).format(new Date(toMillis(value)));
}
export function dateTimeLabel(value) { return `${dateLabel(value)}، ${timeLabel(value)}`; }
export function addDays(date, days) {
  const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10);
}
export function monthRange(month = dateKey().slice(0, 7)) {
  const start = `${month}-01`; const next = new Date(`${start}T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1); return { from: start, to: addDays(next.toISOString().slice(0, 10), -1) };
}

// Resolve Cairo wall-clock time independently of the phone/computer time zone.
// Trying the surrounding offsets also detects missing or repeated DST times.
export function cairoLocalToMillis(date, time, { allowAmbiguous = false } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('أدخل تاريخاً ووقتاً صحيحين.');
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  if (new Date(wall).toISOString().slice(0, 10) !== date) throw new Error('تاريخ الإيفنت غير صحيح.');
  const offsets = new Set();
  for (let delta = -36; delta <= 36; delta += 6) {
    const candidate = wall + delta * HOUR; const p = localParts(candidate);
    offsets.add(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - candidate);
  }
  const matches = [...offsets].map(offset => wall - offset).filter(ms => dateKey(ms) === date && timeKey(ms) === time).sort((a, b) => a - b);
  if (!matches.length) throw new Error('هذا الوقت غير موجود بسبب تغيير التوقيت الصيفي بالقاهرة. اختر وقتاً آخر.');
  if (matches.length > 1 && !allowAmbiguous) throw new Error('هذا الوقت يتكرر مرتين عند تغيير التوقيت بالقاهرة. اختر وقتاً غير ملتبس.');
  return matches[0];
}

export function dayBounds(date) {
  const firstInstant = d => {
    for (let minute = 0; minute < 180; minute++) {
      try { return cairoLocalToMillis(d, `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`, { allowAmbiguous: true }); }
      catch { /* Cairo can skip the first hour of the day at the DST boundary. */ }
    }
    throw new Error('تعذر تحديد بداية اليوم بتوقيت القاهرة.');
  };
  return { start: firstInstant(date), end: firstInstant(addDays(date, 1)) };
}

export function bookingWindow({ eventDate, startTime, packageHours, extraHours = 0, bufferHours = 0 }) {
  const hours = Number(packageHours) + Number(extraHours); const buffer = Number(bufferHours);
  if (!Number.isFinite(hours) || hours <= 0 || hours > 48 || !Number.isFinite(buffer) || buffer < 0 || buffer > 24) throw new Error('تحقق من مدة الباكدج والساعات الإضافية ووقت النقل.');
  if (!Number.isInteger(hours * 60) || !Number.isInteger(buffer * 60)) throw new Error('يجب تحديد المدة بالدقائق الكاملة.');
  const startAt = cairoLocalToMillis(eventDate, startTime); const endAt = startAt + hours * HOUR;
  return { startAt, endAt, effectiveEndAt: endAt + buffer * HOUR };
}

export function findConflicts(candidate, bookings, excludedId = '') {
  const start = toMillis(candidate.startAt); const end = toMillis(candidate.effectiveEndAt);
  return bookings.filter(b => b.id !== excludedId && b.status !== 'cancelled' && start < toMillis(b.effectiveEndAt) && toMillis(b.startAt) < end)
    .sort((a, b) => toMillis(a.startAt) - toMillis(b.startAt));
}
export function conflictMessage(bookings) {
  return bookings.map(b => `${b.clientName} — من ${dateTimeLabel(b.startAt)} إلى ${dateTimeLabel(b.endAt)}؛ الجهاز محجوز للنقل والتجهيز حتى ${dateTimeLabel(b.effectiveEndAt)}.`).join('\n');
}

export function normalizeEgyptPhone(input) {
  let s = String(input ?? '').trim().replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[\s().-]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (s.startsWith('0')) s = `+20${s.slice(1)}`;
  else if (s.startsWith('20')) s = `+${s}`;
  else if (/^1\d{9}$/.test(s)) s = `+20${s}`;
  if (!/^\+[1-9]\d{7,14}$/.test(s)) throw new Error('أدخل رقم هاتف صحيحاً مثل 01012345678 أو رقماً دولياً يبدأ بـ +.');
  return s;
}
export const whatsappLink = phone => `https://wa.me/${normalizeEgyptPhone(phone).replace('+', '')}`;
export function safeMapsUrl(input, address = '') {
  if (!input) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  let url;
  try { url = new URL(input); } catch { throw new Error('أدخل رابط خرائط جوجل كاملاً يبدأ بـ https://.'); }
  if (url.protocol !== 'https:' || !/^(www\.)?(google\.com(\.eg)?|maps\.google\.com|maps\.app\.goo\.gl|goo\.gl)$/.test(url.hostname) || url.username || url.password) throw new Error('استخدم رابطاً آمناً من خرائط جوجل فقط.');
  return url.href;
}

export function financialTotals(values) {
  const basePriceEgp = roundMoney(values.basePriceEgp); const transportFeeEgp = roundMoney(values.transportFeeEgp); const addonsEgp = roundMoney(values.addonsEgp);
  const depositEgp = roundMoney(values.depositEgp); const remainingPaidEgp = roundMoney(values.remainingPaidEgp);
  const amounts = [basePriceEgp, transportFeeEgp, addonsEgp, depositEgp, remainingPaidEgp];
  if (amounts.some(n => !Number.isFinite(n) || n < 0 || n > 10_000_000)) throw new Error('المبالغ يجب أن تكون أرقاماً موجبة أو صفراً وفي الحدود المسموح بها.');
  const totalPriceEgp = roundMoney(basePriceEgp + transportFeeEgp + addonsEgp);
  if (totalPriceEgp > 10_000_000) throw new Error('إجمالي الحجز أكبر من الحد المسموح به.');
  if (depositEgp <= 0) throw new Error('يلزم تسجيل عربون مدفوع أكبر من صفر لتأكيد الحجز.');
  if (depositEgp + remainingPaidEgp > totalPriceEgp + 0.00001) throw new Error('إجمالي المدفوع أكبر من قيمة الحجز.');
  return { basePriceEgp, transportFeeEgp, addonsEgp, depositEgp, remainingPaidEgp, totalPriceEgp };
}
export function paymentSummary(f) {
  const paid = roundMoney(Number(f.depositEgp) + Number(f.remainingPaidEgp));
  const remaining = Math.max(0, roundMoney(Number(f.totalPriceEgp) - paid));
  return { paid, remaining, status: remaining === 0 ? 'تم السداد بالكامل' : Number(f.remainingPaidEgp) > 0 ? 'مدفوع جزئياً' : 'غير مدفوع' };
}
export const nextStage = status => STAGES[STAGES.indexOf(status) + 1] || null;
export function countdown(endAt, now = Date.now()) {
  const minutes = Math.max(0, Math.ceil((toMillis(endAt) - now) / 60_000));
  return minutes === 0 ? 'انتهى الوقت المحدد' : `${Math.floor(minutes / 60)} س ${minutes % 60} د متبقية`;
}
export function analytics(bookings, finances, costs, commissions) {
  return bookings.filter(b => b.status !== 'cancelled').reduce((a, b) => {
    a.count++; const f = finances.get(b.id); const c = costs.get(b.id); const commission = commissions.get(b.id);
    if (!f) { a.missing++; return a; }
    a.revenue += Number(f.totalPriceEgp); a.deposits += Number(f.depositEgp); a.collected += paymentSummary(f).paid;
    a.remaining += paymentSummary(f).remaining;
    a.costs += Number(c?.printEgp || 0) + Number(c?.transportEgp || 0) + Number(c?.miscEgp || 0) + Number(c?.operationsBonusEgp || 0) + Number(commission?.amountEgp || 0);
    a.profit = a.revenue - a.costs; return a;
  }, { count: 0, missing: 0, revenue: 0, deposits: 0, collected: 0, remaining: 0, costs: 0, profit: 0 });
}
