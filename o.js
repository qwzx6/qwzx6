/*!
 * OptiWeb v1.0 - Optimizador automático para páginas web
 * Uso: <script src="optiweb.js" defer></script>
 * Opciones (opcional), antes del script:
 *   <script>window.OPTIWEB = { debug: true, prefetch: true };</script>
 */
(function () {
  'use strict';

  const cfg = Object.assign({
    debug: false,          // muestra un reporte en la consola
    lazyMedia: true,       // carga diferida de imágenes, iframes y videos
    prefetch: true,        // precarga páginas al pasar el mouse por un link
    preconnect: true,      // conecta antes a dominios externos
    pauseHidden: true,     // pausa videos/animaciones si la pestaña no se ve
    contentVisibility: true, // salta el render de secciones fuera de pantalla
    passiveEvents: true,   // scroll/touch más fluido
    reduceMotionLowEnd: true // baja animaciones en equipos flojos
  }, window.OPTIWEB || {});

  const stats = { lazyImgs: 0, lazyIframes: 0, lazyVideos: 0, preconnects: 0, prefetched: 0 };
  const log = (...a) => cfg.debug && console.log('%c[OptiWeb]', 'color:#4ade80;font-weight:bold', ...a);

  /* 1. Eventos pasivos: scroll y touch no bloquean el hilo principal */
  if (cfg.passiveEvents) {
    let supportsPassive = false;
    try {
      const o = Object.defineProperty({}, 'passive', { get() { supportsPassive = true; } });
      window.addEventListener('t', null, o);
      window.removeEventListener('t', null, o);
    } catch (e) {}
    if (supportsPassive) {
      const orig = EventTarget.prototype.addEventListener;
      const names = ['touchstart', 'touchmove', 'wheel', 'mousewheel'];
      EventTarget.prototype.addEventListener = function (type, fn, opts) {
        if (names.includes(type)) {
          if (opts === undefined || typeof opts === 'boolean') opts = { capture: !!opts, passive: true };
          else if (typeof opts === 'object' && opts.passive === undefined) opts = Object.assign({}, opts, { passive: true });
        }
        return orig.call(this, type, fn, opts);
      };
    }
  }

  /* 2. Carga diferida de imágenes, iframes y videos */
  function lazyMedia() {
    const imgs = document.querySelectorAll('img:not([loading])');
    imgs.forEach((img, i) => {
      // Las primeras 2 imágenes suelen estar arriba: se cargan normal
      if (i < 2) { img.setAttribute('fetchpriority', 'high'); return; }
      img.setAttribute('loading', 'lazy');
      img.setAttribute('decoding', 'async');
      stats.lazyImgs++;
    });

    document.querySelectorAll('iframe:not([loading])').forEach((f) => {
      f.setAttribute('loading', 'lazy');
      stats.lazyIframes++;
    });

    // Videos: no precargar hasta que se vean
    const videos = document.querySelectorAll('video');
    videos.forEach((v) => {
      if (!v.hasAttribute('preload')) v.setAttribute('preload', 'none');
      stats.lazyVideos++;
    });

    // Soporte para data-src (carga real al entrar en pantalla)
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          const el = e.target;
          if (el.dataset.src) el.src = el.dataset.src;
          if (el.dataset.srcset) el.srcset = el.dataset.srcset;
          io.unobserve(el);
        });
      }, { rootMargin: '300px' });
      document.querySelectorAll('[data-src],[data-srcset]').forEach((el) => io.observe(el));
    }
  }

  /* 3. Preconnect a dominios externos usados en la página */
  function preconnect() {
    const origins = new Set();
    document.querySelectorAll('script[src],link[href],img[src],iframe[src]').forEach((el) => {
      const url = el.src || el.href;
      try {
        const u = new URL(url, location.href);
        if (u.origin !== location.origin && u.protocol.startsWith('http')) origins.add(u.origin);
      } catch (e) {}
    });
    origins.forEach((o) => {
      if (document.querySelector(`link[rel="preconnect"][href="${o}"]`)) return;
      const l = document.createElement('link');
      l.rel = 'preconnect';
      l.href = o;
      l.crossOrigin = '';
      document.head.appendChild(l);
      stats.preconnects++;
    });
  }

  /* 4. Prefetch de links al pasar el mouse / tocar (navegación casi instantánea) */
  function prefetch() {
    const done = new Set();
    const conn = navigator.connection || {};
    if (conn.saveData || /2g/.test(conn.effectiveType || '')) return; // respeta ahorro de datos

    const go = (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      const u = new URL(a.href, location.href);
      if (u.origin !== location.origin || done.has(u.href) || u.href === location.href) return;
      if (a.target === '_blank' || a.hasAttribute('download') || u.hash && u.pathname === location.pathname) return;
      done.add(u.href);
      const l = document.createElement('link');
      l.rel = 'prefetch';
      l.href = u.href;
      document.head.appendChild(l);
      stats.prefetched++;
    };
    let t;
    document.addEventListener('mouseover', (e) => { clearTimeout(t); t = setTimeout(() => go(e), 80); });
    document.addEventListener('touchstart', go, { passive: true });
  }

  /* 5. Content-visibility: el navegador no renderiza lo que está fuera de pantalla */
  function contentVisibility() {
    if (!CSS.supports || !CSS.supports('content-visibility', 'auto')) return;
    const style = document.createElement('style');
    style.textContent =
      'section:not(:first-of-type),footer,[data-opt-defer]{content-visibility:auto;contain-intrinsic-size:auto 600px}';
    document.head.appendChild(style);
  }

  /* 6. Pausar videos y animaciones cuando la pestaña no está visible */
  function pauseHidden() {
    const paused = new Set();
    const style = document.createElement('style');
    style.textContent = '.optiweb-paused *{animation-play-state:paused!important}';
    document.head.appendChild(style);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        document.documentElement.classList.add('optiweb-paused');
        document.querySelectorAll('video').forEach((v) => {
          if (!v.paused) { v.pause(); paused.add(v); }
        });
      } else {
        document.documentElement.classList.remove('optiweb-paused');
        paused.forEach((v) => v.play().catch(() => {}));
        paused.clear();
      }
    });
  }

  /* 7. Equipos flojos: menos animaciones y efectos pesados */
  function lowEnd() {
    const weak = (navigator.hardwareConcurrency || 4) <= 2 || (navigator.deviceMemory || 4) <= 2;
    if (!weak) return;
    const style = document.createElement('style');
    style.textContent =
      '*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important;' +
      'backdrop-filter:none!important;scroll-behavior:auto!important}';
    document.head.appendChild(style);
    stats.lowEndMode = true;
  }

  /* Utilidades públicas: throttle y debounce para tu propio código */
  window.OptiWeb = {
    throttle(fn, ms = 100) {
      let last = 0;
      return function (...a) { const n = Date.now(); if (n - last >= ms) { last = n; fn.apply(this, a); } };
    },
    debounce(fn, ms = 200) {
      let t;
      return function (...a) { clearTimeout(t); t = setTimeout(() => fn.apply(this, a), ms); };
    },
    stats
  };

  function init() {
    if (cfg.lazyMedia) lazyMedia();
    if (cfg.preconnect) preconnect();
    if (cfg.prefetch) prefetch();
    if (cfg.contentVisibility) contentVisibility();
    if (cfg.pauseHidden) pauseHidden();
    if (cfg.reduceMotionLowEnd) lowEnd();

    window.addEventListener('load', () => {
      const nav = performance.getEntriesByType('navigation')[0];
      if (nav) stats.loadMs = Math.round(nav.loadEventEnd);
      log('Optimizaciones aplicadas:', stats);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
