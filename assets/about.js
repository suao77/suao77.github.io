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
      root.innerHTML = '<p>加载失败</p>';
    });
})();
