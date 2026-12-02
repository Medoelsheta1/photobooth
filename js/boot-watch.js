// A failed CDN request must not leave staff looking at a spinner indefinitely.
setTimeout(() => {
  const boot = document.getElementById('boot-screen');
  if (!boot.hidden) {
    const p = boot.querySelector('p'); p.textContent = 'تعذر إكمال الاتصال. تحقق من الإنترنت ثم أعد تحميل الصفحة.';
    const button = document.createElement('button'); button.className = 'button primary'; button.textContent = 'إعادة المحاولة';
    button.addEventListener('click', () => location.reload()); boot.append(button);
  }
}, 20000);
