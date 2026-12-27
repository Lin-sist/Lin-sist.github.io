'use strict';
(() => {
  const canvas = document.getElementById('trail-canvas');
  const context = canvas?.getContext('2d');
  if (!context) return; // Server-rendered links remain visible if drawing is unavailable.
  const root = document.documentElement;
  const field = document.querySelector('.trail-field');
  const entries = [...document.querySelectorAll('.trail-entry')];
  const guide = document.querySelector('.trail-guide');
  const mode = document.getElementById('trail-mode');
  const pause = document.getElementById('trail-pause');
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const status = document.getElementById('reading-status');
  const store = {
    get(key) { try { return sessionStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { sessionStorage.setItem(key, value); } catch {} }
  };
  const clamp = n => Math.min(1, Math.max(0, n));

  const mix = (a, b, n) => a + (b - a) * n;
  const noise = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const navigation = performance.getEntriesByType('navigation')[0];
  const restoring = navigation?.type === 'back_forward' || Boolean(location.hash);
  let compact = store.get('lin-trail-view') === 'compact';
  let paused = store.get('lin-trail-paused') === 'true';
  let width = 0;
  let height = 0;
  let fieldTop = 0;
  let fieldHeight = 0;
  let firstY = 268;
  let mobile = false;
  let nodes = [];
  let hovered = null;
  let focused = null;
  let particles = [];
  let stars;
  let frame = 0;
  let lastFrame = -Infinity;
  let clockStart = performance.now();
  let hiddenAt = null;
  let introDone = restoring || preference.matches || compact || paused;
  let time = 0;
  let lastTick = null;
  const pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
  const sparks = [];
  const travel = 96;
  const margin = 112; // Covers lag, eddies and the glyph itself.
  let luminosity;
  let textBoundary;
  const smooth = value => { const n = clamp(value); return n * n * (3 - 2 * n); };
  const activeAnimations = new Set();
  const seen = new WeakSet();
  const rgb = () => root.dataset.theme === 'light' ? { bg: '#f4f3ef', ice: '38,108,139', violet: '107,85,160', rose: '156,68,102', star: '71,91,128' }
    : { bg: '#080f1c', ice: '137,223,255', violet: '206,186,255', rose: '255,210,220', star: '193,215,255' };

  function xAt(y) {
    if (mobile) return width * .105 + 11 * Math.sin((y - firstY) / 190 + .86);
    return width * .5 + Math.min(width * .172, 330) * Math.sin((y - firstY) / 207 + .9);
  }
  function slopeAt(y) {
    return mobile ? 11 / 190 * Math.cos((y - firstY) / 190 + .86)
      : Math.min(width * .172, 330) / 207 * Math.cos((y - firstY) / 207 + .9);
  }
  function makeStars() {
    stars = document.createElement('canvas');
    stars.width = Math.ceil(width) + 48;
    stars.height = Math.ceil(height) + 48;
    const sky = stars.getContext('2d');
    const colors = rgb();
    const night = sky.createRadialGradient(width * .55, height * .35, 0, width * .55, height * .35, Math.max(width, height) * .74);
    night.addColorStop(0, root.dataset.theme === 'light' ? '#e7eef5' : '#12233d');
    night.addColorStop(1, colors.bg);
    sky.fillStyle = night;
    sky.fillRect(0, 0, stars.width, stars.height);
    sparks.length = 0;
    const count = Math.floor(width * height / 920);
    for (let i = 0; i < count; i++) {
      const brightness = noise(i + 7);
      const size = brightness > .975 ? 1.65 : brightness > .75 ? 1 : .6;
      sky.fillStyle = `rgba(${colors.star},${.09 + brightness * brightness * .64})`;
      const x = noise(i + 8000) * stars.width;
      const y = noise(i + 16000) * stars.height;
      if (brightness > .88) sparks.push({ x, y, size, phase: noise(i + 64) * Math.PI * 2 });
      else sky.fillRect(x, y, size, size);
    }
  }
  // Integrate actual page displacement, including keyboard and touch scrolling.
  // A bounded offset decays independently of frame rate after the last input.
  let previousTop = scrollY;
  let impulse = 0;
  let momentum = 0;
  let scrollUntil = 0;
  let lightPosition = .5;
  function updateScroll(dt, moving) {
    const delta = scrollY - previousTop;
    previousTop = scrollY;
    if (!moving || Math.abs(delta) > height || !introDone) {
      impulse = momentum = 0;
      scrollUntil = 0;
      return;
    }
    impulse *= Math.exp(-dt / .135);
    if (delta) {
      if (Math.abs(momentum) < .025 && Math.abs(impulse) < .025) {
        lightPosition = delta > 0 ? .34 : .66;
      }
      impulse = Math.max(-1, Math.min(1, impulse + delta / Math.min(320, height * .38)));
      scrollUntil = performance.now() + 540;
    }
    // Smooth even a single large wheel notch or an abrupt reversal.
    momentum = mix(momentum, impulse, 1 - Math.exp(-dt / .042));

    lightPosition = Math.max(.16, Math.min(.84, lightPosition + momentum * dt * 1.1));
    if (Math.abs(momentum) < .001) momentum = 0;
  }

  // Sample in document space. Each month rekindles the tail, while
  // individual posts form smaller knots of different sizes and brightness.
  function makeProfile() {
    luminosity = new Float32Array(Math.ceil(fieldHeight + Math.abs(firstY - fieldTop) + 2));
    // A signed edge tells the renderer which side contains text. Fade out
    // stray grains in the gutter, including on narrow mobile screens.
    textBoundary = new Float32Array(luminosity.length);
    let monthY = firstY;
    nodes.forEach(({ y, edge, bottom }, i) => {
      if (entries[i].id) monthY = y;
      const next = nodes[i + 1]?.y ?? fieldTop + fieldHeight;
      const radius = 38 + 40 * noise(i + 723);
      const nextMonth = Boolean(entries[i + 1]?.id);
      textBoundary.fill(edge, Math.max(0, Math.round(y - firstY - 18)), Math.ceil(bottom - firstY + 8));
      for (let k = Math.round(y - firstY); k < Math.round(next - firstY); k++) {
        const at = firstY + k;
        const knot = Math.exp(-(((at - y) / radius) ** 2)) +
          Math.exp(-(((next - at) / (38 + 40 * noise(i + 724))) ** 2));
        const month = mix(Math.exp(-(at - monthY) / 255), 1, nextMonth ? smooth(1 - (next - at) / 115) : 0);
        const mist = .5 + .28 * Math.sin(k / 86) + .22 * Math.cos(k / 33);
        luminosity[k] = .22 + .29 * mist + .34 * knot + .38 * month + .72 * Math.exp(-k / 230);
      }
    });
  }

  // A pair of travelling vortices in local coordinates. Different response
  // times keep the loose grains moving through a sudden direction change.
  function advect(p, base, step) {
    if (!step) return;
    if (time - p.seen > .25) {
      p.lag = p.dx = p.dy = p.vx = p.vy = 0;
    }
    p.seen = time;
    const response = 1 - Math.exp(-step / p.response);
    p.lag += (impulse * p.drag - p.lag) * response;
    const u = (p.offset + p.dx) / 25 + .6 * Math.sin(time * .57 + base / 90);
    const v = (base + p.dy + p.lag) / 36 - time * .84;
    const curlX = Math.sin(u) * Math.cos(v) + .48 * Math.sin(v * 1.7 + time);
    const curlY = -Math.cos(u) * Math.sin(v);
    const force = p.strength * (1 + .85 * Math.abs(p.lag) / p.drag);
    p.vx += (force * curlX - p.dx * 1.6 - p.vx) * response;
    p.vy += (force * curlY - p.dy * 1.3 - p.vy) * response;
    p.dx = Math.max(-32, Math.min(32, p.dx + p.vx * step));
    p.dy = Math.max(-28, Math.min(28, p.dy + p.vy * step));
  }

  function drawSky(colors) {
    // Overscan lets the distant stars drift without exposing a canvas edge.
    const far = time * 2 * Math.PI / 140;
    const near = time * 2 * Math.PI / 90;
    context.drawImage(stars, -24 + Math.sin(far) * 16 + pointer.x * 2, -24 + Math.cos(far) * 9 + pointer.y * 2 - momentum * 3);
    context.fillStyle = `rgb(${colors.star})`;
    for (const star of sparks) {
      const x = star.x - 24 + Math.sin(near) * 14 + pointer.x * 6;
      const y = star.y - 24 + Math.cos(near) * 12 + pointer.y * 6 - momentum * 6;
      const pulse = .5 + .5 * Math.sin(time * (.78 + star.phase * .09) + star.phase);
      context.globalAlpha = .15 + .65 * pulse;
      context.fillRect(x, y, star.size, star.size);
      if (star.size > 1 && pulse > .85) {
        context.globalAlpha = (pulse - .85) * 1.5;
        context.fillRect(x - 2, y + .5, 6, .65);
        context.fillRect(x + .5, y - 2, .65, 6);
      }
    }
    context.globalAlpha = 1;
  }
  function makeParticles() {
    particles = [];
    makeProfile();
    // Keep origins sorted for viewport culling, but vary the number of
    // grains at each origin. Dense pockets narrow into wisps as they fade.
    for (let y = firstY - travel; y < fieldTop + fieldHeight - 45; y += 3) {
      const row = Math.round((y - firstY) / 3);
      const light = luminosity[Math.max(0, Math.round(y + travel / 2 - firstY))];
      const count = Math.round((mobile ? .74 : 1) * (3 + 8 * light + noise(row) * 2));
      for (let j = 0; j < count; j++) {
        const seed = row * 41 + j + 4000;
        const kind = noise(seed);
        const layer = kind < .38 ? 0 : kind < .8 ? 1 : 2;
        const side = noise(seed + 200) * 2 - 1;
        const mass = noise(seed + 331);
        particles.push({
          y, layer, offset: side * (6 + 12 * layer), phase: noise(seed + 67000),
          speed: .09 + .04 * layer + noise(seed + 187) * .08,
          response: .035 + .07 * layer + mass * .13,
          drag: 8 + 21 * layer + mass * 18,
          strength: 9 + 12 * layer + mass * 8,
          alpha: .54 + noise(seed + 87000) * .46,
          glyph: ['.', '.', '.', '-', '-', ':', '+'][Math.floor(noise(seed + 70000) * 7)],
          dx: 0, dy: 0, vx: 0, vy: 0, lag: 0, seen: time
        });
      }
    }
  }
  function particleIndex(y) {
    let low = 0, high = particles.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (particles[middle].y < y) low = middle + 1; else high = middle;
    }
    return low;
  }
  function layout() {
    width = document.documentElement.clientWidth;
    height = innerHeight;
    mobile = width <= 700;
    const density = Math.min(devicePixelRatio || 1, 1.75);
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    context.setTransform(density, 0, 0, density, 0, 0);
    firstY = mobile ? Math.max(292, document.querySelector('.trail-heading').getBoundingClientRect().bottom + scrollY + 62) : 268;
    fieldTop = field.getBoundingClientRect().top + scrollY;
    nodes = [];
    if (compact) {
      field.style.removeProperty('height');
    } else {
      const cardWidth = mobile ? Math.max(180, width - 95) : Math.min(350, width * .255);
      root.style.setProperty('--entry-width', `${cardWidth}px`);
      let y = firstY;
      entries.forEach((entry, index) => {
        const x = xAt(y);
        const bodyHeight = entry.offsetHeight;
        let low = x;
        let high = x;
        for (let sample = y; sample <= y + bodyHeight; sample += 8) {
          low = Math.min(low, xAt(sample));
          high = Math.max(high, xAt(sample));
        }
        let side = !mobile && slopeAt(y + bodyHeight / 2) >= 0 ? 'left' : 'right';
        // Keep full text within the viewport at intermediate tablet widths.
        if (!mobile && side === 'left' && x - cardWidth - 24 < 30) side = 'right';
        if (!mobile && side === 'right' && x + cardWidth + 24 > width - 30) side = 'left';
        entry.dataset.side = side;
        // Reserve the whole curve envelope beside a multi-line article, not just
        // the tangent at its date. This matters around the turning points.
        const left = side === 'left' ? low - cardWidth - 24 : high + 24;
        entry.style.top = `${y - fieldTop - 10}px`;
        entry.style.left = `${left}px`;
        const marker = entry.querySelector('.trail-node');
        marker.style.left = `${x - left - 3}px`;
        marker.style.right = 'auto';
        nodes.push({ y, edge: side === 'left' ? -(left + cardWidth) : left, bottom: y - 10 + bodyHeight });
        y += Math.max(mobile ? 235 : 230, entry.offsetHeight + (mobile ? 65 : 60));
      });
      fieldHeight = y - fieldTop - (mobile ? 100 : 80);
      field.style.height = `${fieldHeight}px`;
      makeParticles();
    }
    makeStars();
    draw(performance.now());
  }
  function reveal(entry, delay = 0) {
    if (seen.has(entry)) return;
    seen.add(entry);
    if (preference.matches || paused || compact || restoring || !entry.animate || document.hidden) return;
    const animation = entry.querySelector('.trail-entry-body').animate([
      { opacity: 0, filter: 'blur(3px)', transform: 'translateY(7px)' },
      { opacity: 1, filter: 'blur(0)', transform: 'translateY(0)' }
    ], { duration: 620, delay, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' });
    activeAnimations.add(animation);
    animation.finished.catch(() => {}).finally(() => activeAnimations.delete(animation));
  }

  function draw(now) {
    const colors = rgb();
    const moving = !preference.matches && !paused && !compact;
    const dt = lastTick === null ? 0 : Math.min(.1, (now - lastTick) / 1000);
    lastTick = moving ? now : null;
    if (moving) {
      time += dt;
      pointer.x = mix(pointer.x, pointer.targetX, 1 - Math.exp(-dt * 4));
      pointer.y = mix(pointer.y, pointer.targetY, 1 - Math.exp(-dt * 4));
    }
    updateScroll(dt, moving);
    drawSky(colors);
    if (compact) return;
    const top = scrollY;
    const elapsed = introDone ? 2200 : now - clockStart;
    const litY = nodes[hovered ?? focused]?.y;
    const endY = fieldTop + fieldHeight - 35;
    const fadeLength = Math.min(380, fieldHeight * .25);
    const span = Math.max(320, height - firstY + 80);
    const direction = mobile ? .55 : -.86;
    const flight = smooth((elapsed - 300) / 620);
    const headY = firstY + (1 - flight) * Math.max(80, height * .77 - firstY);
    const headX = xAt(firstY) + direction * (headY - firstY);
    // A travelling bend joins the straight wake to the curve. Both passes
    // share the same wavefront, so the dust replaces the line from head to tail.
    const bend = d => smooth((elapsed - 850 - 720 * d / span) / 340);
    const wakeX = d => mix(headX + direction * d, xAt(firstY + d), bend(d));
    if (!introDone && elapsed < 1950) {
      const length = span * smooth((elapsed - 350) / 600);
      const gradient = context.createLinearGradient(0, headY - top, 0, headY - top + Math.max(1, length));
      gradient.addColorStop(0, `rgba(${colors.ice},.96)`);
      gradient.addColorStop(.46, `rgba(${colors.violet},.62)`);
      gradient.addColorStop(1, `rgba(${colors.rose},0)`);
      context.strokeStyle = gradient;
      context.lineWidth = 1.25;
      context.beginPath();
      for (let d = 0; d <= length; d += 3) {
        const y = headY + d - top;
        if (d === 0 || bend(d) >= 1) context.moveTo(wakeX(d), y);
        else context.lineTo(wakeX(d), y);
      }
      context.stroke();
    }
    const energy = Math.abs(momentum);
    const lightY = top + lightPosition * height;
    const lightLength = 65 + 145 * energy;
    // The moving highlight is made of the grains themselves.
    const start = particleIndex(top - travel - margin);
    const end = particleIndex(top + height + margin);
    const palette = [colors.ice, colors.violet, colors.rose].map(color => `rgb(${color})`);
    context.font = '7px Consolas, monospace';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    // Each character travels a short distance, fading out before recycling.
    // Sorted origins keep work proportional to the viewport even on long archives.
    for (let i = start; i < end; i++) {
      const p = particles[i];
      const age = (p.phase + time * p.speed) % 1;
      const base = p.y + travel * age;
      advect(p, base, moving ? dt : 0);
      const y = base + p.lag + p.dy;
      const d = y - firstY;
      if (d < 0 || y > endY || y < top - 6 || y > top + height + 6) continue;
      const formed = introDone ? 1 : bend(d);
      if (!formed) continue;
      const lit = litY == null ? 0 : smooth(1 - Math.abs(y - litY) / 120);
      const glow = energy * smooth(1 - Math.abs(y - lightY + p.offset * 1.5) / lightLength);
      const pulse = .5 + .5 * Math.sin(base / 54 - time * .94 + .8 * Math.sin(base / 95));
      const light = luminosity[Math.round(d)];
      const spread = 1.35 - .44 * Math.min(1, light) + .25 * pulse + .26 * energy;
      const escape = p.layer === 2 ? Math.sign(p.offset) * age * age * 24 : 0;
      const taper = .38 + .62 * smooth(d / 108);
      const offset = (p.offset * spread + p.dx + escape) * (mobile ? .45 : 1) * taper;
      const x = (formed === 1 ? xAt(y - .18 * p.lag) : wakeX(d)) + offset * formed;
      const edge = textBoundary[Math.round(d)];
      const clearance = edge ? smooth((Math.abs(edge) - x * Math.sign(edge) - 4) / 17) : 1;
      const life = smooth(age * 7) * smooth((1 - age) * 5);
      const fade = smooth((endY - y) / fadeLength);
      const brightness = light * (.75 + .42 * pulse) + .58 * lit + .42 * glow;
      const alpha = clearance * p.alpha * life * formed * fade * brightness * (1 - p.layer * .14);
      if (alpha < .028) continue;
      context.globalAlpha = Math.min(1, alpha);
      context.fillStyle = palette[lit > .65 ? 2 : p.layer];
      context.fillText(p.glyph, x, y - top);
    }
    context.globalAlpha = 1;
    guide.style.left = `${headX}px`;
    guide.style.top = `${headY - top}px`;
    guide.style.visibility = Math.abs(headY - top - height / 2) < height / 2 + 40 ? 'visible' : 'hidden';
    guide.style.opacity = String(smooth(elapsed / 280) * (.92 + .08 * Math.sin(time * 1.8)));
    if (!introDone && elapsed >= 2200) {
      introDone = true;
      root.dataset.trailPhase = 'reading';
    }
  }
  function tick(now) {
    frame = 0;
    if (document.hidden) return;
    // Reconcile before drawing too: emulation/platform changes can update the
    // query before its change event is delivered to an existing document.
    if (pause.disabled !== (preference.matches || compact)) {
      if (preference.matches) settle();
      reflectControls();
    }
    if (preference.matches || paused || compact || scrollY !== previousTop || now < scrollUntil || now - lastFrame >= 32) { draw(now); lastFrame = now; }
    if (!preference.matches && !paused && !compact) frame = requestAnimationFrame(tick);
  }
  function schedule() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
  }
  function settle() {
    introDone = true;
    root.dataset.trailPhase = 'reading';
    activeAnimations.forEach(animation => animation.cancel());
    activeAnimations.clear();
  }
  function reflectControls() {
    mode.setAttribute('aria-pressed', String(compact));
    mode.textContent = compact ? '曲线时间轴' : '紧凑列表';
    pause.setAttribute('aria-pressed', String(paused));
    pause.textContent = paused ? '继续动效' : '暂停动效';
    pause.disabled = preference.matches || compact;
    pause.hidden = compact;
  }

  root.classList.add('trail-ready');
  root.classList.toggle('trail-compact', compact);
  root.dataset.trailPhase = introDone ? 'reading' : 'forming';
  mode.hidden = false;
  entries.forEach((entry, index) => {
    entry.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') { hovered = index; schedule(); }
    });
    entry.addEventListener('pointerleave', () => { hovered = null; schedule(); });
    entry.addEventListener('focusin', () => { focused = index; schedule(); });
    entry.addEventListener('focusout', () => { focused = null; schedule(); });
  });
  pause.hidden = false;
  reflectControls();
  document.querySelector('meta[name="theme-color"]').content = rgb().bg;
  layout();
  const entryState = store.get('lin-trail-entry');
  // Shared document transition delivers its dot to the center before this curve unfolds.
  if (entryState && !introDone) {
    try { if (Date.now() - JSON.parse(entryState).time < 10000) clockStart += 350; } catch {}
  }
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(changes => {
      changes.filter(change => change.isIntersecting).forEach(change => {
        const index = entries.indexOf(change.target);
        const delay = introDone ? 0 : Math.max(0, clockStart + 1490 + Math.min(index, 3) * 80 - performance.now());
        reveal(change.target, delay);
        observer.unobserve(change.target);
      });
    }, { threshold: .08 });
    entries.forEach(entry => observer.observe(entry));
  }
  mode.addEventListener('click', () => {
    const anchor = entries.find(entry => entry.getBoundingClientRect().bottom > 90);
    settle();
    compact = !compact;
    root.classList.toggle('trail-compact', compact);
    store.set('lin-trail-view', compact ? 'compact' : 'curve');
    reflectControls();
    layout();
    if (scrollY > 200) anchor?.scrollIntoView({ block: 'start', behavior: 'instant' });
    status.textContent = compact ? '已切换为紧凑文章列表' : '已切换为曲线时间轴';
    schedule();
  });
  pause.addEventListener('click', () => {
    settle();
    paused = !paused;
    lastTick = null;
    store.set('lin-trail-paused', String(paused));
    reflectControls();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    draw(performance.now());
    schedule();
    status.textContent = paused ? '时间轴动效已暂停' : '时间轴动效已继续';
  });
  document.querySelectorAll('.trail-dates a').forEach(link => link.addEventListener('click', () => {
    settle();
    document.querySelector('.trail-dates').open = false;
    schedule();
  }));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') document.querySelector('.trail-dates').open = false;
  });
  addEventListener('scroll', () => { if (scrollY > 80 && !introDone) settle(); schedule(); }, { passive: true });
  addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || mobile || preference.matches || paused || compact) return;
    pointer.targetX = 2 * event.clientX / width - 1;
    pointer.targetY = 2 * event.clientY / height - 1;
  }, { passive: true });
  root.addEventListener('pointerleave', () => { pointer.targetX = pointer.targetY = 0; });
  let resizing;
  addEventListener('resize', () => {
    clearTimeout(resizing);
    resizing = setTimeout(() => { layout(); schedule(); }, 100);
  });
  // Observe text rather than the positioned field, avoiding resize/layout feedback.
  if ('ResizeObserver' in window) {
    let sizeFrame;
    const observer = new ResizeObserver(() => {
      if (sizeFrame) return;
      sizeFrame = requestAnimationFrame(() => { sizeFrame = 0; layout(); schedule(); });
    });
    entries.forEach(entry => observer.observe(entry.querySelector('.trail-entry-body')));
  }
  document.fonts?.ready.then(() => { layout(); schedule(); });
  new MutationObserver(() => {
    makeStars();
    schedule();
    document.querySelector('meta[name="theme-color"]').content = rgb().bg;
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  preference.addEventListener('change', () => {
    settle();
    lastTick = null;
    reflectControls();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    draw(performance.now());
    schedule();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = performance.now();
      impulse = momentum = 0;
      lastTick = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    } else {
      if (hiddenAt !== null && !introDone) clockStart += performance.now() - hiddenAt;
      hiddenAt = null;
      schedule();
    }
  });
  addEventListener('pagehide', () => { if (frame) cancelAnimationFrame(frame); frame = 0; });
  addEventListener('pageshow', event => { if (event.persisted) { settle(); layout(); } schedule(); });
  schedule();
})();
