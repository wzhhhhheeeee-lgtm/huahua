# 滑滑窗 · 产品规格书

## 1. 产品概述

**滑滑窗**是一款基于浏览器的 2D 跨窗口物理解谜平台游戏。游戏将多个桌面浏览器视口（或单屏内虚拟子窗口）映射为同一块连续 2D 物理世界中的“可视化切片”。玩家控制角色移动与跳跃，通过移动、缩放和叠放窗口改变地形、液面高度与空间连通规则，闯过 **6 大世界共 30 道关卡**（本文第 3 节重点详述第 1–3 关经典教学主路线，第 4–30 关定义见 `frontend/src/levels/world1.ts`–`world6.ts` 与 `meta.ts`）。

### 核心形态与运行模式

- **真实多窗口模式（`physical`）**：主窗口与独立弹出的工具窗口各自对应桌面级浏览器窗口，共享 `BroadcastChannel('game-sync')` 状态同步，并通过坐标系归一化、缩放同步（`zoom`/`dpr`）与跨窗像素对齐偏移实现双窗无缝拼接。
- **单屏虚拟窗口模式（`virtual`）**：当设备受限、全屏未退出（倒计时 `15s` 自动降级）或用户手动切换（`Ctrl + V` / 工具栏）时，在当前页面舞台内模拟主窗口与工具窗口；支持完整拖拽、缩放、吸附导引与键盘微调，保证单窗口下 100% 可通关。
- **默认主角与外观定制**：内置两款默认主角预设「小蓝」（默认，`BLUE_HERO_SPRITE`）与「小粉」（`PINK_HERO_SPRITE`）；支持通过角色工坊上传参考图、框选局部并调用服务端代理 AI Q 版重绘（含计费/兑换码/角色库持久化）。
- **双角色账号与云端同步**：免登录即可游玩全部 30 关；顶栏「账号」中心支持 `player` / `admin` 双角色、`scrypt` 加盐哈希、`HttpOnly` 会话、本地/云端进度对照与幂等合并同步，以及管理员脱敏用户列表与审计日志。

---

## 2. 操作控制与交互规范

### 2.1 键盘快捷键

| 功能 | 键位 | 生效范围与行为说明 |
|------|------|------|
| 左右移动 | `A` / `D` 或 `←` / `→` | 水平移动（速度 `MOVE_SPEED = 4`）；支持在已连接的小窗/副窗焦点下实时转发回主窗口；聚焦虚拟窗口手柄时不触发角色移动，改为微调窗口 |
| 跳跃 / 上浮 | `Space` | 起跳初速度 `JUMP_VELOCITY = -12`；支持 `5` 帧土狼时间（`COYOTE_FRAMES`）与 `5` 帧跳跃缓冲（`JUMP_BUFFER_FRAMES`）；水中获得额外上浮推进（`WATER_JUMP_GAIN = 0.038`） |
| 重置本关 | `R` | 重置角色坐标、速度、钥匙、关卡循环与传送计时；**保留当前所有窗口布局**（并保留第 2 关当前已挤窄的画布宽度） |
| 弹出 / 聚焦工具窗 | `Ctrl + O` | 真实多窗口模式下弹出或聚焦独立工具窗口（按当前关卡计算 `ToolWindowLayout` 推荐位置；默认尺寸按 `TOOL_WINDOW_SIZE = 420` 封顶，可再拖动缩放） |
| 切换虚拟 / 真实模式 | `Ctrl + V` | 在真实多窗口模式与单屏虚拟窗口模式之间实时切换 |
| 窗口精细微调（虚拟模式） | `←` / `→` / `↑` / `↓` | 聚焦虚拟窗口手柄后可用方向键微调窗口位置或尺寸 |
| 物理双窗像素微调（真实模式） | `Alt + ←` / `→` / `↑` / `↓`、`Alt + 0` | 在真实多窗模式下从主窗或工具窗直接以 `1px` 步进微调工具窗画面接缝对齐（按对应方向移动工具窗画面），`Alt + 0` 一键归零 |

> **跨窗按键防粘连机制**：当副窗口失去焦点（`blur`）、隐藏（`visibilitychange`）、关闭或触发页面卸载（`pagehide` / `beforeunload`）时，自动向主窗口发送清空远程按键指令，避免切换窗口焦点后角色持续朝单方向奔跑。

### 2.2 鼠标 / 指针交互

