(function () {
  'use strict';
  var data = window.SITE_RESOURCES;
  var main = document.getElementById('resMain');
  var treeEl = document.getElementById('resTree');
  var searchInput = document.getElementById('resSearch');
  var clearBtn = document.getElementById('resSearchClear');
  var sidebar = document.getElementById('resSidebar');
  var toggle = document.getElementById('resSidebarToggle');
  var totalEl = document.getElementById('resCount');
  var selCountEl = document.getElementById('selCount');
  var selSizeEl = document.getElementById('selSize');
  var selectDirBtn = document.getElementById('selectDirBtn');
  var clearSelBtn = document.getElementById('clearSelBtn');
  var downloadSelBtn = document.getElementById('downloadSelBtn');
  var downloadEachBtn = document.getElementById('downloadEachBtn');
  var backLink = document.getElementById('resBack');
  if (!data || !main) return;

  var files = data.files || {};
  var allKeys = Object.keys(files);
  var keys = allKeys.slice();
  var rootName = data.rootName || '资源';
  var UI = window.SiteUI || {
    escapeHtml: function (s) { return String(s); },
    formatSize: function () { return ''; },
    formatDate: function () { return ''; },
    toast: function () {}
  };
  function esc(s) { return UI.escapeHtml(s == null ? '' : s); }
  function norm(s) { return String(s == null ? '' : s).toLowerCase(); }
  function isAdmin() { return !!(window.SiteAdmin && window.SiteAdmin.isActive && window.SiteAdmin.isActive()); }
  function refreshKeys() {
    keys = allKeys.slice();
    if (totalEl) totalEl.textContent = String(keys.length);
  }

  function cloneTree(node) {
    if (!node || node.type !== 'dir') return null;
    return {
      type: 'dir', name: node.name, path: node.path || '',
      children: (node.children || []).filter(function (c) { return c.type === 'dir'; }).map(cloneTree).filter(Boolean)
    };
  }
  var tree = cloneTree(data.tree) || { type: 'dir', name: rootName, path: '', children: [] };
  tree.name = rootName;

  if (totalEl) totalEl.textContent = String(keys.length);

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
        '<span class="file-excerpt">' + count + ' 个文件</span>' +
      '</span>' +
      '<span class="file-meta"><span class="file-tag">文件夹</span><span>' + (latest ? UI.formatDate(files[latest].modifiedAt) : '') + '</span></span>' +
      '<svg class="icon file-arrow" aria-hidden="true"><use href="assets/icons.svg#i-chevron-right"></use></svg>' +
    '</a>';
  }
  function encodeDir(p) {
    return String(p || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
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
  var selected = Object.create(null);
  var selectedOrder = [];

  function selectedKeys() { return selectedOrder.filter(function (k) { return selected[k] && keys.indexOf(k) >= 0; }); }
  function setSelected(k, on) {
    if (on) {
      if (!selected[k]) { selected[k] = true; selectedOrder.push(k); }
    } else {
      delete selected[k];
    }
  }

  /* ---------- ZIP (store, UTF-8 names) ---------- */
  var CRC_TABLE = null;
  function crcTable() {
    if (CRC_TABLE) return CRC_TABLE;
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    CRC_TABLE = t;
    return t;
  }
  function crc32(bytes) {
    var t = crcTable(), c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function dosDateTime(iso) {
    var d = new Date(iso || Date.now());
    if (isNaN(d.getTime())) d = new Date();
    var year = Math.max(1980, d.getFullYear());
    var time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | (Math.floor(d.getSeconds() / 2) & 31);
    var date = (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    return { time: time, date: date };
  }
  function buildZip(keysToZip, onProgress) {
    var enc = new TextEncoder();
    var entries = [];
    var chain = Promise.resolve();
    keysToZip.forEach(function (key, i) {
      chain = chain.then(function () {
        if (onProgress) onProgress(i + 1, keysToZip.length, key);
        var f = files[key] || {};
        return fetch(f.url).then(function (res) {
          if (!res.ok) throw new Error('下载失败：' + (f.name || key) + '（HTTP ' + res.status + '）');
          return res.arrayBuffer();
        }).then(function (buf) {
          var bytes = new Uint8Array(buf);
          var dt = dosDateTime(f.modifiedAt);
          entries.push({
            key: key,
            bytes: bytes,
            nameBytes: enc.encode(key),
            crc: crc32(bytes),
            time: dt.time,
            date: dt.date
          });
        });
      });
    });
    return chain.then(function () {
      var chunks = [];
      var central = [];
      var offset = 0;
      entries.forEach(function (e) {
        var local = new Uint8Array(30 + e.nameBytes.length);
        var lv = new DataView(local.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, 0x0800, true);
        lv.setUint16(8, 0, true);
        lv.setUint16(10, e.time, true);
        lv.setUint16(12, e.date, true);
        lv.setUint32(14, e.crc, true);
        lv.setUint32(18, e.bytes.length, true);
        lv.setUint32(22, e.bytes.length, true);
        lv.setUint16(26, e.nameBytes.length, true);
        lv.setUint16(28, 0, true);
        local.set(e.nameBytes, 30);
        chunks.push(local, e.bytes);

        var cen = new Uint8Array(46 + e.nameBytes.length);
        var cv = new DataView(cen.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0800, true);
        cv.setUint16(10, 0, true);
        cv.setUint16(12, e.time, true);
        cv.setUint16(14, e.date, true);
        cv.setUint32(16, e.crc, true);
        cv.setUint32(20, e.bytes.length, true);
        cv.setUint32(24, e.bytes.length, true);
        cv.setUint16(28, e.nameBytes.length, true);
        cv.setUint16(30, 0, true);
        cv.setUint16(32, 0, true);
        cv.setUint16(34, 0, true);
        cv.setUint16(36, 0, true);
        cv.setUint32(38, 0, true);
        cv.setUint32(42, offset, true);
        cen.set(e.nameBytes, 46);
        central.push(cen);

        offset += local.length + e.bytes.length;
      });
      var centralSize = 0;
      central.forEach(function (c) { centralSize += c.length; });
      var end = new Uint8Array(22);
      var ev = new DataView(end.buffer);
      ev.setUint32(0, 0x06054b50, true);
      ev.setUint16(4, 0, true);
      ev.setUint16(6, 0, true);
      ev.setUint16(8, entries.length, true);
      ev.setUint16(10, entries.length, true);
      ev.setUint32(12, centralSize, true);
      ev.setUint32(16, offset, true);
      ev.setUint16(20, 0, true);
      var parts = chunks.concat(central).concat([end]);
      return new Blob(parts, { type: 'application/zip' });
    });
  }
  function triggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function stamp() {
    var d = new Date();
    function p(n) { return String(n).padStart(2, '0'); }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }
  function directDownload(key) {
    var f = files[key];
    if (!f || !f.url) return;
    var a = document.createElement('a');
    a.href = f.url;
    a.download = f.name || key.split('/').pop() || 'download';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  /* ---------- rendering ---------- */
  function updateBulk() {
    var list = selectedKeys();
    var total = 0;
    list.forEach(function (k) { total += Number(files[k].size) || 0; });
    if (selCountEl) selCountEl.textContent = String(list.length);
    if (selSizeEl) selSizeEl.textContent = UI.formatSize(total);
    if (downloadSelBtn) {
      downloadSelBtn.disabled = list.length === 0;
      var selLabel = document.getElementById('downloadSelLabel');
      if (selLabel) selLabel.textContent = list.length > 1 ? '打包下载（ZIP）' : '下载文件';
    }
    if (downloadEachBtn) {
      downloadEachBtn.hidden = list.length <= 1;
      downloadEachBtn.disabled = list.length <= 1;
      var eachLabel = document.getElementById('downloadEachLabel');
      if (eachLabel) eachLabel.textContent = list.length > 1 ? '逐个下载（' + list.length + '）' : '逐个下载';
    }
    if (clearSelBtn) clearSelBtn.disabled = list.length === 0;
  }

  function treeButton(node, isRoot) {
    var path = node.path || '';
    var active = currentDir === path ? ' active' : '';
    var label = isRoot ? rootName : node.name;
    return '<button type="button" class="tree-link' + active + '" data-dir="' + esc(path) + '">' +
      '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-folder"></use></svg>' +
      '<span>' + esc(label) + '</span><span class="tree-count">' + countUnder(path) + '</span></button>';
  }
  function treeNodeHtml(node) {
    var s = '<li>' + treeButton(node, false);
    var children = node.children || [];
    if (children.length) s += '<ul>' + children.map(treeNodeHtml).join('') + '</ul>';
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
  function resourceRow(key, q) {
    var f = files[key] || {};
    var dir = f.dir || '';
    var checked = selected[key] ? ' checked' : '';
    var selectedCls = selected[key] ? ' selected' : '';
    var sub = (q && dir ? dir + ' · ' : '') + (dir ? '在 ' + dir + ' 文件夹' : '在根目录');
    var desc = f.desc ? '<span class="file-desc">' + esc(f.desc) + '</span>' : '';
    return '<div class="file-row resource-row' + selectedCls + '" data-key="' + esc(key) + '">' +
      '<label class="resource-check">' +
        '<input type="checkbox" class="check" data-check="' + esc(key) + '"' + checked + ' aria-label="选择 ' + esc(f.name || key) + '">' +
        '<span class="file-icon"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-resource"></use></svg></span>' +
        '<span class="file-body">' +
          '<span class="file-title">' + hi(f.name || f.title || key, q) + '</span>' +
          '<span class="file-excerpt">' + esc(sub) + '</span>' + desc +
        '</span>' +
      '</label>' +
      '<span class="file-meta"><span class="file-size">' + UI.formatSize(f.size) + '</span><span>' + UI.formatDate(f.modifiedAt) + '</span></span>' +
      '<a class="icon-link" href="' + esc(f.url) + '" download="' + esc(f.name || '') + '" title="下载 ' + esc(f.name || '') + '" aria-label="下载 ' + esc(f.name || '') + '">' +
        '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-download"></use></svg>' +
      '</a>' +
    '</div>';
  }
  function emptyHtml(title, text, action) {
    return '<div class="empty-state">' +
      '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-folder-open"></use></svg>' +
      '<strong>' + esc(title) + '</strong>' + (text ? '<p>' + esc(text) + '</p>' : '') + (action || '') +
    '</div>';
  }
  function searchKeys(q) {
    var ql = norm(q);
    return keys.filter(function (k) {
      var f = files[k] || {};
      return norm((f.name || '') + ' ' + (f.title || '') + ' ' + (f.dir || '') + ' ' + (f.desc || '')).indexOf(ql) >= 0;
    });
  }
  function renderDir() {
    var dirFiles = sortFiles(filesInDir(currentDir));
    var subs = subdirs(currentDir).slice().sort(function (a, b) {
      var ta = latestUnder(a.path), tb = latestUnder(b.path);
      var va = ta ? timeOf(ta) : -1, vb = tb ? timeOf(tb) : -1;
      return vb - va || String(a.name).localeCompare(String(b.name), 'zh-Hans-CN', { numeric: true });
    });
    var out = crumbHtml(currentDir);
    var rows = subs.map(folderRow).concat(dirFiles.map(function (k) { return resourceRow(k, ''); }));
    if (rows.length) {
      out += '<div class="file-list file-manager">' + rows.join('') + '</div>';
    } else {
      out += emptyHtml(currentDir ? '这个文件夹还是空的' : '还没有资源', '', currentDir ? '<button type="button" data-goto-dir="">回到根目录</button>' : '<a href="notes.html">去看看笔记</a>');
    }
    main.innerHTML = out;
  }
  function renderSearch() {
    var q = query;
    var res = sortFiles(searchKeys(q));
    var out = '<nav class="breadcrumb" aria-label="当前路径">' +
      '<button type="button" data-goto-dir="">' + esc(rootName) + '</button>' +
      '<svg class="icon sep" aria-hidden="true"><use href="assets/icons.svg#i-chevron-right"></use></svg>' +
      '<span class="current">搜索 “' + esc(q) + '”</span></nav>';
    if (!res.length) {
      out += emptyHtml('没有找到相关文件', '', '<button type="button" data-clear-search>清空搜索</button>');
    } else {
      out += '<div class="list-heading"><h2>搜索结果</h2><span class="text-btn" style="cursor:default">' + res.length + ' 个文件</span></div>';
      out += '<div class="file-list file-manager">' + res.map(function (k) { return resourceRow(k, q); }).join('') + '</div>';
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
    if (query) renderSearch(); else renderDir();
    updateBulk();
  }
  function currentViewKeys() {
    if (query) return searchKeys(query);
    return filesInDir(currentDir);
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
  main.addEventListener('change', function (ev) {
    var cb = ev.target.closest('input[data-check]');
    if (!cb) return;
    var key = cb.getAttribute('data-check');
    setSelected(key, cb.checked);
    var row = cb.closest('.resource-row');
    if (row) row.classList.toggle('selected', cb.checked);
    updateBulk();
  });
  var sidebarBackdrop = null;
  function setSidebarOpen(open) {
    if (!sidebar) return;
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
        updateBulk();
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
  if (selectDirBtn) {
    selectDirBtn.addEventListener('click', function () {
      var visible = currentViewKeys();
      if (!visible.length) {
        UI.toast('这个目录里没有可以直接选择的文件');
        return;
      }
      visible.forEach(function (k) { setSelected(k, true); });
      renderAll();
      UI.toast('已选择 ' + visible.length + ' 个文件');
    });
  }
  if (clearSelBtn) {
    clearSelBtn.addEventListener('click', function () {
      selected = Object.create(null);
      selectedOrder = [];
      renderAll();
    });
  }
  if (downloadSelBtn) {
    var downloadBusy = false;
    downloadSelBtn.addEventListener('click', function () {
      if (downloadBusy) return;
      var list = selectedKeys();
      if (!list.length) return;
      if (list.length === 1) {
        directDownload(list[0]);
        UI.toast('开始下载：' + (files[list[0]].name || list[0]));
        return;
      }
      downloadBusy = true;
      var original = downloadSelBtn.innerHTML;
      downloadSelBtn.disabled = true;
      downloadSelBtn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-refresh"></use></svg>打包中…';
      buildZip(list, function (done, total, key) {
        downloadSelBtn.lastChild.textContent = '打包中 ' + done + '/' + total;
      }).then(function (blob) {
        triggerDownload(blob, 'suao77-resources-' + stamp() + '.zip');
        UI.toast('已打包 ' + list.length + ' 个文件，开始下载');
      }).catch(function (err) {
        UI.toast('打包失败：' + (err && err.message ? err.message : err));
      }).then(function () {
        downloadBusy = false;
        downloadSelBtn.innerHTML = original;
        updateBulk();
      });
    });
  }
  if (downloadEachBtn) {
    downloadEachBtn.addEventListener('click', function () {
      var list = selectedKeys();
      if (!list.length) return;
      UI.toast('开始逐个下载 ' + list.length + ' 个文件' + (list.length > 1 ? '（若浏览器询问，请允许下载多个文件）' : ''));
      list.forEach(function (k, i) {
        setTimeout(function () { directDownload(k); }, i * 260);
      });
    });
  }

  window.SiteResourcesAdmin = {
    selectedKeys: selectedKeys,
    currentDir: function () { return currentDir; },
    clearSelection: function () {
      selected = Object.create(null);
      selectedOrder = [];
      renderAll();
    },
    refresh: renderAll
  };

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
