import { eventEarnings, statementId } from './compensation.js';
import { store, isOwner, canOperate, saveBooking, saveOperationsNote } from './store.js';
import { $, options, openModal, closeModal, setModalSaving, busy, toast, showError } from './ui.js';
import {
  escapeHTML as e, dateKey, dateLabel, timeLabel, dateTimeLabel, bookingWindow, findConflicts, conflictMessage,
  financialTotals, paymentSummary, money, normalizeEgyptPhone, whatsappLink, safeMapsUrl, STATUSES, STAGES, LEADS, EVENTS, METHODS, countdown, toMillis
} from './utils.js';

const input = (label, name, value = '', type = 'text', attributes = '') => `<label>${e(label)}<input name="${e(name)}" type="${type}" value="${e(value)}" ${attributes}></label>`;
const select = (label, name, values, value, empty = '') => `<label>${e(label)}<select name="${e(name)}" required>${options(values, value, empty)}</select></label>`;
const note = (label, name, value = '', max = 2000) => `<label class="span-2">${e(label)}<textarea name="${e(name)}" rows="3" maxlength="${max}">${e(value)}</textarea></label>`;

export function openBookingForm(id = '') {
  if (!['admin', 'sales'].includes(store.profile.role)) return;
  const original = id ? store.bookings.get(id) : null;
  if (id && (!original || !isOwner(original))) { toast('يمكنك تعديل حجوزاتك الخاصة فقط.', 'error'); return; }
  if (original?.status === 'cancelled') { toast('الحجز ملغي؛ يمكنك مراجعة تفاصيله فقط.', 'error'); return; }
  const finance = id ? store.finances.get(id) : null;
  if (id && !finance) { toast('لم يتم تحميل بيانات الدفع لهذا الحجز. راجع الاتصال والصلاحيات.', 'error'); return; }
  const packages = [...store.packages.values()].filter(p => p.active || p.id === original?.packageId).sort((a, b) => a.hours - b.hours);
  if (!packages.length && !original) { toast('أضف باكدج نشطة أولاً من إدارة الباكدجات.', 'error'); if (store.profile.role === 'admin') location.hash = 'packages'; return; }
  const packageId = original?.packageId || packages[0]?.id;
  const currentPackage = packages.find(p => p.id === packageId);
  const packageOptions = Object.fromEntries(packages.map(p => [p.id, `${p.name} · ${p.hours} ساعة${p.active ? '' : ' (موقوفة)'}`]));
  if (original && !packageOptions[original.packageId]) packageOptions[original.packageId] = `الباكدج المحفوظة · ${original.packageHours} ساعة`;
  const operations = Object.fromEntries([...store.staff.values()].filter(u => u.role === 'operations' && u.active).map(u => [u.id, u.name]));
  if (original?.assignedOperationsId && !operations[original.assignedOperationsId]) operations[original.assignedOperationsId] = `${original.assignedOperationsName} (غير نشط؛ أعد التعيين)`;
  const b = original || {}; const f = finance || {};
  const html = `<form id="booking-form">
    <div id="booking-error" class="notice danger" hidden role="alert"></div>
    <section class="form-section"><h3>العميل والإيفنت</h3><div class="form-grid">
      ${input('اسم العميل', 'clientName', b.clientName, 'text', 'required minlength="2" maxlength="100" autocomplete="name"')}
      ${input('رقم الهاتف', 'phone', b.phone, 'tel', 'required maxlength="30" dir="ltr" autocomplete="tel" placeholder="01012345678"')}
      ${input('رقم واتساب', 'whatsapp', b.whatsapp, 'tel', 'maxlength="30" dir="ltr" placeholder="نفس رقم الهاتف إذا تُرك فارغاً"')}
      ${select('مصدر العميل', 'leadSource', LEADS, b.leadSource || 'instagram')}
      ${select('نوع الإيفنت', 'eventType', EVENTS, b.eventType || 'wedding')}
      ${input('اسم المكان / القاعة', 'venueName', b.venueName, 'text', 'required minlength="2" maxlength="150"')}
      ${input('العنوان', 'address', b.address, 'text', 'required minlength="2" maxlength="500"')}
      ${input('رابط خرائط جوجل', 'mapsUrl', b.mapsUrl, 'url', 'maxlength="2000" dir="ltr" placeholder="https://maps.app.goo.gl/..."')}
    </div></section>
    <section class="form-section"><h3>ميعاد الجهاز والتكليف</h3><div class="form-grid">
      ${select('الباكدج', 'packageId', packageOptions, packageId)}
      ${input('مدة الباكدج (ساعة)', 'packageHours', b.packageHours ?? currentPackage?.hours ?? 2, 'number', 'readonly required step="0.25" min="0.25" max="24"')}
      ${input('تاريخ الإيفنت · القاهرة', 'eventDate', b.eventDate || dateKey(), 'date', 'required min="2020-01-01" max="2100-12-31"')}
      ${input('وقت البداية · القاهرة', 'startTime', b.startTime || '18:00', 'time', 'required step="60"')}
      ${input('ساعات إضافية', 'extraHours', b.extraHours ?? 0, 'number', 'required step="0.25" min="0" max="24"')}
      ${input('وقت النقل والتجهيز بعد الإيفنت (ساعة)', 'bufferHours', b.bufferHours ?? store.settings.defaultBufferHours, 'number', 'required step="0.25" min="0" max="24"')}
      <label class="span-2">مسؤول الأوبريشن<select name="assignedOperationsId">${options(operations, b.assignedOperationsId || '', 'غير معين بعد')}</select></label>
      ${note('ملاحظات التجهيز (بدون مبالغ مالية)', 'setupNotes', b.setupNotes)}
      ${note('الإضافات المطلوب تنفيذها (بدون أسعار)', 'operationalAddons', b.operationalAddons, 1000)}
    </div><div id="booking-availability" class="notice availability" aria-live="polite"></div><p class="field-hint">يُحسب وقت النهاية تلقائياً حتى لو الإيفنت عدى منتصف الليل. الساعات الإضافية تُسعّر ضمن الإضافات أدناه.</p></section>
    <section class="form-section"><h3>قيمة الحجز · الجنيه المصري</h3><div class="form-grid">
      ${input('سعر الباكدج الأساسي (ج.م)', 'basePriceEgp', f.basePriceEgp ?? currentPackage?.basePriceEgp ?? 0, 'number', 'required min="0" max="10000000" step="0.01" inputmode="decimal"')}
      ${input('رسوم الانتقالات على العميل (ج.م)', 'transportFeeEgp', f.transportFeeEgp ?? 0, 'number', 'required min="0" max="10000000" step="0.01" inputmode="decimal"')}
      ${input('وصف الإضافات المدفوعة', 'addonDescription', f.addonDescription, 'text', 'maxlength="1000" placeholder="مثلاً: ساعة إضافية + دفتر ضيوف"')}
      ${input('إجمالي سعر الإضافات (ج.م)', 'addonsEgp', f.addonsEgp ?? 0, 'number', 'required min="0" max="10000000" step="0.01" inputmode="decimal"')}
    </div></section>
    <section class="form-section"><h3>العربون والتحصيل</h3><div class="form-grid">
      ${input('العربون المدفوع (ج.م)', 'depositEgp', f.depositEgp ?? '', 'number', 'required min="0.01" max="10000000" step="0.01" inputmode="decimal"')}
      ${select('طريقة دفع العربون', 'depositMethod', METHODS, f.depositMethod || 'instapay')}
      <div class="span-2">${input('مرجع العربون / حساب أو رقم المُرسل', 'depositReference', f.depositReference, 'text', 'maxlength="200"')}</div>
      ${input('المحصل من باقي المبلغ حتى الآن (ج.م)', 'remainingPaidEgp', f.remainingPaidEgp ?? 0, 'number', 'required min="0" max="10000000" step="0.01" inputmode="decimal"')}
      <label>طريقة تحصيل الباقي<select name="remainingMethod">${options(METHODS, f.remainingMethod || '', 'اختر عند التحصيل')}</select></label>
      <div class="span-2">${input('مرجع تحصيل الباقي / حساب أو رقم المُرسل', 'remainingReference', f.remainingReference, 'text', 'maxlength="200"')}</div>
    </div><p class="field-hint">أدخل إجمالي ما تم تحصيله من الباقي، وليس قيمة دفعة جديدة. تأكد من وصول العربون قبل تأكيد الحجز.</p></section>
    <div id="finance-preview" class="finance-summary" aria-live="polite"></div>
    <div class="form-actions sticky"><button class="button primary" type="submit">${id ? 'حفظ التعديلات' : 'تأكيد الحجز'}</button><button class="button secondary" type="button" data-action="close-modal">رجوع</button></div>
  </form>`;
  if (!openModal(id ? `تعديل حجز ${b.clientName}` : 'حجز لحظة جديدة', html, { eyebrow: 'الحجوزات', refresh: () => updateAvailability() })) return;
  const form = $('#booking-form'); const field = name => form.elements.namedItem(name);
  function values() { return Object.fromEntries(new FormData(form)); }
  function updateAvailability() {
    if (!form.isConnected) return;
    const node = $('#booking-availability');
    try {
      const window = bookingWindow(values()); const conflicts = findConflicts(window, [...store.bookings.values()], id);
      node.className = `notice availability${conflicts.length ? ' danger' : ''}`;
      node.textContent = conflicts.length ? `الميعاد متعارض:\n${conflictMessage(conflicts)}` : `لا يوجد تعارض حسب الجدول المعروض؛ سيتم تأكيد الإتاحة عند الحفظ.\nنهاية الإيفنت: ${dateTimeLabel(window.endAt)}\nمتاح للحجز التالي من: ${dateTimeLabel(window.effectiveEndAt)}`;
    } catch (error) { node.className = 'notice warning availability'; node.textContent = error.message; }
  }
  function updateFinance() {
    const v = values(); const preview = $('#finance-preview');
    field('depositReference').required = v.depositMethod !== 'cash';
    field('addonDescription').required = Number(v.addonsEgp) > 0;
    field('remainingMethod').required = Number(v.remainingPaidEgp) > 0;
    field('remainingReference').required = Number(v.remainingPaidEgp) > 0 && v.remainingMethod !== 'cash';
    try {
      const totals = financialTotals(v); const p = paymentSummary(totals);
      preview.innerHTML = `<div><span>الإجمالي</span><strong>${e(money(totals.totalPriceEgp))}</strong></div><div><span>إجمالي المحصل</span><strong>${e(money(p.paid))}</strong></div><div><span>المتبقي · ${e(p.status)}</span><strong>${e(money(p.remaining))}</strong></div>`;
    } catch (error) { preview.innerHTML = `<p class="span-2">${e(error.message)}</p>`; }
  }
  form.addEventListener('change', event => {
    if (event.target.name === 'packageId') {
      const p = store.packages.get(event.target.value);
      if (p) { field('packageHours').value = p.hours; field('basePriceEgp').value = p.basePriceEgp; }
    }
    updateAvailability(); updateFinance();
  });
  form.addEventListener('input', () => { updateAvailability(); updateFinance(); });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (!form.reportValidity()) return;
    const button = form.querySelector('[type=submit]');
    await busy(button, async () => {
      setModalSaving(true); $('#booking-error').hidden = true;
      try {
        const v = values(); const window = bookingWindow(v);
        const staff = v.assignedOperationsId ? store.staff.get(v.assignedOperationsId) : null;
        if (v.assignedOperationsId && (!staff?.active || staff.role !== 'operations')) throw new Error('اختر مسؤول أوبريشن نشطاً أو اترك الحجز غير معين.');
        const op = {
          clientName: v.clientName.trim(), phone: normalizeEgyptPhone(v.phone), whatsapp: normalizeEgyptPhone(v.whatsapp || v.phone),
          leadSource: v.leadSource, eventType: v.eventType, venueName: v.venueName.trim(), address: v.address.trim(),
          mapsUrl: v.mapsUrl.trim() ? safeMapsUrl(v.mapsUrl.trim()) : '', setupNotes: v.setupNotes.trim(), operationalAddons: v.operationalAddons.trim(),
          packageId: v.packageId, packageHours: Number(v.packageHours), extraHours: Number(v.extraHours), bufferHours: Number(v.bufferHours),
          eventDate: v.eventDate, startTime: v.startTime, ...window,
          assignedOperationsId: staff?.id || '', assignedOperationsName: staff?.name || '', status: original?.status || 'confirmed'
        };
        const financeValues = { ...financialTotals(v), addonDescription: v.addonDescription.trim(), depositMethod: v.depositMethod,
          depositReference: v.depositReference.trim(), remainingMethod: v.remainingMethod, remainingReference: v.remainingReference.trim(), revision: finance?.revision || 0 };
        await saveBooking(op, financeValues, original); setModalSaving(false); closeModal(); toast(id ? 'تم حفظ التعديلات.' : 'تم تأكيد الحجز. لحظة جديدة في الطريق!');
      } catch (error) { showError(error, $('#booking-error')); }
      finally { setModalSaving(false); }
    });
  });
  updateAvailability(); updateFinance();
}

