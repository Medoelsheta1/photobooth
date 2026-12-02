import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, query, where, Timestamp, serverTimestamp, setLogLevel } from 'firebase/firestore';
import { store, saveBooking, advanceBooking, cancelBooking, saveCosts } from '../js/store.js';
import { useTestDatabase } from '../js/firebase-config.js';
import { bookingWindow } from '../js/utils.js';
import { savePayPlan, approvePayroll, markPayrollPaid } from '../js/payroll-store.js';
import { calculatePayroll, payrollSourceKey, statementId } from '../js/compensation.js';
import { draftForEmployee, employeePayrollView } from '../js/payroll.js';

setLogLevel('silent');
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
let env;
const profile = (role,name,active=true) => ({name,email:`${name.toLowerCase().replaceAll(' ','')}@example.com`,phone:'',role,active});
const profiles = {admin:profile('admin','Admin'),salesA:profile('sales','Sales A'),salesB:profile('sales','Sales B'),opsA:profile('operations','Ops A'),opsB:profile('operations','Ops B'),inactive:profile('operations','Inactive',false)};
const sampleTime = Timestamp.fromMillis(Date.parse('2026-11-01T12:00:00Z'));
function operational(overrides={}) {
  const w=bookingWindow({eventDate:'2026-12-02',startTime:'22:00',packageHours:4,bufferHours:2});
  return {clientName:'عميل اختبار',phone:'+201012345678',whatsapp:'+201012345678',leadSource:'instagram',eventType:'wedding',venueName:'قاعة اختبار',address:'القاهرة',mapsUrl:'',setupNotes:'اسم الفريم',operationalAddons:'دفتر ضيوف',operationsNotes:'',packageId:'p',packageHours:4,extraHours:0,bufferHours:2,eventDate:'2026-12-02',startTime:'22:00',startAt:Timestamp.fromMillis(w.startAt),endAt:Timestamp.fromMillis(w.endAt),effectiveEndAt:Timestamp.fromMillis(w.effectiveEndAt),assignedOperationsId:'opsA',assignedOperationsName:'Ops A',salesId:'salesA',salesName:'Sales A',status:'confirmed',statusTimes:{confirmed:sampleTime},cancelReason:'',createdAt:sampleTime,updatedAt:sampleTime,revision:1,...overrides};
}
function financial(id='a',salesId='salesA',overrides={}) {
  return {bookingId:id,salesId,currency:'EGP',basePriceEgp:2500,transportFeeEgp:200,addonsEgp:300,addonDescription:'دفتر ضيوف',totalPriceEgp:3000,depositEgp:1000,depositMethod:'instapay',depositReference:'sender@example',remainingPaidEgp:0,remainingMethod:'',remainingReference:'',createdAt:sampleTime,updatedAt:sampleTime,revision:1,...overrides};
}
const dbFor=uid=>env.authenticatedContext(uid).firestore();
before(async()=>{env=await initializeTestEnvironment({projectId:'demo-memo',firestore:{host:'127.0.0.1',port:8080,rules:await readFile(new URL('../firestore.rules',import.meta.url),'utf8')}});});
beforeEach(async()=>{
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();const batch=writeBatch(db);
    for(const [id,data]of Object.entries(profiles))batch.set(doc(db,'users',id),data);
    batch.set(doc(db,'bookings','a'),operational());
    batch.set(doc(db,'bookings','b'),operational({salesId:'salesB',salesName:'Sales B',assignedOperationsId:'opsB',assignedOperationsName:'Ops B'}));
    batch.set(doc(db,'booking_finances','a'),financial());batch.set(doc(db,'booking_finances','b'),financial('b','salesB'));
    batch.set(doc(db,'booking_costs','a'),{bookingId:'a',printEgp:100,transportEgp:200,miscEgp:50,operationsBonusEgp:150,notes:'مدير فقط',updatedAt:sampleTime});
    batch.set(doc(db,'sales_commissions','a'),{bookingId:'a',salesId:'salesA',amountEgp:100,notes:'عمولة',updatedAt:sampleTime});
    batch.set(doc(db,'sales_commissions','b'),{bookingId:'b',salesId:'salesB',amountEgp:200,notes:'عمولة',updatedAt:sampleTime});
    batch.set(doc(db,'settings','general'),{businessName:'Memories',defaultBufferHours:2,timezone:'Africa/Cairo',updatedAt:sampleTime});
    batch.set(doc(db,'packages','p'),{name:'أربع ساعات',hours:4,basePriceEgp:2500,description:'باكدج',active:true,updatedAt:sampleTime});
    batch.set(doc(db,'schedule_guard','device'),{version:0,bookingId:'a',updatedAt:sampleTime,updatedBy:'admin'});
    await batch.commit();
  });
  store.user={uid:'salesA'};store.profile=profiles.salesA;useTestDatabase(dbFor('salesA'));
});
after(async()=>{await env?.cleanup();});

