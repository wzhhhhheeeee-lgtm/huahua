# 滑滑窗 · 技术架构文档

## 1. 技术栈与构建运行体系

- **前端核心**：Vue 3（`^3.5.44`，`<script setup lang="ts">`）+ TypeScript（`~6.0.3`）+ Vite 8（`^8.3.6`）。
- **双 tsconfig 工程分离**：
  - `tsconfig.app.json`（覆盖 `frontend/src/`）：继承 `@vue/tsconfig/tsconfig.dom.json`，开启 `noUnusedLocals`、`noUnusedParameters`、`erasableSyntaxOnly`、`noFallthroughCasesInSwitch`。
  - `tsconfig.node.json`（覆盖 `vite.config.ts`、`backend/**/*.ts`）：Node ESM（`module: "nodenext"`、`verbatimModuleSyntax`、`allowImportingTsExtensions`）。
- **自定义 Vite 插件（`vite.config.ts`）**：
  - `extensionDownloadPlugin`：开发与预览服务器动态响应 `/btw-window-extension.zip`，构建期通过 `emitFile` 将 `extension/` 打包进生产产物 `dist/btw-window-extension.zip`（无第三方 zip 依赖，使用 `backend/extensionZip.ts` 自研 Store/Deflate-Raw + CRC32 打包器）；同时在 `serve` 模式注入 `__BTW_EXTENSION_DIR__` 供扩展引导弹窗一键复制本地路径。
  - `authPlugin`：挂载 `backend/authService.ts` 提供的双角色 RBAC、会话与云端进度接口（通过 `loadEnv(mode, rootDir, 'BTW_')` 加载配置，并为异步异常提供 JSON `500 INTERNAL_ERROR` 兜底）。
  - `aiRedrawProxyPlugin`：挂载 `backend/aiRedrawProxy.ts` 提供的 `createAiRedrawMiddleware(env)`（通过 `loadEnv(mode, rootDir, ['GRSAI_', 'AI_REDRAW_'])` 加载配置），在开发/预览期提供 `/api/pixel-redraw/env`、`/api/pixel-redraw/billing*` 与 `/api/pixel-redraw` 接口。
  - `desktopModePlugin`：挂载 `backend/desktopMode.ts` 提供的 `/api/desktop-mode` 中间件，编译并驱动 `backend/desktop/*.cs` Windows 桌面伴随程序。
- **扩展直启动（`scripts/playWithExtension.mjs`）**：`npm run play` 或双击根目录 `一键启动游戏(含窗口插件).cmd` 时，确保 Vite `5173` 服务就绪，并自动探测本机 Edge (`msedge.exe`) 或 Chrome (`chrome.exe`)，以临时用户目录与 `--load-extension=extension/` 参数直接拉起带窗口适配插件的游戏实例。

---

## 2. 目录结构与模块职责

