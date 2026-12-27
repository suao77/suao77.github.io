(function () {
  'use strict';
  var data = window.SITE_NOTES;
  var main = document.getElementById('notesMain');
  var treeEl = document.getElementById('notesTree');
  var searchInput = document.getElementById('noteSearch');
  var clearBtn = document.getElementById('noteSearchClear');
  var sidebar = document.getElementById('notesSidebar');
  var toggle = document.getElementById('sidebarToggle');
  var totalEl = document.getElementById('noteCount');
  var folderEl = document.getElementById('folderCount');
  var backLink = document.getElementById('notesBack');
  if (!data || !main) return;

  var files = data.files || {};
  var allKeys = Object.keys(files);
  var keys = allKeys.slice();
  var rootName = data.rootName || '笔记';
  var UI = window.SiteUI || { escapeHtml: function (s) { return String(s); }, formatDate: function () { return ''; } };

  function esc(s) { return UI.escapeHtml(s == null ? '' : s); }
  function isAdmin() { return !!(window.SiteAdmin && window.SiteAdmin.isActive && window.SiteAdmin.isActive()); }
  function refreshKeys() {
    keys = allKeys.slice();
    if (totalEl) totalEl.textContent = String(keys.length);
  }
  function norm(s) { return String(s == null ? '' : s).toLowerCase(); }
  function prune(node) {
    if (!node || node.type !== 'dir') return null;
    var children = (node.children || []).filter(function (c) {
      return c.type === 'dir' && c.name !== 'assets';
    }).map(prune).filter(Boolean);
    return { type: 'dir', name: node.name, path: node.path || '', children: children };
  }
  var tree = prune(data.tree) || { type: 'dir', name: rootName, path: '', children: [] };
  tree.name = rootName;

  /* folder count: count non-asset folders */
  var folderCount = 0;
  (function countDirs(node) {
    (node.children || []).forEach(function (c) { folderCount++; countDirs(c); });
  })(tree);
  refreshKeys();
  if (folderEl) folderEl.textContent = String(folderCount);

  function filesInDir(dir) {
    return keys.filter(function (k) { return (files[k].dir || '') === dir; });
  }
  function allFilesUnder(dir) {
    if (!dir) return keys.slice();
    return keys.filter(function (k) {
      var d = files[k].dir || '';
      return d === dir || d.indexOf(dir + '/') === 0;
    });
  }
  function countUnder(dir) { return allFilesUnder(dir).length; }
  function findNode(node, path) {
    if (!node) return null;
    if ((node.path || '') === path) return node;
    var cs = node.children || [];
    for (var i = 0; i < cs.length; i++) {
      var found = findNode(cs[i], path);
      if (found) return found;
    }
    return null;
  }
  function subdirs(dir) {
    var node = findNode(tree, dir);
    return node ? (node.children || []) : [];
  }
  function timeOf(key) {
    var t = Date.parse((files[key] || {}).modifiedAt || '');
    return isNaN(t) ? 0 : t;
  }
  function sortFiles(list) {
    return list.slice().sort(function (a, b) {
      return timeOf(b) - timeOf(a) || String(a).localeCompare(String(b), 'zh-Hans-CN', { numeric: true });
    });
  }
  function latestUnder(dir) {
    var list = sortFiles(allFilesUnder(dir));
    return list.length ? list[0] : null;
  }
  function folderRow(d) {
    var latest = latestUnder(d.path);
    var count = countUnder(d.path);
    return '<a class="file-row folder-row" href="#/' + encodeDir(d.path) + '" data-goto-dir="' + esc(d.path) + '">' +
      '<span class="file-icon"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-folder"></use></svg></span>' +
      '<span class="file-body">' +
        '<span class="file-title">' + esc(d.name) + '</span>' +
        '<span class="file-excerpt">' + count + ' 篇笔记</span>' +
      '</span>' +
      '<span class="file-meta"><span class="file-tag">文件夹</span><span>' + (latest ? UI.formatDate(files[latest].modifiedAt) : '') + '</span></span>' +
      '<svg class="icon file-arrow" aria-hidden="true"><use href="assets/icons.svg#i-chevron-right"></use></svg>' +
    '</a>';
  }
  function encodeDir(p) {
    return String(p || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
  }
  function plain(content) {
    return String(content || '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\$\$?[^$]*\$\$?/g, ' ')
      .replace(/[#>*_`~\-\[\]()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function snippet(f, q) {
    var text = plain(f.content);
    if (!q) return f.excerpt || text.slice(0, 110);
    var idx = norm(text).indexOf(norm(q));
    if (idx < 0) return text.slice(0, 110);
    var start = Math.max(0, idx - 48);
    var end = Math.min(text.length, idx + q.length + 78);
    return (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
  }
  function hi(text, q) {
    var s = String(text == null ? '' : text);
    if (!q) return esc(s);
    var low = norm(s), ql = norm(q), out = '', i = 0;
    if (!ql) return esc(s);
    while (true) {
      var j = low.indexOf(ql, i);
      if (j < 0) { out += esc(s.slice(i)); break; }
      out += esc(s.slice(i, j)) + '<mark>' + esc(s.slice(j, j + q.length)) + '</mark>';
      i = j + q.length;
    }
    return out;
  }

  var currentDir = '';
  var query = '';

  function treeButton(node, isRoot) {
    var path = node.path || '';
    var active = currentDir === path ? ' active' : '';
    var label = isRoot ? rootName : node.name;
    return '<button type="button" class="tree-link' + active + '" data-dir="' + esc(path) + '">' +
      '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-folder"></use></svg>' +
      '<span>' + esc(label) + '</span>' +
      '<span class="tree-count">' + countUnder(path) + '</span></button>';
  }
  function treeNodeHtml(node) {
    var s = '<li>' + treeButton(node, false);
    var children = node.children || [];
    if (children.length) {
      s += '<ul>' + children.map(treeNodeHtml).join('') + '</ul>';
    }
    return s + '</li>';
  }
  function renderTree() {
    if (!treeEl) return;
    var children = tree.children || [];
    var html = '<ul class="tree"><li>' + treeButton(tree, true);
    if (children.length) html += '<ul>' + children.map(treeNodeHtml).join('') + '</ul>';
    html += '</li></ul>';
    treeEl.innerHTML = html;
  }

  function crumbHtml(path) {
    var parts = path ? path.split('/').filter(Boolean) : [];
    var acc = '';
    var html = '<button type="button" data-goto-dir="">' + esc(rootName) + '</button>';
    parts.forEach(function (p, i) {
      acc = acc ? acc + '/' + p : p;
      html += '<svg class="icon sep" aria-hidden="true"><use href="assets/icons.svg#i-chevron-right"></use></svg>';
      if (i === parts.length - 1) html += '<span class="current">' + esc(p) + '</span>';
      else html += '<button type="button" data-goto-dir="' + esc(acc) + '">' + esc(p) + '</button>';
    });
    return '<nav class="breadcrumb" aria-label="当前路径">' + html + '</nav>';
  }

  function fileRow(key, q) {
    var f = files[key] || {};
    var title = f.title || f.name || key;
    var excerpt = q ? snippet(f, q) : (f.excerpt || '');
    var metaDir = (q && f.dir) ? esc(f.dir) + ' · ' : '';
    var href = 'note.html?note=' + encodeURIComponent(key);
    var row = '<a class="file-row" href="' + href + '">' +
      '<span class="file-icon"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-file"></use></svg></span>' +
      '<span class="file-body">' +
        '<span class="file-title">' + hi(title, q) + '</span>' +
        '<span class="file-excerpt">' + hi(excerpt, q) + '</span>' +
      '</span>' +
      '<span class="file-meta"><span class="file-tag">' + metaDir + (f.words || 0) + ' 字</span><span>' + UI.formatDate(f.modifiedAt) + '</span></span>' +
      '<svg class="icon file-arrow" aria-hidden="true"><use href="assets/icons.svg#i-arrow-right"></use></svg>' +
    '</a>';
    if (isAdmin()) {
      return '<div class="sa-row-wrap">' +
        '<label class="sa-row-check"><input type="checkbox" data-sa-check="' + esc(key) + '" aria-label="选择 ' + esc(title) + '"></label>' +
        row +
      '</div>';
    }
    return row;
  }

  function emptyHtml(title, text, action) {
    return '<div class="empty-state">' +
      '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-folder-open"></use></svg>' +
      '<strong>' + esc(title) + '</strong>' +
      (text ? '<p>' + esc(text) + '</p>' : '') +
      (action || '') +
    '</div>';
  }

  function renderDir() {
    var dirFiles = sortFiles(filesInDir(currentDir));
    var subs = subdirs(currentDir).slice().sort(function (a, b) {
      var ta = latestUnder(a.path), tb = latestUnder(b.path);
      var va = ta ? timeOf(ta) : -1, vb = tb ? timeOf(tb) : -1;
      return vb - va || String(a.name).localeCompare(String(b.name), 'zh-Hans-CN', { numeric: true });
    });
    var out = crumbHtml(currentDir);
    var rows = subs.map(folderRow).concat(dirFiles.map(function (k) { return fileRow(k, ''); }));
    if (rows.length) {
      out += '<div class="file-list file-manager">' + rows.join('') + '</div>';
    } else {
      out += emptyHtml(currentDir ? '这个文件夹还是空的' : '还没有笔记', '', currentDir ? '<button type="button" data-goto-dir="">回到根目录</button>' : '');
    }
    main.innerHTML = out;
  }

  function searchKeys(q) {
    var ql = norm(q);
    return keys.filter(function (k) {
      var f = files[k] || {};
      return norm((f.title || '') + ' ' + (f.excerpt || '') + ' ' + (f.content || '')).indexOf(ql) >= 0;
    });
  }

  function renderSearch() {
    var q = query;
    var res = sortFiles(searchKeys(q));
    var out = '<nav class="breadcrumb" aria-label="当前路径">' +
      '<button type="button" data-goto-dir="">' + esc(rootName) + '</button>' +
      '<svg class="icon sep" aria-hidden="true"><use href="assets/icons.svg#i-chevron-right"></use></svg>' +
      '<span class="current">搜索 “' + esc(q) + '”</span></nav>';
    if (!res.length) {
      out += emptyHtml('没有找到相关笔记', '', '<button type="button" data-clear-search>清空搜索</button>');
    } else {
      out += '<div class="list-heading"><h2>搜索结果</h2><span class="text-btn" style="cursor:default">' + res.length + ' 篇</span></div>';
      out += '<div class="file-list file-manager">' + res.map(function (k) { return fileRow(k, q); }).join('') + '</div>';
    }
    main.innerHTML = out;
  }

  function renderAll() {
    refreshKeys();
    if (backLink) {
      if (!currentDir) {
        backLink.href = 'index.html';
        backLink.title = '返回主页';
      } else {
        var parentDir = currentDir.split('/').slice(0, -1).join('/');
        backLink.href = parentDir ? '#/' + encodeDir(parentDir) : '#/';
        backLink.title = '返回上级目录';
      }
    }
    renderTree();
    if (query) renderSearch();
    else renderDir();
  }

  function setDir(path, opts) {
    opts = opts || {};
    currentDir = path || '';
    query = '';
    if (searchInput) searchInput.value = '';
    if (clearBtn) clearBtn.hidden = true;
    if (!opts.silentHash) {
      var hash = currentDir ? '#/' + encodeDir(currentDir) : '';
      try {
        if (history.replaceState) history.replaceState(null, '', location.pathname + location.search + hash);
        else location.hash = hash;
      } catch (e) { /* ignore */ }
    }
    renderAll();
    if (opts.scroll !== false) {
      try { main.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { /* ignore */ }
    }
  }

  if (treeEl) {
    treeEl.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.tree-link');
      if (!btn) return;
      setDir(btn.getAttribute('data-dir') || '', { scroll: false });
      closeSidebar();
    });
  }
  main.addEventListener('click', function (ev) {
    var go = ev.target.closest('[data-goto-dir]');
    if (go) {
      ev.preventDefault();
      setDir(go.getAttribute('data-goto-dir') || '');
      return;
    }
    if (ev.target.closest('[data-clear-search]')) {
      query = '';
      if (searchInput) searchInput.value = '';
      if (clearBtn) clearBtn.hidden = true;
      renderAll();
      if (searchInput) searchInput.focus();
    }
  });
  var sidebarBackdrop = null;
  function setSidebarOpen(open) {
    if (!sidebar) return;
    if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    sidebar.classList.toggle('open', open);
    if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (sidebarBackdrop) sidebarBackdrop.hidden = !open;
    document.body.classList.toggle('sidebar-open', open);
  }
  function closeSidebar() { setSidebarOpen(false); }
  if (sidebar && toggle) {
    sidebarBackdrop = document.createElement('div');
    sidebarBackdrop.className = 'sidebar-backdrop';
    sidebarBackdrop.hidden = true;
    document.body.appendChild(sidebarBackdrop);
    toggle.addEventListener('click', function () {
      setSidebarOpen(!sidebar.classList.contains('open'));
    });
    sidebarBackdrop.addEventListener('click', function () { closeSidebar(); });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && sidebar.classList.contains('open')) closeSidebar();
    });
  }
  var searchTimer = null;
  if (searchInput) {
    searchInput.addEventListener('input', function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        query = searchInput.value.trim();
        if (clearBtn) clearBtn.hidden = !query;
        renderTree();
        if (query) renderSearch(); else renderDir();
      }, 110);
    });
    searchInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        searchInput.value = '';
        query = '';
        if (clearBtn) clearBtn.hidden = true;
        renderAll();
      }
    });
  }
  if (clearBtn && searchInput) {
    clearBtn.addEventListener('click', function () {
      searchInput.value = '';
      query = '';
      clearBtn.hidden = true;
      renderAll();
      searchInput.focus();
    });
  }

  function readHashDir() {
    var raw = location.hash.replace(/^#\/?/, '');
    if (!raw) return '';
    try { return decodeURIComponent(raw); } catch (e) { return raw; }
  }
  window.addEventListener('hashchange', function () {
    currentDir = readHashDir();
    query = '';
    if (searchInput) searchInput.value = '';
    if (clearBtn) clearBtn.hidden = true;
    renderAll();
  });
  document.addEventListener('siteadmin:change', function () { refreshKeys(); renderAll(); });
  currentDir = readHashDir();
  renderAll();
})();
