import { escapeHTML as e } from './utils.js';
export const $ = selector => document.querySelector(selector);
const iconPaths = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  bookings: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4m8-4v4M4 11h16m-11 4h2m3 0h2"/>',
  schedule: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  analytics: '<path d="M4 20h16M6 16v-4m6 4V5m6 11V9"/>',
  team: '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-17a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v3"/>',
  packages: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 5v9l9 5 9-5V8m-9 5v9M7 5l10 6"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3" fill="currentColor"/><circle cx="15" cy="17" r="3" fill="currentColor"/>',
  commissions: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 8h1m10 8h1"/>',
  payroll: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 8h1m10 8h1"/>',
  salary: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 8h1m10 8h1"/>',
  today: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4m8-4v4M4 11h16m-10 4h4"/>',
  upcoming: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  completed: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'
};
export function icon(name) { return `<span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${iconPaths[name] || iconPaths.bookings}</svg></span>`; }
export function options(values, selected = '', empty = '') {
  return (empty ? `<option value="">${e(empty)}</option>` : '') + Object.entries(values).map(([key, value]) => `<option value="${e(key)}"${key === String(selected) ? ' selected' : ''}>${e(value)}</option>`).join('');
}
export function toast(message, type = 'success') {
  const node = document.createElement('div'); node.className = `toast ${type}`; node.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const text = document.createElement('span'); text.textContent = message;
  const close = document.createElement('button'); close.textContent = '×'; close.setAttribute('aria-label', 'إغلاق الإشعار'); close.addEventListener('click', () => node.remove());
  node.append(text, close); $('#toast-container').append(node); setTimeout(() => node.remove(), type === 'error' ? 14000 : 5500);
}
export function friendlyError(error) {
  const codes = {
    'auth/invalid-credential': 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    'auth/invalid-login-credentials': 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    'auth/user-not-found': 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    'auth/wrong-password': 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    'auth/invalid-email': 'البريد الإلكتروني غير صحيح.',
    'auth/email-already-in-use': 'البريد الإلكتروني مستخدم بالفعل.',
    'auth/weak-password': 'استخدم كلمة مرور قوية من ٨ أحرف على الأقل.',
    'auth/password-does-not-meet-requirements': 'كلمة المرور لا تحقق سياسة الأمان المحددة في Firebase.',
    'auth/too-many-requests': 'تم إجراء محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.',
    'auth/network-request-failed': 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.',
    'auth/user-disabled': 'تم تعطيل هذا الحساب. تواصل مع مدير النشاط.',
    'auth/operation-not-allowed': 'فعّل تسجيل الدخول بالبريد وكلمة المرور في Firebase Console.',
    'auth/unauthorized-domain': 'أضف نطاق الموقع إلى Authorized domains في Firebase Authentication.',
    'auth/invalid-api-key': 'بيانات إعداد Firebase غير صحيحة. راجع ملف firebase-config.js.',
    'permission-denied': 'تم رفض الصلاحية. تحقق من نشر قواعد Firestore وصلاحية حسابك.',
    'unavailable': 'تعذر الوصول إلى قاعدة البيانات. تحقق من الاتصال وأعد المحاولة.',
    'resource-exhausted': 'تم الوصول إلى حصة الاستخدام المجانية مؤقتاً. أعد المحاولة بعد تجدد الحصة.',
    'failed-precondition': 'تعذر تنفيذ العملية. تحقق من إعداد قاعدة البيانات وصلاحياتها.',
    'deadline-exceeded': 'انتهت مهلة الاتصال. تحقق من الإنترنت ثم حاول مجدداً.'
  };
  if (codes[error?.code]) return codes[error.code];
  if (typeof error?.message === 'string' && /[\u0600-\u06ff]/.test(error.message)) return error.message;
  return 'حدث خطأ أثناء تنفيذ العملية. حاول مرة أخرى أو تواصل مع مدير النشاط.';
}
export function showError(error, container) {
  const message = friendlyError(error);
  if (container) { container.hidden = false; container.textContent = message; container.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  toast(message, 'error');
}
export async function busy(button, task, label = 'جاري الحفظ…') {
  if (!button || button.disabled) return;
  const old = button.textContent; button.disabled = true; button.textContent = label;
  try { return await task(); }
  finally { button.disabled = false; button.textContent = old; }
}
export const empty = (title, description = '', action = '') => `<div class="empty-state"><span class="empty-icon" aria-hidden="true">✦</span><h3>${e(title)}</h3><p>${e(description)}</p>${action}</div>`;
export const loader = () => '<div class="loader" role="status"><span class="loading-dot"></span><p>جاري تحميل بيانات الشغل…</p></div>';
export const stat = (label, value, hint = '', highlight = false) => `<div class="stat-card${highlight ? ' highlight' : ''}"><span class="stat-label">${e(label)}</span><strong>${e(value)}</strong><small>${e(hint)}</small></div>`;
let modalRefresh = null; let modalSaving = false;
export function openModal(title, content, { narrow = false, eyebrow = 'تفاصيل الشغل', refresh = null } = {}) {
  const modal = $('#modal'); if (modalSaving) return false;
  $('#modal-title').textContent = title; $('#modal-eyebrow').textContent = eyebrow;
  $('#modal-content').innerHTML = content; modal.classList.toggle('narrow', narrow); modalRefresh = refresh;
  if (!modal.open) modal.showModal();
  const first = modal.querySelector('input:not([type=hidden]),select,textarea');
  if (first && matchMedia('(min-width:761px)').matches) first.focus();
  return true;
}
export function setModalSaving(value) { modalSaving = value; $('#modal-close').disabled = value; }
export function closeModal() { if (modalSaving) return; $('#modal').close(); modalRefresh = null; }
export function resetDialogs() {
  modalSaving = false; modalRefresh = null; $('#modal-close').disabled = false;
  $('#modal').close(); $('#modal-content').replaceChildren(); $('#confirm-dialog').close();
}
export function refreshModal() { if ($('#modal').open && !modalSaving) modalRefresh?.(); }
export function initDialogs() {
  $('#modal-close').addEventListener('click', closeModal);
  $('#modal').addEventListener('cancel', event => { event.preventDefault(); closeModal(); });
  $('#modal').addEventListener('close', () => { modalRefresh = null; });
}
export function confirmAction(title, message, { reason = false, label = 'تأكيد' } = {}) {
  return new Promise(resolve => {
    const dialog = $('#confirm-dialog'); $('#confirm-title').textContent = title; $('#confirm-message').textContent = message;
    $('#confirm-reason-wrap').hidden = !reason; $('#confirm-reason').value = '';
    $('#confirm-reason').required = reason; $('#confirm-reason').minLength = reason ? 3 : 0;
    $('#confirm-yes').textContent = label; dialog.returnValue = ''; dialog.showModal();
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes' ? { reason: $('#confirm-reason').value.trim() } : null), { once: true });
  });
}
export function renderPreservingFocus(target, html) {
  const active = document.activeElement; const id = active?.id; let selection;
  if (active?.tagName === 'INPUT' && ['text', 'search'].includes(active.type)) selection = [active.selectionStart, active.selectionEnd];
  target.innerHTML = html;
  if (id) { const replacement = document.getElementById(id); if (replacement && target.contains(replacement)) { replacement.focus({ preventScroll: true }); if (selection) replacement.setSelectionRange(...selection); } }
}
