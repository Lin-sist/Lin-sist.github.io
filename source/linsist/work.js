'use strict';
(() => {
  const buttons = [...document.querySelectorAll('[data-work-filter]')];
  const entries = [...document.querySelectorAll('[data-work-category]')];
  document.querySelector('.work-filters')?.removeAttribute('hidden');
  buttons.forEach(button => button.addEventListener('click', () => {
    const update = () => {
    const selected = button.dataset.workFilter;
    let visible = 0;
    buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    entries.forEach(entry => {
      entry.hidden = selected !== 'all' && entry.dataset.workCategory !== selected;
      if (!entry.hidden) visible++;
    });
    document.getElementById('work-count').textContent = `${visible} 个项目`;
    };
    if (window.LinsistMotion) window.LinsistMotion.updateList(entries, update); else update();
  }));
  window.LinsistImages.bindViewer();
})();
