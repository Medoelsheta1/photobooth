import { store } from './store.js';
import { db } from './firebase-config.js';
import { doc, collection, getDocFromServer, getDocsFromServer, runTransaction, serverTimestamp } from './sdk.js';
import { validatePayPlan, calculatePayroll, payrollSourceKey, planApplies, statementId } from './compensation.js';
import { METHODS } from './utils.js';

function requireAdmin() {
  if (!navigator.onLine) throw new Error('اتصل بالإنترنت قبل حفظ بيانات الأجور.');
  if (store.profile?.role !== 'admin') throw new Error('إدارة الأجور متاحة للمدير فقط.');
}
export async function savePayPlan(uid, values, expectedRevision = 0) {
  requireAdmin(); const plan = validatePayPlan(values); const ref = doc(db, 'employee_pay_plans', uid);
  await runTransaction(db, async tx => {
    const existing = await tx.get(ref); const employee = await tx.get(doc(db, 'users', uid));
    if (!employee.exists()) throw new Error('حساب الموظف غير موجود.');
    if ((existing.exists() ? existing.data().revision : 0) !== expectedRevision) throw new Error('تم تعديل إعداد الأجر من جلسة أخرى. افتح النافذة من جديد.');
    tx.set(ref, { ...plan, employeeId: uid, employeeName: employee.data().name,
      revision: expectedRevision + 1, updatedAt: serverTimestamp(), updatedBy: store.user.uid });
  });
}
async function freshInputs(uid) {
  const [plan, bookings, costs, commissions] = await Promise.all([
    getDocFromServer(doc(db, 'employee_pay_plans', uid)), getDocsFromServer(collection(db, 'bookings')),
    getDocsFromServer(collection(db, 'booking_costs')), getDocsFromServer(collection(db, 'sales_commissions'))
  ]);
  const map = snapshot => new Map(snapshot.docs.map(row => [row.id, { id: row.id, ...row.data() }]));
  return { plan: plan.exists() ? plan.data() : null, bookings: [...map(bookings).values()], costs: map(costs), commissions: map(commissions) };
}
export async function approvePayroll(uid, month, adjustmentEgp, notes, expectedRevision, expectedSourceKey) {
  requireAdmin(); const source = await freshInputs(uid);
  if (!planApplies(source.plan, month)) throw new Error('اضبط خطة أجر مفعلة تشمل هذا الشهر قبل اعتماد الكشف.');
  const draft = calculatePayroll(uid, {name:source.plan.employeeName}, source.plan, month, source.bookings, source.costs, source.commissions, adjustmentEgp, notes);
  const sourceKey = payrollSourceKey(draft);
  if (sourceKey !== expectedSourceKey) throw new Error('تغيرت الإيفنتات المكتملة أو إعدادات الأجر. أغلق النافذة وافتح الكشف لمراجعة أحدث القيم.');
  const ref = doc(db, 'employee_payroll', statementId(uid, month));
  await runTransaction(db, async tx => {
    const existing = await tx.get(ref); const plan = await tx.get(doc(db, 'employee_pay_plans', uid));
    if (!plan.exists() || plan.data().revision !== draft.planRevision) throw new Error('تغير إعداد الأجر أثناء الحفظ. أعد فتح الكشف.');
    if ((existing.exists() ? existing.data().revision : 0) !== expectedRevision) throw new Error('تم تعديل هذا الكشف من جلسة أخرى. أعد فتحه.');
    if (existing.exists() && existing.data().status === 'paid') throw new Error('الكشف المصروف ثابت. سجّل أي فرق كتسوية موضحة في شهر لاحق.');
    tx.set(ref, { ...draft, sourceKey, status: 'approved', approvedAt: serverTimestamp(), approvedBy: store.user.uid,
      paidAt: null, paidBy: '', paymentMethod: '', paymentReference: '', revision: expectedRevision + 1,
      createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(), updatedAt: serverTimestamp() });
  });
}
export async function markPayrollPaid(uid, month, paymentMethod, paymentReference, expectedRevision) {
  requireAdmin();
  if (!Object.hasOwn(METHODS, paymentMethod) || (paymentMethod !== 'cash' && !String(paymentReference).trim())) throw new Error('حدد وسيلة الصرف ومرجع التحويل عند الدفع الإلكتروني.');
  const ref = doc(db, 'employee_payroll', statementId(uid, month));
  const original = await getDocFromServer(ref);
  if (!original.exists() || original.data().status !== 'approved' || original.data().revision !== expectedRevision) throw new Error('هذا الكشف غير جاهز لتسجيل الصرف أو تم تعديله.');
  const source = await freshInputs(uid);
  const fresh = calculatePayroll(uid, {name:original.data().employeeName}, source.plan, month, source.bookings, source.costs, source.commissions);
  if (payrollSourceKey(fresh) !== original.data().sourceKey) throw new Error('تغيرت المستحقات بعد الاعتماد. حدّث الكشف وراجعه قبل تسجيل الصرف.');
  await runTransaction(db, async tx => {
    const current = await tx.get(ref); const plan = await tx.get(doc(db, 'employee_pay_plans', uid));
    if (!current.exists() || current.data().status !== 'approved' || current.data().revision !== expectedRevision) throw new Error('تم تحديث حالة الصرف من جلسة أخرى. أعد فتح الكشف.');
    if (!plan.exists() || plan.data().revision !== fresh.planRevision) throw new Error('تغيرت إعدادات الأجر أثناء تسجيل الصرف. أعد مراجعة الكشف.');
    tx.update(ref, { status: 'paid', paidAt: serverTimestamp(), paidBy: store.user.uid, paymentMethod,
      paymentReference: String(paymentReference || '').trim().slice(0, 200), updatedAt: serverTimestamp(), revision: expectedRevision + 1 });
  });
}
