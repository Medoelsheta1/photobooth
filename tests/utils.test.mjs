import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingWindow, cairoLocalToMillis, dateKey, timeKey, dayBounds, findConflicts, normalizeEgyptPhone, safeMapsUrl, financialTotals, paymentSummary, analytics, HOUR } from '../js/utils.js';

test('22:00 booking crosses midnight and reserves the following buffer', () => {
  const window = bookingWindow({eventDate:'2026-12-02',startTime:'22:00',packageHours:4,bufferHours:2});
  assert.equal(dateKey(window.endAt),'2026-12-03'); assert.equal(timeKey(window.endAt),'02:00');
  assert.equal(timeKey(window.effectiveEndAt),'04:00'); assert.equal(window.endAt-window.startAt,4*HOUR);
});
test('conflicts include the existing buffer and accept an exact boundary', () => {
  const existing = {...bookingWindow({eventDate:'2026-12-02',startTime:'22:00',packageHours:4,bufferHours:2}),id:'a',status:'confirmed'};
  assert.equal(findConflicts(bookingWindow({eventDate:'2026-12-03',startTime:'03:59',packageHours:2}),[existing]).length,1);
  assert.equal(findConflicts(bookingWindow({eventDate:'2026-12-03',startTime:'04:00',packageHours:2}),[existing]).length,0);
});
test('a new earlier booking cannot place its own buffer across a later event', () => {
  const later={...bookingWindow({eventDate:'2026-12-03',startTime:'15:00',packageHours:2}),id:'later',status:'confirmed'};
  const earlier=bookingWindow({eventDate:'2026-12-03',startTime:'12:00',packageHours:2,bufferHours:2});
  assert.equal(findConflicts(earlier,[later]).length,1);
});
test('editing excludes itself, cancelled slots are free, completed bookings still occupy their buffer',()=>{
  const b={...bookingWindow({eventDate:'2026-12-03',startTime:'12:00',packageHours:2,bufferHours:2}),id:'x',status:'confirmed'};
  assert.equal(findConflicts(b,[b],'x').length,0); assert.equal(findConflicts(b,[{...b,status:'cancelled'}]).length,0);
  assert.equal(findConflicts(b,[{...b,status:'done'}]).length,1);
});
test('Cairo conversion is explicit and rejects invalid dates and DST gaps/repetitions',()=>{
  assert.equal(cairoLocalToMillis('2026-12-02','22:00'),Date.parse('2026-12-02T20:00:00Z'));
  assert.equal(cairoLocalToMillis('2026-07-02','22:00'),Date.parse('2026-07-02T19:00:00Z'));
  assert.throws(()=>cairoLocalToMillis('2026-02-30','12:00'));
  assert.throws(()=>cairoLocalToMillis('2026-04-24','00:30'),/غير موجود/);
  assert.throws(()=>cairoLocalToMillis('2026-10-29','23:30'),/يتكرر/);
  const april=dayBounds('2026-04-24'); assert.equal(april.end-april.start,23*HOUR);
  const october=dayBounds('2026-10-29'); assert.equal(october.end-october.start,25*HOUR);
});
test('extra hours and buffer are precise elapsed durations across DST',()=>{
  const b=bookingWindow({eventDate:'2026-04-23',startTime:'22:00',packageHours:4,extraHours:1,bufferHours:2});
  assert.equal(b.endAt-b.startAt,5*HOUR); assert.equal(b.effectiveEndAt-b.endAt,2*HOUR);
});
test('Egyptian and international phone normalization is consistent',()=>{
  for(const phone of ['01012345678','٠١٠١٢٣٤٥٦٧٨','201012345678','00201012345678','+20 101 234 5678','1012345678']) assert.equal(normalizeEgyptPhone(phone),'+201012345678');
  assert.equal(normalizeEgyptPhone('+971501234567'),'+971501234567'); assert.throws(()=>normalizeEgyptPhone('123'));
});
test('maps reject executable URLs and deceptive hosts',()=>{
  assert.equal(new URL(safeMapsUrl('https://maps.app.goo.gl/abc')).hostname,'maps.app.goo.gl');
  assert.throws(()=>safeMapsUrl('javascript:alert(1)')); assert.throws(()=>safeMapsUrl('https://google.com.attacker.test/'));
  assert.throws(()=>safeMapsUrl('https://user@google.com/maps')); assert.match(safeMapsUrl('', 'Cairo'),/query=Cairo/);
});
test('payments are rounded and cannot overpay or omit the deposit',()=>{
  const f=financialTotals({basePriceEgp:2500,transportFeeEgp:200,addonsEgp:300,depositEgp:1000,remainingPaidEgp:500});
  assert.equal(f.totalPriceEgp,3000); assert.equal(paymentSummary(f).remaining,1500); assert.equal(paymentSummary(f).status,'مدفوع جزئياً');
  assert.throws(()=>financialTotals({...f,depositEgp:0})); assert.throws(()=>financialTotals({...f,remainingPaidEgp:2001}));
  assert.throws(()=>financialTotals({...f,addonsEgp:-1})); assert.throws(()=>financialTotals({...f,basePriceEgp:NaN}));
  assert.equal(paymentSummary({...f,remainingPaidEgp:2000}).status,'تم السداد بالكامل');
});
test('profit deducts every expense and commission and excludes cancelled events',()=>{
  const result=analytics([{id:'a',status:'confirmed'},{id:'b',status:'cancelled'}],new Map([['a',{totalPriceEgp:3000,depositEgp:1000,remainingPaidEgp:500}],['b',{totalPriceEgp:5000,depositEgp:2000,remainingPaidEgp:0}]]),new Map([['a',{printEgp:100,transportEgp:200,miscEgp:50,operationsBonusEgp:150}]]),new Map([['a',{amountEgp:100}]]));
  assert.deepEqual(result,{count:1,missing:0,revenue:3000,deposits:1000,collected:1500,remaining:1500,costs:600,profit:2400});
});
