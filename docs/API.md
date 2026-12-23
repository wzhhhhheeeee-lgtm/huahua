# 滑滑窗 · HTTP 接口文档

> 本文档与 `backend/serveGame.ts`、`backend/authService.ts`、`backend/aiRedrawProxy.ts`、`backend/desktopMode.ts` 及 `vite.config.ts` 实际实现严格一致。

## 通用约定

- **统一错误格式**：
  ```json
  {
    "error": {
      "code": "ERROR_CODE",
      "message": "面向用户的中文错误提示"
    }
  }
  ```
- **安全响应头**：生产服务（`backend/serveGame.ts`）统一返回 `X-Content-Type-Options: nosniff`、`X-Frame-Options: SAMEORIGIN`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy`、`Content-Security-Policy` 及链路跟踪头 `X-Request-Id`。
- **同源校验**：所有非 `GET/HEAD` 的鉴权与 AI 重绘接口，以及 `/api/desktop-mode`，均校验 `Origin` 头（可通过 `BTW_ALLOWED_ORIGINS` / `AI_REDRAW_ALLOWED_ORIGINS` 配置白名单）。
- **请求体大小上限**：
  - `/api/auth/*`、`/api/me/progress`、`/api/admin/*`：`16 KiB`
  - `/api/pixel-redraw/billing/redeem`：`4 KiB`
  - `/api/pixel-redraw`：`2 MiB`
  - `/api/desktop-mode`：`80,000 Bytes`

---

## 1. 基础服务

### `GET /health`（及 `HEAD`）
健康检查，无需登录。

- **200 响应**：
  ```json
  { "ok": true, "service": "break-the-window-web", "uptimeSec": 12 }
  ```

### `GET /btw-window-extension.zip`
下载 Manifest V3 窗口适配浏览器扩展包（`Content-Type: application/zip`）。

---

## 2. 账户认证与双角色权限（`backend/authService.ts`）

会话凭证使用 `HttpOnly`、`SameSite=Lax`（`BTW_COOKIE_SECURE=1` 时加 `Secure`）Cookie `btw_session`，服务端仅保存令牌的 SHA-256 哈希；密码使用 `scrypt` 随机 16B 盐哈希存储。

### `POST /api/auth/register`
注册新账号（服务端强制赋予 `role: "player"`，忽略入参中任何角色字段以防提权）。受 IP 限流保护（默认 10 次/分钟）。

- **请求头**：`Content-Type: application/json`
- **请求体**：
  - `username`：`string`，必填，匹配 `/^[A-Za-z0-9_-]{3,24}$/`
  - `password`：`string`，必填，长度 `8–72`
  - `phone`：`string`，可选，若填写须匹配 `/^1[3-9]\d{9}$/`（接口永不回传明文，仅返回 `phoneMasked`，如 `138****5678`）
- **201 响应**：`{ "user": PublicUser, "expiresAt": 1760000000000 }`（同时下发 `Set-Cookie`）
- **错误码**：`400` (`BAD_REQUEST` / `INVALID_USERNAME` / `INVALID_PASSWORD` / `INVALID_PHONE`)、`403` (`ORIGIN_FORBIDDEN`)、`409` (`CONFLICT`)、`413` (`PAYLOAD_TOO_LARGE`)、`415` (`UNSUPPORTED_MEDIA_TYPE`)、`429` (`RATE_LIMITED`)

### `POST /api/auth/login`
用户名密码登录（用户名不存在时执行虚拟 `scrypt` 校验以缓解计时侧信道）。受 IP 限流保护（默认 15 次/分钟）。

- **请求体**：`{ "username": "string", "password": "string" }`
- **200 响应**：`{ "user": PublicUser, "expiresAt": number }`（同时下发 `Set-Cookie`）
- **错误码**：`400` (`BAD_REQUEST`)、`401` (`INVALID_CREDENTIALS`)、`403` (`ORIGIN_FORBIDDEN` / `ACCOUNT_DISABLED`)、`413`、`415`、`429`

### `POST /api/auth/logout`
注销当前服务端会话并清空 Cookie。

- **200 响应**：`{ "ok": true }`

### `GET /api/auth/me`
校验当前会话有效性。

- **200 响应**：`{ "authenticated": true, "user": PublicUser, "expiresAt": number }`
- **401**：`UNAUTHENTICATED`

`PublicUser` 结构（绝不含 `passwordHash` 或明文手机号）：
```json
{
  "id": "u_a1b2c3d4",
  "username": "alice",
  "role": "player",
  "phoneMasked": "138****5678",
  "disabled": false,
  "createdAt": 1760000000000,
  "completedCount": 3
}
```

---

## 3. 云端进度与越权防护

以下接口均须携带有效 `btw_session` Cookie（否则返回 `401 UNAUTHENTICATED`）。

### `GET /api/me/progress`
读取本人云端通关进度。

- **200 响应**：
  ```json
  {
    "userId": "u_a1b2c3d4",
    "progress": { "completedLevels": [1, 2], "bestShards": { "1": 3 } },
    "updatedAt": 1760000000000
  }
  ```

### `PUT /api/me/progress`
幂等合并本人进度（`completedLevels` 取 `1..30` 整数并集，`bestShards` 取各关 `1..16` 最大值）。重复提交结果完全一致。

- **请求体**：`{ "progress": { "completedLevels": number[], "bestShards": Record<string, number> } }`（也兼容顶层直接传 `{ completedLevels, bestShards }`）
- **200 响应**：同 `GET /api/me/progress`

### `GET /api/users/:userId/progress`
按用户 ID 读取进度，后端强制校验归属：**仅本人或 `admin` 可访问**；普通玩家篡改 ID 访问他人数据时拦截返回 `403 FORBIDDEN` 并写入 `IDOR_BLOCKED` 审计日志。

- **200 响应**：`{ "userId", "username", "progress", "updatedAt" }`
- **错误码**：`400` (`BAD_REQUEST`，含畸形 URL 编码)、`401` (`UNAUTHENTICATED`)、`403` (`FORBIDDEN`)、`404` (`NOT_FOUND`)

---

## 4. 管理员控制台（仅 `role === "admin"`）

非管理员访问统一返回 `403 FORBIDDEN` 并记录 `ADMIN_FORBIDDEN` 审计日志。

### `GET /api/admin/overview`
- **200 响应**：`{ "userCount", "disabledCount", "activeSessionCount", "auditCount" }`

### `GET /api/admin/users?q=`
使用 SQLite 参数化 `LIKE ? ESCAPE '\'` 过滤（截断至 32 字符，转义 `%` / `_` / `\`），免疫 SQL 注入与正则注入，返回脱敏 `PublicUser[]`。

- **200 响应**：`{ "users": PublicUser[], "query": string }`

### `POST /api/admin/users/:userId/status`
启用/停用目标账号。停用时立即删除其全部活跃会话；禁止停用当前登录的管理员本人。

- **请求体**：`{ "disabled": boolean }`
- **200 响应**：`{ "user": PublicUser }`
- **错误码**：`400` (`BAD_REQUEST`)、`401`、`403`、`404` (`NOT_FOUND`)、`413`、`415`

### `GET /api/admin/audit-logs?q=&limit=`
查询最近审计日志（`limit` 钳制在 `1..100`，默认 `30`），按 `action` / `detail` / `actor_id` 使用参数化 `LIKE ? ESCAPE '\'` 过滤。

- **200 响应**：`{ "logs": AuditLogEntry[], "query": string }`

---

## 5. AI Q 版角色重绘代理（`backend/aiRedrawProxy.ts`）

`GRSAI_API_KEY` 仅驻留服务端，前端永不可见。

### `GET /api/pixel-redraw/env`
- **200 响应**：`{ "available": boolean, "requiresToken": boolean }`

### `GET /api/pixel-redraw/billing`
- **200 响应**：`{ "priceCents", "priceLabel", "requireBalance", "balanceCents", "availableBalanceCents", "totalChargedCents", "generationCount", "canRedeem", "paymentQrUrl", "history" }`

### `POST /api/pixel-redraw/billing/redeem`
兑换一次性充值码（`timingSafeEqual` 比对，重复兑换返回 `409 CONFLICT`）。若配置 `AI_REDRAW_ACCESS_TOKEN`，需携带 `Authorization: Bearer <token>` 或 `X-Access-Token: <token>`。

- **请求体**：`{ "code": "string" }`
- **200 响应**：账本快照 + `"addedCents": number`
- **错误码**：`400`、`401` (`UNAUTHORIZED`)、`403` (`ORIGIN_FORBIDDEN`)、`409` (`CONFLICT`)、`415`、`429` (`RATE_LIMITED`)

### `POST /api/pixel-redraw`
提交裁剪后 PNG Base64（校验 PNG 魔数）与可选 `extraPrompt`（≤500 字符），相同输入并发共享任务并防重复扣费；结果仅从白名单 HTTPS 图床下载并校验图像魔数后同源返回。

- **请求体**：`{ "referenceImage": "<base64 PNG>", "extraPrompt"?: "string" }`
- **200 响应**：`Content-Type: image/png|jpeg|webp|gif`，响应头含 `X-Redraw-Price-Cents`
- **错误码**：`400`、`401`、`402` (`INSUFFICIENT_BALANCE`)、`403`、`415`、`422` (`CONTENT_REJECTED`)、`429`、`502` (`UPSTREAM_ERROR`)、`503` (`SERVICE_UNAVAILABLE`)、`504` (`GATEWAY_TIMEOUT`)

---

## 6. Windows 窗外模式桥接（`backend/desktopMode.ts`）

### `POST /api/desktop-mode`
仅接受本机回环地址（`127.0.0.1` / `::1`）且同源的 `application/json` 请求，拒绝含转发头（`Forwarded` / `X-Forwarded-For`）的请求；非 Windows 返回 `409 PLATFORM_UNSUPPORTED`。

- **请求体**：`action` 为 `'start' | 'frame' | 'input' | 'stop'`，数值坐标/输入计数器均在服务端做类型与有限范围校验。
- **200 响应**：`start` 返回 `{ "id": "<uuid>" }`；`frame`/`input` 返回 `{ "phase": string }`；`stop` 返回 `{}`。
- **错误码**：`400`、`403` (`FORBIDDEN`)、`409` (`CONFLICT` / `PLATFORM_UNSUPPORTED`)、`410` (`SESSION_EXPIRED`)、`413` (`PAYLOAD_TOO_LARGE`)