1. **虚拟窗口模式（`VirtualWindow.vue` + `MouseInput`）**：
   - 拖动标题栏区域（`TITLEBAR_HEIGHT = 28`）移动虚拟窗口；
   - 拖动右边框、底边框或右下角缩放句柄（`RESIZE_EDGE_SIZE = 8`）调整宽高；
   - 当主窗口与工具窗口边缘、中心线或上下对齐线距离 `≤ 16px`（`SNAP_THRESHOLD_PX`）时触发自动吸附，并绘制琥珀色虚线辅助对齐线（`SnapGuide`）。
2. **第 2 关真实多窗口物理挤水（`MainStageWindow.vue` + `MouseInput`）**：
   - 针对桌面浏览器对整个窗口存在操作系统最小宽度限制（通常约 500px，无法直接拉窄到 `200px`）的问题，第 2 关在真实多窗口模式下为**主舞台画布自身右边框**启用专属单边挤压拖拽（`.window-reticle.is-squeeze-only`、`allowMove: false`、`allowHeightResize: false`）；
   - 玩家可直接向左拖动舞台右侧蓝边将逻辑水位宽度一直挤窄至 `LEVEL2_MIN_WINDOW_WIDTH = 200px`，或配合右上角挤水辅助条一键增减宽度。

### 2.3 顶栏工具与弹窗体系

顶栏由 `GameToolbar.vue` 承载，全部交互功能如下：

- **关卡切换栏**：上一关 / 下一关按钮与「全部 30 关选关面板」入口（按 6 大世界分组，展示通关勾选与最佳光尘数，并支持二次确认清空本地进度）；
- **核心操作组**：`弹出工具窗`、`切换虚拟/真实窗口`；重置关卡保留 `R` 快捷键，不再重复放置按钮；
- **视图与模式组**：关卡指引开关（默认显示当前关卡目标与按键提示，可一键收起）与「窗外模式」入口；
- **扩展工具组**：音效静音切换、**角色建模工坊**（`CharacterModal`）、**账号与权限中心**（`AccountModal`）、**玩法说明**（`Help`，含跨窗对齐键位）；
- **非阻塞实时对齐微调（`.physical-align-pill`）**：真实多窗口联机时主舞台左上角提供可折叠非阻塞对齐微调条，并支持随时使用 `Alt + 方向键` 与对齐条中的 `←` / `→` / `↑` / `↓` 按钮按工具窗画面实际移动方向进行 `-16px ~ +16px` 像素微调与一键归零；键位与归零方式同时写入玩法说明；
- **状态条与弹窗（`GameModals`、`LocalVersionModal`、`CharacterModal`、`AccountModal`）**：
  - 大窗/全屏检测警告弹窗与 `15s` 自动降级倒计时；
  - 在线非本地地址点击「窗外模式」时弹出 Windows 本地版下载弹窗（`LocalVersionModal`）；
  - 全部 30 关通关后弹出「30 关全通」结算弹窗，展示累计通关数与最佳光尘数，可重新游玩或打开帮助；
  - 注：早期 `StartupFitBanner` / `ExtensionGuideModal` / `PopupStandby` 组件保留在源码目录中，当前主应用已改由 `DesktopWindowFit` 与 `CoverScreen` 流程承接。

### 2.4 窗外模式

独立模式「窗外模式」通过顶栏「视图与模式」组的「窗外模式」按钮进入。首版使用 Windows 单屏和本机 Edge / Chrome 窗口，要求主窗口下方露出桌面。进入时若窗口最大化或下方空间不足，`DesktopWindowFit` 优先通过窗口适配扩展自动还原并缩小、上移窗口（弹出窗则用原生 `moveTo`/`resizeTo`）；扩展不可用时由 Windows 伴随程序在入场时用系统窗口接口自动还原并摆好窗口，退出模式时恢复进入前的窗口尺寸与位置。两者都不可用时才提示手动还原或移动窗口，空间足够后自动继续。角色沿用 A / D、方向键与空格，向下穿过底部裂口即进入桌面，也可点击「掉到桌面」从裂口开始下落。窗口移动时，回窗位置随窗沿移动。由下方向上穿过金色窗沿即完成教学，R 返回教学入口。

> 该模式依赖本机 Node 服务与 Windows 伴随程序，静态部署/在线预览不可用；在线点「窗外模式」会弹出 Windows 本地版下载，解压后双击 `启动游戏.cmd` 即可，在线预览仍可完整游玩全部 30 关的虚拟窗模式。

文件、文件夹和快捷方式作为方块参与碰撞，顶部可以落脚；桌面图标不再绘制深色外框，只在角色站上时显示金色高亮。站在方块上时优先选中脚下的方块。F 抱起后可带着方块移动、跳跃，再按 F 在身前放下。放下时更新 Windows 桌面图标的位置。自动排列或系统禁止调整时，本局仍会记住方块的新位置。Windows 设置以及文件路径保持原样。

