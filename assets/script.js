/* shared site interactions */
(function () {
  'use strict';
  var root = document.documentElement;
  root.classList.add('js');

  /* theme */
  function applyTheme(theme, persist) {
    theme = theme === 'light' ? 'light' : 'dark';
    root.dataset.theme = theme;
    if (persist) {
      try { localStorage.setItem('suao77-theme', theme); } catch (e) {}
    }
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) {
      m.setAttribute('content', theme === 'light' ? '#f5f2eb' : '#090b11');
    });
    document.querySelectorAll('.theme-toggle').forEach(function (b) {
      b.setAttribute('aria-label', theme === 'light' ? '切换到深色主题' : '切换到浅色主题');
      b.setAttribute('title', theme === 'light' ? '切换到深色主题' : '切换到浅色主题');
    });
  }
  applyTheme(root.dataset.theme === 'light' ? 'light' : 'dark', false);
  document.querySelectorAll('.theme-toggle').forEach(function (btn) {
    btn.addEventListener('click', function () {
      applyTheme(root.dataset.theme === 'light' ? 'dark' : 'light', true);
    });
  });

  /* header: hidden by default on desktop, revealed when the pointer moves to the top */
  var header = document.getElementById('siteHeader');
  function updateHeaderShadow() {
    if (header) header.classList.toggle('scrolled', window.scrollY > 8);
  }
  if (header) {
    updateHeaderShadow();
    window.addEventListener('scroll', updateHeaderShadow, { passive: true });
    var canHover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (canHover) {
      header.classList.add('header-hidden');
      var headerHideTimer = null;
      var revealHeader = function () {
        clearTimeout(headerHideTimer);
        header.classList.remove('header-hidden');
      };
      var scheduleHeaderHide = function (delay) {
        clearTimeout(headerHideTimer);
        headerHideTimer = setTimeout(function () { header.classList.add('header-hidden'); }, delay);
      };
      document.addEventListener('mousemove', function (ev) {
        var zone = (header.offsetHeight || 74) + 12;
        if (ev.clientY <= zone) {
          revealHeader();
        } else if (!header.classList.contains('header-hidden')) {
          scheduleHeaderHide(220);
        }
      }, { passive: true });
      header.addEventListener('mouseenter', revealHeader);
      header.addEventListener('mouseleave', function () { scheduleHeaderHide(220); });
      header.addEventListener('focusin', revealHeader);
      header.addEventListener('focusout', function () { scheduleHeaderHide(220); });
    } else {
      header.classList.remove('header-hidden');
    }
  }

  /* back buttons: use history when coming from the same site, else fall back to href */
  document.querySelectorAll('[data-back]').forEach(function (el) {
    el.addEventListener('click', function (ev) {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
      var sameSite = false;
      try { sameSite = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch (e) {}
      if (sameSite && window.history.length > 1) {
        ev.preventDefault();
        window.history.back();
      }
    });
  });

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
})();