```text
chuangjie/
├── package.json                         # 脚本与依赖定义（dev / play / build / portable / preview / start / test）
├── tsconfig.json                        # Project References（指向 app 与 node 配置）
├── tsconfig.app.json                    # 前端 frontend/src 编译与严格检查配置
├── tsconfig.node.json                   # vite.config.ts 与 backend/ 编译配置
├── vite.config.ts                       # Vite 配置（root=frontend、outDir=dist）与服务端中间件插件
├── 一键启动游戏(含窗口插件).cmd         # Windows 一键免装插件启动批处理
├── README.md                            # 根目录快速启动与交付说明
├── .gitignore                           # 排除 node_modules / dist / data / release / .env.local
├── docs/                                # 产品说明、答辩稿、API 文档、规格、架构与工程规范
│   ├── PRODUCT_BRIEF.md                 # 一页产品说明与答辩定位卡
│   ├── DEFENSE_PPT.md                   # 6 页答辩 PPT 大纲与 3 分钟逐字稿
│   ├── API.md                           # 与实际代码严格一致的 HTTP 接口文档
│   └── SPEC.md / ARCHITECTURE.md / RULES.md
├── extension/                           # Manifest V3 配套浏览器扩展
│   ├── manifest.json                    # 权限（activeTab/scripting/localhost）、SW 与 content 脚本声明
│   ├── background.js                    # chrome.windows.update 执行取消全屏/最大化与精确缩放
│   ├── content.js                       # document_start 注入 DOM 标志并桥接页面 postMessage
│   ├── README.md                        # 扩展加载说明
│   └── icons/                           # icon-16.png / icon-48.png / icon-128.png
├── backend/                             # Node 后端服务、API 中间件与 Windows 桌面伴随源码
│   ├── serveGame.ts                     # 生产 HTTP 静态服务、CSP 安全头、/health 与 API 网关入口
│   ├── authService.ts                   # SQLite 参数化查询、scrypt 哈希、HttpOnly 会话、RBAC、防 IDOR 与审计
│   ├── db/schema.sql                    # SQLite 建表脚本（users / user_progress / sessions / audit_logs）
│   ├── aiRedrawProxy.ts                 # /api/pixel-redraw* 代理、计费账本、兑换码与限流
│   ├── desktopMode.ts                   # /api/desktop-mode 本地桥接、C# 编译与进程管理
│   ├── extensionZip.ts                  # 无外部依赖的 ZIP Buffer 打包器
│   └── desktop/                         # Windows .NET Framework 4.x WinForms 伴随程序（*.cs）
├── scripts/                             # 开发启动与本地版打包脚本
│   ├── playWithExtension.mjs            # 自动启动 Vite + Edge/Chrome 并加载 extension/
│   ├── buildPortable.mjs                # 打包 Windows 本地便携版并输出 ZIP
│   └── portable/                        # 便携版启动模板（launch.mjs、启动游戏.cmd、README-本地版.txt）
├── tests/                               # Node 内置 test runner 自动化测试
│   ├── register.mjs                     # Node ESM TS 无扩展名解析钩子（resolve .ts / index.ts）
│   ├── game.test.ts                     # 坐标映射、吸附、虚拟缩放、3 关可通关性、像素化与样式配置单测
│   ├── extensionBridge.test.ts          # 扩展握手、外框二次补偿、ZIP 打包与 L2 系统最小宽度夹断测试
│   ├── crossWindowInput.test.ts         # 副窗键盘转发、失焦清键、跨窗缩放共享与对齐同步测试
│   ├── aiRedraw.test.ts                 # AI 端点拼装、回包提取、localStorage 与代理中间件测试
│   ├── desktopMode.test.ts              # 窗外模式同源校验与指令边界测试
│   └── tutorial.test.ts                 # 第 1 关新手 5 步教学状态机测试
└── frontend/                            # 前端应用根目录
    ├── index.html                       # 单页入口（zh-CN、暗色主题、/favicon.svg、挂载 #app）
    ├── public/                          # 静态资源（favicon.svg、icons.svg、vfx/、downloads/ 等）
    ├── assets/                          # 构建期打包纹理（vfx/）
    └── src/                             # Vue 3 + TypeScript 前端源码
        ├── main.ts                      # 按顺序加载 13 份样式表并挂载 App.vue
        ├── App.vue                      # 根应用：整合运行时句柄、UI 状态、封面/新手任务、第 2 关挤水横幅与弹窗协调
        ├── style.css                    # 基础重置与窗口布局壳样式
        ├── utils/
        │   ├── constants.ts             # 全局物理、同步、窗口约束与 3 关数值常数
        │   ├── types.ts                 # 游戏实体、关卡数据、视口、自定义精灵与跨窗广播消息类型
        │   └── dialogHelper.ts          # 原生 <dialog> 顶层弹出/动画关闭/轻触外部关闭封装
        ├── levels/
        │   ├── index.ts                 # LEVELS 列表与 getLevelById 查询入口
        │   ├── level1.ts                # 断桥灯塔（跨窗搭桥、登塔）
        │   ├── level2.ts                # 潮汐透镜（浮力、叠窗显影）
        │   └── level3.ts                # 星井喷泉（透镜接力、星泉托举）
        ├── core/                        # 纯 TypeScript 核心逻辑层（零 DOM/Canvas 依赖）
        │   ├── GameState.ts             # 关卡装载/重置、快照双向同步、自定义角色与 physicalAlign 持久化
        │   ├── Physics.ts               # 60Hz 定步模拟、碰撞、土狼/缓冲跳、水中浮力与通关判定
        │   ├── LevelRules.ts            # 3 关核心机制状态机（缝合/挤压水/X 光/空间星泉）
    │   ├── AdvancedLevelRules.ts        # 关卡 3 星泉托举与空间喷涌物理规则
    │   ├── CoordinateMapper.ts          # 三层坐标变换、浏览器缩放识别（snapBrowserZoom）与矩形交集
    │   ├── WindowSnapping.ts            # 宿主舞台钳制（clampWindowToHost）与 16px 吸附引擎
    │   ├── VirtualUiHelpers.ts          # 虚拟窗口变更比对、吸附辅助线定位与方向键微调辅助
    │   └── TutorialProgress.ts          # 新手任务 5 步状态、自动打勾判定与完成条件
    ├── modules/                         # 运行时编排与浏览器窗口生命周期管理
    │   ├── mountGameRuntime.ts          # 组装 Canvas2D / WindowManager / 输入 / 音效 / 关卡切换句柄
    │   ├── WindowManager.ts             # 协调物理/虚拟双模式、Zoom 共享缩放、跨窗同步与布局复位
    │   ├── WindowSync.ts                # 基于 BroadcastChannel('game-sync') 的心跳、状态广播与远程输入路由
    │   ├── WindowSizer.ts               # 适玩尺寸预设（level/standard/compact）、屏幕工作区裁剪与小窗拉起
    │   ├── WindowResizeOps.ts           # 抽离扩展调窗与小窗高度校准操作逻辑
    │   ├── WindowExtensionBridge.ts     # 页面与扩展 content.js postMessage 握手及外框精度补偿算法
    │   ├── StartupWindowFit.ts          # 启动尺寸/最大化检测、自动适配策略与第 2 关夹断回调通知
    │   ├── useWindowSizing.ts           # Vue 响应式封装：衔接 StartupWindowFit 与界面横幅/引导状态
    │   ├── PopupHandoff.ts              # 独立适玩小窗打开后原标签页待机停帧与焦点接管控制
    │   ├── ToolWindowLayout.ts          # 工具窗口紧凑默认尺寸、智能避让开窗与重定位
    │   ├── VirtualWindow.ts             # 虚拟模式世界到页面舞台等比缩放（getVirtualScale / Style）
    │   ├── LevelManager.ts              # 关卡切换协调、主副窗状态复位与切换过渡定时器
    │   ├── FullscreenDetect.ts          # 满屏/F11 检测与 15s 自动降级虚拟模式倒计时状态机
    │   ├── useCharacterWorkshop.ts      # 角色工坊状态机：上传/默认选定/网格调参/擦除撤销/AI 重绘触发
    │   └── useCropDrag.ts               # 原图指针框选归一化裁剪矩形（NormalizedCropRect）交互
    ├── renderer/                        # Canvas 2D 渲染与像素化图像管线
    │   ├── Canvas2D.ts                  # rAF + 定步累加器主循环、物理挤水宽度覆盖、DPR 缩放与诊断统计
    │   ├── Painter.ts                   # 世界切片绘制入口（Date.now 统一动画时钟、主角与自定义精灵绘制）
    │   ├── BackdropPainter.ts           # 世界空间连续天空渐变、星点、视差云层与世界网格背景
    │   ├── WorldObjectPainter.ts        # 实体平台、缝合平台、水池流体表面波纹、钥匙与动态传送门
    │   ├── LevelEffectPainter.ts        # 关卡 2 X 光遮罩与隐藏平台、关卡 3 星泉喷涌特效与粒子绘制
    │   ├── LevelGuidePainter.ts         # 视窗内跨窗交互辅助标尺与机关引导提示绘制
    │   ├── HudPainter.ts                # 画布内轻量关卡/连线状态 HUD 绘制
    │   ├── ParticleSystem.ts            # 粒子生命周期池（跳跃落地尘埃、缝合、X 光、水花、加速、传送）
    │   ├── PixelSprites.ts              # 经典 24×26 像素少女/钥匙绘制、画布离屏缓存与默认英雄导出
    │   ├── DefaultHeroSprite.ts         # 默认主角「白发少女」的透明图片配置
    │   ├── HeroFrames.ts                # 经典主角动作帧（idle/run/jump 等 HeroPose）
    │   ├── ColorSpace.ts                # sRGB ↔ 线性光 / Oklab 感知色彩空间转换与色差距离计算
    │   ├── BackdropRemoval.ts           # 四边壁封泛洪去背、棋盘格探测及 subject 前景主体抠图
    │   ├── PixelPreprocess.ts           # 选区切片、Kuwahara / 双边滤波 / Shock 锐化与结构特征提取
    │   ├── Pixelizer.ts                 # 网格对齐 SLIC 超像素采样与 full/upper/chibi 构图拟合
    │   ├── PixelQuantize.ts             # Oklab K-Means 调色板量化、杂点吞并与 1px 暗色轮廓规整
    │   ├── CharacterPreview.ts          # 工坊默认/自定义画布预览渲染与鼠标坐标到网格单元映射
    │   ├── ImageLoader.ts               # 浏览器图像异步解码并等比采样为 RGBA Uint8ClampedArray
    │   └── AiPixelRedraw.ts             # Gemini / OpenAI Chat / OpenAI Images 协议封装、重绘调用与设置持久化
    ├── input/
    │   ├── KeyboardInput.ts             # 本地移动/跳跃/重置按键缓冲、副窗输入转发与失焦/卸载清键
    │   ├── MouseInput.ts                # 虚拟窗口拖拽缩放 & 第 2 关真实多窗画布右边缘物理挤水交互
    │   └── ToolbarFocus.ts              # 顶栏按钮键盘焦点导航增强
    ├── audio/
    │   └── SoundEffects.ts              # Web Audio API 程序化振荡器合成 10 种音效与静音开关
    ├── components/                      # Vue UI 组件层
    │   ├── MainStageWindow.vue          # 主舞台画布容器与 `.window-reticle` 叠加边框/物理挤水样式
    │   ├── VirtualWindow.vue            # 虚拟工具窗渲染容器（标题栏拖拽区与右/底缩放边框）
    │   ├── GameToolbar.vue              # 顶部游戏工具栏、视图与模式组及实时关卡目标提示
    │   ├── CharacterModal.vue           # 自定义角色工坊弹窗（默认选择/裁剪/调参/擦除/AI 重绘面板）
    │   ├── ExtensionGuideModal.vue      # 浏览器扩展 2 步加载引导与 ZIP 下载面板
    │   ├── GameModals.vue               # 玩法说明、全关卡通关结算与全屏倒计时告警三大弹窗
    │   ├── CoverScreen.vue              # 全屏封面、关卡选择与上手入口
    │   ├── TutorialCoach.vue            # 第 1 关局内上手卡片：玩法速览 + 5 步任务（随操作自动打勾）
    │   ├── StartupFitBanner.vue         # 顶部非阻塞窗口尺寸建议横幅
    │   ├── PopupStandby.vue             # 独立小窗运行期间原标签页停帧待机提示覆盖层
    │   └── DialogCloseButton.vue        # 统一弹窗关闭图标按钮
    └── styles/                          # 模块化 CSS（12 份，连同 src/style.css 共 13 份按序注入 main.ts，由 tokens.css 统一驱动）
        ├── tokens.css / toolbar.css / objective.css / stage.css
        ├── reticle.css / dialogs.css / cover.css / tutorial.css
        └── settings.css / character.css / controls.css / theme.css
```