export function statusBadge(status) { return `<span class="badge ${e(status)}">${e(STATUSES[status] || status)}</span>`; }
export function progressHTML(b) {
  return `${b.status === 'cancelled' ? `<div class="notice danger">تم إلغاء الحجز: ${e(b.cancelReason)}</div>` : ''}<ol class="stepper">${STAGES.map(stage => `<li class="${b.statusTimes?.[stage] ? 'completed' : ''}"><strong>${e(STATUSES[stage])}</strong>${b.statusTimes?.[stage] ? `<time>${e(dateTimeLabel(b.statusTimes[stage]))}</time>` : ''}</li>`).join('')}</ol>${b.status === 'live' ? `<div class="live-indicator" data-countdown="${toMillis(b.endAt)}">${e(countdown(b.endAt))}</div>` : ''}`;
}
function financeHTML(f) {
  if (!f) return '<p class="muted">تفاصيل الدفع متاحة لمسؤول المبيعات صاحب الحجز والمدير.</p>';
  const p = paymentSummary(f);
  return `<h3>قيمة الحجز والتحصيل</h3><dl class="detail-grid"><div><dt>سعر الباكدج</dt><dd>${e(money(f.basePriceEgp))}</dd></div><div><dt>رسوم الانتقالات على العميل</dt><dd>${e(money(f.transportFeeEgp))}</dd></div><div class="span-2"><dt>الإضافات المدفوعة</dt><dd>${e(f.addonDescription || 'لا توجد إضافات')} · ${e(money(f.addonsEgp))}</dd></div><div><dt>العربون · ${e(METHODS[f.depositMethod])}</dt><dd>${e(money(f.depositEgp))}<small class="muted"> ${e(f.depositReference)}</small></dd></div><div><dt>المحصل من الباقي · ${e(METHODS[f.remainingMethod] || 'لم يُحصّل')}</dt><dd>${e(money(f.remainingPaidEgp))}<small class="muted"> ${e(f.remainingReference)}</small></dd></div></dl><div class="finance-summary"><div><span>الإجمالي</span><strong>${e(money(f.totalPriceEgp))}</strong></div><div><span>إجمالي المحصل</span><strong>${e(money(p.paid))}</strong></div><div><span>${e(p.status)}</span><strong>${e(money(p.remaining))}</strong></div></div>`;
}
export function openBookingDetails(id) {
  const b = store.bookings.get(id); if (!b) return;
  const isOps = store.profile.role === 'operations'; let mapsUrl;
  const ownStatement=store.payroll.get(statementId(store.user.uid,b.eventDate.slice(0,7)));
  const myCommission=ownStatement?.entries.find(row=>row.bookingId===id)?.commissionEgp ?? eventEarnings(b,store.user.uid,store.payPlans.get(store.user.uid),store.costs,store.commissions).commissionEgp;
  try { mapsUrl = safeMapsUrl(b.mapsUrl, `${b.venueName} ${b.address}`); } catch { mapsUrl = safeMapsUrl('', `${b.venueName} ${b.address}`); }
  const detail = `<div class="section-heading"><div>${statusBadge(b.status)} ${!b.assignedOperationsId && !['cancelled','done'].includes(b.status) ? '<span class="badge warning">غير معين بعد</span>' : ''}</div><span class="muted">${e(EVENTS[b.eventType])}</span></div>
    <div class="detail-actions"><a class="button soft" href="tel:${e(b.phone)}">اتصال بالعميل</a><a class="button soft" href="${e(whatsappLink(b.whatsapp))}" target="_blank" rel="noopener noreferrer">واتساب</a><a class="button secondary" href="${e(mapsUrl)}" target="_blank" rel="noopener noreferrer">فتح اللوكيشن</a></div>
    <dl class="detail-grid"><div><dt>البداية · القاهرة</dt><dd>${e(dateTimeLabel(b.startAt))}</dd></div><div><dt>النهاية · القاهرة</dt><dd>${e(dateTimeLabel(b.endAt))}</dd></div><div><dt>المدة</dt><dd>باكدج ${e(b.packageHours)} ساعة${b.extraHours ? ` + ${e(b.extraHours)} ساعة إضافية` : ''}</dd></div><div><dt>النقل والتجهيز بعد الإيفنت</dt><dd>${e(b.bufferHours)} ساعة · حتى ${e(dateTimeLabel(b.effectiveEndAt))}</dd></div><div><dt>المكان</dt><dd>${e(b.venueName)}</dd></div><div><dt>العنوان</dt><dd>${e(b.address)}</dd></div>${!isOps ? `<div><dt>مسؤول المبيعات · ${e(LEADS[b.leadSource])}</dt><dd>${e(b.salesName)}</dd></div><div><dt>مسؤول الأوبريشن</dt><dd>${e(b.assignedOperationsName || 'غير معين بعد')}</dd></div>` : ''}</dl>
    ${b.setupNotes ? `<h3>ملاحظات التجهيز</h3><p class="note-block">${e(b.setupNotes)}</p>` : ''}${b.operationalAddons ? `<h3>الإضافات المطلوب تنفيذها</h3><p class="note-block">${e(b.operationalAddons)}</p>` : ''}
    <hr><div id="detail-progress">${progressHTML(b)}</div><div id="detail-next"></div>
    ${canOperate(b) && b.status !== 'cancelled' ? `<form id="operations-note-form"><label>ملاحظات الأوبريشن<textarea name="operationsNote" rows="3" maxlength="2000">${e(b.operationsNotes)}</textarea></label><div class="form-actions"><button class="button soft" type="submit">حفظ الملاحظة</button></div></form>` : b.operationsNotes ? `<h3>ملاحظات الأوبريشن</h3><p class="note-block">${e(b.operationsNotes)}</p>` : ''}
    ${!isOps ? `<hr><div id="detail-finance">${financeHTML(store.finances.get(id))}</div>${store.profile.role === 'sales' && b.salesId === store.user.uid ? `<p class="note-block">عمولة هذا الإيفنت المكتمل: ${e(money(myCommission))} · <a href="#commissions" data-action="close-modal">راتبي وعمولاتي</a>${b.status==='done'?'':' (تستحق بعد انتهاء الإيفنت)'}</p>` : ''}<div class="form-actions">${isOwner(b) && b.status !== 'cancelled' ? `<button class="button primary" data-action="edit-booking" data-id="${e(id)}">تعديل الحجز والتحصيل</button>` : ''}${store.profile.role === 'admin' ? `<button class="button secondary" data-action="costs" data-id="${e(id)}">مصروفات وعمولات</button>` : ''}${isOwner(b) && !['done','cancelled'].includes(b.status) ? `<button class="button danger" data-action="cancel-booking" data-id="${e(id)}">إلغاء الحجز</button>` : ''}</div>` : ''}`;
  function update() {
    const current = store.bookings.get(id); if (!current) return;
    const progress = $('#detail-progress'); if (progress) progress.innerHTML = progressHTML(current);
    const next = STAGES[STAGES.indexOf(current.status) + 1];
    const action = $('#detail-next'); if (action) action.innerHTML = canOperate(current) && next && current.status !== 'cancelled' ? `<button class="button primary full" data-action="advance" data-id="${e(id)}" data-status="${e(current.status)}">${e(STATUSES[next])}</button><hr>` : '';
    const financeNode = $('#detail-finance'); if (financeNode) financeNode.innerHTML = financeHTML(store.finances.get(id));
    const area = $('#operations-note-form textarea'); if (area && !area.dataset.dirty) area.value = current.operationsNotes;
  }
  if (!openModal(b.clientName, detail, { eyebrow: `${dateLabel(b.startAt)} · ${timeLabel(b.startAt)}`, refresh: update })) return;
  update(); const noteForm = $('#operations-note-form');
  if (noteForm) {
    noteForm.querySelector('textarea').addEventListener('input', event => { event.target.dataset.dirty = 'true'; });
    noteForm.addEventListener('submit', async event => {
      event.preventDefault(); const area = noteForm.elements.namedItem('operationsNote');
      await busy(noteForm.querySelector('[type=submit]'), async () => {
        try { await saveOperationsNote(id, area.value); delete area.dataset.dirty; toast('تم حفظ ملاحظة الأوبريشن.'); }
        catch (error) { showError(error); }
      });
    });
  }
}