test('anonymous users cannot read bookings, users or prices',async()=>{
  const db=env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db,'bookings','a')));await assertFails(getDoc(doc(db,'booking_finances','a')));await assertFails(getDocs(collection(db,'users')));
});
test('unprovisioned Auth account cannot provision its own staff role',async()=>{
  const db=dbFor('outsider');await assertFails(setDoc(doc(db,'users','outsider'),profiles.admin));await assertFails(getDoc(doc(db,'bookings','a')));
  await assertSucceeds(getDoc(doc(db,'users','outsider')));
});
test('Operations cannot read finance documents, prices, expenses or commissions by known IDs',async()=>{
  const db=dbFor('opsA');for(const name of ['booking_finances','booking_costs','sales_commissions']) await assertFails(getDoc(doc(db,name,'a')));
  await assertFails(getDoc(doc(db,'packages','p')));await assertFails(getDocs(collection(db,'booking_finances')));
});
test('Operations can query only their assigned bookings',async()=>{
  const db=dbFor('opsA');await assertSucceeds(getDoc(doc(db,'bookings','a')));await assertFails(getDoc(doc(db,'bookings','b')));
  const result=await assertSucceeds(getDocs(query(collection(db,'bookings'),where('assignedOperationsId','==','opsA'))));assert.equal(result.size,1);
  await assertFails(getDocs(collection(db,'bookings')));
});
test('Sales see the full non-financial schedule but only their own customer finances and commissions',async()=>{
  const db=dbFor('salesA');await assertSucceeds(getDocs(collection(db,'bookings')));
  await assertSucceeds(getDoc(doc(db,'booking_finances','a')));await assertFails(getDoc(doc(db,'booking_finances','b')));
  await assertSucceeds(getDocs(query(collection(db,'booking_finances'),where('salesId','==','salesA'))));await assertFails(getDocs(collection(db,'booking_finances')));
  await assertSucceeds(getDoc(doc(db,'sales_commissions','a')));await assertFails(getDoc(doc(db,'sales_commissions','b')));await assertFails(getDoc(doc(db,'booking_costs','a')));
});
test('Sales can read the Operations directory, not the complete staff list',async()=>{
  const db=dbFor('salesA');await assertSucceeds(getDocs(query(collection(db,'users'),where('role','==','operations'))));await assertFails(getDocs(collection(db,'users')));
  await assertFails(getDoc(doc(db,'users','salesB')));
});
test('Inactive staff lose data access immediately while retaining access to their own profile',async()=>{
  const db=dbFor('inactive');await assertSucceeds(getDoc(doc(db,'users','inactive')));await assertFails(getDocs(collection(db,'bookings')));
  await updateDoc(doc(dbFor('admin'),'users','opsA'),{active:false,updatedAt:serverTimestamp()});await assertFails(getDoc(doc(dbFor('opsA'),'bookings','a')));
});
test('role escalation, self-deactivation and account deletion are denied',async()=>{
  await assertFails(updateDoc(doc(dbFor('salesA'),'users','salesA'),{role:'admin'}));
  await assertFails(updateDoc(doc(dbFor('admin'),'users','admin'),{active:false,updatedAt:serverTimestamp()}));
  await assertFails(deleteDoc(doc(dbFor('admin'),'users','opsA')));
});
test('Admin can create staff profiles but cannot create another admin from the client',async()=>{
  const db=dbFor('admin');await assertSucceeds(setDoc(doc(db,'users','newSales'),{...profile('sales','New Sales'),createdAt:serverTimestamp(),updatedAt:serverTimestamp()}));
  await assertFails(setDoc(doc(db,'users','newAdmin'),{...profile('admin','New Admin'),createdAt:serverTimestamp(),updatedAt:serverTimestamp()}));
});
test('Operations advance exactly one stage and cannot forge historical timestamps',async()=>{
  const db=dbFor('opsA');await assertFails(updateDoc(doc(db,'bookings','a'),{status:'live','statusTimes.live':serverTimestamp(),updatedAt:serverTimestamp(),revision:2}));
  await assertFails(updateDoc(doc(db,'bookings','a'),{status:'picked_up','statusTimes.picked_up':sampleTime,updatedAt:serverTimestamp(),revision:2}));
  await assertSucceeds(updateDoc(doc(db,'bookings','a'),{status:'picked_up','statusTimes.picked_up':serverTimestamp(),updatedAt:serverTimestamp(),revision:2}));
  await assertFails(updateDoc(doc(db,'bookings','a'),{'statusTimes.confirmed':serverTimestamp(),updatedAt:serverTimestamp(),revision:3}));
});
test('Operations cannot change the date, assignment, prices, client identity, or another staff booking',async()=>{
  const db=dbFor('opsA');for(const change of [{eventDate:'2026-12-10'},{assignedOperationsId:'opsB'},{basePriceEgp:100},{clientName:'تغيير العميل'}]) await assertFails(updateDoc(doc(db,'bookings','a'),{...change,updatedAt:serverTimestamp(),revision:2}));
  await assertFails(updateDoc(doc(db,'bookings','b'),{operationsNotes:'ملاحظة',updatedAt:serverTimestamp(),revision:2}));
  await assertSucceeds(updateDoc(doc(db,'bookings','a'),{operationsNotes:'تم التأخير ٢٠ دقيقة',updatedAt:serverTimestamp(),revision:2}));
});
test('no role can add a financial field to the operational document',async()=>{
  await assertFails(updateDoc(doc(dbFor('admin'),'bookings','a'),{totalPriceEgp:3000,updatedAt:serverTimestamp(),revision:2}));
});
test('Finance rejects an incorrect sum, overpayment, zero deposit and injected expense fields',async()=>{
  const db=dbFor('salesA');for(const change of [{totalPriceEgp:2999},{remainingPaidEgp:2001,remainingMethod:'cash'},{depositEgp:0},{companyProfitEgp:500}]) await assertFails(updateDoc(doc(db,'booking_finances','a'),{...change,updatedAt:serverTimestamp(),revision:2}));
  await assertSucceeds(updateDoc(doc(db,'booking_finances','a'),{remainingPaidEgp:500,remainingMethod:'cash',updatedAt:serverTimestamp(),revision:2}));
});
test('staff cannot delete a booking, finance record, or change another salesperson payment',async()=>{
  await assertFails(deleteDoc(doc(dbFor('salesA'),'bookings','a')));await assertFails(deleteDoc(doc(dbFor('admin'),'booking_finances','a')));
  await assertFails(updateDoc(doc(dbFor('salesB'),'booking_finances','a'),{remainingPaidEgp:100,remainingMethod:'cash',updatedAt:serverTimestamp(),revision:2}));
});
function freshInput(date='2026-12-10',time='18:00') {
  const w=bookingWindow({eventDate:date,startTime:time,packageHours:4,bufferHours:2});
  const b=operational({...w,eventDate:date,startTime:time});
  const {salesId,salesName,statusTimes,createdAt,updatedAt,revision,cancelReason,operationsNotes,...input}=b;return input;
}
test('actual app saves booking, finance and guard atomically; works with no pre-created guard',async()=>{
  await env.withSecurityRulesDisabled(ctx=>deleteDoc(doc(ctx.firestore(),'schedule_guard','device')));
  const id=await saveBooking(freshInput(),financial());
  const db=dbFor('salesA');assert.equal((await getDoc(doc(db,'bookings',id))).data().revision,1);
  assert.equal((await getDoc(doc(db,'booking_finances',id))).data().depositEgp,1000);
  assert.equal((await getDoc(doc(db,'schedule_guard','device'))).data().version,1);
});
test('simultaneous saves for one device cannot both reserve overlapping time',async()=>{
  const result=await Promise.allSettled([saveBooking(freshInput(),financial()),saveBooking(freshInput(),financial())]);
  assert.equal(result.filter(r=>r.status==='fulfilled').length,1);assert.equal(result.filter(r=>r.status==='rejected').length,1);
  const reason=result.find(r=>r.status==='rejected').reason.message;assert.match(reason,/تعارض/);
  const db=dbFor('salesA');const records=await getDocs(collection(db,'bookings'));assert.equal(records.size,3);
  const finances=await getDocs(query(collection(db,'booking_finances'),where('salesId','==','salesA')));assert.equal(finances.size,2);
});
test('an edit based on an old booking revision is rejected instead of overwriting progress',async()=>{
  const db=dbFor('salesA');const original={id:'a',...(await getDoc(doc(db,'bookings','a'))).data()};
  await updateDoc(doc(dbFor('opsA'),'bookings','a'),{operationsNotes:'تحديث حديث',updatedAt:serverTimestamp(),revision:2});
  await assert.rejects(saveBooking(freshInput(),financial('a','salesA',{revision:1}),original),/جهاز آخر/);
});
test('simultaneous nonoverlapping bookings can both save after a guard retry',async()=>{
  const ids=await Promise.all([saveBooking(freshInput('2026-12-10','10:00'),financial()),saveBooking(freshInput('2026-12-10','18:00'),financial())]);
  assert.equal(new Set(ids).size,2);
  assert.equal((await getDoc(doc(dbFor('salesA'),'schedule_guard','device'))).data().version,2);
});
test('actual app edits and cancels an owned booking with a valid guard',async()=>{
  const db=dbFor('salesA');const original={id:'a',...(await getDoc(doc(db,'bookings','a'))).data()};
  await saveBooking(freshInput(),financial('a','salesA',{revision:1}),original);
  const edited={id:'a',...(await getDoc(doc(db,'bookings','a'))).data()};assert.equal(edited.revision,2);
  await cancelBooking(edited,'إلغاء بطلب العميل');assert.equal((await getDoc(doc(db,'bookings','a'))).data().status,'cancelled');
});
test('Admin saves private event costs and a separately readable Sales commission',async()=>{
  store.user={uid:'admin'};store.profile=profiles.admin;useTestDatabase(dbFor('admin'));
  store.bookings=new Map([['a',{id:'a',...operational()}]]);
  await saveCosts('a',{printEgp:100,transportEgp:200,miscEgp:50,operationsBonusEgp:150,salesCommissionEgp:250,notes:'مصروفات',commissionNotes:'تم الاعتماد'},sampleTime.toMillis(),sampleTime.toMillis());
  assert.equal((await getDoc(doc(dbFor('salesA'),'sales_commissions','a'))).data().amountEgp,250);
  await assertFails(getDoc(doc(dbFor('salesA'),'booking_costs','a')));
});
test('duplicate status taps advance only once, including transactional retries',async()=>{
  store.user={uid:'opsA'};store.profile=profiles.opsA;useTestDatabase(dbFor('opsA'));
  const result=await Promise.allSettled([advanceBooking('a','confirmed'),advanceBooking('a','confirmed')]);
  assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await getDoc(doc(dbFor('opsA'),'bookings','a'))).data().status,'picked_up');
});