---

## 3. 核心架构设计

### 3.1 单向依赖分层

```text
  frontend/src/utils/constants.ts & types.ts
               │
               ▼
          frontend/src/levels/*
               │
               ▼
           frontend/src/core/* (纯 TS 算法：状态、物理、3 关规则、坐标变换、吸附)
               │
     ┌─────────┼──────────┬────────────┐
     ▼         ▼          ▼            ▼
  modules/  renderer/   input/       audio/
     │         │          │            │
     └─────────┴──────────┴────────────┘
               │
               ▼
     frontend/src/components/* & App.vue & main.ts
```

- **硬边界**：`frontend/src/core/*` 严禁直接依赖 DOM 事件系统或 Vue API；可运行于 Node 测试沙箱（仅 `CoordinateMapper` 的浏览器测量辅助函数与 `GameState` 的 `localStorage` 持久化通过环境守卫支持无 DOM 运行）。

### 3.2 三层坐标系、浏览器缩放共享与跨窗对齐

游戏必须在“浏览器缩放不同、操作系统存在窗口边框、甚至双窗并排跨屏幕”时依然保证物体接缝严丝合缝，由以下四道机制联合保证：

1. **三层坐标系定义（`CoordinateMapper`）**：
   - **世界坐标（`world`）**：逻辑常量空间（如关卡 1 `1400×720`），所有平台、水池、角色 `16×16` 碰撞箱、传送门位置均在此坐标系下演进；
   - **逻辑视口坐标（`normalized / screen`）**：统一按浏览器缩放归一化后的 DIP 坐标空间，`world = screen + screenOrigin`；
   - **物理视口测量与缩放估算（`getBrowserZoom` / `snapBrowserZoom`）**：读取 `window.screenX/Y`、`outerWidth/innerWidth`、`devicePixelRatio` 及 Edge 特征（`isEdge`），结合常见缩放档位与侧边栏守护阈值，同时在桌面浏览器（Chrome / Edge Rounded Viewport）不同边框及缩放下精确推算 `rawBorder` 与桌面内边距；
