/* suao77 inline site admin — login on double-click avatar, edit directly in normal pages */
(function () {
  'use strict';

  var OWNER = 'suao77';
  var REPO = 'suao77.github.io';
  var BRANCH = 'main';
  var API = 'https://api.github.com';
  var TOKEN_SESSION = 'suao77-admin-token';
  var TOKEN_LOCAL = 'suao77-admin-token-remember';
  var KDF_ITERATIONS = 310000;
  var FILE_LIMIT = 50 * 1024 * 1024;
  var UI = window.SiteUI || {
    escapeHtml: function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); },
    formatSize: function (b) { return b + ' B'; },
    formatDate: function (d) { return String(d || '').slice(0, 10); },
    toast: function (m) { try { window.alert(m); } catch (e) {} }
  };
  var state = {
    token: '',
    active: false,
    resolved: false,
    editor: null,
    pendingUploadFiles: [],
    busy: false,
    cacheWrites: Promise.resolve()
  };
  var SHA_KEY = 'suao77-admin-file-shas';
  var shaStore = {};
  try { shaStore = JSON.parse(localStorage.getItem(SHA_KEY) || '{}') || {}; } catch (e) { shaStore = {}; }
  function rememberSha(path, sha) {
    if (!path) return;
    if (sha) shaStore[path] = sha; else delete shaStore[path];
    try { localStorage.setItem(SHA_KEY, JSON.stringify(shaStore)); } catch (e) {}
  }
  function knownSha(path) { return shaStore[path] || ''; }

  /* ---------------- utilities ---------------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) { return UI.escapeHtml(s == null ? '' : s); }
  function trim(s) { return String(s == null ? '' : s).trim(); }
  function encodePath(p) { return String(p || '').split('/').map(encodeURIComponent).join('/'); }
  function stripExt(n) { return String(n || '').replace(/\.[^.]+$/, ''); }
  function baseName(p) { return String(p || '').split('/').pop(); }
  function dirName(p) { var s = String(p || ''); var i = s.lastIndexOf('/'); return i < 0 ? '' : s.slice(0, i); }
  function bytesToBase64(bytes) {
    var bin = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }
  function base64ToBytes(b64) {
    var bin = atob(String(b64 || '').replace(/\s+/g, ''));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function utf8ToBase64(text) { return bytesToBase64(new TextEncoder().encode(String(text == null ? '' : text))); }
  function base64ToUtf8(b64) { return new TextDecoder().decode(base64ToBytes(b64)); }
  function isActive() { return state.active; }
  function emit(reason) {
    try {
      document.dispatchEvent(new CustomEvent('siteadmin:change', { detail: { active: state.active, reason: reason || '' } }));
    } catch (e) {
      try {
        var ev = document.createEvent('Event');
        ev.initEvent('siteadmin:change', true, true);
        document.dispatchEvent(ev);
      } catch (e2) {}
    }
    renderPageControls();
  }

  /* ---------------- local Cache Storage sync ----------------
     The service worker is cache-first for everything (low traffic).
     After a successful admin save we write the new content straight into
     the local caches, so the reloaded page shows the edit immediately
     without waiting for the GitHub Pages rebuild. */
  function mimeFor(path) {
    var p = String(path || '').toLowerCase();
    if (/\.m?js$/.test(p)) return 'application/javascript; charset=utf-8';
    if (/\.css$/.test(p)) return 'text/css; charset=utf-8';
    if (/\.md$/.test(p)) return 'text/markdown; charset=utf-8';
    if (/\.json$/.test(p)) return 'application/json; charset=utf-8';
    if (/\.html?$/.test(p)) return 'text/html; charset=utf-8';
    if (/\.svg$/.test(p)) return 'image/svg+xml';
    if (/\.png$/.test(p)) return 'image/png';
    if (/\.jpe?g$/.test(p)) return 'image/jpeg';
    if (/\.webp$/.test(p)) return 'image/webp';
    if (/\.gif$/.test(p)) return 'image/gif';
    if (/\.pdf$/.test(p)) return 'application/pdf';
    if (/\.txt$/.test(p)) return 'text/plain; charset=utf-8';
    return 'application/octet-stream';
  }
  function cacheUrlFor(path) {
    return new URL('/' + String(path || '').replace(/^\/+/, ''), location.origin).href;
  }
  function cacheKeysReady() {
    var ready = ('serviceWorker' in navigator && navigator.serviceWorker && navigator.serviceWorker.ready)
      ? navigator.serviceWorker.ready.catch(function () {}) : Promise.resolve();
    return ready.then(function () { return caches.keys(); });
  }
  function cachePut(path, body) {
    if (!('caches' in window)) return Promise.resolve();
    var url = cacheUrlFor(path);
    var mime = mimeFor(path);
    return cacheKeysReady().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return caches.open(key).then(function (cache) {
          var resp = new Response(body, { status: 200, headers: { 'Content-Type': mime, 'X-Admin-Local': String(Date.now()) } });
          return cache.put(url, resp);
        });
      }));
    }).catch(function () {});
  }
  function cacheDelete(path) {
    if (!('caches' in window)) return Promise.resolve();
    var url = cacheUrlFor(path);
    return cacheKeysReady().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return caches.open(key).then(function (cache) { return cache.delete(url); });
      }));
    }).catch(function () {});
  }
  function queueCachePut(path, body) {
    var job = function () { return cachePut(path, body); };
    state.cacheWrites = state.cacheWrites.then(job, job);
    return state.cacheWrites;
  }
  function queueCacheDelete(path) {
    var job = function () { return cacheDelete(path); };
    state.cacheWrites = state.cacheWrites.then(job, job);
    return state.cacheWrites;
  }

  /* ---------------- crypto / config ---------------- */
  function decryptToken(password) {
    var cfg = window.ADMIN_CONFIG;
    if (!cfg || !cfg.salt || !cfg.iv || !cfg.ciphertext) {
      return Promise.reject(new Error('管理员配置缺失'));
    }
    if (!window.crypto || !window.crypto.subtle) {
      return Promise.reject(new Error('当前环境不支持加密，请用 https 或 localhost 访问'));
    }
    var enc = new TextEncoder();
    return window.crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveKey'])
      .then(function (baseKey) {
        return window.crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: base64ToBytes(cfg.salt), iterations: cfg.iterations || KDF_ITERATIONS, hash: 'SHA-256' },
          baseKey, { name: 'AES-GCM', length: 256 }, false, ['decrypt']
        );
      })
      .then(function (key) {
        return window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64ToBytes(cfg.iv) }, key, base64ToBytes(cfg.ciphertext));
      })
      .then(function (buf) { return new TextDecoder().decode(buf); });
  }

  function encryptToken(token, password) {
    if (!window.crypto || !window.crypto.subtle) return Promise.reject(new Error('当前环境不支持加密'));
    var enc = new TextEncoder();
    var salt = window.crypto.getRandomValues(new Uint8Array(16));
    var iv = window.crypto.getRandomValues(new Uint8Array(12));
    return window.crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveKey'])
      .then(function (baseKey) {
        return window.crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: salt, iterations: KDF_ITERATIONS, hash: 'SHA-256' },
          baseKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt']
        );
      })
      .then(function (key) {
        return window.crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, enc.encode(String(token)));
      })
      .then(function (buf) {
        var cfg = {
          v: 1, owner: OWNER, repo: REPO, branch: BRANCH, kdf: 'PBKDF2-SHA256', iterations: KDF_ITERATIONS,
          salt: bytesToBase64(salt), iv: bytesToBase64(iv), ciphertext: bytesToBase64(new Uint8Array(buf))
        };
        return 'window.ADMIN_CONFIG = ' + JSON.stringify(cfg) + ';\n';
      });
  }

  /* ---------------- GitHub API ---------------- */
  function ghRequest(method, path, body, token) {
    var tk = token === undefined ? state.token : token;
    var headers = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json'
    };
    if (tk) headers.Authorization = 'Bearer ' + tk;
    return fetch(API + path, {
      method: method,
      headers: headers,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) {}
        if (!res.ok) {
          var msg = (data && data.message) || ('HTTP ' + res.status);
          if (res.status === 401) msg = '登录状态已失效，请重新登录';
          var err = new Error(msg);
          err.status = res.status;
          throw err;
        }
        if (method !== 'GET' && data && data.commit && data.commit.sha) {
          state.lastMutationCommit = data.commit.sha;
        }
        return data;
      });
    });
  }
  function contentsPath(path) { return '/repos/' + OWNER + '/' + REPO + '/contents/' + encodePath(path); }
  function getRemoteFile(path) {
    return ghRequest('GET', contentsPath(path) + '?ref=' + encodeURIComponent(BRANCH) + '&t=' + Date.now()).then(function (d) {
      rememberSha(path, d && d.sha);
      return { content: base64ToUtf8(d.content || ''), sha: d.sha || '' };
    });
  }
  function getRemoteSha(path) {
    return ghRequest('GET', contentsPath(path) + '?ref=' + encodeURIComponent(BRANCH) + '&t=' + Date.now()).then(function (d) {
      rememberSha(path, d && d.sha);
      return d.sha || null;
    }, function (err) {
      if (err && err.status === 404) { rememberSha(path, ''); return null; }
      throw err;
    });
  }
  function putContent(path, base64, message, sha) {
    var body = { message: message || ('Update ' + path), content: base64, branch: BRANCH };
    if (sha) body.sha = sha;
    return ghRequest('PUT', contentsPath(path), body).catch(function (err) {
      if (sha && err && (err.status === 409 || err.status === 422)) {
        return getRemoteSha(path).then(function (fresh) {
          var body2 = { message: message || ('Update ' + path), content: base64, branch: BRANCH };
          if (fresh) body2.sha = fresh;
          return ghRequest('PUT', contentsPath(path), body2);
        });
      }
      throw err;
    }).then(function (res) {
      if (res && res.content && res.content.sha) rememberSha(path, res.content.sha);
      return res;
    });
  }
  function saveRemoteFile(path, text, message) {
    var known = knownSha(path);
    var b64 = utf8ToBase64(text);
    var p = known ? putContent(path, b64, message, known) : getRemoteSha(path).then(function (sha) { return putContent(path, b64, message, sha); });
    return p.then(function (res) {
      return queueCachePut(path, text).then(function () { return res; });
    });
  }
  function deleteRemoteFile(path, message) {
    function doDelete(sha) {
      if (!sha) return null;
      return ghRequest('DELETE', contentsPath(path), { message: message || ('Delete ' + path), sha: sha, branch: BRANCH }).then(function (res) {
        rememberSha(path, '');
        return res;
      });
    }
    var known = knownSha(path);
    var p = known ? doDelete(known).catch(function (err) {
      if (err && (err.status === 409 || err.status === 422)) return getRemoteSha(path).then(doDelete);
      throw err;
    }) : getRemoteSha(path).then(doDelete);
    return p.then(function (res) {
      if (!res) return res;
      return queueCacheDelete(path).then(function () { return res; });
    });
  }
  function uploadBinaryFile(path, bytes, message) {
    var known = knownSha(path);
    var b64 = bytesToBase64(bytes);
    var p = known ? putContent(path, b64, message, known) : getRemoteSha(path).then(function (sha) { return putContent(path, b64, message, sha); });
    return p.then(function (res) {
      return queueCachePut(path, bytes).then(function () { return res; });
    });
  }
  function validateToken(token) {
    return ghRequest('GET', '/user', null, token).then(function (u) {
      if (!u || String(u.login || '').toLowerCase() !== OWNER) throw new Error('令牌不属于 ' + OWNER);
      return u;
    });
  }

  /* ---------------- data serialization ---------------- */
  function parseDataJs(text, globalName) {
    var marker = 'window.' + globalName;
    var idx = String(text || '').indexOf(marker);
    if (idx < 0) throw new Error('数据文件格式无法识别');
    var eq = String(text).indexOf('=', idx);
    if (eq < 0) throw new Error('数据文件格式无法识别');
    var json = String(text).slice(eq + 1).trim();
    if (json.charAt(json.length - 1) === ';') json = json.slice(0, -1);
    return JSON.parse(json);
  }
  function serializeNotes(data) {
    return '/* generated by suao77 admin */\nwindow.SITE_NOTES = ' + JSON.stringify(data) + ';\n';
  }
  function serializeResources(data) {
    return '/* generated by suao77 admin */\nwindow.SITE_RESOURCES = ' + JSON.stringify(data) + ';\n';
  }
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
  function buildNoteRecord(path, content) {
    var name = baseName(path);
    var txt = plainText(content);
    return {
      title: stripExt(name),
      name: name,
      dir: dirName(path),
      content: content,
      excerpt: txt.slice(0, 110),
      words: countWords(content),
      modifiedAt: new Date().toISOString(),
      size: new Blob([content]).size
    };
  }
  function rebuildTree(filesMap, type, rootName, folders) {
    var root = { type: 'dir', name: rootName, path: '', children: [] };
    function ensureDir(path) {
      var cur = root;
      var acc = '';
      normalizeFolderPath(path).split('/').filter(Boolean).forEach(function (name) {
        acc = acc ? acc + '/' + name : name;
        var found = null;
        for (var i = 0; i < cur.children.length; i++) {
          if (cur.children[i].type === 'dir' && cur.children[i].name === name) { found = cur.children[i]; break; }
        }
        if (!found) {
          found = { type: 'dir', name: name, path: acc, children: [] };
          cur.children.push(found);
        }
        cur = found;
      });
      return cur;
    }
    Object.keys(filesMap).sort().forEach(function (key) {
      var f = filesMap[key] || {};
      var dir = ensureDir(dirName(key));
      dir.children.push({ type: 'file', name: f.name || baseName(key), title: f.title || stripExt(baseName(key)), path: key });
    });
    (folders || []).forEach(function (p) { if (normalizeFolderPath(p)) ensureDir(p); });
    (function sortNode(node) {
      if (!node.children) return;
      node.children.sort(function (a, b) {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
        return String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN', { numeric: true, sensitivity: 'base' });
      });
      node.children.forEach(sortNode);
    })(root);
    return root;
  }
  function normalizeNotePath(dir, file) {
    var segs = String(dir || '').replace(/\\/g, '/').split('/').map(trim).filter(Boolean);
    var name = trim(file).replace(/\\/g, '/');
    if (name.indexOf('/') >= 0) {
      var parts = name.split('/');
      name = parts.pop();
      segs = segs.concat(parts.map(trim).filter(Boolean));
    }
    if (!name) throw new Error('请填写笔记文件名');
    if (!/\.md$/i.test(name)) name += '.md';
    segs = segs.filter(function (s) { return s && s !== '.' && s !== '..'; });
    if (name === '.' || name === '..' || name.indexOf('\0') >= 0) throw new Error('文件名不合法');
    return segs.concat([name]).join('/');
  }
  function normalizeResourceFolder(raw) {
    return String(raw || '').replace(/\\/g, '/').split('/').map(trim).filter(function (s) { return s && s !== '.' && s !== '..' && s.indexOf('\0') < 0; }).join('/');
  }
  function normalizeFolderPath(raw) { return normalizeResourceFolder(raw); }
  function cleanFolderList(list) {
    var out = [];
    function add(p) {
      p = normalizeFolderPath(p);
      if (!p) return;
      var acc = '';
      p.split('/').forEach(function (s) {
        acc = acc ? acc + '/' + s : s;
        if (out.indexOf(acc) < 0) out.push(acc);
      });
    }
    (list || []).forEach(add);
    return out.sort(function (a, b) { return a.localeCompare(b, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' }); });
  }
  function foldersOf(data) {
    if (!Array.isArray(data.folders)) {
      var arr = [];
      (function walk(node) {
        if (!node || node.type !== 'dir') return;
        if (node.path) arr.push(node.path);
        (node.children || []).forEach(walk);
      })(data.tree);
      data.folders = cleanFolderList(arr);
    } else {
      data.folders = cleanFolderList(data.folders);
    }
    return data.folders;
  }
  function finalizeData(data, type) {
    var files = data.files || {};
    var dirs = (data.folders || []).slice();
    Object.keys(files).forEach(function (k) {
      var d = dirName(k);
      if (d) dirs.push(d);
      if (files[k] && Object.prototype.hasOwnProperty.call(files[k], 'private')) delete files[k].private;
    });
    data.folders = cleanFolderList(dirs);
    data.generatedAt = new Date().toISOString();
    if (type === 'notes') {
      data.rootName = data.rootName || '学习笔记';
      data.noteCount = Object.keys(files).length;
    } else if (type === 'resources') {
      data.rootName = data.rootName || '资源';
    }
    data.tree = rebuildTree(files, type, data.rootName, data.folders);
    return data;
  }
  function loadDataFile(kind) {
    var path = kind === 'notes' ? 'assets/data/notes.js' : 'assets/data/resources.js';
    var globalName = kind === 'notes' ? 'SITE_NOTES' : 'SITE_RESOURCES';
    return getRemoteFile(path).then(function (f) {
      var data = parseDataJs(f.content, globalName);
      data.files = data.files || {};
      foldersOf(data);
      return { data: data, sha: f.sha };
    });
  }
  function saveDataFile(kind, data, message) {
    if (kind === 'notes') return saveRemoteFile('assets/data/notes.js', serializeNotes(data), message || 'Update notes data');
    return saveRemoteFile('assets/data/resources.js', serializeResources(data), message || 'Update resources data');
  }
  function getRemoteBytes(path) {
    return ghRequest('GET', contentsPath(path) + '?ref=' + encodeURIComponent(BRANCH) + '&t=' + Date.now()).then(function (d) {
      return ghRequest('GET', '/repos/' + OWNER + '/' + REPO + '/git/blobs/' + d.sha);
    }).then(function (b) {
      if (b.encoding === 'base64') return base64ToBytes(b.content || '');
      return base64ToBytes(String(b.content || ''));
    });
  }
  function keysUnderFolder(filesMap, folder) {
    folder = normalizeFolderPath(folder);
    return Object.keys(filesMap || {}).filter(function (k) {
      var d = dirName(k);
      return d === folder || d.indexOf(folder + '/') === 0;
    });
  }
  function currentHashDir() {
    var raw = location.hash.replace(/^#\/?/, '');
    if (!raw) return '';
    try { return decodeURIComponent(raw); } catch (e) { return raw; }
  }

  /* ---------------- modals ---------------- */
  function ensureModals() {
    if ($('saLoginModal')) return;
    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<div class="sa-modal" id="saLoginModal" role="dialog" aria-modal="true" aria-labelledby="saLoginTitle" hidden>' +
        '<form class="sa-modal-card sa-login-card" id="saLoginForm" novalidate>' +
          '<div class="sa-modal-head">' +
            '<div><p class="eyebrow">Admin</p><h2 id="saLoginTitle">管理员登录</h2></div>' +
            '<button class="sa-x" type="button" data-sa-close="login" aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-close"></use></svg></button>' +
          '</div>' +
          '<p class="sa-desc">输入管理员密码后，可以直接在页面上编辑笔记、资源和关于我，保存后会自动发布到线上。</p>' +
          '<label class="sa-field"><span>管理员密码</span>' +
            '<span class="sa-pass-wrap"><input id="saPassword" type="password" autocomplete="current-password" placeholder="请输入密码" required><button class="sa-pass-eye" type="button" id="saPassEye">显示</button></span>' +
          '</label>' +
          '<label class="sa-remember"><input type="checkbox" id="saRemember" checked><span>在这个浏览器上记住登录状态</span></label>' +
          '<p class="sa-error" id="saLoginError" hidden></p>' +
          '<div class="sa-modal-actions"><button class="sa-btn sa-btn-primary sa-btn-block" id="saLoginSubmit" type="submit">登录</button></div>' +
        '</form>' +
      '</div>' +
      '<div class="sa-modal" id="saPasswordModal" role="dialog" aria-modal="true" aria-labelledby="saPasswordTitle" hidden>' +
        '<form class="sa-modal-card sa-login-card" id="saPasswordForm" novalidate>' +
          '<div class="sa-modal-head">' +
            '<div><p class="eyebrow">Admin</p><h2 id="saPasswordTitle">修改管理员密码</h2></div>' +
            '<button class="sa-x" type="button" data-sa-close="password" aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-close"></use></svg></button>' +
          '</div>' +
          '<p class="sa-desc">新密码会写进站点的加密配置，下次用新密码登录。</p>' +
          '<label class="sa-field"><span>新密码（至少 6 位）</span><input id="saNewPassword" type="password" autocomplete="new-password" required></label>' +
          '<label class="sa-field" style="margin-top:10px"><span>确认新密码</span><input id="saNewPassword2" type="password" autocomplete="new-password" required></label>' +
          '<p class="sa-error" id="saPasswordError" hidden></p>' +
          '<div class="sa-modal-actions"><button class="sa-btn" type="button" data-sa-close="password">取消</button><button class="sa-btn sa-btn-primary" id="saPasswordSubmit" type="submit">保存新密码</button></div>' +
        '</form>' +
      '</div>' +
      '<div class="sa-modal" id="saFolderModal" role="dialog" aria-modal="true" aria-labelledby="saFolderTitle" hidden>' +
        '<form class="sa-modal-card sa-login-card" id="saFolderForm" novalidate>' +
          '<div class="sa-modal-head">' +
            '<div><p class="eyebrow" id="saFolderKicker">Folder</p><h2 id="saFolderTitle">文件夹</h2></div>' +
            '<button class="sa-x" type="button" data-sa-close="folder" aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-close"></use></svg></button>' +
          '</div>' +
          '<p class="sa-desc" id="saFolderDesc"></p>' +
          '<label class="sa-field" style="margin-top:14px"><span id="saFolderLabel">文件夹名称</span><input id="saFolderInput" type="text" autocomplete="off" required></label>' +
          '<p class="sa-error" id="saFolderError" hidden></p>' +
          '<div class="sa-modal-actions"><button class="sa-btn" type="button" data-sa-close="folder">取消</button><button class="sa-btn sa-btn-primary" id="saFolderSubmit" type="submit">确定</button></div>' +
        '</form>' +
      '</div>' +
      '<div class="sa-modal" id="saDescModal" role="dialog" aria-modal="true" aria-labelledby="saDescTitle" hidden>' +
        '<form class="sa-modal-card sa-login-card" id="saDescForm" novalidate>' +
          '<div class="sa-modal-head">' +
            '<div><p class="eyebrow">Edit</p><h2 id="saDescTitle">编辑资源</h2></div>' +
            '<button class="sa-x" type="button" data-sa-close="desc" aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-close"></use></svg></button>' +
          '</div>' +
          '<p class="sa-desc" id="saDescSub"></p>' +
          '<label class="sa-field" style="margin-top:12px"><span>名称</span><input id="saResNameInput" type="text" maxlength="120" autocomplete="off" required></label>' +
          '<label class="sa-field" style="margin-top:10px"><span>描述（可留空）</span><textarea id="saDescInput" rows="3" maxlength="300" placeholder="例如：Minecraft 进度统计工具"></textarea></label>' +
          '<p class="sa-error" id="saDescError" hidden></p>' +
          '<div class="sa-modal-actions"><button class="sa-btn" type="button" data-sa-close="desc">取消</button><button class="sa-btn sa-btn-primary" id="saDescSubmit" type="submit">保存</button></div>' +
        '</form>' +
      '</div>' +
      '<div class="sa-modal" id="saConfirmModal" role="dialog" aria-modal="true" aria-labelledby="saConfirmTitle" hidden>' +
        '<div class="sa-modal-card sa-confirm-card">' +
          '<div class="sa-modal-head">' +
            '<div><p class="eyebrow" id="saConfirmKicker">Confirm</p><h2 id="saConfirmTitle">确认</h2></div>' +
            '<button class="sa-x" type="button" data-sa-close="confirm" aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-close"></use></svg></button>' +
          '</div>' +
          '<p class="sa-desc" id="saConfirmDesc"></p>' +
          '<div class="sa-modal-actions"><span class="sa-spacer"></span><button class="sa-btn" type="button" data-sa-close="confirm">取消</button><button class="sa-btn sa-btn-primary" id="saConfirmOk" type="button">确定</button></div>' +
        '</div>' +
      '</div>' +
      '<div class="sa-modal" id="saPickerModal" role="dialog" aria-modal="true" aria-labelledby="saPickerTitle" hidden>' +
        '<div class="sa-modal-card sa-picker-card">' +
          '<div class="sa-modal-head">' +
            '<div><p class="eyebrow" id="saPickerKicker">Move</p><h2 id="saPickerTitle">选择目标文件夹</h2></div>' +
            '<button class="sa-x" type="button" data-sa-close="picker" aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-close"></use></svg></button>' +
          '</div>' +
          '<p class="sa-desc" id="saPickerDesc"></p>' +
          '<div class="sa-picker-path" id="saPickerPath">根目录</div>' +
          '<div class="sa-picker-tree" id="saPickerTree" role="tree"></div>' +
          '<p class="sa-error" id="saPickerError" hidden></p>' +
          '<div class="sa-modal-actions"><span class="sa-spacer"></span><button class="sa-btn" type="button" data-sa-close="picker">取消</button><button class="sa-btn sa-btn-primary" id="saPickerConfirm" type="button">选择此文件夹</button></div>' +
        '</div>' +
      '</div>' +
      '<div class="sa-modal" id="saEditorModal" role="dialog" aria-modal="true" aria-labelledby="saEditorTitle" hidden>' +
        '<div class="sa-modal-card sa-editor-card">' +
          '<div class="sa-modal-head">' +
            '<div><p class="eyebrow" id="saEditorEyebrow">Edit</p><h2 id="saEditorTitle">编辑</h2></div>' +
            '<button class="sa-x" type="button" data-sa-close="editor" aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-close"></use></svg></button>' +
          '</div>' +
          '<div class="sa-path-row" id="saEditorPathRow">' +
            '<div class="sa-field"><span>所在文件夹</span><div class="sa-path-static" id="saEditDirLabel">根目录</div><input id="saEditDir" type="hidden"></div>' +
            '<label class="sa-field"><span>笔记名称</span><input id="saEditFile" type="text" placeholder="例如 错题整理（自动保存为 .md）"></label>' +
          '</div>' +
          '<div class="sa-editor-toolbar">' +
            '<div class="sa-tabs"><button type="button" data-sa-mode="write" class="active">编辑</button><button type="button" data-sa-mode="preview">预览</button></div>' +
            '<span class="sa-count" id="saEditCount">0 字</span>' +
          '</div>' +
          '<textarea id="saEditText" class="sa-md-editor" spellcheck="false" placeholder="用 Markdown 写内容…"></textarea>' +
          '<div id="saEditPreview" class="prose sa-md-preview" hidden></div>' +
          '<p class="sa-error" id="saEditorError" hidden></p>' +
          '<div class="sa-modal-actions">' +
            '<button class="sa-btn sa-btn-danger" id="saEditDelete" type="button" hidden>删除</button>' +
            '<span class="sa-spacer"></span>' +
            '<button class="sa-btn" id="saEditCancel" type="button">取消</button>' +
            '<button class="sa-btn sa-btn-primary" id="saEditSave" type="button">保存并发布</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="sa-modal" id="saUploadModal" role="dialog" aria-modal="true" aria-labelledby="saUploadTitle" hidden>' +
        '<div class="sa-modal-card">' +
          '<div class="sa-modal-head">' +
            '<div><p class="eyebrow">Upload</p><h2 id="saUploadTitle">上传资源</h2></div>' +
            '<button class="sa-x" type="button" data-sa-close="upload" aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-close"></use></svg></button>' +
          '</div>' +
          '<div class="sa-field"><span>上传到文件夹</span><div class="sa-path-static" id="saUploadFolderLabel">根目录</div><input id="saUploadFolder" type="hidden"></div>' +
          '<label class="sa-upload-pick"><span>选择文件（可一次多个）</span><input id="saUploadFiles" type="file" multiple></label>' +
          '<div class="sa-upload-list" id="saUploadList"></div>' +
          '<p class="sa-error" id="saUploadError" hidden></p>' +
          '<div class="sa-modal-actions"><span class="sa-spacer"></span><button class="sa-btn" type="button" data-sa-close="upload">取消</button><button class="sa-btn sa-btn-primary" id="saUploadSubmit" type="button">开始上传</button></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
    bindModalEvents();
  }

  function showModal(id) {
    ensureModals();
    var el = $(id);
    if (!el) return;
    el.hidden = false;
    var first = el.querySelector('input:not([type=checkbox]),textarea,button');
    if (first) setTimeout(function () { try { first.focus(); } catch (e) {} }, 30);
  }
  function hideModal(id) {
    var el = $(id);
    if (el) el.hidden = true;
  }
  function setError(id, msg) {
    var el = $(id);
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }
  function bindModalEvents() {
    document.addEventListener('click', function (ev) {
      var close = ev.target.closest ? ev.target.closest('[data-sa-close]') : null;
      if (close) {
        var which = close.getAttribute('data-sa-close');
        if (which === 'confirm') { closeConfirmDialog(false); return; }
        if (which === 'folder') { closeFolderDialog(null); return; }
        if (which === 'desc') { closeDescDialog(null); return; }
        if (which === 'picker') { closeFolderPicker(null); return; }
        hideModal(which === 'login' ? 'saLoginModal' : which === 'password' ? 'saPasswordModal' : which === 'upload' ? 'saUploadModal' : 'saEditorModal');
        if (which === 'editor') state.editor = null;
        return;
      }
      if (ev.target.classList && ev.target.classList.contains('sa-modal')) {
        if (ev.target.id === 'saConfirmModal') { closeConfirmDialog(false); return; }
        if (ev.target.id === 'saFolderModal') { closeFolderDialog(null); return; }
        if (ev.target.id === 'saDescModal') { closeDescDialog(null); return; }
        if (ev.target.id === 'saPickerModal') { closeFolderPicker(null); return; }
        hideModal(ev.target.id);
        if (ev.target.id === 'saEditorModal') state.editor = null;
      }
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      var confirmModal = $('saConfirmModal');
      if (confirmModal && !confirmModal.hidden) { closeConfirmDialog(false); return; }
      var pickerModal = $('saPickerModal');
      if (pickerModal && !pickerModal.hidden) { closeFolderPicker(null); return; }
      var folderModal = $('saFolderModal');
      if (folderModal && !folderModal.hidden) { closeFolderDialog(null); return; }
      var descModal = $('saDescModal');
      if (descModal && !descModal.hidden) { closeDescDialog(null); return; }
      ['saLoginModal', 'saPasswordModal', 'saEditorModal', 'saUploadModal'].forEach(function (id) {
        var m = $(id);
        if (m && !m.hidden) { hideModal(id); if (id === 'saEditorModal') state.editor = null; }
      });
    });
    var loginForm = $('saLoginForm');
    if (loginForm) loginForm.addEventListener('submit', function (ev) { ev.preventDefault(); submitLogin(); });
    var eye = $('saPassEye');
    if (eye) eye.addEventListener('click', function () {
      var inp = $('saPassword');
      if (!inp) return;
      var show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      eye.textContent = show ? '隐藏' : '显示';
    });
    var pwForm = $('saPasswordForm');
    if (pwForm) pwForm.addEventListener('submit', function (ev) { ev.preventDefault(); submitPassword(); });
    var folderForm = $('saFolderForm');
    if (folderForm) folderForm.addEventListener('submit', function (ev) { ev.preventDefault(); submitFolderDialog(); });
    var descForm = $('saDescForm');
    if (descForm) descForm.addEventListener('submit', function (ev) { ev.preventDefault(); submitDescDialog(); });
    var pickerConfirm = $('saPickerConfirm');
    if (pickerConfirm) pickerConfirm.addEventListener('click', function () { closeFolderPicker(pickerSelected); });
    var confirmOk = $('saConfirmOk');
    if (confirmOk) confirmOk.addEventListener('click', function () { closeConfirmDialog(true); });
    var pickerTree = $('saPickerTree');
    if (pickerTree) pickerTree.addEventListener('click', function (ev) {
      var toggle = ev.target.closest ? ev.target.closest('[data-picker-toggle]') : null;
      if (toggle) { ev.stopPropagation(); togglePicker(toggle.getAttribute('data-picker-toggle')); return; }
      var row = ev.target.closest ? ev.target.closest('.sa-tree-row') : null;
      if (row) selectPicker(row.getAttribute('data-picker-path'));
    });

    var editText = $('saEditText');
    if (editText) {
      editText.addEventListener('input', function () { updateEditCount(); });
    }
    var tabs = document.querySelectorAll('#saEditorModal [data-sa-mode]');
    Array.prototype.forEach.call(tabs, function (btn) {
      btn.addEventListener('click', function () { switchEditorMode(btn.getAttribute('data-sa-mode')); });
    });
    var editSave = $('saEditSave');
    if (editSave) editSave.addEventListener('click', saveEditor);
    var editDelete = $('saEditDelete');
    if (editDelete) editDelete.addEventListener('click', deleteEditorItem);
    var editCancel = $('saEditCancel');
    if (editCancel) editCancel.addEventListener('click', function () { hideModal('saEditorModal'); state.editor = null; });

    var upFiles = $('saUploadFiles');
    if (upFiles) upFiles.addEventListener('change', function () {
      state.pendingUploadFiles = Array.prototype.slice.call(upFiles.files || []);
      renderUploadList();
    });
    var upSubmit = $('saUploadSubmit');
    if (upSubmit) upSubmit.addEventListener('click', submitUpload);
  }

  /* ---------------- login / logout / password ---------------- */
  function showLogin() {
    ensureModals();
    setError('saLoginError', '');
    var inp = $('saPassword');
    if (inp) inp.value = '';
    showModal('saLoginModal');
  }
  function submitLogin() {
    if (state.busy) return;
    var pw = $('saPassword') ? $('saPassword').value : '';
    if (!pw) { setError('saLoginError', '请输入管理员密码'); return; }
    state.busy = true;
    var btn = $('saLoginSubmit');
    if (btn) { btn.disabled = true; btn.textContent = '登录中…'; }
    decryptToken(pw)
      .catch(function () { throw new Error('密码错误，请重试'); })
      .then(function (token) {
        return validateToken(token).then(function () { return token; }, function (err) {
          if (err && err.status === 401) throw new Error('管理员配置里的登录令牌已失效，需要重新配置');
          throw err;
        });
      })
      .then(function (token) {
        state.token = token;
        state.active = true;
        clearStored();
        if ($('saRemember') && $('saRemember').checked) localStorage.setItem(TOKEN_LOCAL, token);
        else sessionStorage.setItem(TOKEN_SESSION, token);
        hideModal('saLoginModal');
        if (window.SiteUI) UI.toast('管理员登录成功');
        emit('login');
      })
      .catch(function (err) { setError('saLoginError', err && err.message ? err.message : '登录失败'); })
      .then(function () {
        state.busy = false;
        if (btn) { btn.disabled = false; btn.textContent = '登录'; }
      });
  }
  function clearStored() {
    try { sessionStorage.removeItem(TOKEN_SESSION); } catch (e) {}
    try { localStorage.removeItem(TOKEN_LOCAL); } catch (e) {}
  }
  function reloadFresh(url) {
    state.cacheWrites.catch(function () {}).then(function () {
      if (url) location.href = url;
      else location.reload();
    });
  }
  function logout() {
    clearStored();
    state.token = '';
    state.active = false;
    emit('logout');
    UI.toast('已退出管理员登录');
  }
  function showPassword() {
    if (!state.active) { showLogin(); return; }
    ensureModals();
    setError('saPasswordError', '');
    if ($('saNewPassword')) $('saNewPassword').value = '';
    if ($('saNewPassword2')) $('saNewPassword2').value = '';
    showModal('saPasswordModal');
  }
  function submitPassword() {
    if (state.busy) return;
    var p1 = $('saNewPassword') ? $('saNewPassword').value : '';
    var p2 = $('saNewPassword2') ? $('saNewPassword2').value : '';
    if (p1.length < 6) { setError('saPasswordError', '密码至少 6 位'); return; }
    if (p1 !== p2) { setError('saPasswordError', '两次输入的密码不一致'); return; }
    state.busy = true;
    var btn = $('saPasswordSubmit');
    if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
    encryptToken(state.token, p1)
      .then(function (cfgText) {
        return saveRemoteFile('assets/admin-config.js', cfgText, 'Update admin password').then(function () { return cfgText; });
      })
      .then(function (cfgText) {
        try { window.ADMIN_CONFIG = JSON.parse(cfgText.replace(/^\s*window\.ADMIN_CONFIG\s*=\s*/, '').replace(/;\s*$/, '')); } catch (e) {}
        hideModal('saPasswordModal');
        UI.toast('管理员密码已更新');
      })
      .catch(function (err) { setError('saPasswordError', err && err.message ? err.message : '保存失败'); })
      .then(function () {
        state.busy = false;
        if (btn) { btn.disabled = false; btn.textContent = '保存新密码'; }
      });
  }

  /* ---------------- editor ---------------- */
  function setEditorBusy(busy, label) {
    var saveBtn = $('saEditSave');
    var delBtn = $('saEditDelete');
    if (saveBtn) { saveBtn.disabled = busy; saveBtn.textContent = busy ? (label || '保存中…') : '保存并发布'; }
    if (delBtn) delBtn.disabled = busy;
  }
  function updateEditCount() {
    var ta = $('saEditText');
    var el = $('saEditCount');
    if (!ta || !el) return;
    el.textContent = countWords(ta.value) + ' 字';
  }
  var previewDepsPromise = null;
  function ensurePreviewDeps() {
    if (window.SiteMarkdown && window.SiteMarkdown.mount) return Promise.resolve();
    if (previewDepsPromise) return previewDepsPromise;
    function loadScript(src) {
      return new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = src; s.async = false;
        s.onload = function () { resolve(); };
        s.onerror = function () { reject(new Error('加载失败：' + src)); };
        document.head.appendChild(s);
      });
    }
    previewDepsPromise = new Promise(function (resolve, reject) {
      var hasCss = Array.prototype.some.call(document.querySelectorAll('link[rel="stylesheet"]'), function (l) {
        return /katex\.min\.css/i.test(l.getAttribute('href') || '');
      });
      if (!hasCss) {
        var link = document.createElement('link');
        link.rel = 'stylesheet'; link.href = 'assets/vendor/katex/katex.min.css';
        document.head.appendChild(link);
      }
      var p = Promise.resolve();
      if (!(window.marked && typeof window.marked.parse === 'function')) p = p.then(function () { return loadScript('assets/vendor/marked.min.js'); });
      if (!(window.katex && typeof window.katex.renderToString === 'function')) p = p.then(function () { return loadScript('assets/vendor/katex/katex.min.js'); });
      if (!(window.SiteMarkdown && window.SiteMarkdown.mount)) p = p.then(function () { return loadScript('assets/markdown.js?v=5'); });
      p.then(resolve, function (err) { previewDepsPromise = null; reject(err); });
    });
    return previewDepsPromise;
  }
  function switchEditorMode(mode) {
    mode = mode === 'preview' ? 'preview' : 'write';
    var ta = $('saEditText');
    var pv = $('saEditPreview');
    if (!ta || !pv) return;
    var tabs = document.querySelectorAll('#saEditorModal [data-sa-mode]');
    Array.prototype.forEach.call(tabs, function (b) { b.classList.toggle('active', b.getAttribute('data-sa-mode') === mode); });
    if (mode === 'preview') {
      ta.hidden = true;
      pv.hidden = false;
      pv.innerHTML = '<p style="color:var(--muted)">正在加载 Markdown 渲染器…</p>';
      ensurePreviewDeps().then(function () {
        if (pv.hidden) return;
        if (window.SiteMarkdown && window.SiteMarkdown.mount) window.SiteMarkdown.mount(pv, ta.value || '');
        else if (window.marked && typeof window.marked.parse === 'function') pv.innerHTML = window.marked.parse(ta.value || '');
        else pv.innerHTML = '<pre>' + esc(ta.value || '') + '</pre>';
      }).catch(function (err) {
        pv.innerHTML = '<p class="sa-error">预览加载失败：' + esc(err && err.message ? err.message : err) + '</p>';
      });
    } else {
      ta.hidden = false;
      pv.hidden = true;
      ta.focus();
    }
  }
  function openEditor(opts) {
    ensureModals();
    state.editor = { kind: opts.kind, key: opts.key || null, content: opts.content || '' };
    var isNote = opts.kind === 'note';
    var noteTitle = opts.title || (opts.file ? stripExt(opts.file) : '');
    $('saEditorTitle').textContent = opts.key ? '编辑' : (isNote ? '新建笔记' : '编辑');
    $('saEditorEyebrow').textContent = isNote ? 'Note' : 'About';
    $('saEditorPathRow').hidden = !isNote;
    $('saEditDir').value = isNote ? (opts.dir || '') : '';
    if ($('saEditDirLabel')) $('saEditDirLabel').textContent = isNote && opts.dir ? opts.dir : '根目录';
    $('saEditFile').value = isNote ? stripExt(opts.file || '') : '';
    if ($('saEditTitle')) $('saEditTitle').value = isNote ? noteTitle : '';
    if ($('saEditTitleRow')) $('saEditTitleRow').hidden = true;
    $('saEditText').value = opts.content || '';
    $('saEditPreview').innerHTML = '';
    $('saEditPreview').hidden = true;
    $('saEditText').hidden = false;
    $('saEditDelete').hidden = !(isNote && opts.key);
    $('saEditSave').textContent = '保存并发布';
    $('saEditSave').disabled = false;
    $('saEditDelete').disabled = false;
    setError('saEditorError', '');
    updateEditCount();
    var tabs = document.querySelectorAll('#saEditorModal [data-sa-mode]');
    Array.prototype.forEach.call(tabs, function (b) { b.classList.toggle('active', b.getAttribute('data-sa-mode') === 'write'); });
    showModal('saEditorModal');
  }
  function openNewNoteEditor() {
    if (!state.active) { showLogin(); return; }
    openEditor({ kind: 'note', key: null, dir: currentHashDir(), file: '', content: '' });
  }
  function openExistingNoteEditor(key) {
    if (!state.active) { showLogin(); return; }
    var files = (window.SITE_NOTES && window.SITE_NOTES.files) || {};
    var f = files[key];
    if (f) {
      openEditor({ kind: 'note', key: key, dir: f.dir || '', file: f.name || baseName(key), title: f.title || stripExt(f.name || baseName(key)), content: f.content || '' });
      return;
    }
    UI.toast('正在读取笔记…');
    getRemoteFile('assets/data/notes.js').then(function (file) {
      var data = parseDataJs(file.content, 'SITE_NOTES');
      var ff = (data.files || {})[key];
      if (!ff) throw new Error('没有找到这篇笔记');
      if (window.SITE_NOTES && window.SITE_NOTES.files) window.SITE_NOTES.files[key] = ff;
      openEditor({ kind: 'note', key: key, dir: ff.dir || '', file: ff.name || baseName(key), title: ff.title || stripExt(ff.name || baseName(key)), content: ff.content || '' });
    }).catch(function (err) {
      UI.toast('打开失败：' + (err && err.message ? err.message : err));
    });
  }
  function openAboutEditor() {
    if (!state.active) { showLogin(); return; }
    ensureModals();
    UI.toast('正在读取关于我…');
    getRemoteFile('about.md')
      .then(function (f) { openEditor({ kind: 'about', key: null, content: f.content }); })
      .catch(function (err) { UI.toast('打开失败：' + (err && err.message ? err.message : err)); });
  }

  function saveEditor() {
    if (!state.active || !state.editor || state.busy) return;
    var editor = state.editor;
    var content = $('saEditText').value;
    var errEl = 'saEditorError';
    setError(errEl, '');
    var path = null;
    var rawTitle = '';
    if (editor.kind === 'note') {
      var rawFile = $('saEditFile') ? String($('saEditFile').value || '').trim() : '';
      if (!rawFile) { setError(errEl, '请填写笔记名称'); return; }
      if (rawFile.indexOf('/') >= 0 || rawFile.indexOf(String.fromCharCode(92)) >= 0) {
        setError(errEl, '笔记名称不能包含 / 或 ' + String.fromCharCode(92)); return;
      }
      try { path = normalizeNotePath($('saEditDir').value, rawFile); }
      catch (err) { setError(errEl, err.message); return; }
    }
    state.busy = true;
    setEditorBusy(true, '保存中…');
    var chain;
    if (editor.kind === 'note') {
      chain = getRemoteFile('assets/data/notes.js').then(function (file) {
        var data = parseDataJs(file.content, 'SITE_NOTES');
        data.files = data.files || {};
        foldersOf(data);
        if (editor.key !== path && data.files[path]) throw new Error('已经存在同名笔记：' + path);
        if (editor.key && editor.key !== path) delete data.files[editor.key];
        var newRec = buildNoteRecord(path, content);
        newRec.title = stripExt(baseName(path));
        delete newRec.private;
        data.files[path] = newRec;
        finalizeData(data, 'notes');
        return saveRemoteFile('assets/data/notes.js', serializeNotes(data), (editor.key ? 'Update note ' : 'Add note ') + path);
      });
    } else {
      chain = saveRemoteFile('about.md', content, 'Update about page');
    }
    chain.then(function () {
      hideModal('saEditorModal');
      UI.toast('已保存，正在刷新本地页面…');
      var onNotePage = !!document.getElementById('noteContent') || document.body.dataset.page === 'note';
      if (editor.kind === 'note' && onNotePage) {
        reloadFresh('note.html?note=' + encodeURIComponent(path));
      } else {
        reloadFresh();
      }
      state.editor = null;
    }).catch(function (err) {
      setError(errEl, err && err.message ? err.message : '保存失败');
    }).then(function () {
      state.busy = false;
      setEditorBusy(false);
    });
  }

  function deleteNotesByKeys(keys, after) {
    if (!keys || !keys.length) { UI.toast('请先勾选要删除的笔记'); return; }
    return getRemoteFile('assets/data/notes.js').then(function (file) {
      var data = parseDataJs(file.content, 'SITE_NOTES');
      data.files = data.files || {};
      foldersOf(data);
      keys.forEach(function (k) { delete data.files[k]; });
      finalizeData(data, 'notes');
      return saveRemoteFile('assets/data/notes.js', serializeNotes(data), 'Delete notes: ' + keys.join(', '));
    }).then(function () {
      UI.toast('已删除 ' + keys.length + ' 篇笔记，正在刷新…');
      if (after) after();
    }).catch(function (err) {
      UI.toast('删除失败：' + (err && err.message ? err.message : err));
    });
  }
  async function deleteEditorItem() {
    if (!state.active || !state.editor || state.busy) return;
    var editor = state.editor;
    if (editor.kind !== 'note' || !editor.key) return;
    var ok = await confirmDialog({ kicker: 'Delete note', title: '删除笔记', desc: '确定删除这篇笔记「' + baseName(editor.key) + '」吗？删除后会直接发布到线上。', confirmText: '删除', danger: true });
    if (!ok) return;
    state.busy = true;
    setEditorBusy(true, '删除中…');
    deleteNotesByKeys([editor.key], function () {
      hideModal('saEditorModal');
      state.editor = null;
      setTimeout(function () {
        if (document.body.dataset.page === 'note') reloadFresh('notes.html');
        else reloadFresh();
      }, 700);
    }).then(function () {
      state.busy = false;
      setEditorBusy(false);
    });
  }

  /* ---------------- resources upload/delete ---------------- */
  function renderUploadList() {
    var listEl = $('saUploadList');
    if (!listEl) return;
    var files = state.pendingUploadFiles;
    if (!files.length) { listEl.innerHTML = '<span class="sa-upload-empty">还没有选择文件</span>'; return; }
    listEl.innerHTML = files.map(function (f, i) {
      return '<div class="sa-upload-item"><span class="sa-upload-name">' + esc(f.name) + '</span><span class="sa-upload-size">' + UI.formatSize(f.size) + '</span><button type="button" class="sa-upload-remove" data-upload-remove="' + i + '" aria-label="移除">×</button></div>';
    }).join('');
  }
  function openUpload() {
    if (!state.active) { showLogin(); return; }
    ensureModals();
    state.pendingUploadFiles = [];
    if ($('saUploadFiles')) $('saUploadFiles').value = '';
    if ($('saUploadFolder')) $('saUploadFolder').value = currentHashDir();
    if ($('saUploadFolderLabel')) $('saUploadFolderLabel').textContent = currentHashDir() || '根目录';
    setError('saUploadError', '');
    renderUploadList();
    showModal('saUploadModal');
  }
  function submitUpload() {
    if (!state.active || state.busy) return;
    var files = state.pendingUploadFiles || [];
    if (!files.length) { setError('saUploadError', '请先选择要上传的文件'); return; }
    var folder = normalizeResourceFolder($('saUploadFolder') ? $('saUploadFolder').value : '');
    for (var i = 0; i < files.length; i++) {
      if (files[i].size > FILE_LIMIT) { setError('saUploadError', '文件「' + files[i].name + '」超过 50 MB 上限，请分卷或换小文件'); return; }
    }
    state.busy = true;
    var btn = $('saUploadSubmit');
    if (btn) { btn.disabled = true; btn.textContent = '上传中…'; }
    setError('saUploadError', '');
    var uploaded = [];
    var chain = Promise.resolve();
    files.forEach(function (file, idx) {
      chain = chain.then(function () {
        if (btn) btn.textContent = '上传中 ' + idx + '/' + files.length;
        var key = (folder ? folder + '/' : '') + file.name;
        return file.arrayBuffer().then(function (buf) {
          return uploadBinaryFile('resources/' + key, new Uint8Array(buf), 'Upload resource ' + key).then(function () {
            uploaded.push({ key: key, name: file.name, folder: folder, size: file.size, modifiedAt: new Date(file.lastModified || Date.now()).toISOString() });
          });
        });
      });
    });
    chain.then(function () {
      return getRemoteFile('assets/data/resources.js').then(function (f) {
        var data = parseDataJs(f.content, 'SITE_RESOURCES');
        data.files = data.files || {};
        foldersOf(data);
        uploaded.forEach(function (it) {
          var prev = data.files[it.key];
          data.files[it.key] = {
            name: it.name,
            title: stripExt(it.name),
            dir: it.folder,
            size: it.size,
            modifiedAt: it.modifiedAt,
            url: 'resources/' + encodePath(it.key)
          };
          if (prev && prev.desc) data.files[it.key].desc = prev.desc;
        });
        finalizeData(data, 'resources');
        return saveRemoteFile('assets/data/resources.js', serializeResources(data), 'Update resources data');
      });
    }).then(function () {
      hideModal('saUploadModal');
      UI.toast('已上传 ' + uploaded.length + ' 个文件，正在刷新…');
      reloadFresh();
    }).catch(function (err) {
      setError('saUploadError', err && err.message ? err.message : '上传失败');
    }).then(function () {
      state.busy = false;
      if (btn) { btn.disabled = false; btn.textContent = '开始上传'; }
    });
  }
  async function deleteSelectedResources() {
    if (!state.active) { showLogin(); return; }
    var api = window.SiteResourcesAdmin;
    if (!api || !api.selectedKeys) { UI.toast('资源列表还没有准备好'); return; }
    var keys = api.selectedKeys();
    if (!keys.length) { UI.toast('请先勾选要删除的资源'); return; }
    if (!(await confirmDialog({ kicker: 'Delete', title: '删除资源', desc: '确定删除选中的 ' + keys.length + ' 个资源吗？文件会从线上仓库删除。', confirmText: '删除', danger: true }))) return;
    if (state.busy) return;
    state.busy = true;
    getRemoteFile('assets/data/resources.js').then(function (f) {
      var data = parseDataJs(f.content, 'SITE_RESOURCES');
      data.files = data.files || {};
      foldersOf(data);
      var chain = Promise.resolve();
      keys.forEach(function (k) {
        chain = chain.then(function () {
          return deleteRemoteFile('resources/' + k, 'Delete resource ' + k).catch(function (err) {
            if (err && err.status === 404) return null;
            throw err;
          });
        });
      });
      return chain.then(function () {
        keys.forEach(function (k) { delete data.files[k]; });
        finalizeData(data, 'resources');
        return saveRemoteFile('assets/data/resources.js', serializeResources(data), 'Delete resources: ' + keys.join(', '));
      });
    }).then(function () {
      UI.toast('已删除 ' + keys.length + ' 个资源，正在刷新…');
      reloadFresh();
    }).catch(function (err) {
      UI.toast('删除失败：' + (err && err.message ? err.message : err));
    }).then(function () { state.busy = false; });
  }

  /* ---------------- folder & move operations ---------------- */
  var folderDialogResolver = null;
  var folderDialogValidator = null;

  function validateFolderName(name) {
    if (!name) return '请输入文件夹名称';
    if (name.indexOf('/') >= 0 || name.indexOf(String.fromCharCode(92)) >= 0) return '文件夹名称不能包含 / 或 ' + String.fromCharCode(92);
    if (name === '.' || name === '..') return '文件夹名称无效';
    return '';
  }
  function openFolderDialog(opts) {
    opts = opts || {};
    ensureModals();
    return new Promise(function (resolve) {
      if (folderDialogResolver) {
        var old = folderDialogResolver;
        folderDialogResolver = null;
        old(null);
      }
      folderDialogResolver = resolve;
      folderDialogValidator = opts.validate || null;
      $('saFolderKicker').textContent = opts.kicker || 'Folder';
      $('saFolderTitle').textContent = opts.title || '文件夹';
      $('saFolderDesc').textContent = opts.desc || '';
      $('saFolderLabel').textContent = opts.label || '文件夹名称';
      var input = $('saFolderInput');
      input.value = opts.value || '';
      input.placeholder = opts.placeholder || '';
      $('saFolderSubmit').textContent = opts.confirmText || '确定';
      setError('saFolderError', '');
      showModal('saFolderModal');
      setTimeout(function () {
        try { input.focus(); input.select(); } catch (e) {}
      }, 40);
    });
  }
  function closeFolderDialog(value) {
    var resolver = folderDialogResolver;
    folderDialogResolver = null;
    folderDialogValidator = null;
    hideModal('saFolderModal');
    if (resolver) resolver(value);
  }
  function submitFolderDialog() {
    var input = $('saFolderInput');
    var value = input ? input.value.trim() : '';
    if (!value) {
      setError('saFolderError', '请输入名称');
      return;
    }
    if (folderDialogValidator) {
      var err = folderDialogValidator(value);
      if (err) { setError('saFolderError', err); return; }
    }
    closeFolderDialog(value);
  }
  var descDialogResolver = null;
  function openDescDialog(opts) {
    opts = opts || {};
    ensureModals();
    return new Promise(function (resolve) {
      if (descDialogResolver) { var old = descDialogResolver; descDialogResolver = null; old(null); }
      descDialogResolver = resolve;
      $('saDescTitle').textContent = opts.title || '编辑资源';
      $('saDescSub').textContent = opts.subtitle || '';
      var nameInput = $('saResNameInput');
      if (nameInput) { nameInput.value = opts.name || ''; }
      var input = $('saDescInput');
      input.value = opts.value || '';
      $('saDescSubmit').textContent = opts.confirmText || '保存';
      setError('saDescError', '');
      showModal('saDescModal');
      setTimeout(function () { try { (nameInput || input).focus(); (nameInput || input).select(); } catch (e) {} }, 40);
    });
  }
  function closeDescDialog(value) {
    var resolver = descDialogResolver;
    descDialogResolver = null;
    hideModal('saDescModal');
    if (resolver) resolver(value);
  }
  function submitDescDialog() {
    var nameInput = $('saResNameInput');
    var name = nameInput ? String(nameInput.value || '').trim() : '';
    if (nameInput && !name) { setError('saDescError', '请填写名称'); return; }
    if (name && (name.indexOf('/') >= 0 || name.indexOf(String.fromCharCode(92)) >= 0 || name === '.' || name === '..')) {
      setError('saDescError', '名称不能包含 / 或 ' + String.fromCharCode(92)); return;
    }
    var input = $('saDescInput');
    var desc = input ? String(input.value || '').trim() : '';
    closeDescDialog({ name: name, desc: desc });
  }
  /* ---------------- installer-style folder picker ---------------- */
  var pickerResolver = null;
  var pickerSelected = '';
  var pickerFolders = [];
  var pickerExpanded = {};
  var pickerRootLabel = '根目录';

  function foldersFromSite(site) {
    var out = [];
    function walk(node) {
      if (!node || !node.children) return;
      node.children.forEach(function (child) {
        if (child.type !== 'dir') return;
        if (child.name === 'assets') return;
        if (child.path) out.push(child.path);
        walk(child);
      });
    }
    if (site && site.tree) walk(site.tree);
    return cleanFolderList(out);
  }
  function buildFolderTree(folders, rootLabel) {
    var root = { name: rootLabel, path: '', children: [] };
    var map = { '': root };
    folders.slice().sort().forEach(function (f) {
      var parts = f.split('/');
      var parent = '';
      parts.forEach(function (part) {
        var p = parent ? parent + '/' + part : part;
        if (!map[p]) {
          var node = { name: part, path: p, children: [] };
          (map[parent] || root).children.push(node);
          map[p] = node;
        }
        parent = p;
      });
    });
    (function sort(node) {
      node.children.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }); });
      node.children.forEach(sort);
    })(root);
    return root;
  }
  function updatePickerPath() {
    var el = $('saPickerPath');
    if (!el) return;
    el.textContent = pickerSelected ? pickerRootLabel + ' / ' + pickerSelected.split('/').join(' / ') : pickerRootLabel;
  }
  function renderPickerTree() {
    var host = $('saPickerTree');
    if (!host) return;
    var tree = buildFolderTree(pickerFolders, pickerRootLabel);
    function rowHtml(node, isRoot) {
      var hasChildren = node.children.length > 0;
      var expanded = isRoot ? (pickerExpanded[''] !== false) : !!pickerExpanded[node.path];
      var selected = pickerSelected === node.path;
      var html = '<li class="sa-tree-item" role="treeitem" aria-expanded="' + (hasChildren ? (expanded ? 'true' : 'false') : '') + '" aria-selected="' + (selected ? 'true' : 'false') + '">' +
        '<div class="sa-tree-row' + (selected ? ' selected' : '') + '" data-picker-path="' + esc(node.path) + '">' +
        '<button class="sa-tree-toggle' + (hasChildren ? '' : ' empty') + '" type="button" data-picker-toggle="' + esc(node.path) + '" aria-label="展开/折叠">' + (hasChildren ? (expanded ? '▾' : '▸') : '') + '</button>' +
        '<span class="sa-tree-folder-icon" aria-hidden="true">' + (isRoot ? '⌂' : '📁') + '</span>' +
        '<span class="sa-tree-name">' + esc(node.name) + '</span></div>';
      if (hasChildren) {
        html += '<ul class="sa-tree-children"' + (expanded ? '' : ' hidden') + '>' +
          node.children.map(function (c) { return rowHtml(c, false); }).join('') + '</ul>';
      }
      return html + '</li>';
    }
    host.innerHTML = '<ul class="sa-tree-list" role="group">' + rowHtml(tree, true) + '</ul>';
  }
  function openFolderPicker(opts) {
    opts = opts || {};
    ensureModals();
    return new Promise(function (resolve) {
      if (pickerResolver) {
        var old = pickerResolver;
        pickerResolver = null;
        old(null);
      }
      pickerResolver = resolve;
      pickerFolders = cleanFolderList(opts.folders || []);
      pickerRootLabel = opts.rootLabel || '根目录';
      pickerSelected = opts.initial || '';
      pickerExpanded = { '': true };
      if (pickerSelected) {
        var cur = '';
        pickerSelected.split('/').forEach(function (p) { cur = cur ? cur + '/' + p : p; pickerExpanded[cur] = true; });
      }
      $('saPickerKicker').textContent = opts.kicker || 'Move';
      $('saPickerTitle').textContent = opts.title || '选择目标文件夹';
      $('saPickerDesc').textContent = opts.desc || '';
      $('saPickerConfirm').textContent = opts.confirmText || '选择此文件夹';
      setError('saPickerError', '');
      renderPickerTree();
      updatePickerPath();
      showModal('saPickerModal');
    });
  }
  function closeFolderPicker(value) {
    var resolver = pickerResolver;
    pickerResolver = null;
    hideModal('saPickerModal');
    if (resolver) resolver(value);
  }
  function togglePicker(path) {
    var isRoot = path === '';
    var expanded = isRoot ? (pickerExpanded[''] !== false) : !!pickerExpanded[path];
    pickerExpanded[path] = !expanded;
    renderPickerTree();
  }
  function selectPicker(path) {
    pickerSelected = path || '';
    pickerExpanded[''] = true;
    if (pickerSelected) {
      var cur = '';
      pickerSelected.split('/').forEach(function (p) { cur = cur ? cur + '/' + p : p; pickerExpanded[cur] = true; });
    }
    renderPickerTree();
    updatePickerPath();
  }

  var confirmResolver = null;
  function confirmDialog(opts) {
    ensureModals();
    return new Promise(function (resolve) {
      if (confirmResolver) { var old = confirmResolver; confirmResolver = null; old(false); }
      confirmResolver = resolve;
      opts = opts || {};
      $('saConfirmKicker').textContent = opts.kicker || 'Confirm';
      $('saConfirmTitle').textContent = opts.title || '确认';
      $('saConfirmDesc').textContent = opts.desc || '';
      var ok = $('saConfirmOk');
      ok.textContent = opts.confirmText || '确定';
      ok.className = 'sa-btn ' + (opts.danger ? 'sa-btn-danger' : 'sa-btn-primary');
      showModal('saConfirmModal');
      setTimeout(function () { try { ok.focus(); } catch (e) {} }, 30);
    });
  }
  function closeConfirmDialog(value) {
    var resolver = confirmResolver;
    confirmResolver = null;
    hideModal('saConfirmModal');
    if (resolver) resolver(!!value);
  }

  function createFolder(kind) {
    if (!state.active) { showLogin(); return; }
    if (state.busy) { UI.toast('上一个操作还在进行，请稍候'); return; }
    var cur = currentHashDir();
    openFolderDialog({
      kicker: 'New folder',
      title: '新建文件夹',
      desc: cur ? '在「' + cur + '」里新建子文件夹。' : '在根目录下新建文件夹。',
      label: '文件夹名称',
      placeholder: '只填文件夹名，例如 导数',
      confirmText: '创建',
      validate: validateFolderName
    }).then(function (name) {
      if (name === null) return;
      var folder = cur ? cur + '/' + name : name;
      state.busy = true;
      loadDataFile(kind).then(function (pair) {
        var data = pair.data;
        if (data.folders.indexOf(folder) >= 0) throw new Error('文件夹已存在：' + name);
        data.folders = cleanFolderList(data.folders.concat([folder]));
        finalizeData(data, kind);
        return saveDataFile(kind, data, 'Create folder ' + folder).then(function () {
          UI.toast('已创建文件夹「' + name + '」，正在刷新…');
          reloadFresh();
        });
      }).catch(function (err) {
        UI.toast('创建文件夹失败：' + (err && err.message ? err.message : err));
      }).then(function () { state.busy = false; });
    });
  }

  function applyNotePlan(data, plan, opts) {
    opts = opts || {};
    var moving = {};
    plan.forEach(function (p) { moving[p.old] = true; });
    var seen = {};
    plan.forEach(function (p) {
      if (p.old === p.new) return;
      if (seen[p.new] || (data.files[p.new] && !moving[p.new])) {
        throw new Error('目标位置已存在同名笔记：' + p.new);
      }
      seen[p.new] = true;
    });
    var changed = false;
    plan.forEach(function (p) {
      if (p.old === p.new) return;
      var rec = data.files[p.old];
      if (!rec) return;
      delete data.files[p.old];
      var nd = dirName(p.new);
      rec.dir = nd;
      rec.name = baseName(p.new);
      rec.title = stripExt(rec.name);
      data.files[p.new] = rec;
      changed = true;
    });
    if (opts.forbidFolder && data.folders.indexOf(opts.forbidFolder) >= 0) {
      throw new Error('目标文件夹已存在：' + opts.forbidFolder);
    }
    if (opts.folderTransform) data.folders = data.folders.map(opts.folderTransform).filter(Boolean);
    if (opts.targetFolder) data.folders = cleanFolderList(data.folders.concat([opts.targetFolder]));
    if (opts.addFolders) data.folders = cleanFolderList(data.folders.concat(opts.addFolders));
    if (opts.removeFolders) {
      data.folders = data.folders.filter(function (f) {
        return !opts.removeFolders.some(function (r) { return f === r || f.indexOf(r + '/') === 0; });
      });
    }
    if (!changed && !opts.forceSave) { UI.toast('位置没有变化'); return Promise.resolve(false); }
    finalizeData(data, 'notes');
    return saveRemoteFile('assets/data/notes.js', serializeNotes(data), opts.message || 'Move notes').then(function () {
      UI.toast(opts.toast || '已完成，正在刷新…');
      reloadFresh(opts.next || undefined);
      return true;
    });
  }
  function runNotePlan(plan, opts) {
    if (!state.active) { showLogin(); return; }
    if (state.busy) { UI.toast('上一个操作还在进行，请稍候'); return; }
    state.busy = true;
    loadDataFile('notes').then(function (pair) {
      return applyNotePlan(pair.data, plan, opts);
    }).catch(function (err) {
      UI.toast('操作失败：' + (err && err.message ? err.message : err));
    }).then(function () { state.busy = false; });
  }
  function moveSelectedNotes() {
    if (!state.active) { showLogin(); return; }
    var checked = document.querySelectorAll('#notesMain input[data-sa-check]:checked');
    var keys = Array.prototype.map.call(checked, function (cb) { return cb.getAttribute('data-sa-check'); });
    if (!keys.length) { moveCurrentNotesFolder(); return; }
    openFolderPicker({
      kicker: 'Move',
      title: '移动笔记',
      desc: '把选中的 ' + keys.length + ' 篇笔记移动到下面的文件夹：',
      folders: foldersFromSite(window.SITE_NOTES),
      rootLabel: '根目录（学习笔记）',
      initial: currentHashDir(),
      confirmText: '移动到这里'
    }).then(async function (target) {
      if (target === null) return;
      if (!(await confirmDialog({ kicker: 'Move', title: '移动笔记', desc: '确定把选中的 ' + keys.length + ' 篇笔记移动到「' + (target || '根目录') + '」吗？', confirmText: '移动' }))) return;
      var plan = keys.map(function (k) {
        return { old: k, new: target ? target + '/' + baseName(k) : baseName(k) };
      });
      runNotePlan(plan, {
        targetFolder: target,
        message: 'Move notes to ' + (target || '/'),
        toast: '已移动 ' + plan.length + ' 篇笔记，正在刷新…'
      });
    });
  }
  function moveCurrentNotesFolder() {
    if (!state.active) { showLogin(); return; }
    var folder = currentHashDir();
    if (!folder) { UI.toast('请先进入要移动的文件夹'); return; }
    if (state.busy) { UI.toast('上一个操作还在进行，请稍候'); return; }
    var pickerFoldersForMove = foldersFromSite(window.SITE_NOTES).filter(function (f) {
      return f !== folder && f.indexOf(folder + '/') !== 0;
    });
    var initialParent = folder.split('/').slice(0, -1).join('/');
    openFolderPicker({
      kicker: 'Move folder',
      title: '移动当前文件夹',
      desc: '选择把「' + folder + '」移动到哪个父文件夹下：',
      folders: pickerFoldersForMove,
      rootLabel: '根目录（学习笔记）',
      initial: initialParent,
      confirmText: '移动到这里'
    }).then(async function (destParent) {
      if (destParent === null) return;
      var base = folder.split('/').pop();
      if (destParent === folder || (destParent && destParent.indexOf(folder + '/') === 0)) {
        UI.toast('不能移动到自身或自己的子文件夹'); return;
      }
      var newFolder = destParent ? destParent + '/' + base : base;
      if (newFolder === folder) { UI.toast('位置没有变化'); return; }
      if (!(await confirmDialog({ kicker: 'Move', title: '移动文件夹', desc: '确定把文件夹「' + folder + '」移动到「' + (destParent || '根目录') + '」吗？', confirmText: '移动' }))) return;
      state.busy = true;
      loadDataFile('notes').then(function (pair) {
        var data = pair.data;
        if (destParent && data.folders.indexOf(destParent) < 0) throw new Error('目标文件夹不存在：' + destParent);
        if (data.folders.indexOf(newFolder) >= 0) throw new Error('目标位置已有同名文件夹：' + newFolder);
        var keys = keysUnderFolder(data.files, folder);
        var plan = keys.map(function (k) {
          return { old: k, new: newFolder + k.slice(folder.length) };
        });
        return applyNotePlan(data, plan, {
          folderTransform: function (f) {
            return (f === folder || f.indexOf(folder + '/') === 0) ? newFolder + f.slice(folder.length) : f;
          },
          targetFolder: destParent,
          forceSave: true,
          message: 'Move folder ' + folder + ' -> ' + newFolder,
          toast: '已把文件夹移动到「' + (destParent || '根目录') + '」，正在刷新…',
          next: 'notes.html#/' + encodePath(newFolder)
        });
      }).catch(function (err) {
        UI.toast('移动文件夹失败：' + (err && err.message ? err.message : err));
      }).then(function () { state.busy = false; });
    });
  }
  function renameCurrentNotesFolder() {
    if (!state.active) { showLogin(); return; }
    var folder = currentHashDir();
    if (!folder) { UI.toast('请先进入要重命名的文件夹'); return; }
    if (state.busy) { UI.toast('上一个操作还在进行，请稍候'); return; }
    var oldName = folder.split('/').pop();
    var parent = folder.split('/').slice(0, -1).join('/');
    openFolderDialog({
      kicker: 'Rename',
      title: '重命名文件夹',
      desc: '只修改文件夹「' + folder + '」的名称，里面的内容保持不变。',
      label: '新名称',
      value: oldName,
      placeholder: '文件夹名称',
      confirmText: '重命名',
      validate: validateFolderName
    }).then(async function (name) {
      if (name === null) return;
      var newFolder = parent ? parent + '/' + name : name;
      if (newFolder === folder) return;
      if (!(await confirmDialog({ kicker: 'Rename', title: '重命名文件夹', desc: '确定把文件夹「' + folder + '」重命名为「' + name + '」吗？', confirmText: '重命名' }))) return;
      state.busy = true;
      loadDataFile('notes').then(function (pair) {
        var data = pair.data;
        if (data.folders.indexOf(newFolder) >= 0) throw new Error('目标文件夹已存在：' + name);
        var keys = keysUnderFolder(data.files, folder);
        var plan = keys.map(function (k) {
          return { old: k, new: newFolder + k.slice(folder.length) };
        });
        return applyNotePlan(data, plan, {
          folderTransform: function (f) {
            return (f === folder || f.indexOf(folder + '/') === 0) ? newFolder + f.slice(folder.length) : f;
          },
          targetFolder: newFolder,
          forceSave: true,
          message: 'Rename folder ' + folder + ' -> ' + newFolder,
          toast: '已重命名文件夹，正在刷新…',
          next: 'notes.html#/' + encodePath(newFolder)
        });
      }).catch(function (err) {
        UI.toast('重命名失败：' + (err && err.message ? err.message : err));
      }).then(function () { state.busy = false; });
    });
  }
  async function deleteNotesAction() {
    if (!state.active) { showLogin(); return; }
    var checked = document.querySelectorAll('#notesMain input[data-sa-check]:checked');
    var keys = Array.prototype.map.call(checked, function (cb) { return cb.getAttribute('data-sa-check'); });
    if (!keys.length) { deleteCurrentNotesFolder(); return; }
    if (state.busy) { UI.toast('上一个操作还在进行，请稍候'); return; }
    if (!(await confirmDialog({ kicker: 'Delete', title: '删除笔记', desc: '确定删除选中的 ' + keys.length + ' 篇笔记吗？删除后会直接发布到线上。', confirmText: '删除', danger: true }))) return;
    state.busy = true;
    deleteNotesByKeys(keys, function () { reloadFresh(); }).then(function () { state.busy = false; });
  }
  function deleteCurrentNotesFolder() {
    if (!state.active) { showLogin(); return; }
    var folder = currentHashDir();
    if (!folder) { UI.toast('请先进入要删除的文件夹'); return; }
    if (state.busy) { UI.toast('上一个操作还在进行，请稍候'); return; }
    state.busy = true;
    loadDataFile('notes').then(async function (pair) {
      var data = pair.data;
      var keys = keysUnderFolder(data.files, folder);
      if (!(await confirmDialog({ kicker: 'Delete folder', title: '删除文件夹', desc: '确定删除文件夹「' + folder + '」' + (keys.length ? '及其中的 ' + keys.length + ' 篇笔记' : '（空文件夹）') + '吗？操作会直接发布到线上。', confirmText: '删除', danger: true }))) return null;
      keys.forEach(function (k) { delete data.files[k]; });
      data.folders = data.folders.filter(function (f) { return f !== folder && f.indexOf(folder + '/') !== 0; });
      finalizeData(data, 'notes');
      return saveRemoteFile('assets/data/notes.js', serializeNotes(data), 'Delete folder ' + folder).then(function () {
        UI.toast('已删除文件夹「' + folder + '」，正在刷新…');
        reloadFresh('notes.html');
      });
    }).catch(function (err) {
      UI.toast('删除文件夹失败：' + (err && err.message ? err.message : err));
    }).then(function () { state.busy = false; });
  }

  function applyResourceMove(plan, opts) {
    opts = opts || {};
    if (!state.active) { showLogin(); return; }
    if (state.busy) { UI.toast('上一个操作还在进行，请稍候'); return; }
    state.busy = true;
    loadDataFile('resources').then(function (pair) {
      var data = pair.data;
      if (opts.moveFrom && opts.moveTo) {
        if (opts.destParent && data.folders.indexOf(opts.destParent) < 0) throw new Error('目标文件夹不存在：' + opts.destParent);
        if (data.folders.indexOf(opts.moveTo) >= 0) throw new Error('目标位置已有同名文件夹：' + opts.moveTo);
        plan = keysUnderFolder(data.files, opts.moveFrom).map(function (k) {
          return { old: k, new: opts.moveTo + k.slice(opts.moveFrom.length) };
        });
      }
      if (opts.renameFrom && opts.renameTo) {
        plan = keysUnderFolder(data.files, opts.renameFrom).map(function (k) {
          return { old: k, new: opts.renameTo + k.slice(opts.renameFrom.length) };
        });
        if (data.folders.indexOf(opts.renameTo) >= 0) throw new Error('目标文件夹已存在：' + opts.renameTo);
      }
      var moving = {};
      plan.forEach(function (p) { moving[p.old] = true; });
      var seen = {};
      plan.forEach(function (p) {
        if (p.old === p.new) return;
        if (seen[p.new] || (data.files[p.new] && !moving[p.new])) {
          throw new Error('目标位置已存在同名文件：' + p.new);
        }
        seen[p.new] = true;
      });
      if (opts.forbidFolder && data.folders.indexOf(opts.forbidFolder) >= 0) {
        throw new Error('目标文件夹已存在：' + opts.forbidFolder);
      }
      var changes = plan.filter(function (p) { return p.old !== p.new && data.files[p.old]; });
      var chain = Promise.resolve();
      changes.forEach(function (p) {
        chain = chain.then(function () {
          return getRemoteBytes('resources/' + p.old).then(function (bytes) { p.bytes = bytes; });
        });
      });
      return chain.then(function () {
        var upload = Promise.resolve();
        changes.forEach(function (p) {
          upload = upload.then(function () {
            return uploadBinaryFile('resources/' + p.new, p.bytes, 'Move resource ' + p.old + ' -> ' + p.new);
          });
        });
        return upload;
      }).then(function () {
        var del = Promise.resolve();
        changes.forEach(function (p) {
          del = del.then(function () {
            return deleteRemoteFile('resources/' + p.old, 'Delete moved resource ' + p.old).catch(function (err) {
              if (err && err.status === 404) return null;
              throw err;
            });
          });
        });
        return del;
      }).then(function () {
        changes.forEach(function (p) {
          var rec = data.files[p.old];
          if (!rec) return;
          delete data.files[p.old];
          rec.dir = dirName(p.new);
          rec.name = baseName(p.new);
          rec.url = 'resources/' + encodePath(p.new);
          data.files[p.new] = rec;
        });
        if (opts.folderTransform) data.folders = data.folders.map(opts.folderTransform).filter(Boolean);
        if (opts.targetFolder) data.folders = cleanFolderList(data.folders.concat([opts.targetFolder]));
        if (opts.removeFolders) {
          data.folders = data.folders.filter(function (f) {
            return !opts.removeFolders.some(function (r) { return f === r || f.indexOf(r + '/') === 0; });
          });
        }
        if (!changes.length && !opts.forceSave) { UI.toast('位置没有变化'); return; }
        finalizeData(data, 'resources');
        return saveRemoteFile('assets/data/resources.js', serializeResources(data), opts.message || 'Move resources').then(function () {
          UI.toast(opts.toast || '已完成，正在刷新…');
          reloadFresh(opts.next || undefined);
        });
      });
    }).catch(function (err) {
      UI.toast('操作失败：' + (err && err.message ? err.message : err));
    }).then(function () { state.busy = false; });
  }
  function moveSelectedResources() {
    if (!state.active) { showLogin(); return; }
    var api = window.SiteResourcesAdmin;
    if (!api || !api.selectedKeys) { UI.toast('资源列表还没有准备好'); return; }
    var keys = api.selectedKeys();
    if (!keys.length) { moveCurrentResourcesFolder(); return; }
    openFolderPicker({
      kicker: 'Move',
      title: '移动资源',
      desc: '把选中的 ' + keys.length + ' 个资源移动到下面的文件夹：',
      folders: foldersFromSite(window.SITE_RESOURCES),
      rootLabel: '根目录（资源）',
      initial: currentHashDir(),
      confirmText: '移动到这里'
    }).then(async function (target) {
      if (target === null) return;
      if (!(await confirmDialog({ kicker: 'Move', title: '移动资源', desc: '确定把选中的 ' + keys.length + ' 个资源移动到「' + (target || '根目录') + '」吗？', confirmText: '移动' }))) return;
      var plan = keys.map(function (k) {
        return { old: k, new: target ? target + '/' + baseName(k) : baseName(k) };
      });
      applyResourceMove(plan, {
        targetFolder: target,
        message: 'Move resources to ' + (target || '/'),
        toast: '已移动 ' + plan.length + ' 个资源，正在刷新…'
      });
    });
  }
  function moveCurrentResourcesFolder() {
    if (!state.active) { showLogin(); return; }
    var folder = currentHashDir();
    if (!folder) { UI.toast('请先进入要移动的文件夹'); return; }
    if (state.busy) { UI.toast('上一个操作还在进行，请稍候'); return; }
    var pickerFolders = foldersFromSite(window.SITE_RESOURCES).filter(function (f) {
      return f !== folder && f.indexOf(folder + '/') !== 0;
    });
    var initialParent = folder.split('/').slice(0, -1).join('/');
    openFolderPicker({
      kicker: 'Move folder',
      title: '移动当前文件夹',
      desc: '选择把「' + folder + '」移动到哪个父文件夹下：',
      folders: pickerFolders,
      rootLabel: '根目录（资源）',
      initial: initialParent,
      confirmText: '移动到这里'
    }).then(async function (destParent) {
      if (destParent === null) return;
      var base = folder.split('/').pop();
      if (destParent === folder || (destParent && destParent.indexOf(folder + '/') === 0)) {
        UI.toast('不能移动到自身或自己的子文件夹'); return;
      }
      var newFolder = destParent ? destParent + '/' + base : base;
      if (newFolder === folder) { UI.toast('位置没有变化'); return; }
      if (!(await confirmDialog({ kicker: 'Move', title: '移动文件夹', desc: '确定把文件夹「' + folder + '」移动到「' + (destParent || '根目录') + '」吗？', confirmText: '移动' }))) return;
      applyResourceMove([], {
        moveFrom: folder,
        moveTo: newFolder,
        destParent: destParent,
        folderTransform: function (f) {
          return (f === folder || f.indexOf(folder + '/') === 0) ? newFolder + f.slice(folder.length) : f;
        },
        targetFolder: destParent,
        forceSave: true,
        message: 'Move folder ' + folder + ' -> ' + newFolder,
        toast: '已把文件夹移动到「' + (destParent || '根目录') + '」，正在刷新…',
        next: 'resources.html#/' + encodePath(newFolder)
      });
    });
  }
  function renameCurrentResourcesFolder() {
    if (!state.active) { showLogin(); return; }
    var folder = currentHashDir();
    if (!folder) { UI.toast('请先进入要重命名的文件夹'); return; }
    if (state.busy) { UI.toast('上一个操作还在进行，请稍候'); return; }
    var oldName = folder.split('/').pop();
    var parent = folder.split('/').slice(0, -1).join('/');
    openFolderDialog({
      kicker: 'Rename',
      title: '重命名文件夹',
      desc: '只修改文件夹「' + folder + '」的名称，里面的内容保持不变。',
      label: '新名称',
      value: oldName,
      placeholder: '文件夹名称',
      confirmText: '重命名',
      validate: validateFolderName
    }).then(async function (name) {
      if (name === null) return;
      var newFolder = parent ? parent + '/' + name : name;
      if (newFolder === folder) return;
      if (!(await confirmDialog({ kicker: 'Rename', title: '重命名文件夹', desc: '确定把文件夹「' + folder + '」重命名为「' + name + '」吗？', confirmText: '重命名' }))) return;
      applyResourceMove([], {
        renameFrom: folder,
        renameTo: newFolder,
        folderTransform: function (f) {
          return (f === folder || f.indexOf(folder + '/') === 0) ? newFolder + f.slice(folder.length) : f;
        },
        targetFolder: newFolder,
        forceSave: true,
        message: 'Rename folder ' + folder + ' -> ' + newFolder,
        toast: '已重命名文件夹，正在刷新…',
        next: 'resources.html#/' + encodePath(newFolder)
      });
    });
  }
  function openResourceEditor() {
    if (!state.active) { showLogin(); return; }
    var api = window.SiteResourcesAdmin;
    if (!api || !api.selectedKeys) { UI.toast('资源列表还没有准备好'); return; }
    var keys = api.selectedKeys();
    if (!keys.length) { UI.toast('请先勾选要编辑的资源'); return; }
    if (keys.length > 1) { UI.toast('编辑一次只能勾选一个资源'); return; }
    var key = keys[0];
    var f = (window.SITE_RESOURCES && window.SITE_RESOURCES.files && window.SITE_RESOURCES.files[key]) || {};
    openDescDialog({ title: '编辑资源', subtitle: '文件夹：' + (f.dir || '根目录'), name: f.name || baseName(key), value: f.desc || '', confirmText: '保存' }).then(function (result) {
      if (!result) return;
      if (state.busy) { UI.toast('上一个操作还在进行，请稍候'); return; }
      var newName = String(result.name || '').trim();
      var desc = String(result.desc || '').trim();
      state.busy = true;
      loadDataFile('resources').then(function (pair) {
        var data = pair.data;
        data.files = data.files || {};
        var rec = data.files[key];
        if (!rec) throw new Error('资源不存在，可能刚被删除');
        var dir = rec.dir || (key.indexOf('/') >= 0 ? dirName(key) : '');
        var oldName = rec.name || baseName(key);
        var newKey = key;
        if (newName !== oldName) {
          if (!newName) throw new Error('请填写名称');
          newKey = dir ? dir + '/' + newName : newName;
          if (newKey !== key && data.files[newKey]) throw new Error('该文件夹里已经有一个叫「' + newName + '」的文件');
        }
        var chain = Promise.resolve();
        if (newKey !== key) {
          chain = getRemoteBytes('resources/' + key).then(function (bytes) {
            return uploadBinaryFile('resources/' + newKey, bytes, 'Rename resource ' + key + ' -> ' + newKey);
          }).then(function () {
            return deleteRemoteFile('resources/' + key, 'Delete old resource ' + key).catch(function (err) {
              if (err && err.status === 404) return null;
              throw err;
            });
          });
        }
        return chain.then(function () {
          if (newKey !== key) {
            delete data.files[key];
            rec.name = newName;
            rec.title = stripExt(newName);
            rec.dir = dir;
            rec.url = 'resources/' + encodePath(newKey);
            data.files[newKey] = rec;
          }
          if (desc) data.files[newKey].desc = desc; else delete data.files[newKey].desc;
          finalizeData(data, 'resources');
          return saveRemoteFile('assets/data/resources.js', serializeResources(data), 'Edit resource ' + newKey);
        });
      }).then(function () {
        UI.toast('资源已保存，正在刷新…');
        reloadFresh();
      }).catch(function (err) {
        UI.toast('保存失败：' + (err && err.message ? err.message : err));
      }).then(function () { state.busy = false; });
    });
  }
  function deleteResourcesAction() {
    if (!state.active) { showLogin(); return; }
    var api = window.SiteResourcesAdmin;
    if (!api || !api.selectedKeys) { UI.toast('资源列表还没有准备好'); return; }
    var keys = api.selectedKeys();
    if (!keys.length) { deleteCurrentResourcesFolder(); return; }
    deleteSelectedResources();
  }
  function deleteCurrentResourcesFolder() {
    if (!state.active) { showLogin(); return; }
    var folder = currentHashDir();
    if (!folder) { UI.toast('请先进入要删除的文件夹'); return; }
    if (state.busy) { UI.toast('上一个操作还在进行，请稍候'); return; }
    state.busy = true;
    loadDataFile('resources').then(async function (pair) {
      var data = pair.data;
      var keys = keysUnderFolder(data.files, folder);
      if (!(await confirmDialog({ kicker: 'Delete folder', title: '删除文件夹', desc: '确定删除文件夹「' + folder + '」' + (keys.length ? '及其中的 ' + keys.length + ' 个资源文件' : '（空文件夹）') + '吗？操作会直接发布到线上。', confirmText: '删除', danger: true }))) return null;
      var chain = Promise.resolve();
      keys.forEach(function (k) {
        chain = chain.then(function () {
          return deleteRemoteFile('resources/' + k, 'Delete resource ' + k).catch(function (err) {
            if (err && err.status === 404) return null;
            throw err;
          });
        });
      });
      return chain.then(function () {
        keys.forEach(function (k) { delete data.files[k]; });
        data.folders = data.folders.filter(function (f) { return f !== folder && f.indexOf(folder + '/') !== 0; });
        finalizeData(data, 'resources');
        return saveRemoteFile('assets/data/resources.js', serializeResources(data), 'Delete folder ' + folder).then(function () {
          UI.toast('已删除文件夹「' + folder + '」，正在刷新…');
          reloadFresh('resources.html');
        });
      });
    }).catch(function (err) {
      UI.toast('删除文件夹失败：' + (err && err.message ? err.message : err));
    }).then(function () { state.busy = false; });
  }

  /* ---------------- inject controls into normal pages ---------------- */
  function removePageControls() {
    var nodes = document.querySelectorAll('[data-sa-injected]');
    Array.prototype.forEach.call(nodes, function (el) {
      if (el.classList.contains('sa-reader-actions')) {
        var toc = document.getElementById('tocToggle');
        var tb = document.querySelector('.reader-toolbar');
        if (toc && tb && toc.parentElement === el) tb.appendChild(toc);
      }
      el.remove();
    });
  }
  function addAdminBar(container, html, bind) {
    var bar = document.createElement('div');
    bar.className = 'sa-admin-bar';
    bar.setAttribute('data-sa-injected', '1');
    bar.innerHTML = html;
    container.appendChild(bar);
    if (bind) bind(bar);
    return bar;
  }
  function renderPageControls() {
    removePageControls();
    ensureModals();
    if (!state.active) return;
    var page = document.body.dataset.page;
    var noteReader = page === 'notes' && !!document.getElementById('noteContent');
    if (page === 'home') {
      var links = document.querySelector('.profile-links');
      if (links) {
        var bw = document.createElement('button');
        bw.type = 'button';
        bw.className = 'profile-link';
        bw.setAttribute('data-sa-injected', '1');
        bw.innerHTML = '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-key"></use></svg>修改密码';
        bw.addEventListener('click', showPassword);
        var lo = document.createElement('button');
        lo.type = 'button';
        lo.className = 'profile-link';
        lo.setAttribute('data-sa-injected', '1');
        lo.innerHTML = '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-logout"></use></svg>退出登录';
        lo.addEventListener('click', logout);
        links.appendChild(bw);
        links.appendChild(lo);
      }
      return;
    }
    if (page === 'notes' && !noteReader) {
      var noteSlot = document.getElementById('notesAdminSlot');
      if (!noteSlot) return;
      addAdminBar(noteSlot,
        '<button class="sa-btn sa-btn-primary" type="button" data-admin-new-note><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-plus"></use></svg>新建笔记</button>' +
        '<button class="sa-btn" type="button" data-admin-new-folder><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-plus"></use></svg>新建文件夹</button>' +
        '<button class="sa-btn" type="button" data-admin-move-notes><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-folder"></use></svg>移动</button>' +
        '<button class="sa-btn" type="button" data-admin-rename-folder><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-folder"></use></svg>重命名</button>' +
        '<button class="sa-btn sa-btn-danger" type="button" data-admin-delete-notes><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-trash"></use></svg>删除</button>' +
        '<button class="sa-btn" type="button" data-admin-select-all><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-check"></use></svg>全选</button>',
        function (bar) {
          var newBtn = bar.querySelector('[data-admin-new-note]');
          if (newBtn) newBtn.addEventListener('click', openNewNoteEditor);
          var nfBtn = bar.querySelector('[data-admin-new-folder]');
          if (nfBtn) nfBtn.addEventListener('click', function () { createFolder('notes'); });
          var mvBtn = bar.querySelector('[data-admin-move-notes]');
          if (mvBtn) mvBtn.addEventListener('click', moveSelectedNotes);
          var rnBtn = bar.querySelector('[data-admin-rename-folder]');
          if (rnBtn) rnBtn.addEventListener('click', renameCurrentNotesFolder);
          var delBtn = bar.querySelector('[data-admin-delete-notes]');
          if (delBtn) delBtn.addEventListener('click', deleteNotesAction);
          var selBtn = bar.querySelector('[data-admin-select-all]');
          if (selBtn) selBtn.addEventListener('click', function () {
            var boxes = document.querySelectorAll('#notesMain input[data-sa-check]');
            if (!boxes.length) { UI.toast('当前页没有可以勾选的笔记'); return; }
            var all = Array.prototype.every.call(boxes, function (cb) { return cb.checked; });
            Array.prototype.forEach.call(boxes, function (cb) { cb.checked = !all; });
          });
        });
      return;
    }
    if (page === 'resources') {
      var resSlot = document.getElementById('resAdminSlot');
      if (!resSlot) return;
      addAdminBar(resSlot,
        '<button class="sa-btn sa-btn-primary" type="button" data-admin-upload><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-upload"></use></svg>上传文件</button>' +
        '<button class="sa-btn" type="button" data-admin-new-folder><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-plus"></use></svg>新建文件夹</button>' +
        '<button class="sa-btn" type="button" data-admin-edit-res><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-notes"></use></svg>编辑</button>' +
        '<button class="sa-btn" type="button" data-admin-rename-folder><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-folder"></use></svg>重命名文件夹</button>' +
        '<button class="sa-btn sa-btn-danger" type="button" data-admin-delete-res><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-trash"></use></svg>删除</button>',
        function (bar) {
          var up = bar.querySelector('[data-admin-upload]');
          if (up) up.addEventListener('click', openUpload);
          var nfBtn = bar.querySelector('[data-admin-new-folder]');
          if (nfBtn) nfBtn.addEventListener('click', function () { createFolder('resources'); });
          var mvBtn = bar.querySelector('[data-admin-move-res]');
          if (mvBtn) mvBtn.addEventListener('click', moveSelectedResources);
          var editBtn = bar.querySelector('[data-admin-edit-res]');
          if (editBtn) editBtn.addEventListener('click', openResourceEditor);
          var rnBtn = bar.querySelector('[data-admin-rename-folder]');
          if (rnBtn) rnBtn.addEventListener('click', renameCurrentResourcesFolder);
          var delBtn = bar.querySelector('[data-admin-delete-res]');
          if (delBtn) delBtn.addEventListener('click', deleteResourcesAction);
        });
      return;
    }
    if (noteReader || page === 'note') {
      var noteSlot = document.getElementById('noteAdminSlot');
      if (!noteSlot) return;
      var key = new URLSearchParams(location.search).get('note') || '';
      if (!key) return;
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'sa-btn sa-btn-edit';
      editBtn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-notes"></use></svg>编辑';
      editBtn.addEventListener('click', function () { openExistingNoteEditor(key); });
      addAdminBar(noteSlot, '', function (bar) { bar.appendChild(editBtn); });
      return;
    }
    if (page === 'about') {
      var aboutSlot = document.getElementById('aboutAdminSlot');
      if (!aboutSlot) return;
      addAdminBar(aboutSlot,
        '<button class="sa-btn" type="button" data-admin-edit-about><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-notes"></use></svg>编辑</button>',
        function (bar) {
          var b = bar.querySelector('[data-admin-edit-about]');
          if (b) b.addEventListener('click', openAboutEditor);
        });
      return;
    }
  }

  /* ---------------- global delegated listeners ---------------- */
  document.addEventListener('click', function (ev) {
    var rm = ev.target.closest ? ev.target.closest('[data-upload-remove]') : null;
    if (rm) {
      var idx = Number(rm.getAttribute('data-upload-remove'));
      if (!isNaN(idx)) {
        state.pendingUploadFiles.splice(idx, 1);
        if ($('saUploadFiles')) $('saUploadFiles').value = '';
        renderUploadList();
      }
    }
  });

  /* ---------------- expose ---------------- */
  window.SiteAdmin = {
    isActive: isActive,
    showLogin: showLogin,
    logout: logout,
    showPassword: showPassword,
    openNote: openExistingNoteEditor,
    openNewNote: openNewNoteEditor,
    openAbout: openAboutEditor,
    refresh: renderPageControls
  };

  /* ---------------- auto restore session ---------------- */
  function restore() {
    var token = '';
    try { token = sessionStorage.getItem(TOKEN_SESSION) || localStorage.getItem(TOKEN_LOCAL) || ''; } catch (e) {}
    if (token) {
      state.token = token;
      state.active = true;
      state.resolved = true;
      emit('restore');
      return;
    }
    state.resolved = true;
  }

  restore();
  renderPageControls();
})();
