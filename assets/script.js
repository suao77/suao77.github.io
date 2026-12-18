(function () {
  'use strict';

  /* ---------- 主题切换 ---------- */
  var root = document.documentElement;
  var themeBtn = document.getElementById('theme-toggle');
  var darkMedia = window.matchMedia('(prefers-color-scheme: dark)');

  function storedTheme() {
    try {
      var t = localStorage.getItem('theme');
      return t === 'dark' || t === 'light' ? t : null;
    } catch (e) {
      return null;
    }
  }

  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    if (themeBtn) {
      var label = theme === 'dark' ? '切换到浅色主题' : '切换到深色主题';
      themeBtn.setAttribute('aria-label', label);
      themeBtn.setAttribute('title', label);
    }
  }

  applyTheme(root.getAttribute('data-theme') || (darkMedia.matches ? 'dark' : 'light'));

  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try {
        localStorage.setItem('theme', next);
      } catch (e) { /* 忽略隐私模式下的存储错误 */ }
    });
  }

  function onSystemThemeChange(e) {
    if (!storedTheme()) {
      applyTheme(e.matches ? 'dark' : 'light');
    }
  }

  if (darkMedia.addEventListener) {
    darkMedia.addEventListener('change', onSystemThemeChange);
  } else if (darkMedia.addListener) {
    darkMedia.addListener(onSystemThemeChange);
  }

  /* ---------- 年份 ---------- */
  var yearEl = document.getElementById('year');
  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }

  /* ---------- GitHub 项目自动同步 ---------- */
  var grid = document.getElementById('repo-grid');
  if (!grid) {
    return;
  }

  var API = 'https://api.github.com/users/suao77/repos?per_page=100&sort=updated';
  var REPOS_URL = 'https://github.com/suao77?tab=repositories';
  var CACHE_KEY = 'suao77-repos-v1';
  var CACHE_TTL = 10 * 60 * 1000;
  var COLORS = {
    JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572a5', HTML: '#e34c26',
    CSS: '#563d7c', Vue: '#41b883', Java: '#b07219', C: '#555555', 'C++': '#f34b7d',
    'C#': '#178600', Go: '#00add8', Rust: '#dea584', Shell: '#89e051', Ruby: '#701516',
    PHP: '#4f5d95', Kotlin: '#a97bff', Swift: '#f05138', Dart: '#00b4ab',
    'Jupyter Notebook': '#da5b0b', PowerShell: '#012456', Dockerfile: '#384d54',
    Makefile: '#427819', Lua: '#000080', SCSS: '#c6538c', Astro: '#ff5a03',
    Svelte: '#ff3e00', 'Vim Script': '#199f4b'
  };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  function formatDate(iso) {
    try {
      return new Intl.DateTimeFormat('zh-CN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      }).format(new Date(iso));
    } catch (e) {
      return String(iso || '').slice(0, 10);
    }
  }

  function messageBox(text) {
    var box = el('div', 'panel repo-empty');
    box.appendChild(el('p', '', text));
    var link = el('a', '', '去 GitHub 看看 ↗');
    link.href = REPOS_URL;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    box.appendChild(link);
    return box;
  }

  function renderRepos(repos) {
    grid.textContent = '';
    var list = (Array.isArray(repos) ? repos : []).filter(function (r) {
      return r && r.name;
    });

    if (!list.length) {
      grid.appendChild(messageBox('还没有公开的仓库——等我去 GitHub 上搬点东西过来。'));
      return;
    }

    list.sort(function (a, b) {
      if (!!a.fork !== !!b.fork) {
        return a.fork ? 1 : -1;
      }
      if ((b.stargazers_count || 0) !== (a.stargazers_count || 0)) {
        return (b.stargazers_count || 0) - (a.stargazers_count || 0);
      }
      return new Date(b.pushed_at || 0) - new Date(a.pushed_at || 0);
    });

    list.forEach(function (repo) {
      var card = el('a', 'panel repo-card');
      card.href = repo.html_url || ('https://github.com/suao77/' + encodeURIComponent(repo.name));
      card.target = '_blank';
      card.rel = 'noopener noreferrer';

      var top = el('div', 'repo-top');
      top.appendChild(el('h3', 'repo-name', repo.name));
      if (repo.fork) {
        top.appendChild(el('span', 'repo-badge', 'Fork'));
      }
      card.appendChild(top);
      card.appendChild(el('p', 'repo-desc', repo.description || '暂无描述'));

      var meta = el('div', 'repo-meta');
      if (repo.language) {
        var lang = el('span', 'repo-lang');
        var dot = el('span', 'dot');
        dot.style.background = COLORS[repo.language] || '#8a8f98';
        lang.appendChild(dot);
        lang.appendChild(document.createTextNode(repo.language));
        meta.appendChild(lang);
      }
      if (repo.stargazers_count > 0) {
        meta.appendChild(el('span', 'repo-stat', '★ ' + repo.stargazers_count));
      }
      if (repo.forks_count > 0) {
        meta.appendChild(el('span', 'repo-stat', 'Fork ' + repo.forks_count));
      }
      if (repo.pushed_at) {
        meta.appendChild(el('span', 'repo-updated', '更新于 ' + formatDate(repo.pushed_at)));
      }
      card.appendChild(meta);
      grid.appendChild(card);
    });
  }

  function readCache() {
    try {
      var raw = sessionStorage.getItem(CACHE_KEY);
      if (!raw) {
        return null;
      }
      var parsed = JSON.parse(raw);
      if (parsed && Date.now() - parsed.t < CACHE_TTL && Array.isArray(parsed.d)) {
        return parsed.d;
      }
    } catch (e) { /* 忽略损坏的缓存 */ }
    return null;
  }

  function writeCache(data) {
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), d: data }));
    } catch (e) { /* 忽略 */ }
  }

  var cached = readCache();
  if (cached) {
    renderRepos(cached);
    return;
  }

  fetch(API, { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (res) {
      if (!res.ok) {
        throw new Error('HTTP ' + res.status);
      }
      return res.json();
    })
    .then(function (data) {
      writeCache(data);
      renderRepos(data);
    })
    .catch(function () {
      grid.textContent = '';
      grid.appendChild(messageBox('GitHub 接口暂时没有响应，项目列表稍后会自动恢复。'));
    });
})();