2. **双窗跨缩放比例协同渲染**：
   - 主窗口与工具窗口可能因历史操作处于不同网页缩放比例（例如主窗 `100%`、工具窗 `125%`）；
   - `WindowSync` 在 `PingMessage` 中持续附带本窗 `zoom` 与 `dpr`；
   - `WindowManager.getPeerZoom()` 查询另一侧同 `dpr` 窗口的有效缩放，并由 `WindowManager.getRenderScale()` 应用 `1 / zoom` 进行逆缩放归一化，确保跨窗衔接处角色身高与平台厚度在物理像素上始终对齐。
3. **跨窗视觉同频保障**：
   - **共用系统时钟**：`Painter`、`WorldObjectPainter`、`LevelEffectPainter`、`LevelGuidePainter` 统一读取 `Date.now()` 驱动水波、粒子脉冲与传送门旋转相位，避免主/副窗口各自 `performance.now()` 起点不同导致动画跳变或相位错位；
   - **世界空间连续渐变**：`BackdropPainter` 按世界纵坐标（而非单窗画布自身顶底）计算天空渐变起止色彩，确保上下或左右拼窗无色调断层；
   - **快照字段与物理微调**：`GameSnapshot` 同步 `playerFacing` 与持久化偏移 `physicalAlign`（`btw.physicalAlign.v1`，范围 `±16px`），用户可在主舞台左上角 `.physical-align-pill` 或跨窗 `Alt + 方向键` 实时补偿个别浏览器的边框差异；同时使用独立覆盖层 `.window-reticle` 渲染视窗框，不挤压 `<canvas>` CSS 盒模型尺寸。
