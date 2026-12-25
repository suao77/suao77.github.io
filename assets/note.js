(function () {
  'use strict';
  var data = window.SITE_NOTES;
  var contentEl = document.getElementById('noteContent');
  var titleEl = document.getElementById('noteTitle');
  var metaEl = document.getElementById('noteMeta');
  var tocEl = document.getElementById('noteToc');
  var tocList = document.getElementById('noteTocList');
  var tocToggle = document.getElementById('tocToggle');
  var tocClose = document.getElementById('tocClose');
  var pagerEl = document.getElementById('notePager');
  var layout = document.getElementById('readerLayout');
  var progressEl = document.getElementById('readingProgress');
  var toTop = document.getElementById('toTop');
  if (!data || !contentEl) return;

  var files = data.files || {};
  var UI = window.SiteUI || { escapeHtml: function (s) { return String(s); }, formatDate: function () { return ''; } };
  function esc(s) { return UI.escapeHtml(s == null ? '' : s); }
  var params = new URLSearchParams(location.search);
  var key = params.get('note') || '';
  var f = files[key];
  function isAdmin() { return !!(window.SiteAdmin && window.SiteAdmin.isActive && window.SiteAdmin.isActive()); }

  function showEmpty(title, text) {
    if (titleEl) titleEl.textContent = title;
    if (metaEl) metaEl.innerHTML = '';
    if (tocEl) tocEl.hidden = true;
    if (tocToggle) tocToggle.hidden = true;
    if (layout) layout.classList.add('no-toc');
    if (pagerEl) pagerEl.innerHTML = '';
    contentEl.innerHTML = '<div class="empty-state">' +
      '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-folder-open"></use></svg>' +
      '<strong>' + esc(title) + '</strong>' + (text ? '<p>' + esc(text) + '</p>' : '') +
      '<a class="btn" href="notes.html"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-arrow-left"></use></svg>返回笔记</a>' +
    '</div>';
  }

  function whenAdminReady(fn) {
    var token = false;
    try {
      token = !!(sessionStorage.getItem('suao77-admin-token') || localStorage.getItem('suao77-admin-token-remember'));
    } catch (e) {}
    if (!token || window.SiteAdmin || !window.SiteAdminLoader) { fn(); return; }
    window.SiteAdminLoader(function () { fn(); });
  }
  whenAdminReady(function () {
  if (!f) {
    showEmpty('没有找到这篇笔记', '');
    document.title = '未找到笔记 · suao77';
    return;
  }
  if (f.private && !isAdmin()) {
    showEmpty('私密笔记', '这篇笔记仅管理员登录后可见。');
    document.title = '私密笔记 · suao77';
    return;
  }

  var title = f.title || f.name || key;
  document.title = title + ' · 笔记 · suao77';
  if (titleEl) titleEl.textContent = title;

  var dir = f.dir || '';
  var back = document.getElementById('readerBack');
  if (back) {
    back.href = 'notes.html' + (dir ? '#/' + dir.split('/').filter(Boolean).map(encodeURIComponent).join('/') : '');
  }
  if (metaEl) {
    var readMin = Math.max(1, Math.round((f.words || 0) / 300));
    metaEl.innerHTML =
      '<span><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-folder"></use></svg>' + esc(dir || (data.rootName || '笔记')) + '</span>' +
      '<span><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-file"></use></svg>' + (f.words || 0) + ' 字</span>' +
      '<span><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-clock"></use></svg>约 ' + readMin + ' 分钟</span>' +
      '<span title="修改时间"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-clock"></use></svg>' + UI.formatDate(f.modifiedAt) + '</span>';
  }

  var md = String(f.content || '').replace(/\$\$\s*\$\$/g, '');
  var headings = [];
  if (window.SiteMarkdown) headings = window.SiteMarkdown.mount(contentEl, md) || [];
  else contentEl.innerHTML = '<pre>' + esc(md) + '</pre>';

  var hs = (headings || []).filter(function (h) { return h.level >= 1 && h.level <= 4 && h.text; });
  if (!hs.length) {
    if (layout) layout.classList.add('no-toc');
    if (tocEl) tocEl.hidden = true;
    if (tocToggle) tocToggle.hidden = true;
  } else if (tocList) {
    tocList.innerHTML = hs.map(function (h) {
      return '<a class="toc-link lv-' + Math.max(1, Math.min(4, h.level)) + '" href="#' + h.id + '" data-target="' + h.id + '">' + esc(h.text) + '</a>';
    }).join('');
    tocList.addEventListener('click', function (ev) {
      var a = ev.target.closest('.toc-link');
      if (!a) return;
      ev.preventDefault();
      var target = document.getElementById(a.getAttribute('data-target'));
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    if (tocToggle) {
      function setTocOpen(open) {
        if (!tocEl) return;
        tocEl.classList.toggle('open', open);
        tocToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
      tocToggle.addEventListener('click', function () {
        setTocOpen(!tocEl.classList.contains('open'));
      });
      if (tocClose) tocClose.addEventListener('click', function () { setTocOpen(false); });
      document.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape' && tocEl.classList.contains('open')) setTocOpen(false);
      });
    }
  }

  /* prev / next in the same order as the data file */
  var keys = Object.keys(files).filter(function (k) { return isAdmin() || !(files[k] || {}).private; });
  var idx = keys.indexOf(key);
  var prevKey = idx > 0 ? keys[idx - 1] : null;
  var nextKey = idx >= 0 && idx < keys.length - 1 ? keys[idx + 1] : null;
  function pagerLink(k, kind, label) {
    if (!k) return '<span class="pager-link ' + kind + ' is-empty"></span>';
    var ff = files[k] || {};
    var iconL = kind === 'next' ? '' : '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-arrow-left"></use></svg>';
    var iconR = kind === 'next' ? '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-arrow-right"></use></svg>' : '';
    return '<a class="pager-link ' + kind + '" href="note.html?note=' + encodeURIComponent(k) + '">' +
      '<span class="pager-label">' + iconL + label + iconR + '</span>' +
      '<span class="pager-title">' + esc(ff.title || ff.name || k) + '</span></a>';
  }
  if (pagerEl) pagerEl.innerHTML = pagerLink(prevKey, 'prev', '上一篇') + pagerLink(nextKey, 'next', '下一篇');

  /* reading progress + active TOC heading */
  var ticking = false;
  function updateOnScroll() {
    ticking = false;
    var y = window.scrollY || document.documentElement.scrollTop || 0;
    var doc = document.documentElement;
    var max = Math.max(1, doc.scrollHeight - window.innerHeight);
    var ratio = Math.min(1, Math.max(0, y / max));
    if (toTop) toTop.classList.toggle('show', y > 360);
    if (progressEl) {
      progressEl.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
      progressEl.classList.toggle('is-active', y > 90);
    }
    if (hs.length && tocList) {
      var activeId = hs[0].id;
      for (var i = 0; i < hs.length; i++) {
        var el = document.getElementById(hs[i].id);
        if (el && el.getBoundingClientRect().top <= 140) activeId = hs[i].id;
      }
      tocList.querySelectorAll('.toc-link').forEach(function (a) {
        a.classList.toggle('active', a.getAttribute('data-target') === activeId);
      });
    }
  }
  function onScroll() {
    if (!ticking) { ticking = true; requestAnimationFrame(updateOnScroll); }
  }
  if (toTop) {
    toTop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  updateOnScroll();
  document.addEventListener('siteadmin:change', function () { location.reload(); });
  });
})();
