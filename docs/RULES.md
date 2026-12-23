# 滑滑窗 · 工程开发规范

## 一、研发流程与模块边界

### 1.1 修改前研读与影响评估

1. 查阅大文件或陌生目录前，先定位关键符号及精确行号，再按需读取局部片段，避免盲目全量扫描。
2. 调整任何跨窗口逻辑、坐标映射或关卡机制前，须连带检查四条主链路：
   - `GameState`（权威状态、快照结构与 `localStorage` 持久化字段）
   - `CoordinateMapper`（世界坐标 ↔ 逻辑视口 ↔ 浏览器缩放归一）
   - `WindowManager` / `WindowSync`（`BroadcastChannel('game-sync')` 双向心跳与远程输入）
   - `Canvas2D` / `Painter`（渲染缩放与多窗一致性）

### 1.2 单向分层依赖

保持严格单向依赖流，禁止逆向引入或跨层耦合：

```text
frontend/src/utils/* & frontend/src/levels/*
        │
        ▼
frontend/src/core/*       （纯 TypeScript 游戏逻辑：零 DOM/Vue 硬依赖）
        │
        ├──▶ frontend/src/modules/*
        ├──▶ frontend/src/renderer/*
        ├──▶ frontend/src/input/*
        └──▶ frontend/src/audio/*
                │
                ▼
frontend/src/components/* & App.vue & main.ts
```

- `frontend/src/core/*` 内核心算法（`Physics.ts`、`LevelRules.ts`、`AdvancedLevelRules.ts`、`WindowSnapping.ts`、`VirtualUiHelpers.ts`）必须可直接运行于 Node 测试环境；浏览器全局对象（`window`、`document`、`localStorage`）仅允许在受守卫的辅助函数中按存在性访问。
- 涉及通用数值、键名、关卡规格或公开接口变更时，应同步更新 `docs/SPEC.md`、`docs/ARCHITECTURE.md`（必要时同步 `README.md`），保证文档与代码一一对应。

---

## 二、TypeScript 与代码风格约束

### 2.1 编译器严格性

代码必须零警告通过 `tsconfig.app.json`（前端）与 `tsconfig.node.json`（Vite/Node 脚本）全部约束：

- `erasableSyntaxOnly`：禁止使用 TypeScript `enum`、`namespace` 及构造函数参数属性简写（如 `constructor(public x: number)`），统一使用 `type ... = 'a' | 'b'` 字符串字面量联合类型或常量对象映射；
- `verbatimModuleSyntax`：纯类型导入与导出必须显式标注 `import type` / `export type`；
- `noUnusedLocals` & `noUnusedParameters`：禁止残留未使用变量与未消费参数；
- `noFallthroughCasesInSwitch`：每个 `switch` 分支须显式结束（`break` / `return` / `throw`）。

### 2.2 编码与结构规范

- 统一使用 **2 空格缩进**、**单引号**、**无分号**；
- 保持函数短小、嵌套扁平，优先通过早返回（early return）消除冗余 `if/else` 分支；
- 多处相似行为（例如多档尺寸预设、多种像素化协议格式、跨窗清键清理点）优先抽离共享辅助函数或映射表，避免复制粘贴分支逻辑；
- 禁止在业务逻辑中散落魔法数值，所有物理/时间/阈值参数统一收口至 `frontend/src/utils/constants.ts` 或对应关卡定义。

---

## 三、物理、坐标与多窗口一致性红线

### 3.1 定步模拟与关卡契约

- 物理模拟固定步长 `FIXED_STEP_MS = 1000 / 60`，禁止直接把可变 `rAF` 帧间隔直接乘入位移或重力增量；
- 第 2 关水池 `WATER_AREA`（`46_000`）与窄窗下限 `LEVEL2_MIN_WINDOW_WIDTH`（`200`）不得轻易打破，须保持真实多窗口（右框物理挤水 / 工具窗压入）与单屏虚拟窗口双路径均 100% 可通关。

### 3.2 跨窗同频、缩放对齐与清键

1. **统一动画时钟与世界空间渐变**：
   - 凡跨越主窗口与工具窗口共同渲染的元素（天空渐变、水波脉冲、粒子闪烁、传送门相位），必须基于世界坐标与全球统一时钟 `Date.now()` 计算；严禁使用各窗口独立的 `performance.now()` 作为周期相位基准。
2. **浏览器缩放共享与微调同步**：
   - `CoordinateMapper` 结合 `snapBrowserZoom()` 对侧边栏造成的视口偏差做守护；
   - 双窗并排时 `WindowSync` 须在心跳中携带 `zoom` 与 `dpr`，由 `WindowManager.getRenderScale()` 应用 `1 / zoom` 进行逆缩放归一化；
   - 凡改动 `GameSnapshot`，必须核查 `playerFacing`、`customSprite` 与 `physicalAlign`（钳制在 `[-16, 16]`）在主/副窗间同步无误。
3. **防粘连清键与边框隔离**：
   - `KeyboardInput` 在副窗失焦（`blur`）、隐藏（`visibilitychange`）、卸载（`pagehide` / `beforeunload`）、通道关闭及切换虚拟模式时，必须立即派发清空远程输入消息；
   - 主舞台选中/挤压高亮外框通过覆盖层 `.window-reticle` 绘制，禁止改写 `<canvas>` 内边距或 CSS 边框挤占逻辑画布坐标对齐。