4. **虚拟模式阶段缩放（`VirtualWindow`）**：
   - 虚拟模式下各子窗口（`main`、`tool`）以逻辑 `GameWindow` 存储位置与尺寸，渲染时由 `getVirtualScale(level, stageRect)` 等比缩放适应宿主舞台可用矩形，仅缩放内部渲染区而保持物理逻辑严密一致。

### 3.3 跨窗口通信与稳定性保障

#### `BroadcastChannel('game-sync')` 协议（`src/utils/types.ts` & `src/modules/WindowSync.ts`）

| 消息 `type` | 发送端 | 关键负载 | 职责说明 |
|------|------|------|------|
| `ping` | Host & Viewport | `windowId`, `windowRect`, `zoom?`, `dpr?` | 每 `100ms` 心跳广播（窗口几何变动受 `16ms` 节流推送），驱动双端互知坐标、缩放及活性 |
| `frameState` | Host | `snapshot: GameSnapshot`（坐标/朝向/平台/运行时状态/自定义精灵/`physicalAlign`） | 主端物理步进完成后实时广播权威世界快照，副窗仅做本地切片渲染 |
| `remoteInput` | Viewport | `RemoteInputPayload`（`pressedKeys`、`jump`、`reset`、`alignDelta`、`alignReset`） | 副窗接管本地键盘操作并低延迟转发回主窗模拟引擎或实时对齐微调 |
| `windowClosed` | Viewport | `windowId` | 副窗关闭卸载时主动通知主端清除该窗及清理所有远程按键状态 |
| `switchVirtualMode` | Host / Viewport | `reason: VirtualModeReason` | 任一端触发降级或模式切换，协调双端关闭小窗并进入虚拟窗口模式 |

