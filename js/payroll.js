import { store } from './store.js';
import { $, options, stat, empty, openModal, closeModal, setModalSaving, busy, toast, showError, confirmAction } from './ui.js';
import { escapeHTML as e, money, roundMoney, ROLES, METHODS, dateKey, dateTimeLabel } from './utils.js';
import { SALARY_TYPES, PAYROLL_STATUS, validMonth, monthLabel, statementId, planApplies, calculatePayroll, payrollSourceKey } from './compensation.js';
import { savePayPlan, approvePayroll, markPayrollPaid } from './payroll-store.js';

export const payrollFilters = { month: dateKey().slice(0, 7), search: '', role: '' };
export function draftForEmployee(uid, month) {
  const old = store.payroll.get(statementId(uid, month));
  const base = calculatePayroll(uid, store.staff.get(uid) || (uid === store.user.uid ? store.profile : null), store.payPlans.get(uid), month,
    store.bookings.values(), store.costs, store.commissions, 0, old?.notes || '');
  const adjustmentEgp = old?.adjustmentEgp || 0; const totalEgp = roundMoney(base.totalEgp + adjustmentEgp);
  return { ...base, adjustmentEgp, totalEgp, invalidAdjustment: totalEgp < 0 };
}
function statusBadge(record) {
  return `<span class="badge ${record?.status === 'paid' ? 'live' : record ? 'confirmed' : 'warning'}">${e(PAYROLL_STATUS[record?.status || 'draft'])}</span>`;
}
function statementSummary(s) {
  return `<div class="stats-grid payroll-stats">${stat('الراتب الشهري', money(s.baseSalaryEgp), s.salaryType === 'monthly' ? 'كامل الشهر؛ بدون توزيع يومي' : 'الأجر حسب الإيفنت')}${stat('أجر الإيفنتات', money(s.eventPayEgp), `${s.eventsCount} إيفنت مكتمل`)}${stat('عمولات الباكدجات', money(s.commissionEgp), 'مبالغ ثابتة بالجنيه المصري')}${stat('بونص إضافي', money(s.bonusEgp), 'إضافات الأوبريشن المعتمدة')}${stat('تسوية الشهر', money(s.adjustmentEgp), 'إضافة أو خصم موضح')}${stat('إجمالي المستحق', money(s.totalEgp), 'الراتب + أجر الإيفنت + العمولة + البونص + التسوية', true)}</div>`;
}
function entriesTable(s) {
  return `<div class="table-wrap"><table><thead><tr><th>الإيفنت / التاريخ</th><th>مدة الباكدج</th><th>أجر الإيفنت</th><th>العمولة</th><th>بونص</th><th>الإجمالي</th></tr></thead><tbody>${s.entries.map(row => `<tr><td><strong>${e(row.clientName)}</strong><small>${e(row.eventDate)}</small>${row.missingRate ? '<span class="badge warning">العمولة غير محددة؛ احتسبت صفراً</span>' : ''}</td><td>${e(row.packageHours)} ساعة</td><td>${e(money(row.eventPayEgp))}</td><td>${e(money(row.commissionEgp))}</td><td>${e(money(row.bonusEgp))}</td><td>${e(money(row.eventPayEgp + row.commissionEgp + row.bonusEgp))}</td></tr>`).join('')}</tbody></table></div>${!s.entries.length ? empty('لا توجد إيفنتات مكتملة لهذا الشهر', 'الراتب الشهري الثابت يُحتسب حتى لو لا توجد إيفنتات؛ أجر الإيفنت والعمولات للمكتمل فقط.') : ''}`;
}
function monthPicker(admin = false) {
  return `<section class="card"><div class="filters"><label>شهر المستحقات<input id="payroll-month" type="month" value="${e(payrollFilters.month)}" min="2020-01" max="2099-12" data-payroll-filter="month"></label>${admin ? `<label class="search">ابحث عن موظف<input id="payroll-search" type="search" value="${e(payrollFilters.search)}" placeholder="اسم الموظف" data-payroll-filter="search"></label><label>الدور<select id="payroll-role" data-payroll-filter="role">${options(ROLES, payrollFilters.role, 'كل الأدوار')}</select></label>` : ''}</div><p class="metric-note">حسب تاريخ الإيفنت. تستحق العمولات وأجور الإيفنتات بعد تسجيل «تم الانتهاء» فقط.</p></section>`;
}