E 打开高亮对象。携带文件、文件夹或快捷方式靠近屏幕底部固定的「回收站」图标时，按 F 可直接扔进去；也可以长按 E 一秒确认回收。松开、离开回收站或失去焦点均取消计时。仅在 Windows 同意回收且核对文件身份后提交，成功后可在回收站还原。回收站图标与桌面图标等大并在下方显示名称；抱起方块缺少系统图标时显示文件或文件夹占位图形。

---

## 3. 核心关卡（第 1–3 关教学主路线，现共 6 大世界 30 关）

物理以 60 Hz 固定步长更新。角色碰撞箱为 `16×16px`，通用重力为 `0.6`，常规下落速度最高为 `20`。接触钥匙满 `18` 帧即可解锁本关传送门。前两关接触解锁后的门即通关，第 3 关需借助星井喷泉抵达星门。前两关通关后等待 `950ms` 切换。

每关有一个存档平台。落到平台上会点亮存档点。之后跌落会回到该平台，并保留本关拾取的钥匙及当前窗口布局。按 R 回到本关出生点、清空本关拾取与存档状态。

### 关卡 1 · 断桥灯塔

在左岸练习跳跃，抵达 `x: 540..760` 的断桥。工具窗贴到主窗右侧且两个视口都覆盖桥面时，绿色缝合段在 `y: 400` 激活。右岸平台是存档点，随后借连续高台登塔取钥匙，再跳到右侧传送门。左侧天空 `{ x: 140, y: 150, w: 420, h: 72 }` 是持续左吹的风口：角色在风口内会被向左推（速度上限 `6px/帧`），工具窗位于角色上风侧（`WIND_SHIELD_RANGE = 170` 内）且纵向重叠风口时挡风。风口右侧的高台与光尘依赖挡风起跳。世界右端绘制旋转灯柱与光柱，纯装饰。

### 关卡 2 · 潮汐透镜

水池边界为 `{ x: 30, y: 140, w: 380, h: 400 }`，面积恒定为 `46000`。缩窄主窗或用工具窗从右边挤压水槽，使水面按 `max(pool.y, poolBottom - WATER_AREA / safeWidth)` 升高。借浮力跳上救生台后，将工具窗移高。两窗交集至少为 `10000px²` 且覆盖隐藏台阶时即可显影，渡到对岸取钥匙后跳向传送门。水槽上方有光尘，水跃高度随水位上升，需把水挤到对应高度才能收集；救生台左上角还有第二块隐藏台阶，工具窗移到左上即可显影。

### 关卡 3 · 星井喷泉

用工具窗先后显影两段台阶，中途可以停在实心平台。右岸可以存档并拿到星门钥匙。工具窗贴到主窗下方、横向交集至少为 `120px` 且星门位于交集内时，星井喷出星泉。星泉覆盖星门左右 `44px`、从工具窗底部直达星门；角色进入星泉后会以 `7.2px/帧` 自动上升，可用 A / D 横向对准。工具窗移开或离开星泉会中断托举。星泉中碰到星门即可结束三关流程。星泉路径上有光尘；把工具窗叠到 `{ x: 640, y: 66, w: 70, h: 20 }` 星桥上方即可显影，停稳后跳到桥上收集高处光尘。

每关的光尘以 `collectedShards` 位掩码记录（≤16 颗），随快照跨窗同步；存档点复活保留、整关重置清空；碰撞半径 `SHARD_RADIUS = 20`。

---

## 4. 适玩窗口适配、浏览器扩展与单屏降级

### 4.1 适玩窗口预设与自适应布局（`WindowSizer`）

提供 3 档画布尺寸预设（持久化于 `btw-window-settings`）：

| 预设键值 | 基准尺寸（宽 × 高） | 说明 |
|------|------|------|
| `level`（默认） | 跟随当前关卡 `initialWindows` 中 `main` 尺寸 | 如关卡 1 为 `620×520`，关卡 2 为 `640×580` |
| `standard` | `760 × 560` | 标准适玩尺寸 |
| `compact` | `620 × 480` | 紧凑小屏尺寸 |

所有目标布局在计算时结合屏幕 `availWidth` / `availHeight` 与当前浏览器装饰外框（`chromeWidth` / `chromeHeight`）实时裁剪，确保工具栏与画布完整落入桌面可见工作区。

### 4.2 原地扩展调窗、独立小窗接管与全屏降级