#### 防卡键与防双端冲突机制

- **心跳淘汰**：超过 `PING_TIMEOUT_MS`（`5000ms`）未刷新心跳的对端窗口记录被自动移除；
- **强清远程按键**：`KeyboardInput` 在副窗触发 `blur`、`visibilitychange`（隐藏）、`pagehide`、`beforeunload`、`window-closed`、或模式切入虚拟模式时立即清空对应 `sourceId` 的所有方向键状态；
- **Host / Viewport 角色排他（`PopupHandoff`）**：点击开启独立适玩小窗后，主标签页立即进入 `PopupStandby` 暂停自身模拟与 `Canvas2D` 循环，由弹窗以 `Host` 身份接管全部模拟与持久化写回，避免双活跃引擎互相覆盖。

### 3.4 浏览器扩展与第 2 关物理挤水架构

1. **浏览器扩展双向桥（`WindowExtensionBridge` ↔ `extension/`）**：
   - `content.js` 在 `document_start` 阶段写入全局就绪标志并转发 `window.postMessage`；
   - `WindowExtensionBridge` 对所有回调消息校验 `getTargetOrigin()` 与来源标识，只接受合法响应；
   - `background.js` 收到调窗指令后调用 `ensureNormalWindowState()` 先将当前窗口脱离 `maximized` / `fullscreen` 状态，再在安全边界（`200..7680` × `200..4320`）内调用 `chrome.windows.update()` 设置外框坐标尺寸；
   - 若因浏览器的导航栏/标签栏高度差导致首轮 `clientWidth`/`clientHeight` 与目标不符，`StartupWindowFit` 自动执行 `computeRefinedBounds()` 二次补偿；若被操作系统强制夹在最小窗宽（`LEVEL2_MIN_WINDOW_WIDTH = 200` 以上，如 Chrome/Edge 在 Windows 上约 `500px`），触发 `onBrowserMinWidthClamped` 激活页面内救济机制。
2. **第 2 关单边物理挤水通道**：
   - 在具备水池（`level.pool`）且处于 `physical` 模式时，允许玩家**直接拖拽主画布右侧蓝色缩放边框**（`MainStageWindow` 激活 `.is-physical-squeeze` & `.window-reticle.is-squeeze-only`、`MouseInput` 配置 `allowMove: false, allowHeightResize: false`）；
   - 该操作更新 `physicalSqueezeWidth`（逻辑上独立覆盖 `Canvas2D` 与 `WindowManager` 提供给物理规则与绘制层的主视口有效宽度，最低可达 `200px`），无需改变操作系统外框最小宽限制即可流畅完成水位抬升。