export function adminPayrollView() {
  const month = payrollFilters.month;
  const ids = new Set([...store.staff.keys(), ...store.payPlans.keys()]);
  for (const record of store.payroll.values()) if (record.month === month) ids.add(record.employeeId);
  const rows = [...ids].map(uid => {
    const employee = store.staff.get(uid) || { name: store.payPlans.get(uid)?.employeeName || 'موظف', role: '', active: false };
    const plan = store.payPlans.get(uid); const draft = draftForEmployee(uid, month); const approved = store.payroll.get(statementId(uid, month));
    return { uid, employee, plan, draft, approved, statement: approved || draft,
      changed: !!approved && approved.sourceKey !== payrollSourceKey(draft) };
  }).filter(row => (!payrollFilters.search || row.employee.name.toLowerCase().includes(payrollFilters.search.toLowerCase())) && (!payrollFilters.role || row.employee.role === payrollFilters.role))
    .sort((a,b) => a.employee.name.localeCompare(b.employee.name, 'ar'));
  const total = rows.reduce((sum, r) => sum + r.statement.totalEgp, 0);
  const paid = rows.filter(r => r.approved?.status === 'paid').reduce((sum,r) => sum + r.statement.totalEgp, 0);
  return `<div class="page-stack"><section class="hero-banner"><div><span class="eyebrow">الفريق يستاهل حساب مرتب</span><h2>رواتب وعمولات ${e(monthLabel(month))}</h2><p>أجر أساسي لكل موظف، وعمولة مختلفة لكل باكدج. الاعتماد ينشر الكشف لصاحبه فقط.</p></div><span class="hero-icon" aria-hidden="true">✦</span></section>${monthPicker(true)}
    <div class="stats-grid">${stat('إجمالي الكشوف المعروضة', money(total), 'يشمل الكشوف التقديرية', true)}${stat('تم تسجيل صرفه', money(paid), 'كشوف مسجل صرفها بالكامل')}${stat('باقي الاعتماد / الصرف', money(total-paid), 'راجع الحالات قبل الصرف')}${stat('أفراد الفريق', rows.length, 'ضمن الفلاتر الحالية')}</div>
    <section class="card flush"><div class="card-header"><h2>حساب كل فرد في الفريق</h2><p class="metric-note">التعطيل يمنع الدخول فقط؛ لإيقاف راتب موظف حدد آخر شهر مستحق في إعداد أجره. الكشوف المصروفة ثابتة.</p></div><div class="table-wrap"><table><thead><tr><th>الموظف</th><th>نوع الأجر</th><th>الإيفنتات</th><th>راتب شهري</th><th>أجر إيفنتات</th><th>عمولات وبونص</th><th>الإجمالي</th><th>الحالة</th><th>التحكم</th></tr></thead><tbody>${rows.map(r=>`<tr><td><strong>${e(r.employee.name)}</strong><small>${e(ROLES[r.employee.role] || '')}${r.employee.active ? '' : ' · حساب معطل'}</small></td><td>${e(SALARY_TYPES[r.plan?.salaryType] || 'لم يضبط بعد')}</td><td>${r.statement.eventsCount}</td><td>${e(money(r.statement.baseSalaryEgp))}</td><td>${e(money(r.statement.eventPayEgp))}</td><td>${e(money(r.statement.commissionEgp + r.statement.bonusEgp))}</td><td><strong>${e(money(r.statement.totalEgp))}</strong></td><td>${statusBadge(r.approved)}${!planApplies(r.plan, month) ? '<small>خطة الأجر لا تشمل هذا الشهر</small>' : ''}${r.changed ? `<small class="payroll-warning">${r.approved.status === 'paid' ? 'تغيرت بيانات بعد الصرف؛ راجع تسوية لاحقة' : 'تغيرت المستحقات؛ حدّث الكشف'}</small>` : ''}</td><td><div class="booking-actions"><button class="button small secondary" data-action="pay-plan" data-id="${e(r.uid)}">إعداد الأجر</button><button class="button small soft" data-action="payroll-review" data-id="${e(r.uid)}">الكشف</button></div></td></tr>`).join('')}</tbody></table></div>${!rows.length ? empty('لا يوجد موظفون مطابقون', 'غيّر فلاتر الموظفين.') : ''}</section>
    <div class="notice">الراتب الشهري يُحتسب كاملاً من شهر البداية حتى شهر النهاية المحدد؛ لا يوجد توزيع تلقائي حسب أيام العمل. الإيفنتات المؤكدة أو الملغاة لا تولد عمولة أو أجر إيفنت.</div></div>`;
}

