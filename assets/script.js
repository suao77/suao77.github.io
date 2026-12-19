/* shared site interactions */
(function () {
  'use strict';
  var root = document.documentElement;
  root.classList.add('js');

  /* theme: follow the system color scheme (no manual toggle) */
  var lightMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  function applyTheme(theme) {
    theme = theme === 'light' ? 'light' : 'dark';
    root.dataset.theme = theme;
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) {
      m.setAttribute('content', theme === 'light' ? '#f5f2eb' : '#090b11');
    });
  }
  function applySystemTheme() {
    applyTheme(lightMedia && lightMedia.matches ? 'light' : 'dark');
  }
  applySystemTheme();
  if (lightMedia) {
    if (lightMedia.addEventListener) lightMedia.addEventListener('change', applySystemTheme);
    else if (lightMedia.addListener) lightMedia.addListener(applySystemTheme);
  }

  /* active navigation */
  var page = document.body.dataset.page;
  if (page) {
    document.querySelectorAll('.site-nav a, .mobile-dock a').forEach(function (a) {
      if (a.dataset.page === page) {
        a.classList.add('active');
        a.setAttribute('aria-current', 'page');
      }
    });
  }

  /* reveal on scroll */
  var revealEls = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));
  if (revealEls.length) {
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in');
            io.unobserve(entry.target);
          }
        });
      }, { threshold: 0.1, rootMargin: '0px 0px -7% 0px' });
      revealEls.forEach(function (el) { io.observe(el); });
    } else {
      revealEls.forEach(function (el) { el.classList.add('is-in'); });
    }
  }

  /* hidden admin entry: double-click / double-tap the home avatar */
  var avatarEl = document.querySelector('.avatar-shell .avatar');
  if (avatarEl) {
    var openAdmin = function () {
      if (window.SiteAdmin) {
        if (window.SiteAdmin.isActive()) {
          try { window.SiteUI.toast('已经是管理员登录状态'); } catch (e) {}
        } else {
          window.SiteAdmin.showLogin();
        }
      }
    };
    avatarEl.addEventListener('dblclick', function (e) {
      e.preventDefault();
      openAdmin();
    });
    var lastTap = 0;
    avatarEl.addEventListener('touchend', function () {
      var now = Date.now();
      if (now - lastTap < 350) openAdmin();
      lastTap = now;
    }, { passive: true });
  }

  /* cursor spotlight on portal cards */
  document.querySelectorAll('.portal-card').forEach(function (card) {
    card.addEventListener('pointermove', function (ev) {
      var r = card.getBoundingClientRect();
      card.style.setProperty('--mx', ((ev.clientX - r.left) / r.width * 100).toFixed(1) + '%');
      card.style.setProperty('--my', ((ev.clientY - r.top) / r.height * 100).toFixed(1) + '%');
    });
  });

  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  /* shared UI helpers */
  var UI = {
    escapeHtml: function (s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
      });
    },
    formatSize: function (bytes) {
      if (!Number.isFinite(bytes)) return '—';
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
      if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
      return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
    },
    formatDate: function (iso) {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      var p = function (n) { return String(n).padStart(2, '0'); };
      return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate());
    },
    toast: function (msg, ms) {
      var wrap = document.querySelector('.toast-wrap');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.className = 'toast-wrap';
        wrap.setAttribute('aria-live', 'polite');
        document.body.appendChild(wrap);
      }
      var el = document.createElement('div');
      el.className = 'toast';
      el.textContent = msg;
      wrap.appendChild(el);
      setTimeout(function () {
        el.classList.add('leaving');
        setTimeout(function () { el.remove(); }, 330);
      }, ms || 2600);
    }
  };
  window.SiteUI = UI;

  /* service worker: precache pages/assets so navigation is instant on slow networks */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(function (reg) {
        function prefetch(sw) {
          if (sw) {
            try { sw.postMessage({ type: 'prefetch' }); } catch (e) {}
          }
        }
        if (reg.active) prefetch(reg.active);
        navigator.serviceWorker.ready.then(function (r) { prefetch(r.active); });
        reg.addEventListener('updatefound', function () {
          var nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', function () {
            if (nw.state === 'activated') prefetch(nw);
          });
        });
      }).catch(function () {});
    });
  }

  /* instant cross-page navigation (Chromium): prerender the main counterpart, prefetch other main pages */
  try {
    var rules = { prerender: [], prefetch: [] };
    if (page === 'home') rules.prerender.push({ urls: ['notes.html'], eagerness: 'immediate' });
    else if (page === 'notes') rules.prerender.push({ urls: ['index.html'], eagerness: 'immediate' });
    rules.prefetch.push({
      urls: ['index.html', 'notes.html', 'resources.html', 'about.html', 'games.html'],
      eagerness: 'immediate'
    });
    var sr = document.createElement('script');
    sr.type = 'speculationrules';
    sr.textContent = JSON.stringify(rules);
    document.head.appendChild(sr);
  } catch (e) {}
})();
