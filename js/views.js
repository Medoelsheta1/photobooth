import { store, isOwner, canOperate } from './store.js';
import { empty, stat, options, icon } from './ui.js';
import { statusBadge } from './bookings.js';
import { escapeHTML as e, money, dateKey, dateLabel, dateTimeLabel, timeLabel, toMillis, monthRange, dayBounds, addDays, analytics, paymentSummary, STATUSES, STAGES, LEADS, EVENTS, countdown, safeMapsUrl, whatsappLink } from './utils.js';

export const filters = {
  bookings: { search: '', from: '', to: '', status: '', lead: '', limit: 20 },
  schedule: { day: dateKey() },
  analytics: { month: dateKey().slice(0, 7), ...monthRange(), lead: '' }
};
export function sortedBookings(values) { return [...values].sort((a, b) => toMillis(a.startAt) - toMillis(b.startAt)); }
export function isUpcoming(b, now = Date.now()) { return !['done','cancelled'].includes(b.status) && toMillis(b.effectiveEndAt) >= now; }
export function unassigned() {
  return sortedBookings([...store.bookings.values()].filter(b => isUpcoming(b) && (!b.assignedOperationsId || store.staff.get(b.assignedOperationsId)?.active === false)));
}
export function bookingCard(b, { ops = false } = {}) {
  const finance = ops ? null : store.finances.get(b.id); const p = finance ? paymentSummary(finance) : null;
  let map = ''; try { map = safeMapsUrl(b.mapsUrl, `${b.venueName} ${b.address}`); } catch { map = safeMapsUrl('', b.address); }
  const next = STAGES[STAGES.indexOf(b.status) + 1];
  return `<article class="booking-card ${e(b.status)}">
    <div class="booking-top"><div><h3>${e(b.clientName)}</h3><small class="muted">${e(EVENTS[b.eventType])} · ${e(dateLabel(b.startAt))}</small></div>${statusBadge(b.status)}</div>
    <div class="booking-meta"><span>${e(timeLabel(b.startAt))} — ${e(timeLabel(b.endAt))}${dateKey(b.startAt) !== dateKey(b.endAt) ? ' · لليوم التالي' : ''}</span><span>${e(b.venueName)}</span><span>باكدج ${e(b.packageHours)} ساعة${b.extraHours ? ` + ${e(b.extraHours)} إضافية` : ''}</span>${ops ? `<span>${e(b.address)}</span>` : ''}</div>
    ${ops && b.setupNotes ? `<p class="note-block">${e(b.setupNotes)}</p>` : ''}${ops && b.operationalAddons ? `<p class="note-block">${e(b.operationalAddons)}</p>` : ''}
    ${b.status === 'live' ? `<div class="live-indicator" data-countdown="${toMillis(b.endAt)}">${e(countdown(b.endAt))}</div>` : ''}
    ${ops ? `<div class="booking-actions"><a class="button soft" href="tel:${e(b.phone)}">اتصال</a><a class="button soft" href="${e(whatsappLink(b.whatsapp))}" target="_blank" rel="noopener noreferrer">واتساب</a><a class="button secondary" href="${e(map)}" target="_blank" rel="noopener noreferrer">اللوكيشن</a></div>` : ''}
    <div class="booking-bottom">${ops ? `<button class="button secondary full" data-action="booking-details" data-id="${e(b.id)}">التفاصيل وملاحظات الأوبريشن</button>` : `<div>${finance ? `<span class="money">${e(money(finance.totalPriceEgp))}</span><small>المتبقي ${e(money(p.remaining))}</small>` : `<span class="assignment">${e(b.salesName)}</span>`}<small>${b.assignedOperationsId ? `الأوبريشن: ${e(b.assignedOperationsName)}` : '<span class="warning-count">غير معين بعد</span>'}</small></div><div class="booking-actions"><button class="button small secondary" data-action="booking-details" data-id="${e(b.id)}">التفاصيل</button>${isOwner(b) && b.status !== 'cancelled' ? `<button class="button small soft" data-action="edit-booking" data-id="${e(b.id)}">تعديل</button>` : ''}</div>`}</div>
    ${ops && next && b.status !== 'cancelled' && canOperate(b) ? `<button class="button primary ops-next" data-action="advance" data-id="${e(b.id)}" data-status="${e(b.status)}">${e(STATUSES[next])}</button>` : ''}
  </article>`;
}
export function timelineHTML(day, bookings) {
  const bounds = dayBounds(day); const width = bounds.end - bounds.start;
  const relevant = sortedBookings(bookings.filter(b => b.status !== 'cancelled' && toMillis(b.startAt) < bounds.end && toMillis(b.effectiveEndAt) > bounds.start));
  const slot = (b, start, end, buffer = false) => {
    const left = Math.max(bounds.start, start); const right = Math.min(bounds.end, end); if (right <= left) return '';
    return `<button class="timeline-slot${buffer ? ' buffer' : ''}" style="left:${(left - bounds.start) / width * 100}%;width:${(right - left) / width * 100}%" data-action="booking-details" data-id="${e(b.id)}" title="${e(`${buffer ? 'نقل وتجهيز' : b.clientName}: ${dateTimeLabel(start)} — ${dateTimeLabel(end)}`)}" aria-label="${e(`${b.clientName} · ${buffer ? 'نقل وتجهيز' : timeLabel(start)}`)}">${buffer ? '' : e(b.clientName)}</button>`;
  };
  return `<div class="timeline-legend"><span><i class="legend-key"></i>وقت الإيفنت</span><span><i class="legend-key buffer"></i>نقل وتجهيز</span></div><div class="timeline-scroll"><div class="timeline"><div class="timeline-hours">${Array.from({ length: 7 }, (_, i) => `<span>${e(timeLabel(bounds.start + width * i / 6))}</span>`).join('')}</div><div class="timeline-track">${relevant.map(b => slot(b, toMillis(b.endAt), toMillis(b.effectiveEndAt), true) + slot(b, toMillis(b.startAt), toMillis(b.endAt))).join('')}</div></div></div><p class="timeline-caption">${relevant.length ? `${relevant.length} حجز يشغل الجهاز خلال اليوم` : 'الجهاز متاح طوال اليوم'} · يشمل الحجوزات الممتدة من اليوم السابق. المنطقة المخططة جزء من وقت حجز الجهاز.</p>`;
}
export function overviewView() {
  const admin = store.profile.role === 'admin'; const all = [...store.bookings.values()];
  const own = admin ? all : all.filter(b => b.salesId === store.user.uid);
  const range = monthRange(); const month = own.filter(b => b.eventDate >= range.from && b.eventDate <= range.to);
  const totals = analytics(month, store.finances, store.costs, store.commissions);
  const now = Date.now(); const today = dateKey(); const bounds = dayBounds(today);
  const todayBookings = sortedBookings(all.filter(b => b.status !== 'cancelled' && toMillis(b.startAt) < bounds.end && toMillis(b.effectiveEndAt) > bounds.start));
  const upcoming = sortedBookings(own.filter(b => isUpcoming(b, now))).slice(0, 4); const pending = unassigned();
  return `<div class="page-stack"><section class="hero-banner"><div><span class="eyebrow">يوم جديد، لحظات جديدة</span><h2>أهلاً ${e(store.profile.name.split(' ')[0])}، الشغل مترتب.</h2><p>${todayBookings.length ? `عندنا ${todayBookings.length} حجز على جدول الجهاز النهاردة.` : 'الجهاز متاح النهاردة. جاهزين للحجز الجاي.'}</p></div><span class="hero-icon" aria-hidden="true">✦</span></section>
    ${admin && !store.packages.size ? '<div class="notice">ابدأ بإضافة باكدجات النشاط وأسعارها. <a href="#packages">إدارة الباكدجات</a> · <a href="#settings">إعداد وقت النقل</a></div>' : ''}
    ${admin && pending.length ? `<div class="notice warning">${pending.length} حجز قادم يحتاج مسؤول أوبريشن نشطاً. افتح تفاصيل الحجز لتعيينه أو إعادة تعيينه.</div>` : ''}
    <div class="stats-grid">${stat(admin ? 'حجوزات الشهر' : 'حجوزاتي هذا الشهر', totals.count, 'حسب تاريخ الإيفنت')}${stat('إجمالي قيمة الحجوزات', money(totals.revenue), admin ? 'الحجوزات غير الملغاة' : 'حجوزاتك فقط', true)}${stat('عربون الشهر', money(totals.deposits), 'للحجوزات في هذا الشهر')}${stat('باقي التحصيل', money(totals.remaining), 'المتبقي على العملاء')}</div>
    <section class="card"><div class="section-heading"><div><h2>الجهاز النهاردة</h2><p>${e(dateLabel(bounds.start))} · بتوقيت القاهرة</p></div><a class="button small secondary" href="#schedule">الجدول الكامل</a></div>${timelineHTML(today, all)}</section>
    <div class="dashboard-grid"><section><div class="section-heading"><h2>${admin ? 'الحجوزات القادمة' : 'حجوزاتي القادمة'}</h2><a class="subtle-link" href="#bookings">عرض الكل</a></div><div class="booking-list">${upcoming.length ? upcoming.map(b => bookingCard(b)).join('') : `<div class="card">${empty('مساحة للحظات جديدة', 'أول حجز جاي هيظهر هنا.', '<button class="button primary" data-action="new-booking">حجز جديد</button>')}</div>`}</div></section>
    <section class="card"><div class="section-heading"><h2>${admin ? 'بانتظار تعيين الأوبريشن' : 'آخر العمولات المخصصة لك'}</h2></div><div class="mini-list">${admin ? pending.slice(0,6).map(b => `<div class="mini-row"><div><strong>${e(b.clientName)}</strong><small>${e(dateTimeLabel(b.startAt))}</small></div><button class="button small soft" data-action="edit-booking" data-id="${e(b.id)}">تعيين</button></div>`).join('') || empty('كله مترتب', 'كل الحجوزات القادمة متعينة لفريق نشط.') : [...store.commissions.values()].filter(c => store.bookings.get(c.bookingId)?.status !== 'cancelled').slice(-6).reverse().map(c => `<div class="mini-row"><div><strong>${e(store.bookings.get(c.bookingId)?.clientName || 'حجز')}</strong><small>${e(c.notes || 'عمولة مبيعات')}</small></div><strong>${e(money(c.amountEgp))}</strong></div>`).join('') || empty('لا توجد عمولات بعد', 'العمولات المعتمدة من المدير هتظهر هنا.')}</div></section></div></div>`;
}
export function bookingsView() {
  const f = filters.bookings; let list = [...store.bookings.values()];
  if (store.profile.role === 'sales') list = list.filter(b => b.salesId === store.user.uid);
  list = list.filter(b => (!f.from || b.eventDate >= f.from) && (!f.to || b.eventDate <= f.to) && (!f.status || b.status === f.status)
    && (!f.lead || b.leadSource === f.lead) && (!f.search || `${b.clientName} ${b.phone} ${b.whatsapp} ${b.venueName} ${b.salesName}`.toLowerCase().includes(f.search.toLowerCase())));
  list = sortedBookings(list).reverse();
  return `<div class="page-stack"><section class="card"><div class="filters" data-filter-group="bookings">
    <label class="search">ابحث عن حجز<input id="booking-search" type="search" data-filter="search" placeholder="اسم العميل، الهاتف، المكان…" value="${e(f.search)}"></label>
    <label>من تاريخ<input id="booking-from" type="date" data-filter="from" value="${e(f.from)}"></label><label>إلى تاريخ<input id="booking-to" type="date" data-filter="to" value="${e(f.to)}"></label>
    <label>الحالة<select id="booking-status" data-filter="status">${options(STATUSES,f.status,'كل الحالات')}</select></label>
    <label>مصدر العميل<select id="booking-lead" data-filter="lead">${options(LEADS,f.lead,'كل المصادر')}</select></label><button class="button secondary" data-action="clear-filters">مسح</button>
    </div></section><div class="section-heading"><h2>${store.profile.role === 'sales' ? 'حجوزاتي' : 'كل الحجوزات'}</h2><span class="pill-count">${list.length} حجز</span></div>
    <div class="booking-list">${list.length ? list.slice(0,f.limit).map(b => bookingCard(b)).join('') : `<div class="card">${empty('لا توجد حجوزات مطابقة','جرّب تغيير الفلاتر أو أضف حجزاً جديداً.')}</div>`}</div>${list.length > f.limit ? '<div class="row-end"><button class="button secondary" data-action="more-bookings">عرض المزيد</button></div>' : ''}</div>`;
}
export function scheduleView() {
  const day = filters.schedule.day; const b = dayBounds(day); const all = [...store.bookings.values()];
  const list = sortedBookings(all.filter(x => x.status !== 'cancelled' && toMillis(x.startAt) < b.end && toMillis(x.effectiveEndAt) > b.start));
  return `<div class="page-stack"><section class="card"><div class="section-heading"><div><h2>جدول الجهاز</h2><p>كل الحجوزات ووقت النقل؛ راجع الإتاحة قبل التأكيد.</p></div></div><div class="filters compact" data-filter-group="schedule"><button class="button secondary" data-action="previous-day">اليوم السابق</button><label>اختر اليوم<input id="schedule-day" type="date" data-filter="day" value="${e(day)}" required></label><button class="button secondary" data-action="today">اليوم</button><button class="button secondary" data-action="next-day">اليوم التالي</button></div><hr>${timelineHTML(day,all)}</section>
    <section><div class="section-heading"><h2>تفاصيل اليوم · ${e(dateLabel(b.start))}</h2><span class="pill-count">${list.length} حجز</span></div><div class="schedule-agenda">${list.length ? list.map(x => `<article class="agenda-row"><div class="agenda-time">${e(timeLabel(x.startAt))}<small>إلى ${e(timeLabel(x.endAt))}</small></div><div><div class="booking-top"><h3>${e(x.clientName)}</h3><button class="button small secondary" data-action="booking-details" data-id="${e(x.id)}">تفاصيل الحجز</button></div><p>${e(x.venueName)} · ${e(x.assignedOperationsName || 'غير معين بعد')}</p><p>نهاية الإيفنت: ${e(dateTimeLabel(x.endAt))} · متاح من: ${e(dateTimeLabel(x.effectiveEndAt))}</p>${statusBadge(x.status)} ${!x.assignedOperationsId ? '<span class="badge warning">بانتظار التعيين</span>' : ''}</div></article>`).join('') : `<div class="card">${empty('اليوم متاح','مفيش حجوزات أو وقت نقل يشغل الجهاز في اليوم ده.','<button class="button primary" data-action="new-booking">حجز جديد</button>')}</div>`}</div></section></div>`;
}
export function analyticsView() {
  const f = filters.analytics; const list = sortedBookings([...store.bookings.values()].filter(b => b.eventDate >= f.from && b.eventDate <= f.to && (!f.lead || b.leadSource === f.lead) && b.status !== 'cancelled'));
  const a = analytics(list, store.finances, store.costs, store.commissions);
  return `<div class="page-stack"><section class="card"><div class="section-heading"><div><h2>الأرقام اللي تهمك</h2><p>حسب تاريخ الإيفنت · الحجوزات غير الملغاة فقط.</p></div></div><div class="filters" data-filter-group="analytics"><label>شهر كامل<input type="month" id="analytics-month" data-filter="month" value="${e(f.month)}"></label><label>من تاريخ<input id="analytics-from" type="date" data-filter="from" value="${e(f.from)}"></label><label>إلى تاريخ<input id="analytics-to" type="date" data-filter="to" value="${e(f.to)}"></label><label>مصدر العميل<select id="analytics-lead" data-filter="lead">${options(LEADS,f.lead,'كل المصادر')}</select></label></div></section>
    <div class="stats-grid">${stat('إجمالي الحجوزات',a.count,'غير الملغاة')}${stat('إجمالي الإيراد',money(a.revenue),'قيمة الحجوزات التعاقدية',true)}${stat('إجمالي العربون',money(a.deposits),'للحجوزات المحددة')}${stat('المتبقي غير المحصل',money(a.remaining),'على العملاء')}${stat('المحصل فعلياً',money(a.collected),'العربون + المحصل من الباقي')}${stat('مصروفات وعمولات',money(a.costs),'مبيعات + أوبريشن + مصروفات')}${stat('صافي الربح',money(a.profit),'الإيراد التعاقدي − التكاليف المسجلة',true)}</div>
    ${a.missing ? `<div class="notice danger">${a.missing} حجز بدون مستند مالي ظاهر. الأرقام غير مكتملة؛ راجع البيانات قبل الاعتماد عليها.</div>` : ''}
    <section class="card flush"><div class="card-header"><h2>تفاصيل الإيراد والتكاليف</h2><p class="metric-note">صافي الربح ليس رصيداً نقدياً. المصروفات غير المسجلة تُحسب صفراً. راجع العربون وأي استرداد للحجوزات الملغاة خارج هذا التقرير.</p></div><div class="table-wrap"><table><thead><tr><th>العميل / التاريخ</th><th>المصدر</th><th>الإيراد</th><th>المحصل</th><th>المتبقي</th><th>المصروفات والعمولات</th><th>صافي الربح</th><th>التفاصيل</th></tr></thead><tbody>${list.map(b => {
      const row = analytics([b],store.finances,store.costs,store.commissions);
      return `<tr><td><strong>${e(b.clientName)}</strong><small>${e(dateLabel(b.startAt))}</small></td><td>${e(LEADS[b.leadSource])}</td><td>${e(money(row.revenue))}</td><td>${e(money(row.collected))}</td><td>${e(money(row.remaining))}</td><td>${e(money(row.costs))}</td><td>${e(money(row.profit))}</td><td><button class="button small soft" data-action="costs" data-id="${e(b.id)}">التكاليف</button></td></tr>`;
    }).join('')}</tbody><tfoot><tr><td colspan="2">الإجمالي</td><td>${e(money(a.revenue))}</td><td>${e(money(a.collected))}</td><td>${e(money(a.remaining))}</td><td>${e(money(a.costs))}</td><td>${e(money(a.profit))}</td><td></td></tr></tfoot></table></div>${!list.length ? empty('لا توجد حجوزات في الفترة','اختر فترة مختلفة أو مصدر عميل آخر.') : ''}</section></div>`;
}
export function commissionsView() {
  const list = [...store.commissions.values()].filter(c => c.salesId === store.user.uid && store.bookings.get(c.bookingId)?.status !== 'cancelled');
  const total = list.reduce((a,c) => a + Number(c.amountEgp),0);
  return `<div class="page-stack"><div class="stats-grid">${stat('عمولاتي المعتمدة',money(total),'تخصيص العمولة لا يعني صرفها',true)}${stat('حجوزات بعمولة',list.length,'بدون الحجوزات الملغاة')}</div><section class="card"><div class="section-heading"><h2>العمولات المخصصة لك</h2></div><div class="mini-list">${list.map(c => `<div class="mini-row"><div><strong>${e(store.bookings.get(c.bookingId)?.clientName || 'حجز')}</strong><small>${e(c.notes || 'عمولة مبيعات')}</small></div><strong>${e(money(c.amountEgp))}</strong><button class="button small secondary" data-action="booking-details" data-id="${e(c.bookingId)}">الحجز</button></div>`).join('') || empty('لا توجد عمولات بعد','ستظهر العمولات هنا بعد تخصيصها من المدير.')}</div></section></div>`;
}
export function operationsView(tab = 'today') {
  const bounds = dayBounds(dateKey()); let list = [...store.bookings.values()].filter(b => b.assignedOperationsId === store.user.uid && b.status !== 'cancelled');
  if (tab === 'completed') list = sortedBookings(list.filter(b => b.status === 'done')).reverse();
  else if (tab === 'upcoming') list = sortedBookings(list.filter(b => b.status !== 'done' && (toMillis(b.startAt) >= bounds.end || toMillis(b.effectiveEndAt) <= bounds.start)));
  else list = sortedBookings(list.filter(b => b.status !== 'done' && toMillis(b.startAt) < bounds.end && toMillis(b.effectiveEndAt) > bounds.start));
  const overdue = tab === 'upcoming' ? list.filter(b => toMillis(b.endAt) <= bounds.start).length : 0;
  const greeting = {today:'كل اللي محتاجه للإيفنت، هنا.',upcoming:'مواعيدك الجاية في مكان واحد.',completed:'لحظات خلصت وذكريات فضلت.'};
  return `<div class="ops-view page-stack"><section class="ops-summary"><span class="eyebrow">أهلاً ${e(store.profile.name.split(' ')[0])}</span><h2>${greeting[tab]}</h2><p>${list.length} حجز مسند ليك · بتوقيت القاهرة</p></section><div class="segmented"><button data-action="ops-tab" data-tab="today" class="${tab === 'today'?'active':''}">حجوزات اليوم</button><button data-action="ops-tab" data-tab="upcoming" class="${tab === 'upcoming'?'active':''}">القادمة</button><button data-action="ops-tab" data-tab="completed" class="${tab === 'completed'?'active':''}">السجل المكتمل</button></div>${overdue ? `<div class="notice warning">${overdue} حجز سابق لم تُستكمل مراحله. راجع حالة الجهاز مع المدير.</div>` : ''}<div class="booking-list">${list.length ? list.map(b => bookingCard(b,{ops:true})).join('') : `<div class="card">${empty('مفيش حجوزات هنا حالياً',tab === 'completed'?'الحجوزات اللي بتخلص بتظهر هنا.':'أي حجز يُسند ليك هيظهر تلقائياً هنا.')}</div>`}</div></div>`;
}
export function managementView() {
  return `<div class="catalog-grid">${[['team','الفريق','إدارة حسابات وصلاحيات فريق العمل'],['packages','الباكدجات','المدد والأسعار والتفعيل'],['settings','إعدادات النشاط','اسم النشاط ووقت النقل والتجهيز']].map(([key,title,description]) => `<a class="card" href="#${key}">${icon(key)}<h2>${title}</h2><p class="muted">${description}</p></a>`).join('')}</div>`;
}