export function employeePayrollView() {
  const uid = store.user.uid; const month = payrollFilters.month; const plan = store.payPlans.get(uid);
  const approved = store.payroll.get(statementId(uid, month)); const s = approved || draftForEmployee(uid, month);
  return `<div class="page-stack"><section class="hero-banner"><div><span class="eyebrow">حسابك، واضح قدامك</span><h2>راتبي وعمولاتي</h2><p>${e(store.profile.name)} · ${e(monthLabel(month))}</p></div><span class="hero-icon" aria-hidden="true">✦</span></section>${monthPicker()}
    <section class="card"><div class="section-heading"><div><h2>كشف ${e(monthLabel(month))}</h2><p>${e(SALARY_TYPES[s.salaryType])}</p></div>${statusBadge(approved)}</div>${!approved ? '<div class="notice warning">هذه معاينة للمستحقات حسب الإيفنتات المكتملة وإعداد الأجر الحالي. المدير يعتمد الكشف ويضيف أي بونص أو تسوية قبل الصرف.</div><hr>' : `<p class="metric-note">اعتمد في ${e(dateTimeLabel(approved.approvedAt))}${approved.status === 'paid' ? ` · مسجل الصرف في ${e(dateTimeLabel(approved.paidAt))} عبر ${e(METHODS[approved.paymentMethod])}` : ''}</p>`}${statementSummary(s)}${approved?.paymentReference ? `<p class="note-block">مرجع الصرف: ${e(approved.paymentReference)}</p>` : ''}${s.notes ? `<p class="note-block">${e(s.notes)}</p>` : ''}</section>
    <section class="card flush"><div class="card-header"><h2>مستحقات الإيفنتات المكتملة</h2><p class="metric-note">كل المبالغ هنا تخص أجرك وعمولتك فقط.</p></div>${entriesTable(s)}</section>
    <section class="card"><div class="section-heading"><div><h2>إعداد الأجر الحالي</h2><p>الكشوف المعتمدة تحتفظ بالأرقام المسجلة وقت اعتمادها.</p></div></div>${plan ? `<div class="finance-summary"><div><span>نوع الأجر</span><strong>${e(SALARY_TYPES[plan.salaryType])}</strong></div><div><span>${plan.salaryType === 'monthly' ? 'الراتب الشهري' : 'الأجر لكل إيفنت مكتمل'}</span><strong>${e(money(plan.baseAmountEgp))}</strong></div><div><span>فترة الاستحقاق</span><strong>${e(plan.startMonth)} ${plan.endMonth ? `إلى ${e(plan.endMonth)}` : 'وما بعدها'}</strong></div></div>${!planApplies(plan,month)?'<p class="notice warning">خطة الأجر الحالية لا تشمل الشهر المختار. راجع المدير إذا كان لديك مستحق غير ظاهر.</p>':''}<div class="table-wrap"><table><thead><tr><th>الباكدج</th><th>المدة</th><th>عمولتي لكل إيفنت مكتمل</th></tr></thead><tbody>${Object.entries(plan.packageRates).map(([id,rate])=>`<tr><td>${e(plan.packageLabels?.[id]?.name || 'باكدج محفوظة')}</td><td>${e(plan.packageLabels?.[id]?.hours || '—')} ساعة</td><td>${e(money(rate))}</td></tr>`).join('')}</tbody></table></div>${plan.notes ? `<p class="note-block">${e(plan.notes)}</p>` : ''}` : empty('لم يضبط الأجر بعد','تواصل مع المدير لتحديد نوع الأجر وعمولات الباكدجات.')}</section></div>`;
}