> 注：若在包含微信小程序子目录（`btw-minprogram/`）的完整工作区中协作，以下双端同步规范适用；当前 `chuangjie-pc` 为独立 PC 网页与 Windows 桌面仓库。

### 3.3 双端强制同步红线（网页端 ↔ 微信小程序 `btw-minprogram/`）

**硬性规定：每次迭代或修复游戏本体时，必须同步更新网页端（`frontend/`）与微信小程序（`btw-minprogram/`）；严禁只更新一端就宣布完成。**

1. **必须同步的范围**：
   - 物理常量与操作手感（`constants.ts`、`Physics.ts`、`LevelMechanics.ts`、输入按住/释放逻辑）；
   - 关卡数据、机关机制、重生点与拖窗辅助（`levels/*`、`LevelRules.ts`、`AdvancedLevelRules.ts`、`LevelManager.ts`）；
   - 默认角色与外观预设、窗口最小/最大缩放边界（`CharacterLibrary`、`VirtualWindow` ↔ `screen-layout-manager`）；
   - 权威状态与联机载荷（`types.ts`、`GameState.ts`、快照字段、输入消息）；
   - 渲染反馈、粒子、HUD 信息与页面文案（`renderer/*`、`pages/*`、`components/*`）以及对应测试（`tests/*` ↔ `btw-minprogram/tests/*`）。
2. **仅允许不同步的例外（须在交付说明中明确列出）**：
   - 仅桌面/浏览器存在的模块：`extension/`、`backend/desktop/` 窗外模式；
   - 受微信小程序平台合规限制的功能：AI 重绘 API 代理、收款码或外部虚拟支付。
3. **关键差异适配注意**：
   - 小程序端 `core/*` 与全部 `miniprogram/` 文件禁止出现 `window` / `document` / `localStorage` / `BroadcastChannel` / `ResizeObserver` / `requestAnimationFrame`（见 `btw-minprogram/tests/stage5.test.ts`）；
   - 小程序端 `Canvas2DContext` 与微信 API 类型按本地 shim 适配，渲染与多指输入需同时兼容单人与双人联机（P1 / P2 独立状态）。

---

## 四、扩展安全、AI 代理与 UI 规范

### 4.1 浏览器扩展与本地代理安全边界

- `WindowExtensionBridge` 通信仅允许同源或安全 Origin 校验（`getTargetOrigin()`），并对调窗坐标宽高施加合理钳制；
- `extension/background.js` 执行尺寸修改前须先调用 `ensureNormalWindowState()` 解除 `maximized` / `fullscreen` 状态；
- `backend/aiRedrawProxy.ts` 强制校验上游地址协议（仅 `https:` 且无凭据）、下载域名白名单及图片 `16 MiB` 上限；`/api/pixel-redraw/env` 只返回布尔状态 `{ available, requiresToken }`，**严禁将 `GRSAI_API_KEY` 或 `AI_REDRAW_ACCESS_TOKEN` 明文泄露给前端**。

### 4.2 UI 组件与浏览器环境兼容

- 全局 CSS 样式按功能拆分于 `frontend/src/style.css` 与 `frontend/src/styles/`（由 `frontend/src/main.ts` 按序加载），配色、圆角与层级语义统一消费 `tokens.css` 变量；禁止在 `.vue` 组件模板中写入大块静态内联样式；
- 原生 `<dialog>` 弹窗的显隐、顶层栈与轻触背景关闭统一通过 `frontend/src/utils/dialogHelper.ts` 处理；
- 环境判断须兼容 Node 无头单测上下文（例如使用 `typeof localStorage !== 'undefined'`、`Boolean(document.fullscreenElement)`），避免模拟对象缺失特定 DOM 字段抛出运行时异常。

---

## 五、验证与交付基线

### 5.1 必跑校验命令

每次代码修改完成后，提交或交付前均应运行并确保通过**双端全部 4 项**基准验证（Windows PowerShell 若拦截 `npm.ps1`，改用 `npm.cmd`；其中 `tests/aiRedraw.test.ts` 包含本地 HTTP 回环代理测试，须在允许本地回环端口监听的环境下完整运行）：

```bash
npm test                                    # 运行网页端全部 11 份单测（含 game / enrichment / levels30 / extensionBridge / crossWindowInput / aiRedraw / desktopMode / tutorial / progress / serveSecurity / authService）
npm run build                               # 运行 vue-tsc -b 类型检查 + vite build（含生成 btw-window-extension.zip）
# 仅在存在 btw-minprogram/ 子项目的完整双端仓库内执行：
npm --prefix btw-minprogram run typecheck   # 运行微信小程序 TypeScript 严格检查
npm --prefix btw-minprogram test            # 运行微信小程序全部单测（stage1~stage5 + levels30）
```

### 5.2 局部快检建议

如需针对特定模块单独复测，可通过 Node 参数直接指定单份测试文件（例如 `node --import ./tests/register.mjs --test tests/aiRedraw.test.ts`），但最终交付仍以全量 `npm test` 与 `npm run build` 双通过为准。