### 3.5 自定义角色像素化管线与 AI 代理

```text
  本地原图 / AI 生成白底 Q 版图
           │
           ▼ ImageLoader.loadImageFileToRgba (<=320px 基准采样)
           ▼ PixelPreprocess.sliceCropRegion (应用归一化框选裁剪)
           ▼ BackdropRemoval.stripSolidBackdrop (edge / subject / 棋盘格 / 护发抠图)
           ▼ Pixelizer.pixelizeRgbaToSprite (Kuwahara/双边抽象 + SLIC 超像素网格采样)
           ▼ PixelQuantize.encodeSpriteGrid (Oklab 量化 + 杂点清理 + 1px 暗色描边)
           ▼ CustomSpriteData (写入 GameState & 跨窗快照同步)
```

- **AI 重绘服务端中间件（`backend/aiRedrawProxy.ts`）**：
  - `GET /api/pixel-redraw/env` 返回 `{ available }`，表示服务端是否配置了 `GRSAI_API_KEY`。
  - `POST /api/pixel-redraw` 接收裁剪后的 PNG 和补充要求。服务端提交 GRSAI 异步任务，按任务编号查询，下载允许的图床上的结果并以同源图片响应返回。相同输入的并发请求共享任务。查询或下载暂时失败后，相同输入可在服务端保留期内继续。

---

## 4. 自动化测试矩阵

项目采用 Node 内置 `node:test` + `assert/strict`，由 `tests/register.mjs` 提供无扩展名 `.ts` 与目录 `index.ts` 动态解析。

| 测试文件 | 是否包含于 `npm test` | 核心覆盖范围 |
|------|------|------|
| `tests/game.test.ts` | 是 | `CoordinateMapper` 映射与跨缩放 DIP 归一、`WindowSnapping` 16px 吸附、`VirtualWindow` 3 关缩放、`Level 1~3` 物理与完整通关验证、`PixelSprites` 数据/对称性、`WindowSizer` 与 `useWindowSizing` 初始化、工具窗紧凑默认尺寸、像素化与 AI/默认主角及跨窗同步字段测试 |
| `tests/enrichment.test.ts` | 是 | 第 1 关风阵推挤与工具窗遮挡判定、奖励台阶显影与主线通关回归、星尘碎片收集/存档重生/快照同步/粒子脉冲 |
| `tests/extensionBridge.test.ts` | 是 | `WindowSizer` 大画布误判防护、`WindowExtensionBridge` 握手与非法消息拦截、`StartupWindowFit` 就绪转换与外框二次补偿、`DesktopWindowFit` 窗外模式自动摆窗/恢复与原生兜底、`extension/background.js` 去全屏与尺寸夹断模拟、`backend/extensionZip.ts` ZIP 完整性、第 2 关系统最小宽度触发回调 |
| `tests/crossWindowInput.test.ts` | 是 | 副窗键盘移动/跳跃/重置转发回主窗、副窗失焦/隐藏/卸载/超时/切换虚拟模式时自动清空远程按键、多窗缩放比例共享（同 DPR）与 `physicalAlign` 对齐补偿 |
| `tests/aiRedraw.test.ts` | 是 | `AiPixelRedraw` 三种协议 URL 归一化、提示词/请求体构造、多种返回格式图像提取、`localStorage` 存取、以及 `createAiRedrawMiddleware` 环境变量鉴权注入与本地 HTTP 回环代理转码 |
| `tests/desktopMode.test.ts` | 是 | `/api/desktop-mode` 回环同源请求校验、`input`/`frame` 指令数值边界与防注入构造 |
| `tests/tutorial.test.ts` | 是 | 第 1 关新手 5 步教学状态机与完成条件测试 |

> 当前 PC 仓库 `npm test` 统一调度 **11 份测试文件**（`game`、`enrichment`、`levels30`、`extensionBridge`、`crossWindowInput`、`aiRedraw`、`desktopMode`、`tutorial`、`progress`、`serveSecurity`、`authService`）。