export function openPayPlanForm(uid) {
  if (store.profile.role !== 'admin') return;
  const employee = store.staff.get(uid); if (!employee) { toast('حساب الموظف غير موجود في دليل الفريق.', 'error'); return; }
  const plan = store.payPlans.get(uid);
  const packages = new Map([...store.packages.values()].map(p=>[p.id,{name:p.name,hours:p.hours,active:p.active}]));
  for(const [id,label] of Object.entries(plan?.packageLabels || {})) if(!packages.has(id)) packages.set(id,{...label,active:false});
  for(const b of store.bookings.values()) if((b.salesId===uid || b.assignedOperationsId===uid) && !packages.has(b.packageId)) packages.set(b.packageId,{name:`باكدج محفوظة ${b.packageHours} ساعات`,hours:b.packageHours,active:false});
  const rows = [...packages].sort((a,b)=>a[1].hours-b[1].hours);
  const html = `<form id="pay-plan-form"><p class="muted">${e(employee.name)} · ${e(ROLES[employee.role])}</p><hr><div class="form-grid"><label>نوع الأجر الأساسي<select name="salaryType" required>${options(SALARY_TYPES,plan?.salaryType||'monthly')}</select></label><label><span id="base-pay-label">${plan?.salaryType==='per_event'?'الأجر لكل إيفنت مكتمل':'الراتب الشهري الثابت'} (ج.م)</span><input name="baseAmountEgp" type="number" required min="0" max="10000000" step="0.01" value="${e(plan?.baseAmountEgp ?? 0)}" inputmode="decimal"></label><label>أول شهر مستحق<input name="startMonth" type="month" required min="2020-01" max="2099-12" value="${e(plan?.startMonth || dateKey().slice(0,7))}"></label><label>آخر شهر مستحق (اختياري)<input name="endMonth" type="month" min="2020-01" max="2099-12" value="${e(plan?.endMonth || '')}"></label><label class="check span-2"><input name="enabled" type="checkbox" ${plan?.enabled!==false?'checked':''}>تفعيل خطة الأجر</label></div><hr><h3>عمولة الموظف لكل باكدج (مبلغ ثابت بالجنيه)</h3><p class="field-hint">تضاف العمولة إلى الراتب الشهري أو إلى الأجر الثابت لكل إيفنت. الساعات الإضافية لا تضاعف العمولة.</p><div class="table-wrap"><table><thead><tr><th>الباكدج</th><th>المدة</th><th>عمولة الموظف (ج.م)</th></tr></thead><tbody>${rows.map(([id,p],i)=>`<tr><td><strong>${e(p.name)}</strong><small>${p.active?'متاحة':'باكدج محفوظة / موقوفة'}</small></td><td>${e(p.hours)} ساعة</td><td><label class="rate-input"><span class="sr-only">عمولة ${e(p.name)}</span><input name="rate_${i}" type="number" required min="0" max="10000000" step="0.01" value="${e(plan?.packageRates[id] ?? 0)}" inputmode="decimal"></label></td></tr>`).join('')}</tbody></table></div>${!rows.length?'<div class="notice warning">أضف الباكدجات أولاً لتحديد عمولة لكل باكدج.</div>':''}<label>ملاحظات الأجر (تظهر للموظف)<textarea name="notes" rows="3" maxlength="1000">${e(plan?.notes)}</textarea></label><p class="notice warning">التعديل يغير تقديرات الأشهر غير المعتمدة. الكشوف المعتمدة لا تتغير تلقائياً؛ يلزم تحديثها قبل الصرف، والمصروف لا يعدل.</p><div class="notice danger" role="alert" hidden></div><div class="form-actions"><button class="button primary" type="submit">حفظ إعداد الأجر</button><button class="button secondary" type="button" data-action="close-modal">رجوع</button></div></form>`;
  if(!openModal('راتب وعمولات الموظف',html,{eyebrow:'إدارة الأجور'}))return;
  const form=$('#pay-plan-form');
  form.elements.namedItem('salaryType').addEventListener('change',event=>{$('#base-pay-label').textContent=event.target.value==='monthly'?'الراتب الشهري الثابت (ج.م)':'الأجر لكل إيفنت مكتمل (ج.م)';});
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(!form.reportValidity())return;
    await busy(form.querySelector('[type=submit]'),async()=>{
      setModalSaving(true);
      try {
        const v=Object.fromEntries(new FormData(form));const packageRates={};const packageLabels={};
        rows.forEach(([id,p],i)=>{packageRates[id]=Number(v[`rate_${i}`]);packageLabels[id]={name:p.name,hours:p.hours};});
        await savePayPlan(uid,{...v,enabled:form.elements.namedItem('enabled').checked,packageRates,packageLabels},plan?.revision || 0);
        setModalSaving(false);closeModal();toast('تم حفظ الراتب وعمولات الباكدجات.');
      }catch(error){showError(error,form.querySelector('[role=alert]'));}finally{setModalSaving(false);}
    });
  });
}

