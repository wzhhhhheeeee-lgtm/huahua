# 滑滑窗（Break the Window）

> **浏览器窗口就是地形。** 一款将多个桌面浏览器视口（或单屏虚拟子窗口）映射为同一连续 2D 物理世界的跨窗口物理解谜平台游戏，内置 6 大世界 30 关、AI Q 版角色重绘工坊、双角色 RBAC 账号与云端进度中心，以及 Windows 窗外模式。

## 30 分钟内从零启动（推荐路径）

### 环境要求

- **Node.js**：推荐 v24+（已内置 `node:sqlite`，本机已验证 `v24.21.0`；Docker 镜像使用 `node:24-alpine`）
- **浏览器**：Microsoft Edge 或 Google Chrome（桌面端体验最佳）
- **可选（窗外模式）**：Windows 10/11 + 系统自带 `.NET Framework 4.x`

### 1. 安装依赖

```bash
npm ci
```

### 2. 配置环境变量（可选，免配置也可完整游玩 30 关）

```bash
# Windows PowerShell
Copy-Item .env.example .env.local
# macOS / Linux
cp .env.example .env.local
```

按需填写 `.env.local`（切勿提交至版本库）：

- `BTW_ADMIN_USERNAME` / `BTW_ADMIN_PASSWORD`（至少 8 位）：启动时自动使用 `scrypt` 随机盐哈希初始化管理员账号。
- `GRSAI_API_KEY`：启用角色工坊的 AI Q 版重绘代理；不配置时 `/api/pixel-redraw/env` 返回 `{ available: false }`，其余功能正常。
- `AI_REDRAW_REQUIRE_BALANCE=1`、`AI_REDRAW_REDEEM_CODES=DEMO100:100`、`AI_REDRAW_ACCESS_TOKEN=...`：控制 AI 重绘计费、兑换码与令牌鉴权。
- 生产 HTTPS 部署请设置 `BTW_COOKIE_SECURE=1`。

### 3. 运行方式

| 场景 | 命令 | 访问地址 / 说明 |
| :--- | :--- | :--- |
| 开发模式（热更新 + 全套 API 中间件） | `npm run dev` | `http://localhost:5173` |
| 开发模式 + 自动加载窗口扩展 | `npm run play`（或双击 `一键启动游戏(含窗口插件).cmd`） | 自动打开 Edge/Chrome 并注入 `extension/` |
| 构建并启动生产服务 | `npm run build && npm start` | `http://127.0.0.1:4173`（支持 `PORT`/`HOST`） |
| 打包 Windows 本地便携版 | `npm run portable` | 生成 `release/BreakTheWindow-Windows` 与 `frontend/public/downloads/BreakTheWindow-Windows.zip` |
| Docker 部署 | `docker build -t btw-web . && docker run -p 4173:4173 btw-web` | 内置 `/health` 健康检查与非 root 运行 |

### 4. 主流程验证清单

1. 打开首页封面 → 选择第 1 关「断桥灯塔」→ 点击「从第 1 关开始」。
2. 按 `A/D`、`Space` 移动跳跃，按 `Ctrl+O`（或顶栏「工具窗」）或 `Ctrl+V`（虚拟窗）拼合桥面，拿钥匙进传送门通关。
3. 点击顶栏「账号」→ 注册玩家账号（密码 8–72 位，可选手机号仅返回脱敏格式 `138****5678`）→ 查看本地/云端进度并合并同步 → 通关新关卡自动静默同步云端 → 刷新/重登验证数据不丢失。
4. （配置管理员账号后）使用管理员登录 → 打开「管理员控制台」→ 检索用户、查看审计日志、停用/启用账号（停用后立即踢下线）。
5. 点击顶栏「角色」→ 切换内置「小蓝 / 小粉」或上传参考图体验角色工坊。

### 5. 自动化测试与构建校验

```bash
npm test        # Node 内置 test runner（11 份测试文件，100+ 用例）
npm run build   # vue-tsc -b 严格类型检查 + vite build + 生成 btw-window-extension.zip
```

