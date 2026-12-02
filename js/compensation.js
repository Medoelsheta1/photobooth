import { roundMoney, analytics } from './utils.js';

export const SALARY_TYPES = { monthly: 'راتب شهري ثابت', per_event: 'أجر ثابت لكل إيفنت مكتمل' };
export const PAYROLL_STATUS = { draft: 'تقديري — لم يعتمد', approved: 'معتمد — بانتظار الصرف', paid: 'تم تسجيل الصرف' };
export const validMonth = value => /^20\d{2}-(0[1-9]|1[0-2])$/.test(String(value));
export const statementId = (uid, month) => `${uid}__${month}`;

export function validatePayPlan(values) {
  if (!Object.hasOwn(SALARY_TYPES, values.salaryType)) throw new Error('اختر نوع الأجر الأساسي.');
  const baseAmountEgp = Number(values.baseAmountEgp);
  if (!Number.isFinite(baseAmountEgp) || baseAmountEgp < 0 || baseAmountEgp > 10_000_000) throw new Error('قيمة الأجر الأساسي غير صحيحة.');
  if (!validMonth(values.startMonth) || (values.endMonth && (!validMonth(values.endMonth) || values.endMonth < values.startMonth))) throw new Error('تحقق من شهر بداية ونهاية استحقاق الأجر.');
  const rates = {}; const labels = {};
  if (!values.packageRates || typeof values.packageRates !== 'object' || Array.isArray(values.packageRates)) throw new Error('إعداد عمولات الباكدجات غير صحيح.');
  if (Object.keys(values.packageRates).length > 500) throw new Error('تجاوزت الحد الأقصى لباكدجات خطة الأجر.');
  for (const [id, value] of Object.entries(values.packageRates)) {
    const amount = Number(value); const label = values.packageLabels?.[id];
    if (!id || id.length > 100 || !Number.isFinite(amount) || amount < 0 || amount > 10_000_000) throw new Error('كل عمولة يجب أن تكون مبلغاً ثابتاً صحيحاً بالجنيه المصري.');
    if (!label || typeof label.name !== 'string' || label.name.length > 100 || !(Number(label.hours) > 0 && Number(label.hours) <= 24)) throw new Error('بيانات باكدج العمولة غير صحيحة.');
    rates[id] = roundMoney(amount); labels[id] = { name: label.name, hours: Number(label.hours) };
  }
  return { salaryType: values.salaryType, baseAmountEgp: roundMoney(baseAmountEgp), startMonth: values.startMonth,
    endMonth: values.endMonth || '', enabled: values.enabled === true, packageRates: rates, packageLabels: labels,
    notes: String(values.notes || '').trim().slice(0, 1000) };
}
export function planApplies(plan, month) {
  return !!plan && plan.enabled && validMonth(month) && month >= plan.startMonth && (!plan.endMonth || month <= plan.endMonth);
}
export function employeeOwnsEvent(booking, uid) { return booking.salesId === uid || booking.assignedOperationsId === uid; }
export function eventEarnings(booking, uid, plan, costs = new Map(), commissions = new Map()) {
  const month = booking.eventDate?.slice(0, 7);
  if (booking.status !== 'done' || !employeeOwnsEvent(booking, uid)) return { eventPayEgp: 0, commissionEgp: 0, bonusEgp: 0, missingRate: false };
  const applies = planApplies(plan, month); const manual = booking.salesId === uid ? commissions.get(booking.id) : null;
  const override = manual && (manual.overridePackageCommission === true || (manual.overridePackageCommission === undefined && Number(manual.amountEgp) > 0));
  const packageRate = applies ? Number(plan.packageRates[booking.packageId] || 0) : 0;
  return {
    eventPayEgp: applies && plan.salaryType === 'per_event' ? Number(plan.baseAmountEgp) : 0,
    commissionEgp: roundMoney(override ? Number(manual.amountEgp) : packageRate),
    bonusEgp: booking.assignedOperationsId === uid ? Number(costs.get(booking.id)?.operationsBonusEgp || 0) : 0,
    missingRate: !!applies && !override && !Object.hasOwn(plan.packageRates, booking.packageId)
  };
}