1. **配套浏览器扩展优先（`extension/`）**：
   - 启动或点击「变为适玩窗口」时，`WindowExtensionBridge` 检测页面注入与响应标记 `BTW_EXTENSION_READY`；
   - 若扩展就绪，直接向扩展 `content.js` → `background.js` 发送 `BTW_RESIZE_WINDOW`，通过 `chrome.windows.update` 自动取消最大化/全屏并原地缩放当前浏览器窗口，同时按实际 `clientWidth`/`clientHeight` 反馈进行二次外框补偿修正（`computeRefinedBounds`）。
2. **引导安装或独立小窗兜底**：
   - 未连接扩展时，点击适玩按钮打开 2 步安装引导（`ExtensionGuideModal`），提供：一键复制 `chrome://extensions` / `edge://extensions` 地址、一键复制本仓库 `extension` 目录本地路径、或下载静态产物 `btw-window-extension.zip`；同时也可选择直接打开独立适玩小窗（`PopupHandoff`）。
   - 也可通过根目录 `一键启动游戏(含窗口插件).cmd` 或 `npm run play`（`scripts/playWithExtension.mjs`）以 `--load-extension` 自动拉起本地 Edge/Chrome 游玩。
3. **全屏告警与自动降级（`FullscreenDetect`）**：
   - 检测到浏览器处于 F11 全屏或近似满屏最大化状态（外框尺寸逼近屏幕可用区 `FULLSCREEN_TOLERANCE_PX = 20` 内）且尚未连接可用副窗口/适玩布局时，弹出还原警告弹窗，展示 **`15s`（`FULLSCREEN_AUTO_FALLBACK_SEC`）倒计时**，超时未处理则自动切换至单屏虚拟窗口模式并给予提示。

---

## 5. 角色建模工坊与 AI Q 版重绘

### 5.1 内置预设、参考图框选与角色库（`CharacterModal` & `useCharacterWorkshop`）

- **内置角色预设**：提供「小蓝」（默认，`blue`）与「小粉」（`pink`）两款透明 PNG 预设角色，点击即可切换并设为默认。
- **图像导入与自由框选**：支持拖拽或选择本地图片（`PNG` / `JPG` / `WebP` / `GIF`，内部统一缩放采样缓冲不超过 `512px` 基准边），并在原图预览框上支持指针拖拽归一化选区裁剪（`useCropDrag`）。
- **角色库与收款码**：生成结果自动存入本地角色库（支持应用、设为默认、二次确认删除及图片下载）；支持展示服务端锁定的 `AI_REDRAW_PAYMENT_QR_URL` 或本地预览收款码（`btw.paymentQr.v1`）。

### 5.2 AI Q 版像素重绘（`AiPixelRedraw` + `/api/pixel-redraw*`）

- **服务端代理架构**：浏览器仅请求同源 `/api/pixel-redraw*`，由 `backend/aiRedrawProxy.ts` 持有 `GRSAI_API_KEY`（默认节点 `https://grsai.dakka.com.cn`，默认模型 `nano-banana-2.1`），向 GRSAI 发起异步生图任务、轮询结果并校验 CDN 白名单（`file[0-9]+.aitohumanize.com` 与 `GRSAI_IMAGE_HOSTS`）与图片魔数后同源返回。
- **提示词与参考图编码**：自动将用户原图/裁剪框区域贴合纯白底重编码为最高 `512px` 边的 PNG Base64，并可追加用户自定义 `extraPrompt`（最长 500 字符）。
- **计费与安全防护**：支持按次计费、可选余额强制校验（`AI_REDRAW_REQUIRE_BALANCE=1`）、一次性兑换码（`AI_REDRAW_REDEEM_CODES`）、原子临时文件 + `rename` 账本持久化（`AI_REDRAW_LEDGER_FILE`）、并发预扣防透支、同源 `Origin` 校验（可通过 `AI_REDRAW_ALLOWED_ORIGINS` 白名单扩展）、以及按 IP 限流（`AI_REDRAW_MAX_PER_MINUTE` / `AI_REDRAW_REDEEM_MAX_PER_MINUTE`）。`GET /api/pixel-redraw/env` 仅返回布尔可用态，绝不向前端下发明文 Key。

---

## 6. 持久化键名与核心参数表

### 6.1 浏览器 `localStorage` 持久化键