### 服务端 HTTP 接口契约

完整请求/响应体、字段校验与错误码请见 [docs/API.md](./API.md)。本仓库包含的主要接口域：

- **基础与健康检查**：`GET /health`、`GET /btw-window-extension.zip`
- **账户与双角色权限**：`POST /api/auth/register`、`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`
- **云端进度与防 IDOR**：`GET/PUT /api/me/progress`、`GET /api/users/:userId/progress`
- **管理员控制台（仅 `admin`）**：`GET /api/admin/overview`、`GET /api/admin/users?q=`、`POST /api/admin/users/:userId/status`、`GET /api/admin/audit-logs?q=&limit=`
- **AI 重绘与计费**：`GET /api/pixel-redraw/env`、`GET /api/pixel-redraw/billing`、`POST /api/pixel-redraw/billing/redeem`、`POST /api/pixel-redraw`
- **Windows 窗外模式（回环同源）**：`POST /api/desktop-mode`
- 统一错误响应结构：`{ error: { code: string, message: string } }`
## Windows 窗外模式

`useDesktopMode` 将角色 PNG 和浏览器舞台坐标发送到本机同源的 `/api/desktop-mode`。开发服务和生产服务均注册该接口。Node 验证请求来自回环地址和当前 HTTP Origin，随后通过标准输入启动并更新 WinForms 伴随程序。伴随程序回传玩法阶段，文件路径和文件动作留在原生进程内。

进入模式前 `DesktopWindowFit` 自动摆窗：窗口最大化或下方桌面不足时，通过窗口适配扩展（`BTW_RESIZE_WINDOW` → `chrome.windows.update` 取消最大化）把窗口缩小并上移，窗口下沿与任务栏之间按 `DESKTOP_MODE_WINDOW_GAP_PX = 96`（乘 `devicePixelRatio` 覆盖系统缩放）预留桌面，满足伴随程序 `74 * scale` 的入场空间；弹出窗场景回退到原生 `moveTo`/`resizeTo`。摆窗前记录窗口快照，退出或异常断开时自动恢复。扩展不可用时，`DesktopGame.cs` 会在首次收到 `frame` 后发现空间不足就用 `ShowWindow(SW_RESTORE)` + `MoveWindow` 直接还原并摆好浏览器窗口（`DesktopGap = 96 * scale`），并在 `OnFormClosed` 恢复原窗口状态后关闭；仅当伴随程序也无法完成摆窗时才提示手动调整。

`DesktopGame.cs` 在透明窗上以 60 Hz 模拟整个桌面教学。进入时暂停网页权威物理，退出时恢复原关卡。伴随程序通过浏览器原生窗口位置补偿拖动，使用 Explorer 的桌面视图提供碰撞位置，使用操作系统的默认应用打开项目。回收前重新校验 Explorer 项目和文件身份，并在 Windows 的文件操作回调中拒绝不可回收的项目。

透明层只放置一个游戏道具「回收站」：尺寸读取 Explorer 当前桌面图标尺寸，固定在屏幕底部，名称绘制在图标下方，图标与名称一起参与命中、高亮与绘制区域裁剪。携带文件、文件夹或快捷方式靠近回收站时，按 F 可直接投掷进回收站，也可长按 E 确认；回收前会再次核对文件身份。桌面图标不再绘制深色方块边框，角色站上时只浮现金色高亮环；被抱起或本局移动的图标用图标本身与柔和阴影表示，不填充黑底。被抱起或本局移动的桌面方块在无法提取系统图标时改画文件/文件夹占位图形，透明层上不再出现纯黑方块。

每次下落计算记录支撑角色的桌面方块，交互时优先选中该方块。抱起后将该方块移出碰撞检测，放下时通过 Explorer 更新单个图标的视图位置。自动排列或视图拒绝移动时，伴随程序在当前会话保留方块位置，直到 Explorer 中的对应图标位置发生变化或窗外模式结束。

