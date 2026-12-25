'use strict';
(() => {
  const $ = selector => document.querySelector(selector);
  const storage = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch {} }
  };
  const status = $('#reading-status');
  const announce = message => { status.textContent = message; };
  const themeButton = $('.theme-toggle');
  function reflectTheme() {
    const light = document.documentElement.dataset.theme === 'light';
    themeButton.setAttribute('aria-label', light ? '切换为深色主题' : '切换为浅色主题');
    $('meta[name="theme-color"]').content = light ? '#f4f3ef' : '#0b1420';
  }
  themeButton.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    storage.set('lin-theme', next);
    reflectTheme();
  });
  reflectTheme();

  const menu = $('#mobile-nav');
  const menuButton = $('.menu-toggle');
  function closeMenu() {
    menu.hidden = true;
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.setAttribute('aria-label', '打开导航菜单');
  }
  menuButton.addEventListener('click', () => {
    const open = menu.hidden;
    menu.hidden = !open;
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? '关闭导航菜单' : '打开导航菜单');
  });
  menu.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));
  matchMedia('(min-width: 701px)').addEventListener('change', event => { if (event.matches) closeMenu(); });

  const body = $('#article-container');
  if (body && $('.reading-toc')) {
  const toc = $('.reading-toc');
  const mobile = matchMedia('(max-width: 860px)');
  const focusButton = $('#focus-switch');
  function keepPlace(change) {
    // Anchor the first visible block when font size or column width changes.
    const anchor = scrollY > 0 ? [...body.children].find(node => node.getBoundingClientRect().bottom > 112) : null;
    const before = anchor?.getBoundingClientRect().top;
    change();
    if (anchor && before < innerHeight) {
      scrollBy({ top: anchor.getBoundingClientRect().top - before, behavior: 'instant' });
    }
  }
  function setFocusMode(enabled) {
    keepPlace(() => document.body.classList.toggle('focus-reading', enabled));
    focusButton.setAttribute('aria-pressed', String(enabled));
    focusButton.querySelector('span').textContent = enabled ? '退出专注' : '专注阅读';
  }
  focusButton.hidden = false;
  focusButton.addEventListener('click', () => setFocusMode(!document.body.classList.contains('focus-reading')));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !document.querySelector('dialog[open]') && document.body.classList.contains('focus-reading')) {
      setFocusMode(false);
      focusButton.focus({ preventScroll: true });
    }
  });
  const panel = $('#reading-panel');
  const openTools = $('#reading-open');
  const sidebar = $('.reading-sidebar');
  const layout = sidebar.parentElement;
  // Move the same controls so the current heading, progress and size stay in sync.
  function responsiveTools() {
    if (mobile.matches && document.body.classList.contains('focus-reading')) setFocusMode(false);
    if (panel.open) panel.close();
    openTools.hidden = !mobile.matches;
    (mobile.matches ? panel : layout).append(sidebar);
    toc.open = true;
    closeMenu();
  }
  openTools.addEventListener('click', () => {
    closeMenu();
    panel.showModal();
    const nav = $('.toc-body nav');
    const current = nav.querySelector('[aria-current="location"]');
    nav.scrollTop = current ? current.getBoundingClientRect().top - nav.getBoundingClientRect().top + nav.scrollTop - nav.clientHeight / 3 : 0;
  });
  $('#reading-close').addEventListener('click', () => panel.close());
  panel.addEventListener('click', event => {
    if (event.target.closest('a')) panel.close();
    else if (event.target === panel && event.clientY < panel.getBoundingClientRect().top) panel.close();
  });
  responsiveTools();
  mobile.addEventListener('change', responsiveTools);
  const tocLinks = [...document.querySelectorAll('.toc-body li a')];
  const headings = tocLinks.map(link => document.getElementById(decodeURIComponent(link.hash.slice(1))));
  const progress = $('#reading-progress');
  const backToTop = $('#back-to-top');
  backToTop.addEventListener('click', () => {
    if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
    $('.reading-header .wordmark').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  });
  const percentage = $('#reading-percent');
  const panelPercentage = $('#panel-percent');
  let scheduled = false;
  let active = -1;
  function updateReading() {
    scheduled = false;
    const nearTop = scrollY < Math.min(480, innerHeight * .65);
    if (backToTop.hidden !== nearTop) backToTop.hidden = nearTop;
    const start = body.getBoundingClientRect().top + scrollY - 110;
    const distance = Math.max(1, body.offsetHeight - innerHeight + 150);
    const fraction = Math.min(1, Math.max(0, (scrollY - start) / distance));
    progress.style.transform = `scaleX(${fraction})`;
    const label = `${Math.round(fraction * 100)}%`;
    if (percentage.textContent !== label) {
      percentage.textContent = label;
      panelPercentage.textContent = '已读 ' + label;
    }
    let next = -1;
    for (let index = 0; index < headings.length; index++) {
      if (!headings[index]) continue;
      if (headings[index].getBoundingClientRect().top > 155) break;
      next = index;
    }
    if (next !== active) {
      tocLinks.forEach((link, index) => {
        if (index === next) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
      active = next;
      if (next >= 0 && !mobile.matches) {
        const nav = $('.toc-body nav');
        const link = tocLinks[next];
        const delta = link.getBoundingClientRect().top - nav.getBoundingClientRect().top;
        if (delta < 0 || delta > nav.clientHeight - link.offsetHeight) nav.scrollTop += delta - nav.clientHeight / 3;
      }
    }
  }
  function scheduleReading() { if (!scheduled) { scheduled = true; requestAnimationFrame(updateReading); } }
  addEventListener('scroll', scheduleReading, { passive: true });
  addEventListener('resize', scheduleReading);
  addEventListener('pageshow', scheduleReading);
  new ResizeObserver(scheduleReading).observe(body);
  const smaller = $('#font-smaller');
  const larger = $('#font-larger');
  let size = Number(storage.get('lin-reading-size')) || 18;
  function reflectSize() {
    size = Math.max(16, Math.min(22, size));
    document.documentElement.style.setProperty('--reading-size', `${size}px`);
    $('#font-size').value = String(size);
    smaller.disabled = size === 16;
    larger.disabled = size === 22;
    scheduleReading();
  }
  function changeSize(delta) {
    size += delta;
    keepPlace(reflectSize);
    storage.set('lin-reading-size', String(size));
    announce(`正文字号已调整为 ${size}`);
  }
  smaller.addEventListener('click', () => changeSize(-1));
  larger.addEventListener('click', () => changeSize(1));
  $('.reading-tools').hidden = false;
  reflectSize();

  // Render Obsidian callouts without changing the Markdown or nested inline markup.
  body.querySelectorAll('blockquote > p:first-child').forEach(paragraph => {
    const first = paragraph.firstChild;
    if (first?.nodeType !== Node.TEXT_NODE || first.nextSibling?.nodeName !== 'BR') return;
    const match = first.data.match(/^\[!(NOTE|总结|表达)\]\s*(.*)$/i);
    if (!match) return;
    const label = document.createElement('strong');
    label.className = 'note-label';
    label.textContent = match[2] || (match[1].toUpperCase() === 'NOTE' ? '提示' : match[1]);
    paragraph.parentElement.classList.add('reading-note');
    first.nextSibling.remove();
    first.replaceWith(label);
  });

  // Leave images that are already links and non-local embeds alone.
  body.querySelectorAll('img[src]').forEach(image => {
    if (image.closest('a,button,picture') || new URL(image.src).origin !== location.origin) return;
    const link = document.createElement('a');
    link.className = 'screen-link article-image';
    link.href = image.src;
    link.dataset.screenLabel = image.alt || '正文插图';
    link.setAttribute('aria-label', '放大查看' + link.dataset.screenLabel);
    image.before(link);
    link.append(image);
  });
  window.LinsistImages.bindViewer();

  // Tables and code scroll locally; the page itself stays within the viewport.
  body.querySelectorAll('table').forEach(table => {
    if (table.closest('figure.highlight')) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'table-scroll';
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', '文章表格，可横向滚动');
    table.before(wrapper); wrapper.append(table);
  });
  body.querySelectorAll('.headerlink').forEach(link => {
    link.setAttribute('aria-label', `跳转到章节：${link.parentElement.textContent.trim()}`);
  });
  async function copy(text, button, original) {
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = '已复制';
      announce('已复制到剪贴板');
    } catch {
      button.textContent = '复制失败';
      announce('复制失败，请手动选中文字复制。');
    }
    setTimeout(() => { button.textContent = original; }, 1800);
  }
  const wrapObserver = new ResizeObserver(entries => {
    for (const { target } of entries) {
      const holder = target.parentElement;
      if (!holder.classList.contains('code-wrapped')) {
        holder.querySelector('.wrap-code').hidden = target.scrollWidth <= target.clientWidth + 1;
      }
    }
  });
  body.querySelectorAll('figure.highlight, pre').forEach(block => {
    if (block.tagName === 'PRE' && block.closest('figure.highlight')) return;
    const holder = block.tagName === 'PRE' ? document.createElement('figure') : block;
    if (holder !== block) { holder.className = 'highlight'; block.before(holder); holder.append(block); }
    const scroll = document.createElement('div');
    scroll.className = 'code-scroll'; scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region'); scroll.setAttribute('aria-label', '代码，可横向滚动');
    while (holder.firstChild) scroll.append(holder.firstChild);
    const toolbar = document.createElement('div'); toolbar.className = 'code-toolbar';
    const label = document.createElement('span');
    const language = [...block.classList].find(name => name !== 'highlight') || block.querySelector('code')?.className.replace(/^language-/, '') || '代码';
    label.textContent = language === 'plaintext' ? '文本' : language;
    const wrap = document.createElement('button');
    wrap.type = 'button';
    wrap.className = 'wrap-code';
    wrap.hidden = true;
    wrap.textContent = '自动换行';
    wrap.setAttribute('aria-pressed', 'false');
    wrap.addEventListener('click', () => {
      const wrapped = holder.classList.toggle('code-wrapped');
      wrap.setAttribute('aria-pressed', String(wrapped));
      wrap.textContent = wrapped ? '取消换行' : '自动换行';
      if (!wrapped) wrap.hidden = scroll.scrollWidth <= scroll.clientWidth + 1;
    });
    const button = document.createElement('button'); button.type = 'button'; button.className = 'copy-code'; button.textContent = '复制代码'; button.setAttribute('aria-label', `复制 ${language} 代码`);
    button.addEventListener('click', () => {
      const code = scroll.querySelector('.code pre') || scroll.querySelector('pre') || scroll;
      copy(code.innerText.replace(/\n$/, ''), button, '复制代码');
    });
    toolbar.append(label, wrap, button); holder.append(toolbar, scroll);
    wrapObserver.observe(scroll);
  });
  const copyArticle = $('#copy-article-link'); copyArticle.hidden = false;
  copyArticle.addEventListener('click', () => copy($('link[rel="canonical"]').href, copyArticle, '复制文章链接 ↗'));
  scheduleReading();
  }

  window.LinsistSearch.bindSearch(closeMenu);
})();
