// Search and filter for the timeline. Without scripts the whole list is shown, so nothing is lost.
const q = document.getElementById('q'), count = document.getElementById('count'), none = document.getElementById('none');
const buttons = [...document.querySelectorAll('[data-filter]')];
const items = [...document.querySelectorAll('.change')];
let type = '';

function show() {
  const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
  let n = 0;
  for (const li of items) {
    const ok = (!type || li.dataset.type === type) && words.every((w) => li.dataset.text.includes(w));
    li.hidden = !ok;
    if (ok) n++;
  }
  for (const day of document.querySelectorAll('.day')) day.hidden = !day.querySelector('.change:not([hidden])');
  count.textContent = `${n} ${n === 1 ? 'change' : 'changes'} shown`;
  none.hidden = n > 0;
}

document.querySelector('.tools').hidden = false;
q.addEventListener('input', show);
for (const b of buttons) b.addEventListener('click', () => { type = b.dataset.filter; for (const x of buttons) x.setAttribute('aria-pressed', String(x === b)); show(); });
show();
