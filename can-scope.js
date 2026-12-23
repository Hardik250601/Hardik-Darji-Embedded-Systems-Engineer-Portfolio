// can-scope.js - encodes text as a real CAN 2.0B extended data frame and draws
// CAN_H / CAN_L on a canvas. Also drives the hero board animation.
(function () {
  'use strict';

  const DEMO_ID = 0x18FF0080; // priority 6, PGN 65280 (Proprietary B), source address 0x80
  const BITRATE = 250000;     // J1939 default

  const toBits = (value, count) => Array.from({ length: count }, (_, i) => (value >>> (count - 1 - i)) & 1);

  function crc15(bits) {
    let crc = 0;
    for (const bit of bits) {
      const invert = bit ^ ((crc >> 14) & 1);
      crc = (crc << 1) & 0x7FFF;
      if (invert) crc ^= 0x4599;
    }
    return crc;
  }

  // Returns every bit on the wire, each tagged with its field and whether it is a stuff bit.
  function encode(id, bytes) {
    const fields = [
      ['SOF', [0]],
      ['Identifier', [...toBits(id >>> 18, 11), 1, 1, ...toBits(id & 0x3FFFF, 18), 0]],
      ['Control', [0, 0, ...toBits(bytes.length, 4)]],
      ...bytes.map((byte, i) => [`D${i}`, toBits(byte, 8)]),
    ];
    const crc = crc15(fields.flatMap(([, bits]) => bits));
    fields.push(['CRC', toBits(crc, 15)]);

    const wire = [];
    let last = -1, run = 0;
    for (const [field, bits] of fields) {
      for (const bit of bits) {
        wire.push({ bit, field, stuff: false });
        run = bit === last ? run + 1 : 1;
        last = bit;
        if (run === 5) { // five equal bits: transmit one opposite bit
          last = 1 - bit; run = 1;
          wire.push({ bit: last, field, stuff: true });
        }
      }
    }
    // CRC delimiter, acknowledged slot, ACK delimiter, end of frame. Never stuffed.
    [1, 0, 1].forEach(bit => wire.push({ bit, field: 'ACK', stuff: false }));
    for (let i = 0; i < 7; i++) wire.push({ bit: 1, field: 'EOF', stuff: false });
    return { wire, crc };
  }

  // J1939 pads unused data bytes with 0xFF.
  function textToBytes(text) {
    const bytes = Array.from(text).filter(c => c >= ' ' && c <= '~').slice(0, 8).map(c => c.charCodeAt(0));
    while (bytes.length < 8) bytes.push(0xFF);
    return bytes;
  }

  window.canFrame = { crc15, encode, textToBytes, toBits };

  const hex = (value, width) => value.toString(16).toUpperCase().padStart(width, '0');

  function initScope() {
    const hero = document.getElementById('home');
    const canvas = document.getElementById('can-canvas');
    const screen = document.getElementById('can-screen');
    const form = document.getElementById('can-form');
    if (!hero || !canvas || !screen || !form) return;
    const input = document.getElementById('can-text');
    const pauseBtn = document.getElementById('can-pause');
    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const ctx = canvas.getContext ? canvas.getContext('2d') : null;

    const SWEEP_MS = 2600, REST_MS = 5400, IDLE_BITS = 7, H = 220;
    let frame, bytes, startedAt = 0, raf = 0, timer = 0, paused = false, visible = true, width = 0, colors = {};

    function load() {
      bytes = textToBytes(input.value);
      frame = encode(DEMO_ID, bytes);
      const set = (id, text) => { document.getElementById(id).textContent = text; };
      const stuffed = frame.wire.filter(b => b.stuff).length;
      set('can-id', hex(DEMO_ID, 8));
      set('can-data', bytes.map(b => hex(b, 2)).join(' '));
      set('can-crc', hex(frame.crc, 4));
      set('can-bits', `${frame.wire.length} (${stuffed} stuffed)`);
      set('can-time', `${Math.round(frame.wire.length / BITRATE * 1e6)} µs`);
      size();
    }

    function size() {
      const css = getComputedStyle(document.documentElement);
      ['scope-h', 'scope-l', 'scope-grid', 'scope-text', 'scope-dim'].forEach(k => { colors[k] = css.getPropertyValue(`--${k}`).trim(); });
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      // Keep a bit at least 6px wide; narrow screens scroll the trace instead.
      width = Math.max(screen.clientWidth, (frame.wire.length + IDLE_BITS * 2) * 6);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${H}px`;
      canvas.width = width * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function draw(progress) {
      if (!ctx) return;
      const bits = frame.wire, step = width / (bits.length + IDLE_BITS * 2);
      const mid = 124, swing = 46, limit = progress * width;
      ctx.clearRect(0, 0, width, H);
      ctx.lineWidth = 1; ctx.strokeStyle = colors['scope-grid'];
      ctx.beginPath();
      for (let x = 0.5; x < width; x += step * 10) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      [mid - swing, mid, mid + swing].forEach(y => { ctx.moveTo(0, y + 0.5); ctx.lineTo(width, y + 0.5); });
      ctx.stroke();

      // Field names, with the character each data byte carries.
      ctx.textAlign = 'center';
      let i = 0;
      while (i < bits.length) {
        let j = i;
        while (j < bits.length && bits[j].field === bits[i].field) j++;
        const x0 = (IDLE_BITS + i) * step, x1 = (IDLE_BITS + j) * step;
        if (x0 < limit) {
          const name = bits[i].field, isData = /^D\d$/.test(name);
          ctx.strokeStyle = colors['scope-dim'];
          ctx.beginPath(); ctx.moveTo(x0 + 1.5, 44); ctx.lineTo(x0 + 1.5, 38); ctx.lineTo(x1 - 1.5, 38); ctx.lineTo(x1 - 1.5, 44); ctx.stroke();
          ctx.fillStyle = isData ? colors['scope-text'] : colors['scope-dim'];
          ctx.font = isData ? '700 18px "JetBrains Mono", monospace' : '500 12px "JetBrains Mono", monospace';
          const byte = isData ? bytes[+name[1]] : 0;
          const label = isData ? (byte === 0xFF ? 'FF' : byte === 0x20 ? '␣' : String.fromCharCode(byte)) : name;
          if (ctx.measureText(label).width < x1 - x0 + 4) ctx.fillText(label, (x0 + x1) / 2, 28);
        }
        i = j;
      }

      // Dominant (0) drives H up and L down; recessive (1) lets both rest at 2.5 V.
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, limit, H); ctx.clip();
      const level = n => (n >= 0 && n < bits.length && bits[n].bit === 0 ? 1 : 0);
      for (const [color, sign] of [[colors['scope-h'], -1], [colors['scope-l'], 1]]) {
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(0, mid + sign * 3);
        for (let n = -IDLE_BITS; n < bits.length + IDLE_BITS; n++) {
          const y = mid + sign * (3 + level(n) * swing), x = (n + IDLE_BITS) * step;
          ctx.lineTo(x + step * 0.12, y); ctx.lineTo(x + step, y);
        }
        ctx.stroke();
      }
      ctx.restore();

      ctx.textAlign = 'left'; ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillStyle = colors['scope-h']; ctx.fillText('CAN_H', 0, mid - 12);
      ctx.fillStyle = colors['scope-l']; ctx.fillText('CAN_L', 0, mid + 22);
      if (progress < 1) { ctx.fillStyle = colors['scope-text']; ctx.fillRect(limit - 1, 0, 2, H); }
    }

    function stop() {
      cancelAnimationFrame(raf); clearTimeout(timer);
      hero.dataset.bus = 'idle';
      draw(1);
    }

    function tick(now) {
      const progress = Math.min(1, (now - startedAt) / SWEEP_MS);
      draw(progress);
      if (screen.scrollWidth > screen.clientWidth) screen.scrollLeft = progress * width - screen.clientWidth * 0.8;
      if (progress < 1) { raf = requestAnimationFrame(tick); return; }
      hero.dataset.bus = 'rx'; // the frame arrived: the roller moves
      timer = setTimeout(() => { hero.dataset.bus = 'idle'; if (!paused && visible) send(); }, REST_MS);
    }

    function send() {
      cancelAnimationFrame(raf); clearTimeout(timer);
      load();
      if (reduceQuery.matches || !ctx) { draw(1); return; }
      hero.dataset.bus = 'tx';
      startedAt = performance.now();
      raf = requestAnimationFrame(tick);
    }

    form.addEventListener('submit', event => { event.preventDefault(); send(); });
    pauseBtn.addEventListener('click', () => {
      paused = !paused;
      pauseBtn.setAttribute('aria-pressed', String(paused));
      if (paused) stop(); else send();
    });
    pauseBtn.hidden = reduceQuery.matches;

    let lastWidth = window.innerWidth;
    window.addEventListener('resize', () => {
      if (window.innerWidth === lastWidth) return; // mobile URL bar show/hide
      lastWidth = window.innerWidth; size(); draw(1);
    });
    new MutationObserver(() => { size(); draw(1); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting === visible) return;
      visible = entry.isIntersecting;
      if (!visible) stop(); else if (!paused) send();
    }).observe(hero);

    send();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (hero.dataset.bus === 'idle') draw(1); });
  }

  // ---------- Skills pinout ----------
  function initPinout() {
    const root = document.querySelector('.pinout');
    if (!root) return;
    const buttons = Array.from(root.querySelectorAll('button[data-group]'));
    const select = name => {
      buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.group === name)));
      root.querySelectorAll('li[data-group], .group').forEach(el => el.classList.toggle('is-live', el.dataset.group === name));
    };
    buttons.forEach(b => b.addEventListener('click', () => select(b.dataset.group)));
    select('buses');
  }

  // ---------- Data path: runs a few times when it scrolls into view ----------
  function initDatapath() {
    const path = document.querySelector('.datapath');
    if (!path) return;
    const io = new IntersectionObserver(entries => entries.forEach(e => {
      if (e.isIntersecting) { path.classList.add('is-running'); io.disconnect(); }
    }), { threshold: 0.5 });
    io.observe(path);
  }

  document.addEventListener('DOMContentLoaded', () => { initScope(); initPinout(); initDatapath(); });
})();