| 存储键名 | 所属模块 | 用途 |
|------|------|------|
| `btw.customSprite.v1` | `GameState.ts` | 当前生效的自定义像素小人数据（`CustomSpriteData` 或角色库引用） |
| `btw.defaultHero.v1` | `CharacterLibrary.ts` | 角色库与默认主角配置（内置或自定义精灵） |
| `btw.physicalAlign.v1` | `GameState.ts` | 真实多窗口工具窗相对对齐微调偏移 `{ x, y }`（范围 `[-16, 16]`） |
| `btw-window-settings` | `WindowSizer.ts` | 适玩尺寸预设（`level` / `standard` / `compact`）与启动自动适配开关 |
| `btw.tutorialSeen.v1` | `App.vue` | 第 1 关新手上手卡片是否已读标记 |
| `btw.progress.v1` | `ProgressStore.ts` | 已通关关卡列表（`completedLevels`）与每关最佳光尘数（`bestShards`），网页与小程序双端同构 |
| `btw.paymentQr.v1` | `CharacterModal.vue` | 未配置服务端 `AI_REDRAW_PAYMENT_QR_URL` 时的本地收款码预览图 |

### 6.2 全局核心常数索引（`frontend/src/utils/constants.ts`）

| 分类 | 常量名 | 数值 | 说明 |
|------|------|------|------|
| 物理运动 | `GRAVITY` | `0.6` | 每固定帧重力加速度 |
| 物理运动 | `MOVE_SPEED` | `4` | 水平移动速度（px/帧） |
| 物理运动 | `JUMP_VELOCITY` | `-12` | 起跳初速度（px/帧） |
| 物理运动 | `MAX_FALL_SPEED` | `20` | 最大常规下落速度 |
| 物理运动 | `PLAYER_SIZE` | `16` | 主角碰撞箱边长 |
| 物理运动 | `FIXED_STEP_MS` | `1000 / 60` | 固定模拟时间步长 |
| 手感辅助 | `COYOTE_FRAMES` / `JUMP_BUFFER_FRAMES` | `5` / `5` | 离地可跳宽容帧 / 落地前预输入帧 |
| 跨窗通信 | `SYNC_CHANNEL_NAME` | `'game-sync'` | `BroadcastChannel` 频道名 |
| 跨窗通信 | `PING_INTERVAL_MS` / `PING_PUSH_MIN_MS` | `100` / `16` | 心跳周期 / 事件变化最小推送节流 |
| 跨窗通信 | `PING_TIMEOUT_MS` / `SYNC_CLEANUP_MS` | `5000` / `1000` | 断连超时 / 过期清扫周期 |
| 全屏降级 | `FULLSCREEN_TOLERANCE_PX` / `FULLSCREEN_AUTO_FALLBACK_SEC` | `20` / `15` | 满屏容差像素 / 自动转虚拟倒计时 |
| 虚拟交互 | `TITLEBAR_HEIGHT` / `RESIZE_EDGE_SIZE` | `28` / `8` | 虚拟标题栏高度 / 缩放边框命中宽度 |
| 窗口约束 | `SNAP_THRESHOLD_PX` | `16` | 自动吸附最大距离 |
| 窗口约束 | `MIN_WINDOW_WIDTH` / `LEVEL2_MIN_WINDOW_WIDTH` / `MIN_WINDOW_HEIGHT` | `300` / `200` / `260` | 常规/第 2 关最小宽度与最小高度 |
| 虚拟布局 | `TOOL_WINDOW_SIZE` / `VIRTUAL_WINDOW_MARGIN` / `VIRTUAL_WINDOW_GAP` | `420` / `16` / `24` | 物理工具窗默认尺寸 / 虚拟边距与间隙 |
| 关卡通用 | `PORTAL_HOLD_FRAMES` / `KEY_CONTACT_FRAMES` / `LEVEL_TRANSITION_MS` | `30` / `18` / `950` | 传送驻留帧 / 钥匙接触帧 / 切关延迟 |
| 关卡 2 | `WATER_AREA` / `BUOYANCY_STRENGTH` / `BUOYANCY_MAX_RISE` / `WATER_JUMP_GAIN` | `46000` / `1.2` / `-3.2` / `0.038` | 水面积 / 浮力 / 上浮限速 / 水中跳增益 |
| 关卡 2 | `XRAY_MIN_OVERLAP_AREA` | `10000` | X 光透视最小重叠面积 |
| 关卡 3 | `LOOP_TRIGGER_PADDING` / `LOOP_MIN_HORIZONTAL_OVERLAP` | `40` / `120` | 贴合距离 / 最小水平重叠宽 |
| 关卡 3 | `LOOP_FOUNTAIN_SPEED` / `LOOP_FOUNTAIN_COLUMN_HALF_WIDTH` | `7.2` / `44` | 星泉上升速度 / 星泉柱半宽 |
| 光尘 | `SHARD_RADIUS` | `20` | 光尘拾取半径 |
| 风口 | `WIND_SHIELD_RANGE` / `WIND_MAX_SPEED` | `170` / `6` | 工具窗挡风距离 / 风推速度上限 |