export function openPayrollReview(uid) {
  if(store.profile.role!=='admin')return;
  const month=payrollFilters.month;const plan=store.payPlans.get(uid);const approved=store.payroll.get(statementId(uid,month));
  const draft=draftForEmployee(uid,month);const s=approved || draft;const paid=approved?.status==='paid';
  const changed=approved && approved.sourceKey!==payrollSourceKey(draft);
  const html=`<div class="section-heading"><div><h3>${e(s.employeeName)}</h3><p>${e(monthLabel(month))} · ${e(SALARY_TYPES[s.salaryType])}</p></div>${statusBadge(approved)}</div>
    ${changed?`<div class="notice warning">${paid?'تغيرت البيانات بعد الصرف. الكشف المصروف ثابت؛ سجّل الفرق كتسوية موضحة في شهر لاحق.':'تغيرت المستحقات بعد الاعتماد. حدّث الكشف قبل تسجيل الصرف.'}</div><hr>`:''}
    ${!paid && draft.invalidAdjustment?'<div class="notice danger">التسوية السابقة تجعل التقدير الجديد سالباً. عدّل التسوية قبل إعادة الاعتماد.</div>':''}<div id="payroll-summary">${statementSummary(paid?s:draft)}</div><hr>${entriesTable(paid?s:draft)}
    ${!paid?`<form id="payroll-approve-form"><div class="form-grid"><label>تسوية الشهر (إضافة موجبة / خصم سالب)<input name="adjustmentEgp" type="number" min="-100000000" max="100000000" step="0.01" required value="${e(draft.adjustmentEgp)}" inputmode="decimal"></label><label>ملاحظة الكشف (تظهر للموظف)<textarea name="notes" rows="3" maxlength="1000">${e(draft.notes)}</textarea></label></div><div class="notice danger" role="alert" hidden></div><div class="form-actions"><button class="button primary" type="submit" ${!planApplies(plan,month)?'disabled':''}>${approved?'تحديث الكشف ونشره':'اعتماد ونشر للموظف'}</button><button class="button secondary" type="button" data-action="pay-plan" data-id="${e(uid)}">إعداد الأجر</button></div></form>`:`<p class="note-block">صرف في ${e(dateTimeLabel(s.paidAt))} · ${e(METHODS[s.paymentMethod])}${s.paymentReference?` · ${e(s.paymentReference)}`:''}</p>${s.notes?`<p class="note-block">${e(s.notes)}</p>`:''}`}
    ${approved && !paid?`<hr><form id="payroll-paid-form"><h3>تسجيل صرف الكشف المعتمد</h3><p class="field-hint">تأكد من صرف المبلغ للموظف قبل تسجيله. أي تعديل غير محفوظ أعلاه يحتاج اعتماداً جديداً.</p><div class="form-grid"><label>طريقة الصرف<select name="paymentMethod" required>${options(METHODS,'cash')}</select></label><label>مرجع الصرف / التحويل<input name="paymentReference" maxlength="200"></label></div><div class="notice danger" role="alert" hidden></div><div class="form-actions"><button class="button soft" type="submit" ${changed?'disabled':''}>تسجيل صرف ${e(money(approved.totalEgp))}</button></div></form>`:''}`;
  if(!openModal('كشف مستحقات الموظف',html,{eyebrow:'المراجعة والاعتماد'}))return;
  const form=$('#payroll-approve-form');
  if(form){
    form.elements.namedItem('adjustmentEgp').addEventListener('input',()=>{
      try{const adj=Number(form.elements.namedItem('adjustmentEgp').value);const total=draft.baseSalaryEgp+draft.eventPayEgp+draft.commissionEgp+draft.bonusEgp+adj;$('#payroll-summary').innerHTML=statementSummary({...draft,adjustmentEgp:adj,totalEgp:total});}catch{/* Validation runs again before saving. */}
    });
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(!form.reportValidity())return;
      await busy(form.querySelector('[type=submit]'),async()=>{
        setModalSaving(true);
        try{const v=Object.fromEntries(new FormData(form));await approvePayroll(uid,month,Number(v.adjustmentEgp),v.notes,approved?.revision||0,payrollSourceKey(draft));setModalSaving(false);closeModal();toast('تم اعتماد الكشف. يظهر الآن في صفحة الموظف الخاصة.');}
        catch(error){showError(error,form.querySelector('[role=alert]'));}finally{setModalSaving(false);}
      });
    });
  }
  const payForm=$('#payroll-paid-form');
  if(payForm){
    payForm.elements.namedItem('paymentMethod').addEventListener('change',event=>{payForm.elements.namedItem('paymentReference').required=event.target.value!=='cash';});
    payForm.addEventListener('submit',async event=>{
      event.preventDefault();if(!payForm.reportValidity())return;
      if(form && (Number(form.elements.namedItem('adjustmentEgp').value)!==Number(approved.adjustmentEgp) || form.elements.namedItem('notes').value!==approved.notes)){toast('اعتمد التعديلات أعلاه قبل تسجيل الصرف.','error');return;}
      const yes=await confirmAction('تسجيل صرف مستحقات الموظف',`تأكيد صرف ${money(approved.totalEgp)} إلى ${approved.employeeName} عن ${monthLabel(month)}؟ بعد تسجيل الصرف يثبت الكشف.`,{label:'تأكيد تسجيل الصرف'});if(!yes)return;
      await busy(payForm.querySelector('[type=submit]'),async()=>{
        setModalSaving(true);
        try{const v=Object.fromEntries(new FormData(payForm));await markPayrollPaid(uid,month,v.paymentMethod,v.paymentReference,approved.revision);setModalSaving(false);closeModal();toast('تم تسجيل صرف المستحقات.');}
        catch(error){showError(error,payForm.querySelector('[role=alert]'));}finally{setModalSaving(false);}
      });
    });
  }
}

export function handlePayrollFilter(event) {
  const key=event.target.dataset.payrollFilter;if(!key)return false;
  if(event.type==='input' && event.target.type!=='search')return false;
  if(key==='month' && !validMonth(event.target.value))return false;
  payrollFilters[key]=event.target.value;return true;
}
