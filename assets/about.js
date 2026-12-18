(function () {
  'use strict';
  var root = document.getElementById('aboutContent');
  if (!root) return;
  fetch('about.md', { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    })
    .then(function (md) {
      if (window.SiteMarkdown) window.SiteMarkdown.mount(root, md);
      else root.textContent = md;
    })
    .catch(function () {
      root.innerHTML = '<p>关于我暂时加载失败了，可以直接编辑站点根目录的 about.md 后再刷新。</p>';
    });
})();
