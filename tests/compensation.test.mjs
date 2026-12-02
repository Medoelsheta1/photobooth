import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePayPlan, calculatePayroll, eventEarnings, planApplies, payrollSourceKey, businessAnalytics, monthsInRange, statementId } from '../js/compensation.js';

const employee={name:'موظف اختبار',active:true};
const plan=(extra={})=>({employeeId:'sales',employeeName:employee.name,salaryType:'monthly',baseAmountEgp:3000,startMonth:'2026-12',endMonth:'',enabled:true,
  packageRates:{two:100,four:200},packageLabels:{two:{name:'ساعتان',hours:2},four:{name:'أربع ساعات',hours:4}},notes:'',revision:1,...extra});
const booking=(id,extra={})=>({id,salesId:'sales',assignedOperationsId:'ops',status:'done',eventDate:'2026-12-10',clientName:'عميل',packageId:'two',packageHours:2,...extra});
const bookings=[booking('a'),booking('b',{packageId:'four',packageHours:4}),booking('pending',{status:'confirmed'}),booking('cancelled',{status:'cancelled'}),booking('other',{salesId:'other',assignedOperationsId:'another'})];

test('monthly salary is paid once plus fixed commission for completed owned events only',()=>{
  const s=calculatePayroll('sales',employee,plan(),'2026-12',bookings);
  assert.equal(s.baseSalaryEgp,3000);assert.equal(s.eventPayEgp,0);assert.equal(s.eventsCount,2);assert.equal(s.commissionEgp,300);assert.equal(s.totalEgp,3300);
});
test('per-event salary adds the fee for every completed event and its package commission',()=>{
  const s=calculatePayroll('ops',employee,plan({salaryType:'per_event',baseAmountEgp:250}),'2026-12',bookings);
  assert.equal(s.baseSalaryEgp,0);assert.equal(s.eventPayEgp,500);assert.equal(s.commissionEgp,300);assert.equal(s.totalEgp,800);
});
test('each employee can have a different commission for the same package',()=>{
  const a=eventEarnings(booking('a'),'sales',plan());
  const b=eventEarnings(booking('a'),'ops',plan({packageRates:{two:375}}));
  assert.equal(a.commissionEgp,100);assert.equal(b.commissionEgp,375);
});
test('legacy positive Sales commissions override the package rate without double counting',()=>{
  const c=new Map([['a',{amountEgp:150}]]);
  const s=calculatePayroll('sales',employee,plan(),'2026-12',[booking('a')],new Map(),c);
  assert.equal(s.commissionEgp,150);assert.equal(s.totalEgp,3150);
});
test('explicit zero override waives a commission and disabled override uses the package rate',()=>{
  assert.equal(eventEarnings(booking('a'),'sales',plan(),new Map(),new Map([['a',{amountEgp:0,overridePackageCommission:true}]])).commissionEgp,0);
  assert.equal(eventEarnings(booking('a'),'sales',plan(),new Map(),new Map([['a',{amountEgp:500,overridePackageCommission:false}]])).commissionEgp,100);
  assert.equal(eventEarnings(booking('a'),'sales',plan(),new Map(),new Map([['a',{amountEgp:0}]])).commissionEgp,100);
});
test('Operations bonuses are additional earnings and company expenses never enter statements',()=>{
  const costs=new Map([['a',{operationsBonusEgp:150,printEgp:99999,transportEgp:88888,miscEgp:77777,notes:'company private'}]]);
  const s=calculatePayroll('ops',employee,plan({salaryType:'per_event',baseAmountEgp:250}),'2026-12',[booking('a')],costs);
  assert.equal(s.bonusEgp,150);assert.equal(s.totalEgp,500);
  const json=JSON.stringify(s);for(const field of ['printEgp','transportEgp','miscEgp','totalPriceEgp','depositEgp','company private'])assert.equal(json.includes(field),false);
});
test('pending stages never produce event fees, commission or Operations bonuses',()=>{
  for(const status of ['confirmed','picked_up','setup','live','cancelled']){
    const s=calculatePayroll('ops',employee,plan({salaryType:'per_event',baseAmountEgp:250}),'2026-12',[booking('a',{status})],new Map([['a',{operationsBonusEgp:100}]]));
    assert.equal(s.totalEgp,0);assert.equal(s.eventsCount,0);
  }
});
test('monthly salary remains with zero events and deactivating login does not terminate pay',()=>{
  assert.equal(calculatePayroll('sales',{...employee,active:false},plan(),'2026-12',[]).totalEgp,3000);
  assert.equal(calculatePayroll('sales',employee,plan(),'2026-11',[]).totalEgp,0);
  assert.equal(calculatePayroll('sales',employee,plan({endMonth:'2026-12'}),'2027-01',[]).totalEgp,0);
  assert.equal(planApplies(plan({enabled:false}),'2026-12'),false);
});
test('completion qualifies an event; the event date determines its payroll month across midnight',()=>{
  const b=booking('a',{eventDate:'2026-12-31',statusTimes:{done:'2027-01-01'}});
  assert.equal(calculatePayroll('ops',employee,plan({salaryType:'per_event',baseAmountEgp:250}),'2026-12',[b]).totalEgp,350);
  assert.equal(calculatePayroll('ops',employee,plan({salaryType:'per_event',baseAmountEgp:250}),'2027-01',[b]).totalEgp,0);
});
test('a missing package rate is visible and contributes zero; extra hours do not multiply the rate',()=>{
  const s=calculatePayroll('sales',employee,plan(),'2026-12',[booking('a',{packageId:'deleted'})]);
  assert.equal(s.commissionEgp,0);assert.equal(s.entries[0].missingRate,true);
  assert.equal(eventEarnings(booking('a',{extraHours:3}),'sales',plan()).commissionEgp,100);
});
test('signed adjustments are explicit and cannot produce a negative total',()=>{
  assert.equal(calculatePayroll('sales',employee,plan(),'2026-12',[],new Map(),new Map(),-500).totalEgp,2500);
  assert.throws(()=>calculatePayroll('sales',employee,plan(),'2026-12',[],new Map(),new Map(),-3001));
});
test('pay plans reject percentages, negative values, invalid months and invalid package data',()=>{
  assert.throws(()=>validatePayPlan(plan({salaryType:'percentage'})));
  assert.throws(()=>validatePayPlan(plan({baseAmountEgp:-1})));
  assert.throws(()=>validatePayPlan(plan({packageRates:{two:NaN}})));
  assert.throws(()=>validatePayPlan(plan({endMonth:'2026-11'})));
  assert.throws(()=>validatePayPlan(plan({packageLabels:{}})));
  assert.equal(validatePayPlan(plan()).packageRates.four,200);
});
test('source key is stable across notes/adjustments and changes after eligibility or plan edits',()=>{
  const a=calculatePayroll('sales',employee,plan(),'2026-12',bookings);
  const b=calculatePayroll('sales',employee,plan(),'2026-12',bookings,new Map(),new Map(),-10,'note');
  assert.equal(payrollSourceKey(a),payrollSourceKey(b));
  assert.notEqual(payrollSourceKey(a),payrollSourceKey(calculatePayroll('sales',employee,plan({revision:2}),'2026-12',bookings)));
  assert.notEqual(payrollSourceKey(a),payrollSourceKey(calculatePayroll('sales',employee,plan(),'2026-12',[])));
});
test('company profit counts salaries, event fees, commissions and bonuses exactly once',()=>{
  const b=booking('a');
  const context={bookings:new Map([['a',b]]),finances:new Map([['a',{totalPriceEgp:10000,depositEgp:1000,remainingPaidEgp:0}]]),
    costs:new Map([['a',{printEgp:100,transportEgp:200,miscEgp:50,operationsBonusEgp:150}]]),commissions:new Map([['a',{amountEgp:120}]]),
    staff:new Map([['sales',employee],['ops',employee]]),payPlans:new Map([['sales',plan()],['ops',plan({salaryType:'per_event',baseAmountEgp:250,packageRates:{two:175}})]]),payroll:new Map()};
  const a=businessAnalytics(context,[b],'2026-12-01','2026-12-31');
  assert.equal(a.rowCosts.get('a'),350+120+250+175+150);assert.equal(a.fixedCostsEgp,3000);
  assert.equal(a.costs,4045);assert.equal(a.profit,5955);
});
test('approved snapshots retain historical rates when current plans change',()=>{
  const b=booking('a');const old=calculatePayroll('sales',employee,plan(),'2026-12',[b]);
  const context={bookings:new Map([['a',b]]),finances:new Map([['a',{totalPriceEgp:10000,depositEgp:1000,remainingPaidEgp:0}]]),costs:new Map(),commissions:new Map(),
    staff:new Map([['sales',employee]]),payPlans:new Map([['sales',plan({baseAmountEgp:9000,packageRates:{two:900},revision:2})]]),payroll:new Map([[statementId('sales','2026-12'),{...old,status:'paid'}]])};
  const a=businessAnalytics(context,[b],'2026-12-01','2026-12-31');assert.equal(a.costs,3100);
});
test('partial-date/lead reports include full salaries for each intersecting month without arbitrary allocation',()=>{
  assert.deepEqual(monthsInRange('2026-12-31','2027-01-01'),['2026-12','2027-01']);
  const context={bookings:new Map(),finances:new Map(),costs:new Map(),commissions:new Map(),staff:new Map([['sales',employee]]),payPlans:new Map([['sales',plan()]]),payroll:new Map()};
  assert.equal(businessAnalytics(context,[],'2026-12-15','2026-12-15').fixedCostsEgp,3000);
});
