/* suao77.github.io — admin console (static page, talks to GitHub REST API directly) */
(function () {
  'use strict';

  var OWNER = 'suao77';
  var REPO = 'suao77.github.io';
  var BRANCH = 'main';
  var API = 'https://api.github.com';
  var KDF_ITERATIONS = 310000;
  var TOKEN_SESSION = 'suao77-admin-token';
  var TOKEN_LOCAL = 'suao77-admin-token-remember';

  var $ = function (id) { return document.getElementById(id); };
  var UI = window.SiteUI || {
    escapeHtml: function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); },
    formatSize: function () { return ''; },
    formatDate: function () { return ''; },
    toast: function () {}
  };
  function esc(s) { return UI.escapeHtml(s == null ? '' : s); }

  var state = {
    token: '',
    notes: null,
    resources: null,
    about: '',
    currentNoteKey: null,
    noteDirty: false,
    aboutDirty: false,
    noteMode: 'write',
    aboutMode: 'write',
    pendingFiles: [],
    saving: false,
    loading: false
  };

  var TAB_META = {
    overview: { eyebrow: 'Overview', title: '概览', sub: '站点内容一目了然，快速进入编辑。' },
    notes: { eyebrow: 'Notes', title: '笔记', sub: '按文件夹管理学习笔记，Markdown 保存后立即发布。' },
    resources: { eyebrow: 'Resources', title: '资源', sub: '上传或删除资源文件，资源页会自动更新。' },
    about: { eyebrow: 'About', title: '关于我', sub: '编辑站点「关于我」页面的 Markdown 内容。' }
  };

  /* ---------------- GitHub API ---------------- */
  function api(method, path, body, token) {
    token = token || state.token;
    var opts = {
      method: method,
      headers: {
        'Authorization': 'Bearer ' + token,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      }
    };
    if (body !== undefined && body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(API + path, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        if (text) { try { data = JSON.parse(text); } catch (e) { /* ignore */ } }
        if (!res.ok) {
          var msg = (data && data.message) || ('HTTP ' + res.status);
          if (res.status === 401) msg = 'token 无效或已过期，请重新生成。';
          else if (res.status === 403 && /rate limit/i.test(msg)) msg = 'GitHub API 请求过于频繁，请稍后再试。';
          else if (res.status === 403) msg = msg + '（请确认 token 有仓库 Contents 读写权限）';
          else if (res.status === 409) msg = '远端文件刚被修改，请刷新页面后重试。';
          var err = new Error(msg);
          err.status = res.status;
          throw err;
        }
        return data;
      });
    }, function () {
      throw new Error('网络请求失败，请检查网络后重试。');
    });
  }

  function encodePath(path) {
    return String(path).split('/').map(encodeURIComponent).join('/');
  }
  function bytesToBase64(bytes) {
    var binary = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }
  function utf8ToBase64(str) { return bytesToBase64(new TextEncoder().encode(str)); }
  function base64ToUtf8(b64) {
    var bin = atob(String(b64 || '').replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function contentsPath(path) {
    return '/repos/' + OWNER + '/' + REPO + '/contents/' + encodePath(path);
  }
  function getRemoteFile(path) {
    return api('GET', contentsPath(path) + '?ref=' + BRANCH).then(function (data) {
      if (!data || Array.isArray(data)) throw new Error('不是文件：' + path);
      return { text: base64ToUtf8(data.content), sha: data.sha, size: data.size };
    }).catch(function (err) {
      if (err.status === 404) return null;
      throw err;
    });
  }
  function getRemoteSha(path) {
    return api('GET', contentsPath(path) + '?ref=' + BRANCH).then(function (data) {
      return data && !Array.isArray(data) ? data.sha : null;
    }).catch(function (err) {
      if (err.status === 404) return null;
      throw err;
    });
  }
  function saveRemoteFile(path, text, message) {
    return getRemoteFile(path).then(function (existing) {
      var payload = { message: message, content: utf8ToBase64(text), branch: BRANCH };
      if (existing) payload.sha = existing.sha;
      return api('PUT', contentsPath(path), payload);
    });
  }
  function deleteRemoteFile(path, sha, message) {
    return api('DELETE', contentsPath(path), { message: message, sha: sha, branch: BRANCH });
  }

  /* ---------------- data helpers ---------------- */
  function parseJsGlobal(text, name) {
    var re = new RegExp('window\\.' + name + '\\s*=\\s*');
    var m = re.exec(text);
    if (!m) throw new Error('无法解析 ' + name + ' 数据文件');
    var start = text.indexOf('{', m.index + m[0].length);
    var end = text.lastIndexOf('}');
    if (start < 0 || end < start) throw new Error('无法解析 ' + name + ' 数据文件');
    return JSON.parse(text.slice(start, end + 1));
  }
  function cmp(a, b) {
    return String(a).localeCompare(String(b), 'zh-Hans-CN', { numeric: true, sensitivity: 'base' });
  }
  function baseName(path) { return String(path).split('/').pop(); }
  function stripExt(name) { return String(name).replace(/\.[^.]+$/, ''); }
  function dirName(path) {
    var i = String(path).lastIndexOf('/');
    return i < 0 ? '' : String(path).slice(0, i);
  }
  function utf8Size(str) { return new TextEncoder().encode(str).length; }
  function plainText(md) {
    return String(md || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/\$\$[\s\S]*?\$\$/g, ' ')
      .replace(/\$[^$\n]+\$/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/^[#>*\-+\s\d.]+/gm, '')
      .replace(/[*`_~|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function countWords(md) { return plainText(md).replace(/\s/g, '').length; }

  function rebuildTree(oldTree, type, filesMap, rootName) {
    var root = {
      type: 'dir',
      name: oldTree && oldTree.name ? oldTree.name : rootName,
      path: '',
      children: []
    };
    var map = { '': root };
    function ensure(dirPath) {
      if (map[dirPath]) return map[dirPath];
      var parts = dirPath.split('/').filter(Boolean);
      var parent = root;
      var cur = '';
      for (var i = 0; i < parts.length; i++) {
        cur = cur ? cur + '/' + parts[i] : parts[i];
        if (!map[cur]) {
          var node = { type: 'dir', name: parts[i], path: cur, children: [] };
          parent.children.push(node);
          map[cur] = node;
        }
        parent = map[cur];
      }
      return parent;
    }
    (function walk(node) {
      (node.children || []).forEach(function (c) {
        if (c.type === 'dir') {
          var p = c.path || (node.path ? node.path + '/' + c.name : c.name);
          ensure(p);
          walk(c);
        }
      });
    })(oldTree || { children: [] });

    Object.keys(filesMap).sort(cmp).forEach(function (key) {
      var dir = dirName(key);
      if (dir) ensure(dir);
      if (type === 'resources') {
        var f = filesMap[key];
        var parent = dir ? ensure(dir) : root;
        parent.children.push({
          type: 'file',
          name: f.name || baseName(key),
          title: f.title || stripExt(f.name || baseName(key)),
          path: key
        });
      }
    });
    (function sortNode(node) {
      node.children.sort(function (a, b) {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
        return cmp(a.name || baseName(a.path), b.name || baseName(b.path));
      });
      node.children.forEach(function (c) {
        if (c.type === 'dir') {
          c.path = node.path ? node.path + '/' + c.name : c.name;
          sortNode(c);
        }
      });
    })(root);
    return root;
  }

  function normalizeNotePath(dir, file) {
    var raw = ((dir || '') + '/' + (file || '')).replace(/\\/g, '/').trim();
    if (!raw) throw new Error('请填写文件名。');
    if (!/\.md$/i.test(raw)) raw += '.md';
    var segs = raw.split('/').map(function (s) { return s.trim(); }).filter(Boolean);
    if (!segs.length) throw new Error('请填写文件名。');
    if (segs.some(function (s) { return s === '.' || s === '..'; })) throw new Error('路径里不能包含 . 或 ..');
    if (segs.some(function (s) { return s.toLowerCase() === 'assets'; })) throw new Error('笔记路径不能放在 assets 文件夹里。');
    return segs.join('/');
  }

  function buildNoteRecord(path, content) {
    var name = baseName(path);
    var dir = dirName(path);
    var text = plainText(content);
    return {
      title: stripExt(name),
      name: name,
      dir: dir,
      content: content,
      excerpt: text.slice(0, 110),
      words: text.replace(/\s/g, '').length,
      modifiedAt: new Date().toISOString(),
      size: utf8Size(content)
    };
  }
  function serializeNotes() {
    state.notes.generatedAt = new Date().toISOString();
    state.notes.noteCount = Object.keys(state.notes.files || {}).length;
    state.notes.tree = rebuildTree(state.notes.tree, 'notes', state.notes.files || {}, '学习笔记');
    return '/* generated by suao77 admin */\nwindow.SITE_NOTES = ' + JSON.stringify(state.notes) + ';\n';
  }
  function serializeResources() {
    state.resources.generatedAt = new Date().toISOString();
    state.resources.tree = rebuildTree(state.resources.tree, 'resources', state.resources.files || {}, '资源');
    return '/* generated by suao77 admin */\nwindow.SITE_RESOURCES = ' + JSON.stringify(state.resources) + ';\n';
  }

  /* ---------------- auth (password-gated, encrypted credential config) ---------------- */
  function b64ToBytes(b64) {
    var bin = atob(String(b64 || '').replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  function bytesB64(bytes) { return bytesToBase64(bytes); }
  async function deriveKey(password, salt, iterations) {
    var baseKey = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: iterations, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt', 'encrypt']
    );
  }
  async function unlockPassword(password) {
    var cfg = window.ADMIN_CONFIG;
    if (!cfg || !cfg.ciphertext || !cfg.salt || !cfg.iv) {
      throw new Error('后台还没有配置管理员凭据，请先部署 assets/admin-config.js。');
    }
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('当前浏览器环境不支持加密接口，请通过 https 或 localhost 访问。');
    }
    var key = await deriveKey(password, b64ToBytes(cfg.salt), Number(cfg.iterations) || KDF_ITERATIONS);
    try {
      var plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(cfg.iv) }, key, b64ToBytes(cfg.ciphertext));
      return new TextDecoder().decode(plain);
    } catch (e) {
      throw new Error('密码不正确，请重试。');
    }
  }
  async function encryptConfig(token, password) {
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var key = await deriveKey(password, salt, KDF_ITERATIONS);
    var enc = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(token));
    return {
      v: 1,
      owner: OWNER,
      repo: REPO,
      branch: BRANCH,
      kdf: 'PBKDF2-SHA256',
      iterations: KDF_ITERATIONS,
      salt: bytesB64(salt),
      iv: bytesB64(iv),
      ciphertext: bytesB64(new Uint8Array(enc))
    };
  }
  function showAuthError(msg) {
    var el = $('authError');
    if (!msg) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = msg;
  }
  function setAuthBusy(busy) {
    var btn = $('authSubmit');
    btn.disabled = busy;
    btn.textContent = busy ? '验证中…' : '登录';
  }
  async function connect() {
    var password = $('passwordInput').value;
    if (!password) { showAuthError('请输入管理员密码。'); return; }
    showAuthError('');
    setAuthBusy(true);
    try {
      var token = await unlockPassword(password);
      var user = await api('GET', '/user', null, token);
      if (!user || String(user.login || '').toLowerCase() !== OWNER) {
        throw new Error('后台配置的凭据无效，请重新配置。');
      }
      state.token = token;
      sessionStorage.setItem(TOKEN_SESSION, token);
      if ($('rememberLogin').checked) localStorage.setItem(TOKEN_LOCAL, token);
      else localStorage.removeItem(TOKEN_LOCAL);
      $('passwordInput').value = '';
      await enterApp(user);
    } catch (err) {
      showAuthError(err.message || String(err));
    } finally {
      setAuthBusy(false);
    }
  }
  function logout() {
    if ((state.noteDirty || state.aboutDirty) && !confirm('还有未保存的改动，确定退出登录吗？')) return;
    sessionStorage.removeItem(TOKEN_SESSION);
    localStorage.removeItem(TOKEN_LOCAL);
    state.token = '';
    state.notes = null;
    state.resources = null;
    state.about = '';
    state.currentNoteKey = null;
    state.noteDirty = false;
    state.aboutDirty = false;
    state.pendingFiles = [];
    state.saving = false;
    $('appView').hidden = true;
    $('authView').hidden = false;
    $('passwordInput').value = '';
    showAuthError('');
  }

  /* ---------------- change password ---------------- */
  function openPasswordModal() {
    $('passwordError').hidden = true;
    $('passwordError').textContent = '';
    $('newPasswordInput').value = '';
    $('confirmPasswordInput').value = '';
    $('passwordModal').hidden = false;
    setTimeout(function () { try { $('newPasswordInput').focus(); } catch (e) {} }, 30);
  }
  function closePasswordModal() { $('passwordModal').hidden = true; }
  function setPasswordError(msg) {
    var el = $('passwordError');
    el.hidden = !msg;
    el.textContent = msg || '';
  }
  async function submitPasswordChange(e) {
    e.preventDefault();
    var p1 = $('newPasswordInput').value;
    var p2 = $('confirmPasswordInput').value;
    if (p1.length < 6) { setPasswordError('新密码至少 6 位。'); return; }
    if (p1 !== p2) { setPasswordError('两次输入的密码不一致。'); return; }
    if (state.saving) return;
    state.saving = true;
    updateSavingUI(true);
    var btn = $('passwordSaveBtn');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      var cfg = await encryptConfig(state.token, p1);
      var text = 'window.ADMIN_CONFIG = ' + JSON.stringify(cfg) + ';\n';
      await saveRemoteFile('assets/admin-config.js', text, 'Update admin password');
      window.ADMIN_CONFIG = cfg;
      closePasswordModal();
      setGlobalHint('管理员密码已更新', false);
      UI.toast('管理员密码已修改，下次登录请使用新密码');
    } catch (err) {
      setPasswordError('修改失败：' + err.message);
    } finally {
      state.saving = false;
      updateSavingUI(false);
      btn.disabled = false;
      btn.textContent = '保存新密码';
    }
  }

  /* ---------------- app ---------------- */
  function setGlobalHint(text, busy) {
    var el = $('globalHint');
    el.textContent = text;
    el.classList.toggle('is-busy', !!busy);
  }
  function updateSavingUI(busy) {
    $('noteSaveBtn').disabled = busy;
    $('noteDeleteBtn').disabled = busy;
    $('aboutSaveBtn').disabled = busy;
    $('aboutResetBtn').disabled = busy;
    $('resUploadBtn').disabled = busy || !state.pendingFiles.length;
    if (busy) setGlobalHint('正在发布到 GitHub…', true);
  }
  function readHashTab() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    return TAB_META[h] ? h : '';
  }
  function switchTab(name) {
    if (!TAB_META[name]) name = 'overview';
    var meta = TAB_META[name];
    $('tabEyebrow').textContent = meta.eyebrow;
    $('tabTitle').textContent = meta.title;
    $('tabSubtitle').textContent = meta.sub;
    document.querySelectorAll('.aside-link').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === name);
    });
    document.querySelectorAll('.admin-tab').forEach(function (section) {
      section.hidden = section.id !== 'tab-' + name;
    });
    if (location.hash !== '#' + name) {
      try { history.replaceState(null, '', '#' + name); } catch (e) { /* ignore */ }
    }
    if (name === 'overview' && state.token) loadCommits();
  }
  async function enterApp(user) {
    $('authView').hidden = true;
    $('appView').hidden = false;
    $('adminUser').textContent = '@' + (user.login || OWNER);
    switchTab(readHashTab() || 'overview');
    await loadAllData();
  }
  async function loadAllData() {
    state.loading = true;
    setGlobalHint('正在读取仓库内容…', true);
    try {
      var files = await Promise.all([
        getRemoteFile('assets/data/notes.js'),
        getRemoteFile('assets/data/resources.js'),
        getRemoteFile('about.md')
      ]);
      if (!files[0]) throw new Error('仓库里找不到 assets/data/notes.js');
      if (!files[1]) throw new Error('仓库里找不到 assets/data/resources.js');
      state.notes = parseJsGlobal(files[0].text, 'SITE_NOTES');
      state.resources = parseJsGlobal(files[1].text, 'SITE_RESOURCES');
      state.about = files[2] ? files[2].text : '';
      state.currentNoteKey = null;
      state.noteDirty = false;
      state.aboutDirty = false;
      renderNoteList();
      renderResources();
      renderAbout();
      renderPending();
      updateStats();
      var keys = Object.keys(state.notes.files || {}).sort(cmp);
      if (keys.length) selectNote(keys[0], true);
      else resetNoteEditor();
      loadCommits();
      setGlobalHint('已连接 · 修改会直接提交到 GitHub', false);
    } catch (err) {
      setGlobalHint('读取内容失败：' + err.message, false);
      UI.toast('读取内容失败：' + err.message, 4200);
    } finally {
      state.loading = false;
    }
  }

  /* ---------------- overview ---------------- */
  function updateStats() {
    var notes = state.notes && state.notes.files ? state.notes.files : {};
    var res = state.resources && state.resources.files ? state.resources.files : {};
    var noteKeys = Object.keys(notes);
    var resKeys = Object.keys(res);
    var words = 0;
    noteKeys.forEach(function (k) { words += Number(notes[k].words) || 0; });
    var resSize = 0;
    resKeys.forEach(function (k) { resSize += Number(res[k].size) || 0; });
    $('statNotes').textContent = String(noteKeys.length);
    $('statNotesMeta').textContent = words.toLocaleString('zh-CN') + ' 字';
    $('statResources').textContent = String(resKeys.length);
    $('statResourcesMeta').textContent = UI.formatSize(resSize);
    $('statAbout').textContent = countWords(state.about || '') + ' 字';
    $('statAboutMeta').textContent = 'about.md';
    var times = [];
    if (state.notes && state.notes.generatedAt) times.push(new Date(state.notes.generatedAt).getTime());
    if (state.resources && state.resources.generatedAt) times.push(new Date(state.resources.generatedAt).getTime());
    var latest = times.length ? new Date(Math.max.apply(null, times)) : null;
    $('statUpdated').textContent = latest && !isNaN(latest.getTime()) ? UI.formatDate(latest.toISOString()) : '—';
    $('statUpdatedMeta').textContent = latest ? 'notes.js / resources.js' : 'notes.js / resources.js';
    $('resCountPill').textContent = String(resKeys.length);
  }
  async function loadCommits() {
    var list = $('commitList');
    list.innerHTML = '<p class="admin-empty">加载中…</p>';
    try {
      var commits = await api('GET', '/repos/' + OWNER + '/' + REPO + '/commits?per_page=5');
      if (!commits || !commits.length) {
        list.innerHTML = '<p class="admin-empty">还没有提交</p>';
        return;
      }
      list.innerHTML = commits.map(function (c) {
        var msg = String((c.commit && c.commit.message) || '').split('\n')[0];
        var date = c.commit && c.commit.author ? c.commit.author.date : '';
        return '<a class="commit-item" href="' + esc(c.html_url || '#') + '" target="_blank" rel="noopener noreferrer">' +
          '<span class="commit-sha">' + esc(String(c.sha || '').slice(0, 7)) + '</span>' +
          '<span class="commit-body"><span class="commit-message">' + esc(msg) + '</span>' +
          '<span class="commit-date">' + esc(UI.formatDate(date)) + '</span></span></a>';
      }).join('');
    } catch (err) {
      list.innerHTML = '<p class="admin-empty">加载失败：' + esc(err.message) + '</p>';
    }
  }

  /* ---------------- notes ---------------- */
  function renderNoteList() {
    var container = $('adminNoteList');
    if (!state.notes) return;
    var files = state.notes.files || {};
    var query = ($('adminNoteSearch').value || '').trim().toLowerCase();
    var groups = {};
    Object.keys(files).sort(cmp).forEach(function (key) {
      var f = files[key];
      if (query) {
        var hay = (key + ' ' + (f.title || '') + ' ' + (f.content || '')).toLowerCase();
        if (hay.indexOf(query) < 0) return;
      }
      var dir = f.dir || '';
      if (!groups[dir]) groups[dir] = [];
      groups[dir].push(key);
    });
    var dirs = Object.keys(groups).sort(cmp);
    var html = '';
    dirs.forEach(function (dir) {
      html += '<div class="list-group-title">' + (dir ? '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-folder"></use></svg>' + esc(dir) : '根目录') + '</div>';
      groups[dir].forEach(function (key) {
        var f = files[key];
        html += '<button type="button" class="list-item note-item' + (key === state.currentNoteKey ? ' active' : '') + '" data-note-key="' + esc(key) + '">' +
          '<span class="list-item-main"><strong>' + esc(f.title || stripExt(f.name || baseName(key))) + '</strong>' +
          '<span class="list-item-sub">' + esc(key) + '</span></span>' +
          '<span class="list-item-side">' + (Number(f.words) || 0) + ' 字</span></button>';
      });
    });
    container.innerHTML = html || '<p class="admin-empty">没有找到笔记</p>';
  }
  function updateNoteMeta() {
    var meta = $('noteEditorMeta');
    if (!meta) return;
    if (state.currentNoteKey && state.notes && state.notes.files && state.notes.files[state.currentNoteKey]) {
      var n = state.notes.files[state.currentNoteKey];
      meta.textContent = (state.noteDirty ? '有未保存的改动 · ' : '已发布 · ') +
        '最后修改 ' + (UI.formatDate(n.modifiedAt) || '未知') + ' · ' + (Number(n.words) || 0) + ' 字';
    } else {
      meta.textContent = state.noteDirty ? '新建笔记 · 有未保存的改动' : '或点击「新建」开始写';
    }
  }
  function updateNoteWordCount() {
    $('noteWordCount').textContent = countWords($('noteContent').value) + ' 字';
  }
  function renderMarkdownInto(el, md) {
    if (window.SiteMarkdown && typeof window.SiteMarkdown.mount === 'function') {
      window.SiteMarkdown.mount(el, md || '');
    } else {
      el.textContent = md || '';
    }
  }
  function setNoteMode(mode) {
    state.noteMode = mode;
    document.querySelectorAll('[data-note-mode]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-note-mode') === mode);
    });
    var isPreview = mode === 'preview';
    $('noteContent').hidden = isPreview;
    $('notePreview').hidden = !isPreview;
    if (isPreview) renderMarkdownInto($('notePreview'), $('noteContent').value);
  }
  function markNoteDirty() {
    if (!state.noteDirty) {
      state.noteDirty = true;
      updateNoteMeta();
    }
    updateNoteWordCount();
  }
  function selectNote(key, skipConfirm) {
    if (!state.notes || !state.notes.files || !state.notes.files[key]) return;
    if (state.noteDirty && !skipConfirm) {
      if (!confirm('当前笔记有未保存的改动，确定放弃吗？')) return;
    }
    var note = state.notes.files[key];
    state.currentNoteKey = key;
    state.noteDirty = false;
    $('noteDirInput').value = note.dir || dirName(key);
    $('noteFileInput').value = note.name || baseName(key);
    $('noteContent').value = note.content || '';
    $('noteEditorTitle').textContent = note.title || stripExt(note.name || baseName(key));
    $('noteDeleteBtn').hidden = false;
    setNoteMode('write');
    updateNoteWordCount();
    updateNoteMeta();
    renderNoteList();
  }
  function resetNoteEditor() {
    state.currentNoteKey = null;
    state.noteDirty = false;
    $('noteDirInput').value = '';
    $('noteFileInput').value = '';
    $('noteContent').value = '';
    $('noteEditorTitle').textContent = '新建笔记';
    $('noteDeleteBtn').hidden = true;
    setNoteMode('write');
    updateNoteWordCount();
    updateNoteMeta();
    renderNoteList();
  }
  function newNote() {
    if (state.noteDirty && !confirm('当前笔记有未保存的改动，确定放弃吗？')) return;
    resetNoteEditor();
    $('noteEditorTitle').textContent = '新建笔记';
    $('noteFileInput').focus();
  }
  async function saveNote() {
    if (state.saving) return;
    var path;
    try {
      path = normalizeNotePath($('noteDirInput').value, $('noteFileInput').value);
    } catch (err) {
      UI.toast(err.message);
      return;
    }
    var oldKey = state.currentNoteKey;
    if (!(oldKey && oldKey === path) && state.notes.files[path]) {
      UI.toast('这个路径已经有笔记了：' + path);
      return;
    }
    var content = $('noteContent').value;
    state.saving = true;
    updateSavingUI(true);
    var backup = JSON.stringify(state.notes);
    try {
      var message = oldKey
        ? (oldKey === path ? 'Update note: ' + path : 'Rename note ' + oldKey + ' -> ' + path)
        : 'Add note: ' + path;
      if (oldKey && oldKey !== path) delete state.notes.files[oldKey];
      state.notes.files[path] = buildNoteRecord(path, content);
      var text = serializeNotes();
      await saveRemoteFile('assets/data/notes.js', text, message);
      state.currentNoteKey = path;
      state.noteDirty = false;
      $('noteEditorTitle').textContent = state.notes.files[path].title;
      $('noteDeleteBtn').hidden = false;
      updateNoteMeta();
      renderNoteList();
      updateStats();
      setGlobalHint('已发布笔记「' + state.notes.files[path].title + '」· 等待 GitHub Pages 更新', false);
      UI.toast('已发布笔记「' + state.notes.files[path].title + '」，约 1 分钟后线上生效');
    } catch (err) {
      state.notes = JSON.parse(backup);
      updateStats();
      setGlobalHint('发布失败：' + err.message, false);
      UI.toast('发布失败：' + err.message, 4200);
    } finally {
      state.saving = false;
      updateSavingUI(false);
    }
  }
  async function deleteNote() {
    var key = state.currentNoteKey;
    if (!key || !state.notes || !state.notes.files || !state.notes.files[key]) return;
    if (state.saving) return;
    var title = state.notes.files[key].title || key;
    if (!confirm('确定删除笔记「' + title + '」并发布吗？删除后线上也会移除，且无法撤销。')) return;
    state.saving = true;
    updateSavingUI(true);
    var backup = JSON.stringify(state.notes);
    try {
      delete state.notes.files[key];
      var text = serializeNotes();
      await saveRemoteFile('assets/data/notes.js', text, 'Delete note: ' + key);
      state.currentNoteKey = null;
      state.noteDirty = false;
      var keys = Object.keys(state.notes.files || {}).sort(cmp);
      if (keys.length) selectNote(keys[0], true);
      else resetNoteEditor();
      renderNoteList();
      updateStats();
      setGlobalHint('已删除笔记「' + title + '」', false);
      UI.toast('已删除笔记「' + title + '」并发布');
    } catch (err) {
      state.notes = JSON.parse(backup);
      updateStats();
      setGlobalHint('删除失败：' + err.message, false);
      UI.toast('删除失败：' + err.message, 4200);
    } finally {
      state.saving = false;
      updateSavingUI(false);
    }
  }

  /* ---------------- resources ---------------- */
  function renderResources() {
    if (!state.resources) return;
    var files = state.resources.files || {};
    var query = ($('resSearch').value || '').trim().toLowerCase();
    var keys = Object.keys(files).sort(cmp).filter(function (key) {
      if (!query) return true;
      var f = files[key] || {};
      return (key + ' ' + (f.title || '') + ' ' + (f.name || '')).toLowerCase().indexOf(query) >= 0;
    });
    var html = keys.map(function (key) {
      var f = files[key];
      var url = f.url || ('resources/' + encodePath(key));
      return '<div class="list-item resource-item">' +
        '<span class="list-item-main"><strong>' + esc(f.title || stripExt(f.name || baseName(key))) + '</strong>' +
        '<span class="list-item-sub">' + esc(key) + ' · ' + esc(UI.formatSize(f.size)) + ' · ' + esc(UI.formatDate(f.modifiedAt)) + '</span></span>' +
        '<span class="list-item-actions">' +
        '<a class="btn btn-ghost btn-sm" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">查看</a>' +
        '<button class="btn btn-ghost btn-sm danger" type="button" data-res-delete="' + esc(key) + '">删除</button>' +
        '</span></div>';
    }).join('');
    $('resList').innerHTML = html || '<p class="admin-empty">还没有资源文件</p>';
    $('resCountPill').textContent = String(Object.keys(files).length);
  }
  function renderPending() {
    var list = state.pendingFiles;
    if (!list.length) {
      $('resPendingList').innerHTML = '<p class="admin-empty">还没选择文件</p>';
      $('resUploadBtn').disabled = true;
      return;
    }
    $('resPendingList').innerHTML = list.map(function (f, i) {
      return '<span class="pending-item">' +
        '<span class="pending-name" title="' + esc(f.name) + '">' + esc(f.name) + '</span>' +
        '<span class="pending-size">' + esc(UI.formatSize(f.size)) + '</span>' +
        '<button class="pending-remove" type="button" data-remove-pending="' + i + '" aria-label="移除 ' + esc(f.name) + '">' +
        '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-close"></use></svg></button>' +
        '</span>';
    }).join('');
    $('resUploadBtn').disabled = state.saving || !list.length;
  }
  function normalizeResourceFolder(raw) {
    var s = String(raw || '').trim().replace(/\\/g, '/');
    s = s.replace(/^resources\/+/i, '').replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/');
    if (!s) return '';
    var segs = s.split('/').map(function (x) { return x.trim(); });
    if (segs.some(function (x) { return !x || x === '.' || x === '..'; })) throw new Error('目标文件夹路径不合法。');
    if (segs.some(function (x) { return x.toLowerCase() === 'assets'; })) throw new Error('资源不能放在 assets 文件夹里。');
    return segs.join('/');
  }
  async function deleteResource(key) {
    if (!state.resources || !state.resources.files || !state.resources.files[key]) return;
    if (state.saving) return;
    if (!confirm('确定删除资源「' + key + '」吗？\n会同时从 GitHub 仓库移除文件，且无法撤销。')) return;
    state.saving = true;
    updateSavingUI(true);
    var backup = JSON.stringify(state.resources);
    try {
      delete state.resources.files[key];
      state.resources.tree = rebuildTree(state.resources.tree, 'resources', state.resources.files, '资源');
      await saveRemoteFile('assets/data/resources.js', serializeResources(), 'Remove resource entry: ' + key);
      try {
        var sha = await getRemoteSha('resources/' + key);
        if (sha) await deleteRemoteFile('resources/' + key, sha, 'Delete resource file: ' + key);
        UI.toast('已删除资源「' + key + '」');
        setGlobalHint('已删除资源「' + key + '」', false);
      } catch (err2) {
        UI.toast('资源数据已更新，但文件删除失败：' + err2.message, 4200);
        setGlobalHint('资源数据已更新，但文件删除失败', false);
      }
      renderResources();
      updateStats();
    } catch (err) {
      state.resources = JSON.parse(backup);
      updateStats();
      setGlobalHint('删除失败：' + err.message, false);
      UI.toast('删除失败：' + err.message, 4200);
    } finally {
      state.saving = false;
      updateSavingUI(false);
    }
  }
  async function uploadResources() {
    if (state.saving || !state.pendingFiles.length) return;
    var folder;
    try {
      folder = normalizeResourceFolder($('resFolderInput').value);
    } catch (err) {
      UI.toast(err.message);
      return;
    }
    var conflicts = state.pendingFiles.filter(function (f) {
      var key = folder ? folder + '/' + f.name : f.name;
      return state.resources.files && state.resources.files[key];
    });
    if (conflicts.length && !confirm('有 ' + conflicts.length + ' 个同名文件已存在，上传会覆盖它们，继续吗？')) return;
    if (state.pendingFiles.some(function (f) { return f.size > 50 * 1024 * 1024; })) {
      UI.toast('单个文件不能超过 50MB，大文件建议直接用 Git 上传。', 4200);
      return;
    }
    state.saving = true;
    updateSavingUI(true);
    var statusEl = $('resUploadStatus');
    statusEl.hidden = false;
    var uploaded = [];
    var dataSaved = false;
    try {
      for (var i = 0; i < state.pendingFiles.length; i++) {
        var file = state.pendingFiles[i];
        var key = folder ? folder + '/' + file.name : file.name;
        statusEl.textContent = '正在上传 ' + (i + 1) + '/' + state.pendingFiles.length + '：' + file.name + '…';
        var buf = await file.arrayBuffer();
        var content = bytesToBase64(new Uint8Array(buf));
        var sha = await getRemoteSha('resources/' + key);
        var payload = { message: 'Upload resource: ' + key, content: content, branch: BRANCH };
        if (sha) payload.sha = sha;
        await api('PUT', contentsPath('resources/' + key), payload);
        var dir = dirName(key);
        if (!state.resources.files) state.resources.files = {};
        state.resources.files[key] = {
          name: file.name,
          title: stripExt(file.name),
          dir: dir,
          size: file.size,
          modifiedAt: new Date().toISOString(),
          url: 'resources/' + encodePath(key)
        };
        uploaded.push(key);
      }
      statusEl.textContent = '正在更新资源目录…';
      state.resources.tree = rebuildTree(state.resources.tree, 'resources', state.resources.files, '资源');
      await saveRemoteFile('assets/data/resources.js', serializeResources(), 'Update resources data');
      dataSaved = true;
      state.pendingFiles = [];
      $('resFileInput').value = '';
      statusEl.hidden = true;
      statusEl.textContent = '';
      renderPending();
      renderResources();
      updateStats();
      setGlobalHint('已上传 ' + uploaded.length + ' 个资源文件 · 等待 GitHub Pages 更新', false);
      UI.toast('已上传 ' + uploaded.length + ' 个文件，约 1 分钟后生效');
    } catch (err) {
      if (uploaded.length && !dataSaved) {
        try {
          state.resources.tree = rebuildTree(state.resources.tree, 'resources', state.resources.files, '资源');
          await saveRemoteFile('assets/data/resources.js', serializeResources(), 'Update resources data');
          dataSaved = true;
        } catch (e2) { /* keep pending list intact */ }
      }
      if (dataSaved && uploaded.length) {
        state.pendingFiles = state.pendingFiles.slice(uploaded.length);
      }
      renderPending();
      renderResources();
      updateStats();
      statusEl.hidden = true;
      statusEl.textContent = '';
      setGlobalHint('上传失败：' + err.message, false);
      UI.toast('上传失败：' + err.message, 4200);
    } finally {
      state.saving = false;
      updateSavingUI(false);
    }
  }

  /* ---------------- about ---------------- */
  function renderAbout() {
    $('aboutEditor').value = state.about || '';
    updateAboutWordCount();
    updateAboutMeta();
    setAboutMode('write');
  }
  function updateAboutWordCount() {
    $('aboutWordCount').textContent = countWords($('aboutEditor').value) + ' 字';
  }
  function updateAboutMeta() {
    $('aboutMeta').textContent = state.aboutDirty
      ? '有未保存的改动 · 保存会更新 about.md'
      : '编辑 about.md，保存后关于页会直接读取这份内容。';
  }
  function setAboutMode(mode) {
    state.aboutMode = mode;
    document.querySelectorAll('[data-about-mode]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-about-mode') === mode);
    });
    var isPreview = mode === 'preview';
    $('aboutEditor').hidden = isPreview;
    $('aboutPreview').hidden = !isPreview;
    if (isPreview) renderMarkdownInto($('aboutPreview'), $('aboutEditor').value);
  }
  function markAboutDirty() {
    if (!state.aboutDirty) {
      state.aboutDirty = true;
      updateAboutMeta();
    }
    updateAboutWordCount();
  }
  async function saveAbout() {
    if (state.saving) return;
    var text = $('aboutEditor').value;
    state.saving = true;
    updateSavingUI(true);
    try {
      await saveRemoteFile('about.md', text, 'Update about page');
      state.about = text;
      state.aboutDirty = false;
      updateAboutMeta();
      updateStats();
      setGlobalHint('已发布「关于我」· 等待 GitHub Pages 更新', false);
      UI.toast('已发布「关于我」，约 1 分钟后线上生效');
    } catch (err) {
      setGlobalHint('发布失败：' + err.message, false);
      UI.toast('发布失败：' + err.message, 4200);
    } finally {
      state.saving = false;
      updateSavingUI(false);
    }
  }
  function resetAbout() {
    if (state.aboutDirty && !confirm('放弃对「关于我」的未保存改动？')) return;
    $('aboutEditor').value = state.about || '';
    state.aboutDirty = false;
    updateAboutWordCount();
    updateAboutMeta();
    if (state.aboutMode === 'preview') renderMarkdownInto($('aboutPreview'), state.about || '');
  }

  /* ---------------- events ---------------- */
  $('authForm').addEventListener('submit', function (e) {
    e.preventDefault();
    connect();
  });
  $('togglePassword').addEventListener('click', function () {
    var input = $('passwordInput');
    var show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    $('togglePassword').textContent = show ? '隐藏' : '显示';
  });
  $('logoutBtn').addEventListener('click', logout);
  $('changePasswordBtn').addEventListener('click', openPasswordModal);
  $('passwordModalClose').addEventListener('click', closePasswordModal);
  $('passwordCancelBtn').addEventListener('click', closePasswordModal);
  $('passwordModal').addEventListener('click', function (e) {
    if (e.target === $('passwordModal')) closePasswordModal();
  });
  $('passwordForm').addEventListener('submit', submitPasswordChange);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('passwordModal').hidden) closePasswordModal();
  });
  document.querySelectorAll('.aside-link').forEach(function (btn) {
    btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-tab')); });
  });
  document.querySelectorAll('[data-goto]').forEach(function (btn) {
    btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-goto')); });
  });
  $('refreshCommitsBtn').addEventListener('click', loadCommits);

  $('adminNoteSearch').addEventListener('input', renderNoteList);
  $('newNoteBtn').addEventListener('click', newNote);
  $('adminNoteList').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-note-key]') : null;
    if (btn) selectNote(btn.getAttribute('data-note-key'));
  });
  $('noteDirInput').addEventListener('input', markNoteDirty);
  $('noteFileInput').addEventListener('input', markNoteDirty);
  $('noteContent').addEventListener('input', markNoteDirty);
  document.querySelectorAll('[data-note-mode]').forEach(function (btn) {
    btn.addEventListener('click', function () { setNoteMode(btn.getAttribute('data-note-mode')); });
  });
  $('noteSaveBtn').addEventListener('click', saveNote);
  $('noteDeleteBtn').addEventListener('click', deleteNote);

  $('aboutEditor').addEventListener('input', markAboutDirty);
  document.querySelectorAll('[data-about-mode]').forEach(function (btn) {
    btn.addEventListener('click', function () { setAboutMode(btn.getAttribute('data-about-mode')); });
  });
  $('aboutSaveBtn').addEventListener('click', saveAbout);
  $('aboutResetBtn').addEventListener('click', resetAbout);

  $('resFileInput').addEventListener('change', function (e) {
    var files = Array.prototype.slice.call(e.target.files || []);
    files.forEach(function (f) {
      var name = String(f.name || '').replace(/[\\/:]/g, '_').trim();
      if (!name || name === '.' || name === '..') return;
      state.pendingFiles.push({ name: name, size: f.size, file: f });
    });
    e.target.value = '';
    renderPending();
  });
  $('resPendingList').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-remove-pending]') : null;
    if (!btn) return;
    var idx = Number(btn.getAttribute('data-remove-pending'));
    if (Number.isFinite(idx)) {
      state.pendingFiles.splice(idx, 1);
      renderPending();
    }
  });
  $('resUploadBtn').addEventListener('click', uploadResources);
  $('resSearch').addEventListener('input', renderResources);
  $('resList').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-res-delete]') : null;
    if (btn) deleteResource(btn.getAttribute('data-res-delete'));
  });

  window.addEventListener('hashchange', function () {
    if ($('appView').hidden) return;
    var tab = readHashTab();
    if (tab) switchTab(tab);
  });
  window.addEventListener('beforeunload', function (e) {
    if (state.noteDirty || state.aboutDirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  document.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey || e.metaKey) || String(e.key).toLowerCase() !== 's') return;
    if ($('appView').hidden) return;
    e.preventDefault();
    var active = readHashTab() || 'overview';
    if (active === 'notes' && !state.saving) saveNote();
    else if (active === 'about' && !state.saving) saveAbout();
  });

  /* ---------------- boot ---------------- */
  async function autoLogin() {
    if (!window.ADMIN_CONFIG) {
      showAuthError('后台还没有配置管理员凭据，请先部署 assets/admin-config.js。');
      return;
    }
    var saved = sessionStorage.getItem(TOKEN_SESSION) || localStorage.getItem(TOKEN_LOCAL) || '';
    if (!saved) return;
    try {
      var user = await api('GET', '/user', null, saved);
      if (!user || String(user.login || '').toLowerCase() !== OWNER) throw new Error('invalid');
      state.token = saved;
      await enterApp(user);
    } catch (err) {
      if (err.status === 401 || err.message === 'invalid') {
        sessionStorage.removeItem(TOKEN_SESSION);
        localStorage.removeItem(TOKEN_LOCAL);
        showAuthError('登录状态已失效，请重新输入密码。');
      } else {
        showAuthError('自动登录失败：' + err.message);
      }
    }
  }
  autoLogin();
})();
