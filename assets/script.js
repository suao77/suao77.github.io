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
      var show = function () {
        if (!window.SiteAdmin) return;
        if (window.SiteAdmin.isActive()) {
          try { window.SiteUI.toast('已经是管理员登录状态'); } catch (e) {}
        } else {
          window.SiteAdmin.showLogin();
        }
      };
      if (window.SiteAdmin) show();
      else loadAdmin(show);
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

  /* lazy-load admin scripts only when an admin session exists or the hidden entry is used */
  var adminScriptPromise = null;
  function hasAdminToken() {
    try {
      return !!(sessionStorage.getItem('suao77-admin-token') || localStorage.getItem('suao77-admin-token-remember'));
    } catch (e) { return false; }
  }
  function loadAdmin(callback) {
    if (window.SiteAdmin) { if (callback) callback(); return; }
    if (!adminScriptPromise) {
      adminScriptPromise = new Promise(function (resolve) {
        var s1 = document.createElement('script');
        s1.src = 'assets/admin-config.js';
        s1.onload = function () {
          var s2 = document.createElement('script');
          s2.src = 'assets/admin.js?v=20';
          s2.onload = function () { resolve(); };
          s2.onerror = function () { resolve(); };
          document.body.appendChild(s2);
        };
        s1.onerror = function () { resolve(); };
        document.body.appendChild(s1);
      });
    }
    adminScriptPromise.then(function () { if (callback) callback(); });
  }
  window.SiteAdminLoader = loadAdmin;
  if (hasAdminToken() && ['home', 'notes', 'note', 'resources', 'about'].indexOf(page) >= 0) loadAdmin();

  /* service worker: fresh HTML/data now, self-updating clients */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(function (reg) {
        try { reg.update(); } catch (e) {}
      }).catch(function () {});
    });
    var swReloaded = false;
    try { swReloaded = sessionStorage.getItem('suao77-sw-reloaded') === '1'; } catch (e) {}
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (swReloaded) return;
      try { sessionStorage.setItem('suao77-sw-reloaded', '1'); } catch (e) {}
      window.location.reload();
    });
  }

  /* mobile back/bfcache restore: clear leftover focus/active state */
  window.addEventListener('pageshow', function () {
    try {
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    } catch (e) {}
  });
})();
