# suao77.github.io

suao77 的个人主页：纯静态 HTML / CSS / JS，无框架、无构建步骤，直接部署到 GitHub Pages。

## 页面

```
.
├── index.html            首页（头像 + 四个入口）
├── notes.html            笔记（文件夹式目录 + 全文搜索）
├── note.html             笔记阅读页（Markdown + KaTeX + 目录）
├── resources.html        资源（文件夹式目录 + 勾选后批量打包 ZIP 下载）
├── games.html            小游戏（扫雷 + 两个复刻计划卡片）
├── minesweeper.html      扫雷（初级 9×9、中级 16×16、高级 30×16）
├── about.html            关于我（渲染 about.md）
├── 404.html
├── about.md              关于我正文
├── resources/            资源原始文件（会出现在资源页）
├── assets/
│   ├── style.css         完整设计系统（默认黑暗主题 + 可切换亮色主题）
│   ├── script.js         主题切换、导航高亮、入场动画、卡片追光
│   ├── markdown.js       Markdown + KaTeX 渲染（本地 vendor）
│   ├── notes.js          笔记目录 / 搜索逻辑
│   ├── note.js           笔记阅读页逻辑
│   ├── resources.js      资源目录 + 自写 STORE ZIP 打包下载
│   ├── admin.js          内嵌式管理员功能（登录、笔记/资源编辑、上传、改密）
│   ├── admin-config.js   管理员密码加密保存的仓库写入凭据
│   ├── minesweeper.js    扫雷逻辑
│   ├── about.js          加载 about.md
│   ├── data/             内容数据（由构建脚本生成，不要手改）
│   ├── notes-assets/     笔记引用的图片（由构建脚本复制）
│   ├── vendor/           marked + katex（本地化，不走 CDN）
│   ├── icons.svg         图标 sprite（外链 <use>）
│   ├── avatar.png        头像（绪山真寻）
│   └── covers/           游戏封面 SVG
└── .nojekyll
```

## 管理后台

管理功能已经内嵌在普通页面里，没有单独的 admin 页面。在首页**双击头像**（手机上快速双击）会弹出管理员登录框，输入管理员密码后：

- **首页**：头像下方出现「修改密码」和「退出登录」；
- **笔记页**：顶部出现管理员条，可新建笔记、勾选当前文件夹里的笔记批量删除；点进笔记后右上角有「编辑」按钮（可改正文、文件夹、文件名，支持 Markdown 预览）；
- **资源页**：顶部出现管理员条，可批量上传文件到指定文件夹、勾选资源批量删除；
- **关于我**：右上角出现「编辑」按钮，可在线修改 `about.md` 并预览。

登录时默认勾选「在这个浏览器上记住登录状态」，之后刷新页面或切换页面都不需要重新输入密码；退出登录可清除登录状态。登录后可以在首页「修改密码」更换管理员密码（新密码至少 6 位）。后台使用经过密码加密保护的仓库凭据写入 GitHub，发布后等待 GitHub Pages 构建（通常 1～2 分钟）即可在线上看到。

## 更新内容

### 笔记

把 Markdown 文件放进 `D:\Documents\.md\学习笔记`（可改路径），然后在上一级
`D:\Documents\deepseek-harness\default-workspace` 运行：

```bash
node suao77_build_content.mjs
# 或指定笔记目录
node suao77_build_content.mjs --notes "D:\Documents\.md\学习笔记"
```

脚本会：
- 递归扫描所有 `.md`，生成 `assets/data/notes.js`（浏览器端不需要联网读取文件）；
- 把笔记里引用的图片复制到 `assets/notes-assets/`，并把绝对路径（Typora 的 `C:\...`）按文件名映射到笔记目录里的同名图片；
- 找不到的图片在阅读页会显示「图片缺失」占位，不影响正文；
- 同时扫描 `resources/` 生成 `assets/data/resources.js`。

笔记页支持 KaTeX 公式（`$...$` / `$$...$$`）、Markdown 表格、代码块、全文搜索、目录（TOC）、上一篇/下一篇。希腊字母等大写 LaTeX 命令已在渲染层做兼容转换。

### 资源

把要分享的文件直接放进 `resources/`（可以分子文件夹），然后重新运行一次构建脚本。
资源页里可以按目录浏览、搜索、勾选（支持「全选当前目录」），点「下载选中（ZIP）」会在浏览器里现场打包下载，文件名保留相对路径。

### 关于我

直接编辑 `about.md`，刷新页面即可（不需要重新构建）。

### 小游戏

- 扫雷在 `minesweeper.html` + `assets/minesweeper.js`，支持鼠标、触屏长按、插旗模式、首击安全、计时和本地最佳记录。
- `games.html` 上 Buckshot Roulette 与 Drunken Goddess Reflux 目前是「复刻计划」占位卡片，点开有方案说明；之后接入网页版时替换为真实链接即可。

## 本地预览

```bash
python -m http.server 8000
```

打开 <http://localhost:8000>。注意直接双击 `file://` 打开会因浏览器 `fetch` 限制导致 `about.md` 加载失败，建议用本地服务器；GitHub Pages 线上正常。

## 部署

推到 `main` 分支即可（GitHub Pages：Settings → Pages → Deploy from a branch → `main` / `(root)`）。
站点地址：<https://suao77.github.io/>

工作区里的 `suao77_publish.py` 可通过 GitHub REST API 上传文件（需要 `GITHUB_TOKEN` 环境变量）。

## 说明

- 主题跟随系统亮 / 暗色设置（`prefers-color-scheme`），不需要手动切换。
- 全站字体使用系统字体栈，不加载外链字体；marked、KaTeX 与其字体均放在 `assets/vendor/`。
- 尊重 `prefers-reduced-motion`。
- 两个候选游戏的原始素材版权归原作者，网页复刻只重写玩法并使用自制/重绘资源。

## 管理员入口

在首页双击（手机为双击）头像，输入管理员密码即可登录。登录后可在笔记页/资源页/关于页直接管理内容，保存会自动提交到 GitHub Pages。旧的独立 `admin.html` 已移除。

## 缓存与更新

`sw.js` 是 Service Worker，首次访问后会预缓存所有页面和核心资源，之后的页面跳转直接走本地缓存，同时在后台刷新，速度很快且支持离线打开。**修改站点文件后要同步更新 `sw.js` 里的 `VERSION`（例如 `suao77-v1` → `suao77-v2`）以及 HTML 里带 `?v=` 的资源版本号**，否则老缓存不会更新。管理员通过面板保存时自动清理了本地缓存并强刷。
