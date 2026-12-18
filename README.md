# suao77.github.io

suao77 的个人主页，纯手写 HTML / CSS / JS，通过 GitHub Pages 自动发布。

## 站点结构

```
.
├── index.html          首页
├── 404.html            404 页面
├── assets/
│   ├── avatar.png      头像 / favicon
│   ├── og.png          社交分享预览图
│   ├── style.css       样式（深浅主题）
│   └── script.js       主题切换 + 自动拉取 GitHub 仓库
└── .nojekyll           跳过 Jekyll 构建
```

## 特点

- 颜色、字体全部走 CSS 变量，支持深浅主题（默认跟随系统，可手动切换并记住选择）。
- “项目”区块实时读取 `https://api.github.com/users/suao77/repos`，新建仓库后刷新页面即可看到，不用改代码。
- 响应式布局，手机上头像会移到文字上方；支持 `prefers-reduced-motion`。
- 没有任何第三方依赖、追踪脚本或外链字体。

## 本地预览

```bash
python -m http.server 8000
```

然后打开 <http://localhost:8000>。

## 部署

把改动推到 `main` 分支即可。GitHub Pages 配置：**Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**。

站点地址：<https://suao77.github.io/>

## 想改内容

- 文案：`index.html`
- 配色与排版：`assets/style.css` 顶部的 CSS 变量
- 拉取仓库的用户名：`assets/script.js` 里的 `API` 常量
