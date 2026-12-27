(function () {
  'use strict';
  var root = document.getElementById('aboutContent');
  if (!root) return;
  var tree = document.getElementById('aboutTree');
  var sidebar = document.getElementById('aboutSidebar');
  var toggle = document.getElementById('aboutSidebarToggle');
  var backdrop = null;
  var UI = window.SiteUI || {};
  function esc(s) {
    if (UI.escapeHtml) return UI.escapeHtml(s == null ? '' : s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; });
  }
  function setSidebarOpen(open) {
    if (!sidebar) return;
    if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    sidebar.classList.toggle('open', open);
    if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (backdrop) backdrop.hidden = !open;
    document.body.classList.toggle('sidebar-open', open);
  }
  if (sidebar && toggle) {
    backdrop = document.createElement('div');
    backdrop.className = 'sidebar-backdrop';
    backdrop.hidden = true;
    document.body.appendChild(backdrop);
    toggle.addEventListener('click', function () { setSidebarOpen(!sidebar.classList.contains('open')); });
    backdrop.addEventListener('click', function () { setSidebarOpen(false); });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && sidebar.classList.contains('open')) setSidebarOpen(false);
    });
  }
  fetch('about.md?ts=' + Date.now(), { cache: 'no-store' })
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    })
    .then(function (md) {
      var headings = [];
      if (window.SiteMarkdown) headings = window.SiteMarkdown.mount(root, md) || [];
      else root.textContent = md;
      var hs = (headings || []).filter(function (h) { return h.level >= 1 && h.level <= 4 && h.text; });
      if (!hs.length) {
        /* about.md 没有标题时，用段落生成目录，保证“关于我”页面也有目录可用 */
        hs = [];
        Array.prototype.forEach.call(root.children || [], function (el, i) {
          if (!el || el.tagName !== 'P') return;
          var txt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
          if (!txt) return;
          var id = 'about-p-' + (hs.length + 1);
          el.id = id;
          hs.push({ id: id, text: txt.length > 18 ? txt.slice(0, 18) + '…' : txt, level: 2 });
        });
      }
      if (!hs.length) {
        if (toggle) toggle.hidden = true;
        if (sidebar) sidebar.hidden = true;
        return;
      }
      if (tree) {
        tree.innerHTML = hs.map(function (h) {
          return '<a class="toc-link lv-' + Math.max(1, Math.min(4, h.level)) + '" href="#' + h.id + '" data-target="' + h.id + '">' + (h.html || esc(h.text)) + '</a>';
        }).join('');
        tree.addEventListener('click', function (ev) {
          var a = ev.target.closest ? ev.target.closest('.toc-link') : null;
          if (!a) return;
          ev.preventDefault();
          var target = document.getElementById(a.getAttribute('data-target'));
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          setSidebarOpen(false);
        });
      }
    })
    .catch(function () {
      root.innerHTML = '<p>加载失败</p>';
    });
})();