function payPlanValues(extra={}) {
  return {salaryType:'monthly',baseAmountEgp:3000,startMonth:'2026-12',endMonth:'',enabled:true,
    packageRates:{p:200},packageLabels:{p:{name:'أربع ساعات',hours:4}},notes:'أجر الموظف',...extra};
}
function adminSession(){store.user={uid:'admin'};store.profile=profiles.admin;useTestDatabase(dbFor('admin'));}
async function payrollDraft(uid='salesA') {
  const db=dbFor('admin');const plan=(await getDoc(doc(db,'employee_pay_plans',uid))).data();
  const toMap=s=>new Map(s.docs.map(d=>[d.id,{id:d.id,...d.data()}]));
  const [b,c,s]=await Promise.all([getDocs(collection(db,'bookings')),getDocs(collection(db,'booking_costs')),getDocs(collection(db,'sales_commissions'))]);
  return calculatePayroll(uid,profiles[uid],plan,'2026-12',toMap(b).values(),toMap(c),toMap(s));
}
async function setupPayroll(uid='salesA',extra={}) {
  adminSession();await savePayPlan(uid,payPlanValues(extra));
  await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'bookings','a'),{status:'done','statusTimes.done':sampleTime}));
  return payrollDraft(uid);
}
test('Admin creates a private salary plan and each employee reads only their own plan',async()=>{
  adminSession();await savePayPlan('salesA',payPlanValues());await savePayPlan('opsA',payPlanValues({salaryType:'per_event',baseAmountEgp:250}));
  await assertSucceeds(getDoc(doc(dbFor('opsA'),'employee_pay_plans','opsA')));
  await assertFails(getDoc(doc(dbFor('opsA'),'employee_pay_plans','salesA')));
  await assertFails(getDoc(doc(dbFor('salesA'),'employee_pay_plans','opsA')));
  await assertFails(getDocs(collection(dbFor('opsA'),'employee_pay_plans')));
  await assertSucceeds(getDoc(doc(dbFor('opsB'),'employee_pay_plans','opsB')));
});
test('employees cannot create, edit or delete any salary plan, including their own',async()=>{
  adminSession();await savePayPlan('opsA',payPlanValues({salaryType:'per_event',baseAmountEgp:250}));
  const own=doc(dbFor('opsA'),'employee_pay_plans','opsA');await assertFails(updateDoc(own,{baseAmountEgp:999999,updatedAt:serverTimestamp(),revision:2}));
  await assertFails(deleteDoc(own));await assertFails(setDoc(doc(dbFor('salesB'),'employee_pay_plans','salesB'),payPlanValues()));
  await assertFails(deleteDoc(doc(dbFor('admin'),'employee_pay_plans','opsA')));
});
test('optimistic salary plan revision prevents concurrent edits from overwriting one another',async()=>{
  adminSession();await savePayPlan('salesA',payPlanValues());
  await assert.rejects(savePayPlan('salesA',payPlanValues({baseAmountEgp:4000}),0),/جلسة أخرى/);
  await savePayPlan('salesA',payPlanValues({baseAmountEgp:4000}),1);
  assert.equal((await getDoc(doc(dbFor('admin'),'employee_pay_plans','salesA'))).data().baseAmountEgp,4000);
});
test('actual app approves a monthly statement containing only the owner employee earnings',async()=>{
  const draft=await setupPayroll('opsA',{salaryType:'per_event',baseAmountEgp:250});
  await approvePayroll('opsA','2026-12',0,'صرف الشهر',0,payrollSourceKey(draft));
  const record=(await assertSucceeds(getDoc(doc(dbFor('opsA'),'employee_payroll',statementId('opsA','2026-12'))))).data();
  assert.equal(record.totalEgp,600);assert.equal(record.eventsCount,1);assert.equal(record.commissionEgp,200);assert.equal(record.bonusEgp,150);
  for(const field of ['totalPriceEgp','depositEgp','transportFeeEgp','printEgp','salesCommissionEgp'])assert.equal(JSON.stringify(record).includes(field),false);
  await assertFails(getDoc(doc(dbFor('salesA'),'employee_payroll',statementId('opsA','2026-12'))));
  const own=await assertSucceeds(getDocs(query(collection(dbFor('opsA'),'employee_payroll'),where('employeeId','==','opsA'))));assert.equal(own.size,1);
  await assertFails(getDocs(collection(dbFor('opsA'),'employee_payroll')));
  await assertFails(getDoc(doc(dbFor('opsA'),'booking_finances','a')));
});
test('employees cannot create their own approved payslip or mark it paid',async()=>{
  const draft=await setupPayroll();await approvePayroll('salesA','2026-12',0,'',0,payrollSourceKey(draft));
  const own=doc(dbFor('salesA'),'employee_payroll',statementId('salesA','2026-12'));
  await assertFails(updateDoc(own,{status:'paid',paidAt:serverTimestamp(),paidBy:'salesA',paymentMethod:'cash',updatedAt:serverTimestamp(),revision:2}));
  await assertFails(setDoc(doc(dbFor('opsA'),'employee_payroll',statementId('opsA','2026-12')),{...draft,employeeId:'opsA'}));
});
test('Admin marks a reviewed statement paid once; its financial history is then immutable',async()=>{
  const draft=await setupPayroll();await approvePayroll('salesA','2026-12',100,'بدل إضافي',0,payrollSourceKey(draft));
  await markPayrollPaid('salesA','2026-12','cash','',1);
  const ref=doc(dbFor('admin'),'employee_payroll',statementId('salesA','2026-12'));const paid=(await getDoc(ref)).data();
  assert.equal(paid.status,'paid');assert.equal(paid.totalEgp,3200);
  await assertFails(updateDoc(ref,{notes:'إعادة كتابة التاريخ',updatedAt:serverTimestamp(),revision:3}));
  await assertFails(deleteDoc(ref));await assert.rejects(markPayrollPaid('salesA','2026-12','cash','',2));
  await assert.rejects(approvePayroll('salesA','2026-12',0,'',2,payrollSourceKey(draft)),/المصروف ثابت/);
});
test('changed rates reject stale approval and reject paying an outdated approved statement',async()=>{
  const draft=await setupPayroll();
  await savePayPlan('salesA',payPlanValues({baseAmountEgp:3500}),1);
  await assert.rejects(approvePayroll('salesA','2026-12',0,'',0,payrollSourceKey(draft)),/تغيرت/);
  const fresh=await payrollDraft();await approvePayroll('salesA','2026-12',0,'',0,payrollSourceKey(fresh));
  await savePayPlan('salesA',payPlanValues({baseAmountEgp:4000}),2);
  await assert.rejects(markPayrollPaid('salesA','2026-12','cash','',1),/تغيرت/);
});
test('changed event completion prevents paying a stale statement and allows explicit unpaid regeneration',async()=>{
  const draft=await setupPayroll();await approvePayroll('salesA','2026-12',0,'',0,payrollSourceKey(draft));
  await env.withSecurityRulesDisabled(ctx=>updateDoc(doc(ctx.firestore(),'bookings','b'),{status:'done',salesId:'salesA',salesName:'Sales A'}));
  await assert.rejects(markPayrollPaid('salesA','2026-12','cash','',1),/تغيرت/);
  const fresh=await payrollDraft();await approvePayroll('salesA','2026-12',0,'إعادة احتساب',1,payrollSourceKey(fresh));
  assert.equal((await getDoc(doc(dbFor('admin'),'employee_payroll',statementId('salesA','2026-12')))).data().eventsCount,2);
});
test('inactive and unprovisioned accounts cannot read private salary records',async()=>{
  adminSession();await savePayPlan('inactive',payPlanValues());
  await assertFails(getDoc(doc(dbFor('inactive'),'employee_pay_plans','inactive')));
  await assertFails(getDoc(doc(dbFor('outsider'),'employee_pay_plans','salesA')));
  await assertFails(getDocs(collection(dbFor('inactive'),'employee_payroll')));
});
test('a paid salary remains viewable after a later pay cut even when its former deduction would make a new estimate negative',async()=>{
  const draft=await setupPayroll();await approvePayroll('salesA','2026-12',-2000,'خصم سابق',0,payrollSourceKey(draft));
  await markPayrollPaid('salesA','2026-12','cash','',1);
  await savePayPlan('salesA',payPlanValues({baseAmountEgp:500}),1);
  const db=dbFor('admin');const saved=(await getDoc(doc(db,'employee_payroll',statementId('salesA','2026-12')))).data();
  const newPlan=(await getDoc(doc(db,'employee_pay_plans','salesA'))).data();
  store.user={uid:'salesA'};store.profile=profiles.salesA;store.staff=new Map();
  store.bookings=new Map([['a',{id:'a',...operational({status:'done'})}]]);
  store.costs=new Map();store.commissions=new Map([['a',{amountEgp:100}]]);
  store.payPlans=new Map([['salesA',newPlan]]);store.payroll=new Map([[statementId('salesA','2026-12'),saved]]);
  assert.equal(draftForEmployee('salesA','2026-12').invalidAdjustment,true);
  assert.doesNotThrow(()=>employeePayrollView());assert.match(employeePayrollView(),/تم تسجيل الصرف/);
  assert.equal(saved.totalEgp,1100);
});