// Only employee earnings enter a statement. No customer prices, payments,
// company expenses or other employees' compensation are copied into it.
export function calculatePayroll(uid, employee, plan, month, bookings, costs = new Map(), commissions = new Map(), adjustmentEgp = 0, notes = '') {
  if (!validMonth(month)) throw new Error('اختر شهر مستحقات صحيحاً.');
  const enabled = planApplies(plan, month); const salaryType = plan?.salaryType || 'monthly';
  const entries = [...bookings].filter(b => b.status === 'done' && b.eventDate.slice(0, 7) === month && employeeOwnsEvent(b, uid))
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.id.localeCompare(b.id)).map(b => {
      const amount = eventEarnings(b, uid, plan, costs, commissions);
      return { bookingId: b.id, eventDate: b.eventDate, clientName: String(b.clientName || '').slice(0, 100),
        packageId: b.packageId, packageHours: Number(b.packageHours),
        eventPayEgp: roundMoney(amount.eventPayEgp), commissionEgp: roundMoney(amount.commissionEgp), bonusEgp: roundMoney(amount.bonusEgp),
        missingRate: amount.missingRate };
    });
  if (entries.length > 1000) throw new Error('هذا الكشف أكبر من الحد المسموح. يلزم تقسيم دورة الأجور قبل اعتماده.');
  const baseSalaryEgp = enabled && salaryType === 'monthly' ? Number(plan.baseAmountEgp) : 0;
  const sum = field => roundMoney(entries.reduce((total, row) => total + row[field], 0));
  const eventPayEgp = sum('eventPayEgp'); const commissionEgp = sum('commissionEgp'); const bonusEgp = sum('bonusEgp');
  const adjustment = roundMoney(adjustmentEgp);
  const totalEgp = roundMoney(baseSalaryEgp + eventPayEgp + commissionEgp + bonusEgp + adjustment);
  if (!Number.isFinite(adjustment) || Math.abs(adjustment) > 100_000_000 || totalEgp < 0 || totalEgp > 100_000_000) throw new Error('التسوية غير صحيحة أو تجعل إجمالي المستحق سالباً أو أكبر من الحد المسموح.');
  return { employeeId: uid, employeeName: employee?.name || plan?.employeeName || 'موظف', month, currency: 'EGP', salaryType,
    baseSalaryEgp: roundMoney(baseSalaryEgp), eventPayEgp, commissionEgp, bonusEgp, adjustmentEgp: adjustment,
    totalEgp, eventsCount: entries.length, entries, notes: String(notes || '').trim().slice(0, 1000), planRevision: plan?.revision || 0 };
}
export function payrollSourceKey(statement) {
  return JSON.stringify({ planRevision: statement.planRevision, salaryType: statement.salaryType, baseSalaryEgp: statement.baseSalaryEgp,
    entries: statement.entries.map(row => [row.bookingId, row.eventDate, row.packageId, row.packageHours, row.eventPayEgp, row.commissionEgp, row.bonusEgp]) });
}
export function monthLabel(month) {
  if (!validMonth(month)) return '';
  return new Intl.DateTimeFormat('ar-EG', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-15T12:00:00Z`));
}
export function monthsInRange(from, to) {
  if (!from || !to || from > to) return [];
  const result = []; let month = from.slice(0, 7); const end = to.slice(0, 7);
  while (validMonth(month) && month <= end) {
    result.push(month); const [y, m] = month.split('-').map(Number);
    month = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`;
  }
  return result;
}

// Frozen approved statements are authoritative. Unapproved months use a clearly
// labelled estimate. Legacy manual commissions are counted once, as overrides.
export function compensationReport(context, selectedBookings, from, to) {
  const all = [...context.bookings.values()]; const ids = new Set(selectedBookings.map(b => b.id));
  const employees = new Set([...context.staff.keys(), ...context.payPlans.keys(), ...context.payroll.values()].map(x => typeof x === 'string' ? x : x.employeeId));
  for (const b of all) { employees.add(b.salesId); if (b.assignedOperationsId) employees.add(b.assignedOperationsId); }
  const eventCosts = new Map(); let fixedCostsEgp = 0; let estimatedMonths = 0;
  for (const month of monthsInRange(from, to)) for (const uid of employees) {
    const approved = context.payroll.get(statementId(uid, month)); const plan = context.payPlans.get(uid);
    const statement = approved || calculatePayroll(uid, context.staff.get(uid), plan, month, all, context.costs, context.commissions);
    fixedCostsEgp += statement.baseSalaryEgp + statement.adjustmentEgp;
    if (!approved && (planApplies(plan, month) || statement.commissionEgp || statement.bonusEgp)) estimatedMonths++;
    for (const entry of statement.entries) {
      if (entry.eventDate >= from && entry.eventDate <= to && ids.has(entry.bookingId)) {
        eventCosts.set(entry.bookingId, roundMoney((eventCosts.get(entry.bookingId) || 0) + entry.eventPayEgp + entry.commissionEgp + entry.bonusEgp));
      }
    }
  }
  fixedCostsEgp = roundMoney(fixedCostsEgp);
  return { eventCosts, fixedCostsEgp, estimatedMonths };
}
export function businessAnalytics(context, selectedBookings, from, to) {
  const a = analytics(selectedBookings, context.finances, context.costs, context.commissions);
  const payroll = compensationReport(context, selectedBookings, from, to); const rowCosts = new Map();
  for (const b of selectedBookings.filter(b => b.status !== 'cancelled')) {
    const c = context.costs.get(b.id);
    rowCosts.set(b.id, roundMoney(Number(c?.printEgp || 0) + Number(c?.transportEgp || 0) + Number(c?.miscEgp || 0) + (payroll.eventCosts.get(b.id) || 0)));
  }
  a.costs = roundMoney([...rowCosts.values()].reduce((sum, cost) => sum + cost, 0) + payroll.fixedCostsEgp);
  a.profit = roundMoney(a.revenue - a.costs);
  return { ...a, ...payroll, rowCosts };
}
