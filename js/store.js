import {
  collection, doc, query, where, onSnapshot, getDocFromServer, getDocsFromServer,
  runTransaction, serverTimestamp, Timestamp, setDoc, updateDoc, deleteDoc,
  createUserWithEmailAndPassword, deleteUser, signOut
} from './sdk.js';
import { db, getStaffCreatorAuth } from './firebase-config.js';
import { findConflicts, conflictMessage, nextStage, financialTotals, normalizeEgyptPhone, toMillis } from './utils.js';

export const store = {
  user: null, profile: null, bookings: new Map(), finances: new Map(), costs: new Map(),
  commissions: new Map(), staff: new Map(), packages: new Map(), payPlans: new Map(), payroll: new Map(),
  settings: { businessName: 'Memories Photobooth', defaultBufferHours: 2, timezone: 'Africa/Cairo' },
  loaded: new Set(), errors: new Map(), fromCache: new Map()
};
let subscriptions = []; let generation = 0;
let onChange = () => {}; let onError = () => {};
export function configureStore(change, error) { onChange = change; onError = error; }
export function stopStore() {
  generation++; subscriptions.forEach(unsubscribe => unsubscribe()); subscriptions = [];
  for (const key of ['bookings', 'finances', 'costs', 'commissions', 'staff', 'packages', 'payPlans', 'payroll']) store[key].clear();
  store.loaded.clear(); store.errors.clear(); store.fromCache.clear();
  store.settings = { businessName: 'Memories Photobooth', defaultBufferHours: 2, timezone: 'Africa/Cairo' };
  store.user = null; store.profile = null;
}
function listen(key, target, isDocument = false) {
  const token = generation;
  subscriptions.push(onSnapshot(target, { includeMetadataChanges: true }, snapshot => {
    if (token !== generation) return;
    if (isDocument === 'map') store[key] = new Map(snapshot.exists() ? [[snapshot.id, { id: snapshot.id, ...snapshot.data() }]] : []);
    else if (isDocument) { if (snapshot.exists()) store[key] = snapshot.data(); }
    else store[key] = new Map(snapshot.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
    store.fromCache.set(key, snapshot.metadata.fromCache);
    if (!snapshot.metadata.fromCache) store.loaded.add(key);
    store.errors.delete(key); onChange();
  }, error => {
    if (token !== generation) return;
    store.errors.set(key, error.code || 'unknown'); onError(error); onChange();
  }));
}
export function startStore(user, profile) {
  stopStore(); store.user = user; store.profile = profile;
  listen('settings', doc(db, 'settings', 'general'), true);
  const role = profile.role;
  listen('payPlans', role === 'admin' ? collection(db, 'employee_pay_plans') : doc(db, 'employee_pay_plans', user.uid), role === 'admin' ? false : 'map');
  listen('payroll', role === 'admin' ? collection(db, 'employee_payroll') : query(collection(db, 'employee_payroll'), where('employeeId', '==', user.uid)));
  listen('bookings', role === 'operations' ? query(collection(db, 'bookings'), where('assignedOperationsId', '==', user.uid)) : collection(db, 'bookings'));
  if (role === 'operations') return;
  listen('finances', role === 'sales' ? query(collection(db, 'booking_finances'), where('salesId', '==', user.uid)) : collection(db, 'booking_finances'));
  listen('commissions', role === 'sales' ? query(collection(db, 'sales_commissions'), where('salesId', '==', user.uid)) : collection(db, 'sales_commissions'));
  listen('packages', collection(db, 'packages'));
  listen('staff', role === 'admin' ? collection(db, 'users') : query(collection(db, 'users'), where('role', '==', 'operations')));
  if (role === 'admin') listen('costs', collection(db, 'booking_costs'));
}
export function isOwner(booking) { return store.profile?.role === 'admin' || booking?.salesId === store.user?.uid; }
export function canOperate(booking) { return store.profile?.role === 'admin' || (store.profile?.role === 'operations' && booking.assignedOperationsId === store.user.uid); }
export function dataReady() {
  const required = store.profile?.role === 'operations' ? ['bookings', 'settings'] : store.profile?.role === 'admin' ? ['bookings', 'settings', 'finances', 'commissions', 'costs', 'staff', 'packages'] : ['bookings', 'settings', 'finances', 'commissions', 'staff', 'packages'];
  return [...required, 'payPlans', 'payroll'].every(key => store.loaded.has(key));
}
function requireOnline() { if (!navigator.onLine) throw new Error('لا يوجد اتصال بالإنترنت. اتصل بالإنترنت ثم أعد المحاولة.'); }
const revisionOf = snapshot => snapshot.exists() ? snapshot.data().revision : 0;
const changedMessage = 'تم تعديل هذا الحجز من جهاز آخر. أغلق النافذة وافتح الحجز مرة أخرى لمراجعة أحدث البيانات.';

// A single device revision serializes app scheduling writes. Query results are used only
// when that same revision still exists inside the transaction (including SDK retries).
async function scheduledWrite(id, expected, candidate, writer) {
  requireOnline(); const guardRef = doc(db, 'schedule_guard', 'device'); const bookingRef = doc(db, 'bookings', id);
  for (let attempt = 0; attempt < 5; attempt++) {
    const guardBefore = await getDocFromServer(guardRef); const version = guardBefore.exists() ? guardBefore.data().version : 0;
    const schedule = await getDocsFromServer(collection(db, 'bookings'));
    if (candidate && candidate.status !== 'cancelled') {
      const conflicts = findConflicts(candidate, schedule.docs.map(d => ({ id: d.id, ...d.data() })), id);
      if (conflicts.length) throw new Error(`يوجد تعارض في حجز الجهاز:\n${conflictMessage(conflicts)}`);
    }
    try {
      return await runTransaction(db, async tx => {
        const guard = await tx.get(guardRef);
        if ((guard.exists() ? guard.data().version : 0) !== version) { const e = new Error('schedule-changed'); e.code = 'schedule-changed'; throw e; }
        const current = await tx.get(bookingRef);
        if (revisionOf(current) !== expected) throw new Error(changedMessage);
        await writer(tx, current, bookingRef);
        tx.set(guardRef, { version: version + 1, bookingId: id, updatedAt: serverTimestamp(), updatedBy: store.user.uid });
        return id;
      });
    } catch (error) {
      if (error.code === 'schedule-changed') continue;
      // Rules can reject a competing guard increment before the SDK reports a
      // transaction precondition retry. Rescan only if the server guard changed.
      if (['permission-denied', 'aborted'].includes(error.code)) {
        try {
          const latest = await getDocFromServer(guardRef);
          if ((latest.exists() ? latest.data().version : 0) !== version) continue;
        } catch { /* A real access failure must retain the original error. */ }
      }
      throw error;
    }
  }
  throw new Error('يتغير جدول الجهاز حالياً. راجع المواعيد وأعد الحفظ بعد لحظة.');
}

export async function saveBooking(operational, financial, original = null) {
  const values = financialTotals(financial);
  const id = original?.id || doc(collection(db, 'bookings')).id;
  const financeRef = doc(db, 'booking_finances', id);
  if (original && !isOwner(original)) throw new Error('يمكنك تعديل الحجوزات الخاصة بك فقط.');
  return scheduledWrite(id, original?.revision || 0, operational, async (tx, snapshot, bookingRef) => {
    const previous = snapshot.exists() ? snapshot.data() : null;
    const previousFinance = original ? await tx.get(financeRef) : null;
    if (original && (!previousFinance.exists() || revisionOf(previousFinance) !== financial.revision)) throw new Error(changedMessage);
    const salesId = previous?.salesId || store.user.uid; const salesName = previous?.salesName || store.profile.name;
    tx.set(bookingRef, {
      ...operational,
      startAt: Timestamp.fromMillis(operational.startAt), endAt: Timestamp.fromMillis(operational.endAt), effectiveEndAt: Timestamp.fromMillis(operational.effectiveEndAt),
      operationsNotes: previous?.operationsNotes || '', salesId, salesName,
      status: previous?.status || 'confirmed', statusTimes: previous?.statusTimes || { confirmed: serverTimestamp() },
      cancelReason: previous?.cancelReason || '', createdAt: previous?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(), revision: (previous?.revision || 0) + 1
    });
    tx.set(financeRef, {
      ...values, bookingId: id, salesId, currency: 'EGP', addonDescription: financial.addonDescription,
      depositMethod: financial.depositMethod, depositReference: financial.depositReference,
      remainingMethod: financial.remainingPaidEgp > 0 ? financial.remainingMethod : '', remainingReference: financial.remainingReference,
      createdAt: previousFinance?.exists() ? previousFinance.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(), revision: previousFinance ? revisionOf(previousFinance) + 1 : 1
    });
  });
}
export async function cancelBooking(booking, reason) {
  if (!reason || reason.trim().length < 3) throw new Error('اكتب سبب الإلغاء في ٣ أحرف على الأقل.');
  if (!isOwner(booking)) throw new Error('غير مسموح بإلغاء هذا الحجز.');
  return scheduledWrite(booking.id, booking.revision, null, async (tx, snapshot, ref) => {
    const b = snapshot.data(); if (['done', 'cancelled'].includes(b.status)) throw new Error('لا يمكن إلغاء حجز مكتمل أو ملغي بالفعل.');
    tx.update(ref, { status: 'cancelled', cancelReason: reason.trim(), 'statusTimes.cancelled': serverTimestamp(), revision: b.revision + 1, updatedAt: serverTimestamp() });
  });
}
export async function advanceBooking(id, expectedStatus) {
  requireOnline(); const ref = doc(db, 'bookings', id);
  await runTransaction(db, async tx => {
    const snapshot = await tx.get(ref); if (!snapshot.exists()) throw new Error('الحجز غير موجود.');
    const b = { id, ...snapshot.data() }; const stage = nextStage(b.status);
    if (!canOperate(b)) throw new Error('هذا الحجز غير مسند إليك.');
    if (b.status !== expectedStatus) throw new Error('تم تحديث مرحلة الحجز بالفعل. راجع الحالة الحالية.');
    if (!stage || b.status === 'cancelled') throw new Error('لا توجد مرحلة تالية لهذا الحجز.');
    tx.update(ref, { status: stage, [`statusTimes.${stage}`]: serverTimestamp(), updatedAt: serverTimestamp(), revision: b.revision + 1 });
  });
}
export async function saveOperationsNote(id, note) {
  requireOnline(); if (note.length > 2000) throw new Error('الملاحظة أطول من الحد المسموح.');
  const ref = doc(db, 'bookings', id);
  await runTransaction(db, async tx => {
    const snapshot = await tx.get(ref); if (!snapshot.exists()) throw new Error('الحجز غير موجود.');
    const b = { id, ...snapshot.data() };
    if (!canOperate(b) || b.status === 'cancelled') throw new Error('غير مسموح بتعديل ملاحظات هذا الحجز.');
    tx.update(ref, { operationsNotes: note.trim(), updatedAt: serverTimestamp(), revision: b.revision + 1 });
  });
}
export async function saveCosts(id, values, expectedCosts, expectedCommission) {
  requireOnline(); const b = store.bookings.get(id); if (!b || store.profile.role !== 'admin') throw new Error('غير مسموح.');
  const costRef = doc(db, 'booking_costs', id); const commissionRef = doc(db, 'sales_commissions', id);
  for (const key of ['printEgp', 'transportEgp', 'miscEgp', 'operationsBonusEgp', 'salesCommissionEgp']) {
    values[key] = Number(values[key]);
    if (!Number.isFinite(values[key]) || values[key] < 0 || values[key] > 10_000_000) throw new Error('تحقق من مبالغ المصروفات والعمولات.');
  }
  await runTransaction(db, async tx => {
    const currentCosts = await tx.get(costRef); const currentCommission = await tx.get(commissionRef);
    const stamp = snapshot => snapshot.exists() ? toMillis(snapshot.data().updatedAt) : 0;
    if (stamp(currentCosts) !== (expectedCosts || 0) || stamp(currentCommission) !== (expectedCommission || 0)) throw new Error('تغيرت المصروفات من جهاز آخر. افتح النافذة من جديد.');
    tx.set(costRef, { bookingId: id, printEgp: values.printEgp, transportEgp: values.transportEgp, miscEgp: values.miscEgp, operationsBonusEgp: values.operationsBonusEgp, notes: values.notes, updatedAt: serverTimestamp() });
    tx.set(commissionRef, { bookingId: id, salesId: b.salesId, amountEgp: values.salesCommissionEgp, overridePackageCommission: values.overridePackageCommission ?? values.salesCommissionEgp > 0, notes: values.commissionNotes, updatedAt: serverTimestamp() });
  });
}
export async function createStaff(values) {
  requireOnline(); if (store.profile.role !== 'admin') throw new Error('غير مسموح.');
  const secondary = getStaffCreatorAuth(); let credential = null;
  try {
    credential = await createUserWithEmailAndPassword(secondary, values.email.trim(), values.password);
    try {
      await setDoc(doc(db, 'users', credential.user.uid), {
        name: values.name.trim(), email: credential.user.email, phone: values.phone ? normalizeEgyptPhone(values.phone) : '',
        role: values.role, active: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
      });
    } catch (error) {
      try { await deleteUser(credential.user); }
      catch { throw new Error('لم يكتمل إنشاء الملف الوظيفي. احذف حساب الموظف الجديد من Authentication في Firebase Console ثم أعد المحاولة.'); }
      throw error;
    }
  } finally { await signOut(secondary); }
}
export async function toggleStaff(uid) {
  requireOnline(); const user = store.staff.get(uid);
  if (uid === store.user.uid) throw new Error('لا يمكنك تعطيل حسابك الحالي.');
  await updateDoc(doc(db, 'users', uid), { active: !user.active, updatedAt: serverTimestamp() });
}
export async function savePackage(id, values) {
  requireOnline(); const hours = Number(values.hours); const basePriceEgp = Number(values.basePriceEgp);
  if (!(hours > 0 && hours <= 24 && Number.isInteger(hours * 60)) || !Number.isFinite(basePriceEgp) || basePriceEgp < 0 || basePriceEgp > 10_000_000) throw new Error('تحقق من مدة الباكدج وسعرها.');
  await setDoc(id ? doc(db, 'packages', id) : doc(collection(db, 'packages')), { name: values.name.trim(), hours, basePriceEgp, description: values.description.trim(), active: values.active, updatedAt: serverTimestamp() });
}
export async function removePackage(id) { requireOnline(); await deleteDoc(doc(db, 'packages', id)); }
export async function saveSettings(values) {
  requireOnline(); const hours = Number(values.defaultBufferHours);
  if (!Number.isFinite(hours) || hours < 0 || hours > 24 || !Number.isInteger(hours * 60)) throw new Error('وقت النقل يجب أن يكون من صفر إلى ٢٤ ساعة وبالدقائق الكاملة.');
  await setDoc(doc(db, 'settings', 'general'), { businessName: values.businessName.trim(), defaultBufferHours: hours, timezone: 'Africa/Cairo', updatedAt: serverTimestamp() });
}
