/* LumReels scene runtime — dimuat di setiap adegan via <script src="./lib/runtime/scene.js"></script>
 *
 * Panggilan:  VideoScene.define({ duration: 8, fps: 30, width: 1080, height: 1920, render(t) { ... } })
 *   - render(t) menggambar SELURUH frame pada detik t (deterministik, tidak bergantung frame sebelumnya).
 *   - Dapat dipanggil berulang kali dalam urutan bebas (seek mundur/lompat).
 *
 * Ekspor runtime:
 *   window.__scene = { duration, fps, width, height, seek(t) -> Promise, ready -> Promise }
 *   window.__timelines.main = timeline GSAP (paused) agar HyperFrames dapat melakukan seek ke render.
 */
(function () {
  'use strict';
  var readyResolve;
  var ready = new Promise(function (r) { readyResolve = r; });
  window.__timelines = window.__timelines || {};

  // Jangan gunakan requestAnimationFrame (dilarang oleh HyperFrames karena mengikuti jam nyata).
  function nextFrame() { return Promise.resolve(); }

  function define(opts) {
    if (!opts || typeof opts.render !== 'function') throw new Error('VideoScene.define memerlukan render(t)');
    var duration = Number(opts.duration) || 8;
    var fps = Number(opts.fps) || 30;
    var width = Number(opts.width) || 1080;
    var height = Number(opts.height) || 1920;
    var root = document.getElementById('root') || document.body.firstElementChild;
    if (root) {
      root.setAttribute('data-composition-id', 'main');
      root.setAttribute('data-start', '0');
      root.setAttribute('data-duration', String(duration));
      root.setAttribute('data-width', String(width));
      root.setAttribute('data-height', String(height));
      root.setAttribute('data-fps', String(fps));
    }
    var last = 0;
    var setupDone = false;
    function draw(t) {
      t = Math.max(0, Math.min(duration, Number(t) || 0));
      last = t;
      if (!setupDone) return;
      opts.render(t);
    }
    // setup berjalan SINKRON di dalam define agar seek pertama memiliki DOM lengkap.
    var setupResult = null;
    try { setupResult = opts.setup ? opts.setup() : null; } catch (e) { console.error('[scene] galat setup', e); }
    if (setupResult && typeof setupResult.then === 'function') {
      setupResult.then(function () { setupDone = true; draw(last); });
    } else {
      setupDone = true;
    }

    // Jembatan HyperFrames: timeline GSAP paused, satu tween proxy memanggil render(t).
    if (window.gsap) {
      var proxy = { t: 0 };
      var tl = window.gsap.timeline({ paused: true });
      tl.to(proxy, { t: duration, duration: duration, ease: 'none', onUpdate: function () { draw(proxy.t); } }, 0);
      window.__timelines.main = tl;
    }

    Promise.all([fontsReady(), setupResult])
      .then(function () { setupDone = true; draw(last); readyResolve(true); })
      .catch(function (e) { console.error('[scene] galat setup', e); readyResolve(false); });
    draw(0);

    window.__scene = {
      duration: duration, fps: fps, width: width, height: height, ready: ready,
      seek: function (t) { draw(t); return nextFrame(); },
      get time() { return last; },
    };
    return window.__scene;
  }

  // ---- utilitas deterministik untuk adegan ----
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function prog(t, start, dur) { return clamp((t - start) / dur, 0, 1); }
  function lerp(a, b, k) { return a + (b - a) * k; }
  var ease = {
    linear: function (k) { return k; },
    outCubic: function (k) { return 1 - Math.pow(1 - k, 3); },
    inCubic: function (k) { return k * k * k; },
    inOutCubic: function (k) { return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; },
    outBack: function (k) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); },
    outExpo: function (k) { return k === 1 ? 1 : 1 - Math.pow(2, -10 * k); },
  };
  function fmtNum(n, sep) {
    sep = sep == null ? '.' : sep;
    var s = String(Math.round(Math.abs(n)));
    var out = s.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
    return (n < 0 ? '-' : '') + out;
  }

  // ---- font ----
  var VI_SAMPLE = 'ẮẰẲẴẶ ẤẦẨẪẬ ĐƯƠ Ữ Ỷ Ệ Ọ đươ ệọ 0123456789';
  /** Tunggu font selesai dimuat. specs: array string CSS font ("800 120px 'Barlow Condensed'"); kosong = semua font
   *  yang dipakai elemen teks di halaman. Gunakan SEBELUM menggambar teks ke canvas/WebGL. */
  function fontsReady(specs) {
    if (!document.fonts) return Promise.resolve();
    if (!specs) {
      var seen = {};
      specs = [];
      textElements().forEach(function (el) {
        var cs = getComputedStyle(el);
        var k = cs.fontStyle + ' ' + cs.fontWeight + ' 40px ' + cs.fontFamily;
        if (!seen[k]) { seen[k] = 1; specs.push(k); }
      });
    }
    return Promise.all(specs.map(function (s) { return document.fonts.load(s, VI_SAMPLE).catch(function () {}); }))
      .then(function () { return document.fonts.ready; });
  }
  function textElements() {
    var out = [];
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    var n;
    while ((n = walker.nextNode())) {
      if (!n.nodeValue || !n.nodeValue.trim()) continue;
      var el = n.parentElement;
      if (!el || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName)) continue;
      if (out.indexOf(el) < 0) out.push(el);
    }
    return out;
  }
  function firstFamily(ff) { return String(ff).split(',')[0].trim().replace(/^["']|["']$/g, ''); }
  var GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace|emoji|math)$/i;
  /** Laporkan teks yang memakai font sistem / kurang glif. Dipanggil engine setelah seek. */
  function fontReport() {
    var faces = {};
    document.fonts.forEach(function (f) {
      var fam = f.family.replace(/^["']|["']$/g, '');
      (faces[fam] = faces[fam] || []).push({ weight: f.weight, style: f.style });
    });
    var ctx = document.createElement('canvas').getContext('2d');
    var issues = [];
    textElements().forEach(function (el) {
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return;
      var text = Array.prototype.filter.call(el.childNodes, function (c) { return c.nodeType === 3; })
        .map(function (c) { return c.nodeValue; }).join('').replace(/\s+/g, ' ').trim();
      if (!text) return;
      var fam = firstFamily(cs.fontFamily);
      var base = cs.fontStyle + ' ' + cs.fontWeight + ' 100px ';
      // Ukuran font nyata pada bingkai (sisi pendek selalu 1080, termasuk scale transform): < 28px sulit dibaca di ponsel.
      var fs = parseFloat(cs.fontSize) || 0;
      var r = el.getBoundingClientRect();
      var k = el.offsetHeight ? r.height / el.offsetHeight : 1;
      var eff = fs * (k > 0 && isFinite(k) ? k : 1);
      if (eff > 0 && eff < 28 && r.width > 0 && r.bottom > 0 && r.top < (window.innerHeight || 1920)) {
        issues.push({ kind: 'FONT_SMALL', text: text.slice(0, 40), font: fam, weight: cs.fontWeight, why: 'cỡ chữ ~' + Math.round(eff) + 'px < 28px, khó đọc trên điện thoại' });
      }
      if (text.indexOf('₫') >= 0) {
        issues.push({ kind: 'FONT_DONG', text: text.slice(0, 40), font: fam, weight: cs.fontWeight, why: 'ký hiệu "₫" nhiều font vẽ sai/lệch dòng — viết "đ" hoặc "VNĐ"' });
      }
      if (GENERIC.test(fam) || !faces[fam]) {
        issues.push({ kind: 'FONT_OUTSIDE', text: text.slice(0, 40), font: fam, weight: cs.fontWeight });
        return;
      }
      if (!document.fonts.check(base + '"' + fam + '"', text)) {
        issues.push({ kind: 'FONT_FALLBACK', text: text.slice(0, 40), font: fam, weight: cs.fontWeight, why: 'chưa tải/không có glyph' });
        return;
      }
      // Deteksi glif hilang: ukur 2 kali dengan 2 fallback berbeda; jika lengkap lebarnya sama.
      ctx.font = base + '"' + fam + '", monospace'; var a = ctx.measureText(text).width;
      ctx.font = base + '"' + fam + '", serif'; var b = ctx.measureText(text).width;
      if (Math.abs(a - b) > 0.5) {
        var bad = Array.from(new Set(Array.from(text))).filter(function (ch) {
          ctx.font = base + '"' + fam + '", monospace'; var x = ctx.measureText(ch).width;
          ctx.font = base + '"' + fam + '", serif'; return Math.abs(x - ctx.measureText(ch).width) > 0.5;
        }).join('');
        issues.push({ kind: 'FONT_FALLBACK', text: text.slice(0, 40), font: fam, weight: cs.fontWeight, why: 'thiếu glyph: ' + bad });
      }
      var w = Number(cs.fontWeight);
      var ok = faces[fam].some(function (f) { return Math.abs(Number(f.weight) - w) <= 100; });
      if (!ok) issues.push({ kind: 'FONT_WEIGHT', text: text.slice(0, 40), font: fam, weight: cs.fontWeight, why: 'không có độ đậm này, trình duyệt tự làm đậm/mảnh giả' });
    });
    return issues;
  }
  window.__fontReport = fontReport;

  window.VideoScene = { define: define, rng: mulberry32, fontsReady: fontsReady, clamp: clamp, prog: prog, lerp: lerp, ease: ease, fmtNum: fmtNum, ready: ready };
})();
