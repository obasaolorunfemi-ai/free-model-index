// Light unless the reader chose dark. Runs before the page is drawn.
try { if (localStorage.getItem('fmi-theme') === 'dark') document.documentElement.dataset.theme = 'dark'; } catch { /* storage may be refused */ }
document.addEventListener('DOMContentLoaded', () => {
  const b = document.getElementById('theme'), root = document.documentElement;
  // Escape closes the menu; it opens and closes without script otherwise
  document.addEventListener('keydown', (e) => { const m = document.querySelector('.nav-menu[open]'); if (e.key === 'Escape' && m) { m.open = false; m.querySelector('summary').focus(); } });
  if (!b) return;
  const label = () => { b.textContent = root.dataset.theme === 'dark' ? 'Light' : 'Dark'; b.setAttribute('aria-label', `Switch to ${b.textContent.toLowerCase()} mode`); };
  b.hidden = false;
  label();
  b.addEventListener('click', () => {
    if (root.dataset.theme === 'dark') delete root.dataset.theme; else root.dataset.theme = 'dark';
    try { localStorage.setItem('fmi-theme', root.dataset.theme ?? 'light'); } catch { /* kept for this visit only */ }
    label();
  });
});
