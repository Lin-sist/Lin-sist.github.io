'use strict';
(() => {
  function renderResults(container, posts, base, terms) {
    const focused = container.contains(document.activeElement) && document.activeElement.href;
    const fragment = document.createDocumentFragment();
    posts.forEach(post => {
      const link = document.createElement('a');
      link.href = new URL(post.path, base).href;
      link.className = 'search-result';
      const date = document.createElement('time');
      date.className = 'search-date';
      date.dateTime = post.date || '';
      date.textContent = (post.date || '').replaceAll('-', '.');
      const title = document.createElement('h3');
      title.textContent = post.title;
      const topic = document.createElement('p');
      topic.textContent = [...(post.tags || []), ...(post.categories || [])].filter((item, index, all) => all.indexOf(item) === index).join(' · ');
      const arrow = document.createElement('span');
      arrow.className = 'search-result-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '↗';
      link.append(date, title, topic, arrow);
      if (post.snippet) {
        const snippet = document.createElement('span');
        snippet.className = 'search-snippet';
        const lower = post.snippet.toLowerCase();
        let offset = 0, start = 0;
        while (offset < lower.length) {
          const term = terms.find(word => lower.startsWith(word, offset));
          if (!term) { offset++; continue; }
          const mark = document.createElement('mark');
          mark.textContent = post.snippet.slice(offset, offset + term.length);
          snippet.append(post.snippet.slice(start, offset), mark);
          offset += term.length;
          start = offset;
        }
        snippet.append(post.snippet.slice(start));
        link.append(snippet);
      }
      fragment.append(link);
    });
    container.replaceChildren(fragment);
    const previous = focused && [...container.children].find(link => link.href === focused);
    if (previous) previous.focus();
    else container.scrollTop = 0;
  }
  function bindSearch(closeMenu) {
    const dialog = document.querySelector('#search-dialog');
    const input = dialog.querySelector('#search-input');
    const results = dialog.querySelector('#search-results');
    const hint = dialog.querySelector('.search-hint');
    const { siteRoot, searchIndex } = document.documentElement.dataset;
    const base = new URL(siteRoot, location.origin);
    const bodyURL = new URL('search-body.json', new URL(searchIndex, base));
    let records, bodies, trigger, timer;
    let loading = false, searching = false, failed = false;
    const fallback = [...document.querySelectorAll('.article-row')].map(row => ({
      title: row.querySelector('h3').textContent,
      path: row.querySelector('a').href,
      date: row.querySelector('time').dateTime,
      aliases: [row.dataset.search]
    }));

    async function fetchJSON(url) {
      const response = await fetch(url, { signal: AbortSignal.timeout?.(10000) });
      if (!response.ok) throw Error('Search index unavailable');
      return response.json();
    }

    function render() {
      const terms = [...new Set(input.value.toLowerCase().trim().split(/\s+/).filter(Boolean))];
      const matches = [];
      for (const post of records || fallback) {
        const title = post.title.toLowerCase();
        const meta = [...(post.aliases || []), ...(post.tags || []), ...(post.categories || [])].join(' ').toLowerCase();
        const entry = terms.length && bodies ? bodies.get(post.path) : null;
        const lower = entry?.lower || '';
        let score = 0, hit = -1;
        for (const term of terms) {
          if (title.includes(term)) score += 4;
          else if (meta.includes(term)) score += 2;
          else if (lower.includes(term)) {
            if (hit < 0) hit = lower.indexOf(term);
          } else { score = -1; break; }
        }
        if (score < 0) continue;
        const start = Math.max(0, hit - 24);
        const snippet = hit < 0 ? '' : (start ? '…' : '') + entry.text.slice(start, hit + 64) + (entry.text.length > hit + 64 ? '…' : '');
        matches.push({ ...post, score, snippet });
      }
      matches.sort((a, b) => b.score - a.score);
      renderResults(results, matches, base, terms);
      const count = matches.length + ' 篇文章';
      if (loading) hint.textContent = '正在加载文章索引…';
      else if (!records) hint.textContent = fallback.length ? '索引暂不可用，仅搜索首页文章。' : '索引暂不可用，可浏览归档或重新打开搜索。';
      else if (terms.length && failed) hint.textContent = count + ' · 正文暂不可用，仅搜索标题和分类标签。重新打开可重试。';
      else if (terms.length && !bodies) hint.textContent = count + ' · 正在检索正文…';
      else if (!matches.length) hint.textContent = '没有找到相关文章，试试更短的关键词。';
      else hint.textContent = count + ' · 标题、标签、分类与正文 · 空格组合搜索';
    }

    async function loadBodies() {
      if (!records || bodies || searching || failed || !dialog.open || !input.value.trim()) return;
      searching = true;
      try {
        const data = await fetchJSON(bodyURL);
        if (!records.every(post => typeof data[post.path] === 'string')) throw Error('Incomplete index');
        bodies = new Map(records.map(({ path }) => [path, { text: data[path], lower: data[path].toLowerCase() }]));
      } catch { failed = true; }
      finally { searching = false; render(); }
    }

    async function openSearch() {
      if (document.querySelector('dialog[open]')) return;
      trigger = document.activeElement;
      closeMenu();
      dialog.showModal();
      input.focus();
      failed = false;
      if (loading) return;
      if (!records) {
        loading = true;
        render();
        try {
          const { posts } = await fetchJSON(searchIndex);
          records = posts.filter(post => typeof post.title === 'string' && typeof post.path === 'string' &&
            !/^[a-z]+:|^\/|\\/i.test(post.path) && new URL(post.path, base).origin === base.origin);
        } catch { records = null; }
        finally { loading = false; }
      }
      render();
      loadBodies();
    }

    document.querySelector('.search-trigger').addEventListener('click', openSearch);
    dialog.querySelector('#search-close').addEventListener('click', () => dialog.close());
    input.addEventListener('input', () => {
      render();
      clearTimeout(timer);
      timer = setTimeout(loadBodies, 160);
    });
    input.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        results.querySelector('a')?.focus();
      }
      if (event.key === 'Enter' && input.value.trim()) results.querySelector('a')?.click();
    });
    results.addEventListener('keydown', event => {
      const link = event.target.closest('a');
      if (!link || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'ArrowUp') (link.previousElementSibling || input).focus();
      else link.nextElementSibling?.focus();
    });
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { clearTimeout(timer); trigger?.focus({preventScroll:true}); });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        closeMenu();
        if (dialog.open) { event.preventDefault(); dialog.close(); }
      }
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey &&
          !['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName) && !event.target.isContentEditable) {
        event.preventDefault();
        openSearch();
      }
    });
  }
  window.LinsistSearch = Object.freeze({ bindSearch });

  function bindViewer() {
    const dialog = document.getElementById('screen-dialog');
    if (!dialog || typeof dialog.showModal !== 'function') return;
    const image = document.getElementById('screen-dialog-image');
    const title = document.getElementById('screen-dialog-title');
    const body = dialog.querySelector('.screen-dialog-body');
    const sizeButton = document.getElementById('screen-size');
    const original = document.getElementById('screen-original');
    const hint = dialog.querySelector('.screen-dialog-hint');
    let trigger;
    document.querySelectorAll('a.screen-link').forEach(link => link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      trigger = link;
      const source = link.querySelector('img');
      image.src = link.href;
      image.alt = source.alt;
      original.href = link.href;
      title.textContent = link.dataset.screenLabel;
      dialog.classList.toggle('is-phone', Number(source.getAttribute('width')) < Number(source.getAttribute('height')));
      dialog.classList.remove('is-zoomed');
      sizeButton.setAttribute('aria-pressed', 'false');
      sizeButton.textContent = '放大阅读';
      hint.textContent = '按 Esc 关闭 · 点击图片外侧返回';
      dialog.showModal();
      dialog.scrollTop = 0;
      body.scrollTo(0, 0);
      document.body.classList.add('screen-open');
      document.getElementById('screen-close').focus();
    }));
    document.getElementById('screen-close').addEventListener('click', () => dialog.close());
    sizeButton.addEventListener('click', () => {
      const zoomed = dialog.classList.toggle('is-zoomed');
      sizeButton.setAttribute('aria-pressed', String(zoomed));
      sizeButton.textContent = zoomed ? '适应屏幕' : '放大阅读';
      hint.textContent = zoomed ? '滚动阅读完整图片 · Esc 返回' : '按 Esc 关闭 · 点击图片外侧返回';
      body.scrollTo(0, 0);
    });
    dialog.addEventListener('click', event => {
      if (event.target === dialog || event.target === body) dialog.close();
    });
    dialog.addEventListener('close', () => {
      document.body.classList.remove('screen-open');
      trigger?.focus({ preventScroll: true });
    });
  }
  window.LinsistImages = Object.freeze({ bindViewer });

  const dialogs = [...document.querySelectorAll('#search-dialog, #screen-dialog, #reading-panel')];
  const update = () => document.documentElement.classList.toggle('overlay-open', dialogs.some(dialog => dialog.open));
  dialogs.forEach(dialog => new MutationObserver(update).observe(dialog, { attributes: true, attributeFilter: ['open'] }));
  const viewport = window.visualViewport;
  if (viewport) {
    const fitViewport = () => {
      dialogs.forEach(dialog => {
        dialog.style.setProperty('--overlay-height', `${viewport.height}px`);
        dialog.style.setProperty('--overlay-top', `${viewport.offsetTop}px`);
      });
    };
    viewport.addEventListener('resize', fitViewport);
    viewport.addEventListener('scroll', fitViewport);
    fitViewport();
  }
})();
