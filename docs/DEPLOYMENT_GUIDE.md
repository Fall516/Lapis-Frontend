# Lapis-Frontend (`Lapis` & `Classic`) 零基础保姆级部署与上线手册

这份手册面向**从来没有部署过网站的小白用户**和**有自己服务器的进阶玩家**。只要跟着下面选一种最适合你的方式一步步点，几分钟就能在电脑或手机上用起来。

---

## 部署前先知道的一件好事：无需配数据库也能直接跑！

很多开源项目一上来就要求你去注册国外数据库、建几十张表，否则打开就报错或一直转圈。
**Lapis-Frontend 已经内置了「零配置本地持久化引擎」**：
- **不填 `.env`、不注册 Supabase 云数据库**，直接构建上线或本地启动，聊天、人设、日记、点歌、共读导书（TXT/EPUB）、塔罗、21 款小游戏、时间规划、心情日历、碎碎念、零花钱以及 `Classic` 旧前端的所有增删改查功能，**全部 0 毫秒秒开，并自动保存在你当前手机/电脑浏览器的本地存储中**！
- 只有当你需要「多台设备通过 Supabase 云端同步同一份数据库表」时，才需要按本文末尾的可选步骤填入 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_ANON_KEY`。

---

## 方式一：在自己电脑上运行 & 让自己的手机连过来玩（零花费）

### 第 1 步：安装 Node.js（如果电脑里已经装过可跳过）
1. 打开 Node.js 官网：<https://nodejs.org/>
2. 安装仍受 Node.js 官方维护的 LTS 版本（建议 v24 或更新版本）。项目最低要求为 Node.js `22.12.0`。

### 第 2 步：启动项目
1. 打开本项目文件夹 `Lapis-Frontend`；
2. 在文件夹空白处打开终端（Windows 可在地址栏输入 `powershell` 回车；macOS 打开终端 `cd` 到该目录）；
3. 依次输入以下两行命令（第一次跑 `npm ci` 需要等 1～2 分钟下载依赖）：

```bash
npm ci
npm run dev -- --host
```

4. 看到终端出现类似下面的提示就成功了：
   ```text
   ➜  Local:   http://localhost:5173/
   ➜  Network: http://192.168.1.88:5173/
   ```
   - **电脑自己玩**：浏览器打开 `http://localhost:5173/`；
   - **手机真机玩**：让手机和电脑连**同一个 Wi-Fi**，在手机浏览器输入上面显示的 `Network` 地址（如 `http://192.168.1.88:5173/`）即可！
   *(注：如果想让 iPhone 添加到主屏幕后具备最完整的离线 PWA 与麦克风权限，推荐使用下面的方式二免费获取一个 `https://` 网址。)*

---

## 方式二：免费一键部署到公网（最推荐小白！自带 HTTPS，手机随时随地全屏打开）

先把这个仓库上传（或 Fork）到你自己的 **GitHub** 账号下，然后任选下面一个免费托管平台（项目里已经帮你配好了 `vercel.json` 和 `public/_redirects` 防 404 规则，**不需要你改一行代码**）：

### 选项 A：用 Vercel 一键部署（最省心，全程点 3 下鼠标）
1. 打开 <https://vercel.com/>，用你的 GitHub 账号登录；
2. 点击右上角 **`Add New...` → `Project`**，找到你的 **`Lapis-Frontend`** 仓库，点击 **`Import`**；
3. 页面会自动识别出 `Framework Preset: Vite`、`Build Command: npm run build`、`Output Directory: dist`——**什么都不用改**，直接点击最下方的 **`Deploy`**；
4. 等约 1 分钟撒花完成！Vercel 会给你一个免费的 `https://xxx.vercel.app` 网址（你也可以在 Vercel 的 `Settings → Domains` 里绑定你自己的域名）。

### 选项 B：用 Cloudflare Pages 免费部署（国内网络直连更稳更快）
1. 打开 <https://dash.cloudflare.com/> 登录，左侧菜单点 **`Workers 和 Pages` → `创建` → 切到 `Pages` 页签 → `导入现有 Git 存储库`**；
2. 授权并勾选你的 **`Lapis-Frontend`** 仓库，点击「开始设置」；
3. 在构建设置里按下面填写：
   - **框架预设**：选 `Vite`
   - **构建命令**：`npm run build`
   - **构建输出目录**：`dist`
4. 点击 **`保存并部署`**，1 分钟后即可拿到 `https://xxx.pages.dev` 的免费 HTTPS 网址！

### 选项 C：用 Netlify 部署
1. 打开 <https://app.netlify.com/>，点 **`Add new site` → `Import an existing project`** 连上 GitHub 里的 `Lapis-Frontend`；
2. 构建命令填 `npm run build`，发布目录填 `dist`，点 **`Deploy`** 即可（项目自带 `public/_redirects`，刷新任何页面都不会 404）。

