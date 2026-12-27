/* Markdown + KaTeX renderer (depends on marked + katex globals) */
(function () {
  'use strict';
  var GREEK = {
    Alpha: 'A', Beta: 'B', Epsilon: 'E', Zeta: 'Z', Eta: 'H', Iota: 'I',
    Kappa: 'K', Mu: 'M', Nu: 'N', Omicron: 'O', Rho: 'P', Tau: 'T', Chi: 'X'
  };

  function fixMath(tex) {
    return String(tex)
      .replace(/\\(Alpha|Beta|Epsilon|Zeta|Eta|Iota|Kappa|Mu|Nu|Omicron|Rho|Tau|Chi)\b/g, function (m, name) {
        return '\\mathrm{' + GREEK[name] + '}';
      })
      .replace(/\\omicron\b/g, 'o');
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  function renderMath(tex, displayMode) {
    var source = fixMath(tex);
    if (window.katex && typeof window.katex.renderToString === 'function') {
      try {
        return window.katex.renderToString(source, {
          displayMode: !!displayMode,
          throwOnError: false,
          strict: false,
          trust: false
        });
      } catch (e) {
        /* fall through */
      }
    }
    return '<code class="math-fallback">' + escapeHtml(source) + '</code>';
  }

  var markedReady = false;
  function setupMarked() {
    if (markedReady || !window.marked) return;
    markedReady = true;
    var M = window.marked;
    M.use({
      gfm: true,
      breaks: false,
      extensions: [
        {
          name: 'mathBlock',
          level: 'block',
          start: function (src) {
            var m = src.match(/\$\$/);
            return m ? m.index : undefined;
          },
          tokenizer: function (src) {
            var m = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n+|$)/.exec(src);
            if (m) {
              return { type: 'mathBlock', raw: m[0], text: m[1].trim() };
            }
            return undefined;
          },
          renderer: function (token) {
            return '<div class="math-block">' + renderMath(token.text, true) + '</div>\n';
          }
        },
        {
          name: 'mathInline',
          level: 'inline',
          start: function (src) {
            var i = src.indexOf('$');
            return i === -1 ? undefined : i;
          },
          tokenizer: function (src) {
            var display = /^\$\$([\s\S]+?)\$\$/.exec(src);
            if (display) {
              return { type: 'mathInline', raw: display[0], text: display[1].trim(), display: true };
            }
            var m = /^\$(?![\s$])((?:\\.|[^$\\\n])+?)(?<!\s)\$/.exec(src);
            if (m) {
              return { type: 'mathInline', raw: m[0], text: m[1], display: false };
            }
            return undefined;
          },
          renderer: function (token) {
            return renderMath(token.text, !!token.display);
          }
        }
      ]
    });
  }

  /* Marked/CommonMark mis-reads **bold** when the closing ** is preceded by
     punctuation (e.g. ！) and followed directly by a CJK character. Inserting
     an invisible <wbr> fixes the flanking rules without adding visible space. */
  var PUNCT_RE = null;
  try { PUNCT_RE = new RegExp('[\\p{P}\\p{S}]', 'u'); } catch (e) {}
  function isPunctChar(ch) {
    if (!ch) return false;
    if (PUNCT_RE) return PUNCT_RE.test(ch);
    return /[!-\/:-@\[-`{-~，。！？：；、（）「」『』《》【】…—·]/.test(ch);
  }
  function isSpaceChar(ch) {
    return !ch || /\s/.test(ch);
  }
  function fixEmphasisChunk(chunk) {
    if (chunk.indexOf('**') === -1) return chunk;
    var out = '';
    var i = 0;
    while (i < chunk.length) {
      if (chunk.charAt(i) === '*' && chunk.charAt(i + 1) === '*') {
        var prev = i > 0 ? chunk.charAt(i - 1) : '';
        var next = i + 2 < chunk.length ? chunk.charAt(i + 2) : '';
        var addBefore = isPunctChar(next) && !isSpaceChar(prev) && !isPunctChar(prev);
        var addAfter = isPunctChar(prev) && !isSpaceChar(next) && !isPunctChar(next);
        if (addBefore) out += '<wbr>';
        out += '**';
        if (addAfter) out += '<wbr>';
        i += 2;
      } else {
        out += chunk.charAt(i);
        i++;
      }
    }
    return out;
  }
  function fixCjkEmphasis(text) {
    if (text.indexOf('**') === -1) return text;
    var protectRe = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`|\$\$[\s\S]+?\$\$|\$(?![\s$])(?:\\.|[^$\\\n])+?\$)/g;
    var out = '';
    var last = 0;
    var m;
    while ((m = protectRe.exec(text))) {
      out += fixEmphasisChunk(text.slice(last, m.index));
      out += m[0];
      last = m.index + m[0].length;
    }
    out += fixEmphasisChunk(text.slice(last));
    return out;
  }

  function render(md) {
    setupMarked();
    var text = String(md == null ? '' : md).replace(/\r\n?/g, '\n');
    if (window.marked && typeof window.marked.parse === 'function') {
      return window.marked.parse(fixCjkEmphasis(text));
    }
    return '<pre>' + escapeHtml(text) + '</pre>';
  }

  function hydrate(root) {
    if (!root) return [];
    // headings + ids
    var headings = [];
    root.querySelectorAll('h1, h2, h3, h4').forEach(function (h, i) {
      var id = 'sec-' + (i + 1);
      h.id = id;
      headings.push({ id: id, text: h.textContent.trim(), html: h.innerHTML, level: Number(h.tagName.charAt(1)) });
    });
    // wrap tables
    root.querySelectorAll('table').forEach(function (table) {
      if (table.parentElement && table.parentElement.classList.contains('table-wrap')) return;
      var wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      table.parentNode.insertBefore(wrap, table);
      wrap.appendChild(table);
    });
    // external links
    root.querySelectorAll('a[href]').forEach(function (a) {
      var href = a.getAttribute('href') || '';
      if (/^https?:\/\//i.test(href)) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
    });
    // images
    root.querySelectorAll('img').forEach(function (img) {
      img.setAttribute('loading', 'lazy');
      img.setAttribute('decoding', 'async');
      img.addEventListener('error', function () {
        var note = document.createElement('span');
        note.className = 'missing-image';
        note.textContent = '（图片加载失败：' + (img.getAttribute('alt') || '未命名') + '）';
        img.replaceWith(note);
      }, { once: true });
    });
    // copy buttons for code blocks
    root.querySelectorAll('pre').forEach(function (pre) {
      if (pre.querySelector('.code-copy')) return;
      var code = pre.querySelector('code') || pre;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'code-copy';
      btn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-copy"></use></svg>复制';
      btn.addEventListener('click', function () {
        var text = code.textContent || '';
        var done = function () {
          btn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-check"></use></svg>已复制';
          setTimeout(function () {
            btn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#i-copy"></use></svg>复制';
          }, 1600);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, function () { SiteUI.toast('复制失败'); });
        } else {
          var ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand('copy'); done(); } catch (e) { SiteUI.toast('复制失败'); }
          ta.remove();
        }
      });
      pre.appendChild(btn);
    });
    return headings;
  }

  window.SiteMarkdown = {
    render: render,
    hydrate: hydrate,
    mount: function (root, md) {
      if (!root) return [];
      root.innerHTML = render(md);
      return hydrate(root);
    }
  };
})();