## 目录结构

```text
├── backend/              # Node HTTP 生产服务、双角色鉴权、AI 代理、ZIP 打包与 Windows 窗外模式
│   ├── serveGame.ts      # 静态资源、安全响应头（含 CSP）、/health 与结构化 API 日志
│   ├── authService.ts    # SQLite 参数化查询、scrypt 哈希、HttpOnly 会话、RBAC、防 IDOR 与审计
│   ├── db/schema.sql     # SQLite 建表脚本（users / user_progress / sessions / audit_logs）
│   ├── aiRedrawProxy.ts  # AI 重绘异步任务代理、白名单下载、原子账本与限流
│   ├── desktopMode.ts    # Windows 回环同源桥接与 C# WinForms 伴随程序编译
│   ├── extensionZip.ts   # 零依赖扩展 ZIP 打包器
│   └── desktop/          # Windows .NET Framework 4.x 桌面伴随源码
├── frontend/             # Vue 3 + TypeScript + Vite 前端应用
│   └── src/
│       ├── core/         # 纯 TS 游戏逻辑（零 DOM 硬依赖）：物理、规则、坐标、吸附、进度
│       ├── levels/       # 6 大世界 30 关定义与元数据
│       ├── modules/      # 运行时编排、跨窗同步、扩展桥、鉴权客户端与角色工坊状态机
│       ├── renderer/     # Canvas 2D 世界渲染、粒子、精灵与 AI 编码
│       ├── input/        # 键盘转发/防粘连清键与拖拽挤水交互
│       ├── audio/        # Web Audio API 程序化音效
│       ├── components/   # 工具栏、封面、弹窗、虚拟/主舞台窗口、账号与角色工坊 UI
│       └── styles/       # tokens.css 驱动的模块化暗色极客主题样式
├── extension/            # Manifest V3 窗口适配浏览器扩展
├── scripts/              # 扩展直启动与 Windows 本地便携版打包脚本
├── tests/                # 自动化测试套件（物理、关卡、跨窗、扩展、安全与鉴权）
└── docs/                 # 产品说明、接口文档、技术架构、规格与工程规范
```

## 数据存储与安全说明

- **持久化方式**：
  - 账号、云端进度、会话哈希与审计日志使用 Node 内置 `node:sqlite` 参数化查询（`?` 占位符），由 [backend/db/schema.sql](backend/db/schema.sql) 自动建表（默认 `data/auth.db`，可通过 `BTW_AUTH_DB_FILE` 指定，兼容旧环境变量 `BTW_AUTH_STORE_FILE`），统一 `snake_case` 命名并启用外键级联。
  - AI 重绘计费账本当前仍采用单机零依赖的原子 JSON 文件存储（`tmp + rename`、`0o600` 权限，路径由 `AI_REDRAW_LEDGER_FILE` 配置）。
- **密钥隔离**：`GRSAI_API_KEY`、`AI_REDRAW_ACCESS_TOKEN`、`BTW_ADMIN_PASSWORD` 仅由服务端读取，严禁下发至前端或提交仓库。
- **Git 协作规范**：本仓库通过 `.gitignore` 严格排除 `node_modules/`、`dist/`、`data/`、`release/` 与 `.env.local`。建议采用 `main`（保护分支）+ `feat/<name>` / `fix/<name>` 短期分支协作，并通过 Pull Request 评审合并，提交信息遵循 Conventional Commits（如 `feat(auth): handle expired sessions cleanly`）。

## 文档导航

- [产品说明（一页版）](docs/PRODUCT_BRIEF.md)
- [6 页答辩 PPT 大纲与 3 分钟逐字稿](docs/DEFENSE_PPT.md)
- [数据库建表脚本（SQLite）](backend/db/schema.sql)
- [接口文档（与实现一致）](docs/API.md)
- [技术架构文档](docs/ARCHITECTURE.md)
- [产品规格书](docs/SPEC.md)
- [工程开发规范](docs/RULES.md)
