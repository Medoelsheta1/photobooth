import { store, createStaff, toggleStaff, savePackage, removePackage, saveSettings, saveCosts } from './store.js';
import { updateDoc, doc, serverTimestamp } from './sdk.js';
import { db } from './firebase-config.js';
import { $, empty, options, openModal, closeModal, busy, setModalSaving, toast, showError, confirmAction } from './ui.js';
import { escapeHTML as e, money, ROLES, normalizeEgyptPhone, toMillis } from './utils.js';

export function teamView() {
  const users = [...store.staff.values()].sort((a,b) => a.name.localeCompare(b.name,'ar'));
  return `<div class="page-stack"><div class="section-heading"><div><h2>فريق الذكريات</h2><p>الحسابات والصلاحيات · ${users.length} عضو</p></div><button class="button primary" data-action="new-staff">إضافة موظف</button></div><div class="team-grid">${users.map(u => `<article class="card team-card"><div class="profile"><span class="avatar">${e(u.name.slice(0,1))}</span><div><strong>${e(u.name)}</strong><small>${e(ROLES[u.role])}</small></div></div><span class="badge ${u.active ? 'role' : 'cancelled'}">${u.active ? 'حساب نشط' : 'حساب معطل'}</span><p class="team-contact ltr">${e(u.email)}</p><p class="team-contact ltr">${e(u.phone || '—')}</p><div class="form-actions"><button class="button secondary small" data-action="edit-staff" data-id="${e(u.id)}">تعديل البيانات</button><button class="button soft small" data-action="pay-plan" data-id="${e(u.id)}">الراتب والعمولات</button>${u.id !== store.user.uid ? `<button class="button ${u.active ? 'danger' : 'soft'} small" data-action="toggle-staff" data-id="${e(u.id)}">${u.active ? 'تعطيل الحساب' : 'إعادة التفعيل'}</button>` : ''}</div></article>`).join('')}</div></div>`;
}
export function packagesView() {
  const packages = [...store.packages.values()].sort((a,b)=>a.hours-b.hours);
  return `<div class="page-stack"><div class="section-heading"><div><h2>باكدجات كل مناسبة</h2><p>السعر يُحفظ داخل الحجز؛ تغيير الباكدج لا يغير الحجوزات السابقة.</p></div><button class="button primary" data-action="new-package">إضافة باكدج</button></div><div class="catalog-grid">${packages.map(p => `<article class="card package-card ${p.active?'':'inactive'}"><div class="booking-top"><h3>${e(p.name)}</h3><span class="badge ${p.active?'role':'done'}">${p.active?'نشطة':'موقوفة'}</span></div><div class="package-hours">${e(p.hours)}<small>ساعة</small></div><strong class="package-price">${e(money(p.basePriceEgp))}</strong><p class="description">${e(p.description || 'باكدج فوتوبوث للمناسبات')}</p><div class="booking-actions"><button class="button soft small" data-action="edit-package" data-id="${e(p.id)}">تعديل الباكدج</button><button class="button danger small" data-action="delete-package" data-id="${e(p.id)}">حذف</button></div></article>`).join('')}</div>${!packages.length ? `<section class="card">${empty('أول باكدج، أول خطوة','أضف مدة الباكدج وسعرها عشان تبدأ تسجيل الحجوزات.','<button class="button primary" data-action="new-package">إضافة باكدج</button>')}</section>` : ''}</div>`;
}
export function settingsView() {
  return `<section class="card settings-card"><div class="section-heading"><div><h2>تفاصيل نشاطك</h2><p>وقت النقل يُطبق تلقائياً على الحجوزات الجديدة؛ الحجوزات الحالية تحتفظ بوقتها.</p></div></div><form id="settings-form"><div class="form-grid"><label class="span-2">اسم النشاط<input name="businessName" value="${e(store.settings.businessName)}" required minlength="2" maxlength="100"></label><label>وقت النقل والتجهيز الافتراضي (ساعة)<input name="defaultBufferHours" type="number" value="${e(store.settings.defaultBufferHours)}" required min="0" max="24" step="0.25"></label><label>المنطقة الزمنية<input value="القاهرة · Africa/Cairo" disabled></label></div><div id="settings-error" class="notice danger" hidden role="alert"></div><div class="form-actions"><button class="button primary" type="submit">حفظ الإعدادات</button></div></form></section>`;
}
export function bindSettings() {
  const form = $('#settings-form'); if (!form) return;
  form.addEventListener('input', () => { form.dataset.dirty = 'true'; });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (!form.reportValidity()) return;
    await busy(form.querySelector('[type=submit]'), async () => {
      try { await saveSettings(Object.fromEntries(new FormData(form))); delete form.dataset.dirty; toast('تم حفظ إعدادات النشاط.'); }
      catch(error) { showError(error,$('#settings-error')); }
    });
  });
}
function bindModalForm(selector, task, success) {
  const form = $(selector);
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (!form.reportValidity()) return;
    await busy(form.querySelector('[type=submit]'), async () => {
      setModalSaving(true);
      try { await task(Object.fromEntries(new FormData(form)), form); setModalSaving(false); closeModal(); toast(success); }
      catch(error) { showError(error, form.querySelector('[role=alert]')); }
      finally { setModalSaving(false); }
    });
  });
}
export function openStaffForm(id = '') {
  const user = id ? store.staff.get(id) : null;
  const html = `<form id="staff-form"><div class="form-grid"><label class="span-2">الاسم<input name="name" required minlength="2" maxlength="100" value="${e(user?.name)}" autocomplete="off"></label><label class="span-2">البريد الإلكتروني<input name="email" type="email" required maxlength="254" dir="ltr" value="${e(user?.email)}" ${id?'disabled':''} autocomplete="off"></label><label class="span-2">رقم الهاتف<input name="phone" type="tel" maxlength="30" dir="ltr" value="${e(user?.phone)}" placeholder="01012345678"></label>${!id ? `<label>الدور<select name="role" required>${options({sales:ROLES.sales,operations:ROLES.operations},'sales')}</select></label><label>كلمة مرور أولية<input name="password" type="password" minlength="8" maxlength="128" required dir="ltr" autocomplete="new-password"></label>` : ''}</div><p class="field-hint">${id?'البريد والدور ثابتان لحماية ملكية الحجوزات والعمولات.':'الحساب الجديد لا يغير جلسة المدير. يفضل أن يغيّر الموظف كلمة المرور عبر «نسيت كلمة المرور؟» عند أول استخدام.'}</p><div class="notice danger" hidden role="alert"></div><div class="form-actions"><button class="button primary" type="submit">${id?'حفظ البيانات':'إنشاء حساب الموظف'}</button><button class="button secondary" type="button" data-action="close-modal">رجوع</button></div></form>`;
  if (!openModal(id ? 'تعديل بيانات الموظف' : 'إضافة فرد للفريق',html,{narrow:true,eyebrow:'إدارة الفريق'})) return;
  bindModalForm('#staff-form', async values => {
    if (id) await updateDoc(doc(db,'users',id),{name:values.name.trim(),phone:values.phone?normalizeEgyptPhone(values.phone):'',updatedAt:serverTimestamp()});
    else await createStaff(values);
  },id?'تم حفظ بيانات الموظف.':'تم إنشاء حساب الموظف بنجاح.');
}
export async function confirmToggleStaff(id) {
  const user = store.staff.get(id); if (!user) return;
  const result = await confirmAction(user.active?'تعطيل حساب الموظف':'إعادة تفعيل الحساب',user.active?`سيتم منع ${user.name} من قراءة أو تعديل أي بيانات فوراً. راجع الحجوزات المسندة إليه لإعادة تعيينها.`:`سيتمكن ${user.name} من استخدام التطبيق حسب صلاحياته.`,{label:user.active?'تعطيل الحساب':'إعادة التفعيل'});
  if (!result) return;
  try { await toggleStaff(id); toast(user.active?'تم تعطيل الحساب.':'تمت إعادة تفعيل الحساب.'); } catch(error) { showError(error); }
}
export function openPackageForm(id = '') {
  const p = store.packages.get(id);
  const html = `<form id="package-form"><div class="form-grid"><label class="span-2">اسم الباكدج<input name="name" required minlength="2" maxlength="100" value="${e(p?.name)}"></label><label>المدة بالساعات<input name="hours" type="number" required min="0.25" max="24" step="0.25" value="${e(p?.hours ?? 2)}"></label><label>السعر الأساسي (ج.م)<input name="basePriceEgp" type="number" required min="0" max="10000000" step="0.01" value="${e(p?.basePriceEgp ?? '')}" inputmode="decimal"></label><label class="span-2">وصف الباكدج<textarea name="description" maxlength="1000" rows="3">${e(p?.description)}</textarea></label><label class="check span-2"><input name="active" type="checkbox" ${p?.active !== false ? 'checked':''}>متاحة للحجوزات الجديدة</label></div><div class="notice danger" hidden role="alert"></div><div class="form-actions"><button class="button primary" type="submit">حفظ الباكدج</button><button class="button secondary" type="button" data-action="close-modal">رجوع</button></div></form>`;
  if (!openModal(id?'تعديل الباكدج':'باكدج جديدة',html,{narrow:true,eyebrow:'المدد والأسعار'})) return;
  bindModalForm('#package-form',(v,form)=>savePackage(id,{...v,active:form.elements.namedItem('active').checked}),'تم حفظ الباكدج.');
}
export async function confirmRemovePackage(id) {
  const result = await confirmAction('حذف الباكدج','لن تتأثر تفاصيل الحجوزات المسجلة سابقاً. يمكنك إيقاف الباكدج من التعديل بدلاً من حذفها.',{label:'حذف الباكدج'});
  if (!result) return;
  try { await removePackage(id); toast('تم حذف الباكدج.'); } catch(error) { showError(error); }
}
export function openCostsForm(id) {
  const b = store.bookings.get(id); if (!b) return;
  const cost = store.costs.get(id); const commission = store.commissions.get(id);
  const amount = (label,name,value=0) => `<label>${e(label)}<input name="${e(name)}" value="${e(value)}" type="number" required min="0" max="10000000" step="0.01" inputmode="decimal"></label>`;
  const html = `<form id="costs-form"><p class="muted">${e(b.clientName)} · القيم بالجنيه المصري. رسوم الانتقال على العميل مستقلة عن تكلفة انتقال الفريق.</p><hr><div class="form-grid">${amount('ورق وطباعة وأحبار (ج.م)','printEgp',cost?.printEgp)}${amount('تكلفة انتقالات الفريق (ج.م)','transportEgp',cost?.transportEgp)}${amount('مصروفات أخرى (ج.م)','miscEgp',cost?.miscEgp)}${amount('بونص إضافي للأوبريشن غير الأجر الأساسي (ج.م)','operationsBonusEgp',cost?.operationsBonusEgp)}<label class="span-2">بيان المصروفات<textarea name="notes" maxlength="2000">${e(cost?.notes)}</textarea></label>${amount(`عمولة المبيعات · ${b.salesName} (ج.م)`,'salesCommissionEgp',commission?.amountEgp)}<label>ملاحظة العمولة (تظهر للمبيعات)<input name="commissionNotes" maxlength="500" value="${e(commission?.notes)}"></label></div><label class="check"><input name="overridePackageCommission" type="checkbox" ${(commission?.overridePackageCommission ?? Number(commission?.amountEgp || 0)>0)?'checked':''}>استبدال عمولة الباكدج لهذا الحجز بالمبلغ المدخل أعلاه</label><p class="field-hint">إذا لم تفعل الاستبدال تُحسب العمولة من خطة الموظف. البونص يضاف إلى أجر الأوبريشن. الاستحقاق بعد اكتمال الإيفنت فقط؛ تظهر التفاصيل في كشف الموظف الخاص.</p><div class="notice danger" hidden role="alert"></div><div class="form-actions"><button class="button primary" type="submit">حفظ المصروفات والعمولات</button><button class="button secondary" type="button" data-action="close-modal">رجوع</button></div></form>`;
  if (!openModal('مصروفات وعمولات الإيفنت',html,{eyebrow:'حسابات النشاط'})) return;
  bindModalForm('#costs-form',(values,form)=>saveCosts(id,{...values,overridePackageCommission:form.elements.namedItem('overridePackageCommission').checked},cost?toMillis(cost.updatedAt):0,commission?toMillis(commission.updatedAt):0),'تم حفظ المصروفات والعمولات.');
}
