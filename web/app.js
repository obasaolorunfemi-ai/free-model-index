// Search for the model table. Without scripts the whole table is shown.
const q = document.getElementById('q'), none = document.getElementById('none');
if (q) {
  const rows = [...document.querySelectorAll('[aria-labelledby="probes"] tbody tr')];
  q.hidden = false;
  q.addEventListener('input', () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    for (const r of rows) {
      const text = r.querySelector('th').title.toLowerCase();
      r.hidden = !words.every((w) => text.includes(w));
      if (!r.hidden) n++;
    }
    none.hidden = n > 0;
  });
}