---

## 方式三：部署到你自己的云服务器 / 宝塔面板（Baota） / Nginx

如果你买了阿里云、腾讯云、雨云等 VPS 服务器并装了 **宝塔面板**（或原生 Nginx）：

1. **先在本地电脑打包（或在服务器上打包）**：
   在项目根目录执行：
   ```bash
   npm ci
   npm run build
   ```
   打包完成后，项目目录下会生成一个 **`dist`** 文件夹。
2. **上传静态文件**：
   在宝塔面板新建一个纯静态网站（开启免费 Let's Encrypt SSL 证书以支持 HTTPS），把刚才生成的 **`dist` 文件夹里面的所有文件和子文件夹**（注意：包含 `index.html`、`assets/`、`abyssal/`、`manifest.json`、`app-icon-*.png`）全部上传到该网站的根目录。
3. **配置 Nginx 伪静态 / 防刷新 404（非常关键！）**：
   在本仓库的 [`deploy/nginx.conf`](../deploy/nginx.conf) 中已经为你写好了标准 Nginx 配置。在宝塔该站点的「伪静态」或「配置文件」中确保包含以下两段核心规则：
   ```nginx
   # 1. 确保 /abyssal/ 下的 3D 独立舞台与通用母版静态直出，不被错误重写回主站 index.html
   location /abyssal/ {
       try_files $uri $uri/ =404;
   }

   # 2. 主站 React 路由刷新回退
   location / {
       try_files $uri $uri/ /index.html;
   }
   ```
   保存并重载 Nginx 即可完美运行！如果你同时部署了自己的后端 API 服务（例如运行在 `3001` 端口），只需把 `deploy/nginx.conf` 里注释掉的 `location /api/ { proxy_pass ... }` 取消注释即可同源转发。

---

## 方式四：Docker / NAS / Zeabur / Sealos 一键容器部署

仓库根目录已内置多阶段构建 [`Dockerfile`](../Dockerfile) 与 [`.dockerignore`](../.dockerignore)：

```bash
# 1. 构建镜像
docker build -t fall-lapis .

# 2. 启动容器（映射到本地或服务器 8080 端口）
docker run -d --name fall -p 8080:80 --restart unless-stopped fall-lapis
```

启动后浏览器访问 `http://你的服务器IP:8080` 即可（同样支持在群晖/绿联/极空间 NAS 的 Docker 面板中导入运行，或在 Zeabur / Railway 选择 Dockerfile 自动构建）。

---

## 可选进阶配置与常见问题排障（FAQ）

### Q1：iPhone 添加到主屏幕后，怎么确保没有顶部大黑块或浏览器地址栏？
- 请务必使用 iPhone 自带的 **Safari 浏览器** 打开部署好的链接，点底部分享按钮 → **「添加到主屏幕」**，然后从手机桌面上点击新生成的 **`Lapis`** 图标启动（不要继续在 Safari 标签页里看）。
- 主屏 WebClip 使用与前端主题匹配的**主题匹配的状态栏策略**。Lapis 使用 `black-translucent` 并由页面背景延伸到状态区，Classic 浅色使用 `default`，Classic 深色使用 `black`。网页顶栏本身不再使用全局系统磨砂层，安全区仍按设备环境避让。
- 如果你之前添加过旧版快捷方式，把桌面上旧的图标删掉，刷新一次网页重新「添加到主屏幕」即可生效最新高清图标与满屏配置。

### Q2：我想换一套桌面图标怎么换？
在打包（`npm run build`）之前，可在终端运行内置换标脚本：
```bash
# 默认图标（霜透月光水滴与圆润白弧 · 克什米尔深海墨晕视觉中心定版）
npm run set-icon -- DEFAULT

# 或从 docs/icon-presets/ 中选择目前已收录的 M2 几何切面蓝宝石图标
npm run set-icon -- M2
```
或者直接拿你自己的正方形 PNG 图片替换 `public/app-icon-180.png`、`public/app-icon-192.png`、`public/app-icon-512.png` 后重新 `npm run build` 即可。

### Q3：（可选）如果我想接入自己的 Supabase 云数据库怎么做？
1. 将根目录下的 `.env.example` 复制一份改名为 **`.env`**；
2. 填入你在 Supabase 后台看到的 Project URL 与 `anon` public key：
   ```env
   VITE_SUPABASE_URL=https://你的项目ID.supabase.co
   VITE_SUPABASE_ANON_KEY=你的anon公钥
   ```
   *(若在 Vercel / Cloudflare Pages 上部署，则在平台后台的 `Environment Variables` 里添加这两个变量并重新 Deploy 即可。)*
3. 当检测到填入了真实有效的 `VITE_SUPABASE_URL` 时，`src/utils/supabase.ts` 会自动从本地存储模式无缝切换至你的 Supabase 云端客户端。
