import { initializeFirebase, isConfigured, auth, db } from './firebase-config.js';
import { onAuthStateChanged, onSnapshot, doc, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from './sdk.js';
import { store, configureStore, startStore, stopStore, dataReady, cancelBooking, advanceBooking } from './store.js';
import { $, icon, toast, showError, friendlyError, busy, initDialogs, closeModal, resetDialogs, confirmAction, refreshModal, renderPreservingFocus, loader } from './ui.js';
import { openBookingForm, openBookingDetails } from './bookings.js';
import { filters, overviewView, bookingsView, scheduleView, analyticsView, commissionsView, operationsView, managementView } from './views.js';
import { teamView, packagesView, settingsView, bindSettings, openStaffForm, confirmToggleStaff, openPackageForm, confirmRemovePackage, openCostsForm } from './admin.js';
import { adminPayrollView, employeePayrollView, openPayPlanForm, openPayrollReview, handlePayrollFilter } from './payroll.js';
import { escapeHTML as e, ROLES, dateKey, dateLabel, monthRange, addDays, countdown } from './utils.js';

const managerPages = { overview:'نظرة عامة',bookings:'الحجوزات',schedule:'جدول الجهاز' };
const adminPages = { ...managerPages,analytics:'الإيرادات والأرباح',payroll:'الرواتب والعمولات',team:'الفريق',packages:'الباكدجات',settings:'الإعدادات',management:'الإدارة' };
const salesPages = { ...managerPages,bookings:'حجوزاتي',commissions:'راتبي وعمولاتي' };
const opsPages = { today:'حجوزات اليوم',upcoming:'الحجوزات القادمة',completed:'السجل المكتمل',salary:'راتبي وعمولاتي' };
let route = ''; let profileUnsubscribe = null; let authGeneration = 0; let pendingRender = false;
let lastErrorTime = 0; let profileReady = false; let currentUid = '';
function pages() { return store.profile?.role === 'admin' ? adminPages : store.profile?.role === 'sales' ? salesPages : opsPages; }
function defaultRoute() { return store.profile?.role === 'operations' ? 'today' : 'overview'; }
function hideBoot() { $('#boot-screen').hidden = true; }
function showLogin(error = '') {
  hideBoot(); $('#app-view').hidden = true; $('#login-view').hidden = false; closeModal();
  $('#confirm-dialog').close(); $('#screen-content').replaceChildren(); $('#desktop-nav').replaceChildren(); $('#mobile-nav').replaceChildren();
  $('#login-error').hidden = !error; $('#login-error').textContent = error;
}
function clearSession() {
  profileUnsubscribe?.(); profileUnsubscribe = null; stopStore(); profileReady = false; currentUid = ''; route = '';
  resetDialogs(); $('#screen-content').replaceChildren();
  $('#toast-container').replaceChildren();
}
function scheduleRender() {
  if (pendingRender) return;
  pendingRender = true; requestAnimationFrame(() => { pendingRender = false; if (store.profile) render(); });
}
function renderNavigation() {
  const role = store.profile.role; const allowed = pages();
  const keys = Object.keys(allowed).filter(key=>key !== 'management');
  const navLink = key => `<a href="#${key}" class="${route === key ? 'active' : ''}"${route===key?' aria-current="page"':''}>${icon(key)}<span>${e(allowed[key])}</span></a>`;
  $('#desktop-nav').innerHTML = keys.map(navLink).join('');
  const mobile = role === 'admin' ? ['overview','bookings','schedule','analytics','management'] : keys;
  $('#mobile-nav').innerHTML = mobile.map(navLink).join('');
  if (role === 'admin' && ['team','packages','settings','payroll'].includes(route)) $('#mobile-nav a[href="#management"]')?.classList.add('active');
  $('#profile-name').textContent = store.profile.name; $('#profile-role').textContent = ROLES[role]; $('#profile-avatar').textContent = store.profile.name.slice(0,1);
  $('#business-label').textContent = store.settings.businessName;
  $('#new-booking-button').hidden = role === 'operations'; $('#page-title').textContent = allowed[route];
  $('#today-label').textContent = dateLabel(Date.now(),{weekday:'long'});
}
function renderConnection() {
  const offline = !navigator.onLine; const error = store.errors.size > 0;
  const cached = [...store.fromCache.values()].some(Boolean); const ready = dataReady() && !cached;
  const status = $('#connection-status'); status.classList.toggle('offline',offline || error || !ready);
  status.textContent = offline ? 'غير متصل' : error ? 'تعذر المزامنة' : ready ? 'متصل ومحدث' : 'جاري المزامنة…';
  const banner = $('#connection-banner'); banner.hidden = !offline && !error && !cached;
  banner.textContent = error ? 'تعذر تحميل بعض البيانات. تحقق من قواعد Firestore وصلاحيات الحساب، ثم أعد تحميل الصفحة. لن تُعرض أرقام غير مكتملة.' : offline ? 'الاتصال بالإنترنت متوقف. البيانات المعروضة قديمة؛ الحفظ غير متاح حتى يعود الاتصال.' : 'جاري تأكيد الاتصال بالخادم. البيانات المعروضة قد تكون غير محدثة؛ يتم التحقق من كل حفظ على الخادم.';
}
function render() {
  if (!profileReady || !store.profile) return;
  const selected = location.hash.slice(1); if (!pages()[selected]) { location.hash = defaultRoute(); return; }
  const changed = route !== selected; route = selected;
  renderNavigation(); renderConnection();
  if (!changed && $('#settings-form')?.dataset.dirty) { refreshModal(); return; }
  let content;
  if (store.errors.size) content = '<section class="card"><div class="notice danger">تعذر تحميل بيانات الصفحة بأمان. راجع رسالة الاتصال أعلاه.</div><div class="form-actions"><button class="button secondary" data-action="reload">إعادة المحاولة</button></div></section>';
  else if (!dataReady()) content = loader();
  else {
    const renderers = {overview:overviewView,bookings:bookingsView,schedule:scheduleView,analytics:analyticsView,commissions:employeePayrollView,salary:employeePayrollView,payroll:adminPayrollView,team:teamView,packages:packagesView,settings:settingsView,management:managementView,today:()=>operationsView('today'),upcoming:()=>operationsView('upcoming'),completed:()=>operationsView('completed')};
    content = renderers[route]();
  }
  renderPreservingFocus($('#screen-content'),content);
  if (route === 'settings') bindSettings();
  if (changed) window.scrollTo({top:0,behavior:'instant'});
  refreshModal();
}
async function handleAuth(user) {
  const token = ++authGeneration; clearSession();
  if (!user) { showLogin(); return; }
  currentUid = user.uid;
  $('#login-view').hidden = true; $('#app-view').hidden = true; $('#boot-screen').hidden = false;
  profileUnsubscribe = onSnapshot(doc(db,'users',user.uid), {includeMetadataChanges:true}, async snapshot => {
    if (token !== authGeneration || currentUid !== user.uid) return;
    if (snapshot.metadata.fromCache) return;
    const p = snapshot.exists() ? snapshot.data() : null;
    if (!p || !p.active || !['admin','sales','operations'].includes(p.role)) {
      const message = !p ? 'الحساب غير معتمد ضمن فريق العمل. تواصل مع مدير النشاط.' : 'تم تعطيل هذا الحساب. تواصل مع مدير النشاط.';
      // Clear private data before waiting on the network sign-out request.
      clearSession(); showLogin(message);
      try { await signOut(auth); } catch { /* Profile-based rules already deny access. */ }
      $('#login-error').textContent = message; $('#login-error').hidden = false; return;
    }
    if (!profileReady || store.profile?.role !== p.role) {
      profileReady = true; startStore(user,p);
      $('#app-view').hidden = false; $('#login-view').hidden = true; hideBoot();
      if (!pages()[location.hash.slice(1)]) location.hash = defaultRoute(); scheduleRender();
    } else { store.profile = p; scheduleRender(); }
  }, error => {
    if (token !== authGeneration) return;
    clearSession(); showLogin(friendlyError(error)); signOut(auth).catch(()=>{});
  });
}

initDialogs();
configureStore(scheduleRender,error=>{
  if (Date.now()-lastErrorTime > 5000) { lastErrorTime = Date.now(); showError(error); }
});
window.addEventListener('hashchange',scheduleRender);
window.addEventListener('offline',scheduleRender); window.addEventListener('online',scheduleRender);
document.addEventListener('visibilitychange',()=>{if(!document.hidden) scheduleRender();});
setInterval(()=>{
  document.querySelectorAll('[data-countdown]').forEach(node=>{node.textContent=countdown(Number(node.dataset.countdown));});
  if (store.profile && $('#today-label').dataset.day !== dateKey()) { $('#today-label').dataset.day = dateKey(); scheduleRender(); }
},15000);

$('#login-form').addEventListener('submit',async event=>{
  event.preventDefault(); if (!isConfigured || !auth) return;
  const form = event.currentTarget; if(!form.reportValidity()) return;
  await busy(form.querySelector('[type=submit]'),async()=>{
    $('#login-error').hidden = true;
    try { await signInWithEmailAndPassword(auth,form.elements.namedItem('email').value.trim(),form.elements.namedItem('password').value); form.elements.namedItem('password').value=''; }
    catch(error) { showError(error,$('#login-error')); }
  },'جاري الدخول…');
});
$('#reset-password').addEventListener('click',async event=>{
  if(!auth) return; const email = $('#login-form').elements.namedItem('email');
  if(!email.value || !email.reportValidity()) { toast('أدخل بريدك الإلكتروني أولاً.','error'); email.focus(); return; }
  await busy(event.currentTarget,async()=>{
    try { await sendPasswordResetEmail(auth,email.value.trim()); toast('لو البريد مسجل، هتوصلك رسالة لتعيين كلمة مرور جديدة. راجع البريد والرسائل غير المرغوبة.'); }
    catch(error) { if(error.code==='auth/user-not-found') toast('لو البريد مسجل، هتوصلك رسالة لتعيين كلمة مرور جديدة.'); else showError(error); }
  },'جاري الإرسال…');
});

document.addEventListener('click',async event=>{
  const button = event.target.closest('[data-action]'); if(!button || button.disabled) return;
  const action = button.dataset.action; const id = button.dataset.id;
  if(action==='close-modal') {closeModal();return;}
  if(action==='reload') {location.reload();return;}
  if(!store.profile) return;
  try {
    switch(action) {
      case 'logout': { const result = await confirmAction('تسجيل الخروج','سيتم إنهاء جلسة العمل على هذا الجهاز.',{label:'تسجيل الخروج'}); if(result) {closeModal();await signOut(auth);} break; }
      case 'new-booking': openBookingForm(); break;
      case 'edit-booking': openBookingForm(id); break;
      case 'booking-details': openBookingDetails(id); break;
      case 'costs': if(store.profile.role==='admin') openCostsForm(id); break;
      case 'cancel-booking': {
        const b = store.bookings.get(id); const result = await confirmAction('إلغاء الحجز',`هل تريد إلغاء حجز ${b.clientName}؟ سيتم تحرير ميعاد الجهاز. راجع رد العربون مع العميل بشكل مستقل.`,{reason:true,label:'إلغاء الحجز'});
        if(result) await busy(button,async()=>{await cancelBooking(b,result.reason);closeModal();toast('تم إلغاء الحجز وتحرير ميعاد الجهاز.');}); break;
      }
      case 'advance': {
        const result = await confirmAction('تحديث مرحلة الإيفنت','أكد تنفيذ الخطوة فعلياً؛ سيتم تسجيل وقت التنفيذ ولا يمكن الرجوع للمرحلة السابقة.',{label:'تأكيد الخطوة'});
        if(result) await busy(button,async()=>{await advanceBooking(id,button.dataset.status);toast('تم تحديث مرحلة الإيفنت.');},'جاري التحديث…'); break;
      }
      case 'ops-tab': location.hash=button.dataset.tab;break;
      case 'clear-filters': Object.assign(filters.bookings,{search:'',from:'',to:'',status:'',lead:'',limit:20});scheduleRender();break;
      case 'more-bookings': filters.bookings.limit+=20;scheduleRender();break;
      case 'today': filters.schedule.day=dateKey();scheduleRender();break;
      case 'previous-day': filters.schedule.day=addDays(filters.schedule.day,-1);scheduleRender();break;
      case 'next-day': filters.schedule.day=addDays(filters.schedule.day,1);scheduleRender();break;
      case 'new-staff': if(store.profile.role==='admin') openStaffForm();break;
      case 'pay-plan': if(store.profile.role==='admin') openPayPlanForm(id);break;
      case 'payroll-review': if(store.profile.role==='admin') openPayrollReview(id);break;
      case 'edit-staff': if(store.profile.role==='admin') openStaffForm(id);break;
      case 'toggle-staff': if(store.profile.role==='admin') await confirmToggleStaff(id);break;
      case 'new-package': if(store.profile.role==='admin') openPackageForm();break;
      case 'edit-package': if(store.profile.role==='admin') openPackageForm(id);break;
      case 'delete-package': if(store.profile.role==='admin') await confirmRemovePackage(id);break;
    }
  } catch(error) {showError(error);}
});
function handleFilter(event) {
  if(handlePayrollFilter(event)){scheduleRender();return;}
  const input=event.target; const name=input.dataset.filter; if(!name) return;
  if(event.type==='input' && input.type!=='search') return;
  const group=input.closest('[data-filter-group]')?.dataset.filterGroup; if(!group) return;
  const value=input.value;
  if(group==='schedule' && !value) return;
  if(group==='analytics' && ['from','to','month'].includes(name) && !value) return;
  filters[group][name]=value;
  if(group==='bookings') filters.bookings.limit=20;
  if(group==='analytics' && name==='month') Object.assign(filters.analytics,monthRange(value));
  if(group==='analytics' && ['from','to'].includes(name)) filters.analytics.month='';
  scheduleRender();
}
$('#screen-content').addEventListener('input',handleFilter); $('#screen-content').addEventListener('change',handleFilter);

try {
  const initialized = await initializeFirebase();
  if(!initialized) {
    showLogin(); $('#setup-message').hidden=false;
    $('#setup-message').textContent='أهلاً بك. يحتاج مدير النشاط إلى إتمام الإعداد الأولي الموضح في README قبل تسجيل الدخول.';
    $('#login-form').querySelectorAll('input,button').forEach(node=>{node.disabled=true;});
  } else onAuthStateChanged(auth,handleAuth,error=>showLogin(friendlyError(error)));
} catch(error) {showLogin(friendlyError(error));}
