<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { countTotalBestShards, mergeCampaignProgress, type CampaignProgress } from '../core/ProgressStore'
import {
  fetchAdminAuditLogs,
  fetchAdminOverview,
  fetchAdminUsers,
  fetchCloudProgress,
  isUnauthorizedError,
  loginAccount,
  logoutAccount,
  registerAccount,
  saveCloudProgress,
  setAdminUserDisabled,
  type AdminOverview,
  type AuditLogItem,
  type AuthSessionInfo,
  type AuthUser,
} from '../modules/authClient'
import { closeModalDialog, installDialogControls, openModalDialog } from '../utils/dialogHelper'
import DialogCloseButton from './DialogCloseButton.vue'

const props = defineProps<{
  open: boolean
  session: AuthSessionInfo | null
  progress: CampaignProgress
  initialTab?: 'login' | 'register'
}>()

const emit = defineEmits<{
  close: []
  sessionChange: [session: AuthSessionInfo | null]
  progressMerged: [progress: CampaignProgress]
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const usernameInputRef = ref<HTMLInputElement | null>(null)
const authTab = ref<'login' | 'register'>(props.initialTab ?? 'login')
const panelTab = ref<'account' | 'admin'>('account')
const username = ref('')
const password = ref('')
const phone = ref('')
const busy = ref(false)
const errorMsg = ref('')
const statusMsg = ref('')
const invalidField = ref<'username' | 'password' | 'phone' | null>(null)

const cloudProgress = ref<CampaignProgress | null>(null)
const cloudUpdatedAt = ref<number | null>(null)
const cloudLoading = ref(false)
const adminLoading = ref(false)

const overview = ref<AdminOverview | null>(null)
const adminUsers = ref<AuthUser[]>([])
const userQuery = ref('')
const auditLogs = ref<AuditLogItem[]>([])
const logQuery = ref('')
const pendingToggleUserId = ref<string | null>(null)

let cleanupDialog: (() => void) | null = null

const isAdmin = computed(() => props.session?.user.role === 'admin')
const expiryText = computed(() => {
  if (!props.session) return ''
  return new Date(props.session.expiresAt).toLocaleString('zh-CN', { hour12: false })
})
const localCleared = computed(() => props.progress.completedLevels.length)
const localShards = computed(() => countTotalBestShards(props.progress))
const cloudSummaryText = computed(() => {
  if (cloudLoading.value) return '正在读取云端记录…'
  if (!cloudProgress.value) return '尚未读取云端记录'
  const shards = countTotalBestShards(cloudProgress.value)
  const syncTime = cloudUpdatedAt.value
    ? ` · 同步于 ${new Date(cloudUpdatedAt.value).toLocaleString('zh-CN', { hour12: false })}`
    : ' · 尚未上传'
  return `云端记录：已通关 ${cloudProgress.value.completedLevels.length}/30 · 最佳光尘 ${shards}${syncTime}`
})

function clearFeedback(): void {
  errorMsg.value = ''
  statusMsg.value = ''
  invalidField.value = null
}

function clearAccountState(): void {
  cloudProgress.value = null
  cloudUpdatedAt.value = null
  overview.value = null
  adminUsers.value = []
  auditLogs.value = []
  pendingToggleUserId.value = null
  panelTab.value = 'account'
}

function handleSessionAwareError(err: unknown, fallback: string): void {
  if (isUnauthorizedError(err)) {
    clearAccountState()
    emit('sessionChange', null)
    errorMsg.value = '会话已过期或账号已被停用，请重新登录。'
    return
  }
  errorMsg.value = err instanceof Error ? err.message : fallback
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('zh-CN', { hour12: false })
}

async function loadCloudSummary(): Promise<void> {
  if (!props.session) return
  cloudLoading.value = true
  try {
    const res = await fetchCloudProgress()
    cloudProgress.value = res.progress
    cloudUpdatedAt.value = res.updatedAt
  } catch (err) {
    handleSessionAwareError(err, '读取云端进度失败。')
  } finally {
    cloudLoading.value = false
  }
}

async function submitAuth(): Promise<void> {
  if (busy.value) return
  clearFeedback()
  const name = username.value.trim()
  if (!/^[A-Za-z0-9_-]{3,24}$/.test(name)) {
    invalidField.value = 'username'
    errorMsg.value = '用户名需为 3–24 位字母、数字、下划线或连字符。'
    return
  }
  if (password.value.length < 8 || password.value.length > 72) {
    invalidField.value = 'password'
    errorMsg.value = '密码长度需在 8–72 个字符之间。'
    return
  }
  if (authTab.value === 'register' && phone.value.trim() && !/^1[3-9]\d{9}$/.test(phone.value.trim())) {
    invalidField.value = 'phone'
    errorMsg.value = '手机号格式无效（需为 11 位中国大陆手机号）。'
    return
  }

  busy.value = true
  try {
    const info = authTab.value === 'login'
      ? await loginAccount(name, password.value)
      : await registerAccount(name, password.value, phone.value)
    password.value = ''
    phone.value = ''
    panelTab.value = 'account'
    emit('sessionChange', info)
    statusMsg.value = authTab.value === 'login' ? '登录成功。' : '注册并登录成功（默认角色：玩家）。'
    void fetchCloudProgress()
      .then((res) => {
        cloudProgress.value = res.progress
        cloudUpdatedAt.value = res.updatedAt
      })
      .catch(() => {
        // Keep login success feedback visible; user can manually retry sync.
      })
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '操作失败，请重试。'
  } finally {
    busy.value = false
  }
}

async function handleLogout(): Promise<void> {
  if (busy.value) return
  busy.value = true
  clearFeedback()
  try {
    await logoutAccount()
    emit('sessionChange', null)
    clearAccountState()
    statusMsg.value = '已安全退出，服务端会话已注销。'
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '退出失败，请重试。'
  } finally {
    busy.value = false
  }
}

async function uploadProgress(): Promise<void> {
  if (busy.value) return
  busy.value = true
  clearFeedback()
  try {
    const res = await saveCloudProgress(props.progress)
    cloudProgress.value = res.progress
    cloudUpdatedAt.value = res.updatedAt
    emit('progressMerged', res.progress)
    statusMsg.value = `云端合并同步完成（已通 ${res.progress.completedLevels.length}/30）。`
  } catch (err) {
    handleSessionAwareError(err, '上传进度失败。')
  } finally {
    busy.value = false
  }
}

async function pullProgress(): Promise<void> {
  if (busy.value) return
  busy.value = true
  clearFeedback()
  try {
    const res = await fetchCloudProgress()
    cloudProgress.value = res.progress
    cloudUpdatedAt.value = res.updatedAt
    const merged = mergeCampaignProgress(props.progress, res.progress)
    emit('progressMerged', merged)
    statusMsg.value = `已从云端合并进度（已通 ${merged.completedLevels.length}/30）。`
  } catch (err) {
    handleSessionAwareError(err, '读取云端进度失败。')
  } finally {
    busy.value = false
  }
}

async function loadAdminData(): Promise<void> {
  if (!isAdmin.value) return
  busy.value = true
  adminLoading.value = true
  clearFeedback()
  try {
    const [ov, usersRes, logsRes] = await Promise.all([
      fetchAdminOverview(),
      fetchAdminUsers(userQuery.value),
      fetchAdminAuditLogs(logQuery.value, 30),
    ])
    overview.value = ov
    adminUsers.value = usersRes.users
    auditLogs.value = logsRes.logs
  } catch (err) {
    handleSessionAwareError(err, '加载管理数据失败。')
  } finally {
    busy.value = false
    adminLoading.value = false
  }
}

function resetUserFilter(): void {
  userQuery.value = ''
  void loadAdminData()
}

function resetLogFilter(): void {
  logQuery.value = ''
  void loadAdminData()
}

async function toggleUserDisabled(user: AuthUser): Promise<void> {
  if (busy.value) return
  busy.value = true
  clearFeedback()
  try {
    await setAdminUserDisabled(user.id, !user.disabled)
    pendingToggleUserId.value = null
    statusMsg.value = user.disabled ? `已重新启用 ${user.username}` : `已停用 ${user.username} 并注销其会话`
    await loadAdminData()
  } catch (err) {
    handleSessionAwareError(err, '更新账号状态失败。')
  } finally {
    busy.value = false
  }
}

function openAdminTab(): void {
  panelTab.value = 'admin'
  void loadAdminData()
}

watch(() => props.open, (isOpen) => {
  const dialog = dialogRef.value
  if (!dialog) return
  if (isOpen) {
    clearFeedback()
    pendingToggleUserId.value = null
    if (!props.session) {
      authTab.value = props.initialTab ?? 'login'
    } else if (!isAdmin.value) {
      panelTab.value = 'account'
    }
    if (props.session) void loadCloudSummary()
    openModalDialog(dialog)
    if (!props.session) void nextTick(() => usernameInputRef.value?.focus())
  } else {
    void closeModalDialog(dialog)
  }
}, { flush: 'post' })

onMounted(() => {
  cleanupDialog = installDialogControls(dialogRef.value, true)
})

onBeforeUnmount(() => {
  cleanupDialog?.()
})

function onDialogClose(event: Event): void {
  const dialog = event.target
  if (dialog instanceof HTMLDialogElement) dialog.returnValue = ''
  emit('close')
}
</script>

<template>
  <dialog
    ref="dialogRef"
    class="game-dialog account-dialog"
    closedby="any"
    aria-labelledby="account-dialog-title"
    @close="onDialogClose"
  >
    <div class="dialog-header">
      <span class="dialog-icon dialog-icon-sky" aria-hidden="true">
        <svg viewBox="0 0 20 20" width="20" height="20">
          <circle cx="10" cy="7" r="3.4" fill="none" stroke="currentColor" stroke-width="1.6" />
          <path d="M3.8 16.5c1.1-3.1 3.3-4.6 6.2-4.6s5.1 1.5 6.2 4.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      </span>
      <h1 id="account-dialog-title">{{ !session ? (authTab === 'login' ? '账号登录' : '注册玩家账号') : '账号与权限中心' }}</h1>
      <DialogCloseButton label="关闭账号中心" @click="closeModalDialog(dialogRef)" />
    </div>

    <div class="dialog-scroll-body">
      <template v-if="!session">
        <div class="account-tabs" role="tablist" aria-label="登录或注册">
          <button type="button" role="tab" :aria-selected="authTab === 'login'" @click="authTab = 'login'; clearFeedback()">登录</button>
          <button type="button" role="tab" :aria-selected="authTab === 'register'" @click="authTab = 'register'; clearFeedback()">注册</button>
        </div>

        <form class="account-form" @submit.prevent="submitAuth">
          <label class="account-field">
            <span>用户名</span>
            <input ref="usernameInputRef" v-model="username" type="text" maxlength="24" autocomplete="username" :aria-invalid="invalidField === 'username'" placeholder="3–24 位字母、数字、_ 或 -" required />
          </label>
          <label class="account-field">
            <span>密码</span>
            <input v-model="password" type="password" maxlength="72" :aria-invalid="invalidField === 'password'" :autocomplete="authTab === 'login' ? 'current-password' : 'new-password'" placeholder="8–72 个字符" required />
          </label>
          <label v-if="authTab === 'register'" class="account-field">
            <span>手机号</span>
            <input v-model="phone" type="tel" maxlength="11" autocomplete="tel" inputmode="numeric" :aria-invalid="invalidField === 'phone'" placeholder="例如 13800138000" />
          </label>
          <button type="submit" class="btn-primary account-submit" :disabled="busy">
            {{ busy ? '提交中…' : authTab === 'login' ? '登录' : '注册并登录' }}
          </button>
        </form>
      </template>

      <template v-else>
        <div class="account-tabs" role="tablist" aria-label="账号功能">
          <button type="button" role="tab" :aria-selected="panelTab === 'account'" @click="panelTab = 'account'">我的账号与进度</button>
          <button v-if="isAdmin" type="button" role="tab" :aria-selected="panelTab === 'admin'" @click="openAdminTab">管理员控制台</button>
        </div>

        <section v-if="panelTab === 'account'" class="account-section">
          <div class="account-profile-card">
            <div class="account-profile-main">
              <strong>{{ session.user.username }}</strong>
              <span class="role-badge" :class="isAdmin ? 'is-admin' : 'is-player'">{{ isAdmin ? '管理员' : '玩家' }}</span>
            </div>
            <p class="account-meta">ID：<code>{{ session.user.id }}</code></p>
            <p v-if="session.user.phoneMasked" class="account-meta">手机：{{ session.user.phoneMasked }}（已脱敏）</p>
            <p class="account-meta">会话过期时间：{{ expiryText }}</p>
          </div>

          <div class="account-sync-card">
            <div class="account-sync-info">
              <strong>云端进度同步</strong>
              <p class="account-meta">本地记录：已通关 {{ localCleared }}/30 · 最佳光尘 {{ localShards }}</p>
              <p class="account-meta">{{ cloudSummaryText }}</p>
            </div>
            <div class="account-sync-actions">
              <button type="button" class="mini-tool-btn" :disabled="busy" @click="uploadProgress">合并上传</button>
              <button type="button" class="mini-tool-btn" :disabled="busy" @click="pullProgress">从云端合并</button>
            </div>
          </div>

          <div class="dialog-actions">
            <button type="button" class="char-delete" :disabled="busy" @click="handleLogout">退出登录</button>
          </div>
        </section>

        <section v-else-if="isAdmin" class="account-section">
          <div v-if="overview" class="admin-stats">
            <div class="admin-stat"><span>注册用户</span><strong>{{ overview.userCount }}</strong></div>
            <div class="admin-stat"><span>已停用</span><strong>{{ overview.disabledCount }}</strong></div>
            <div class="admin-stat"><span>活跃会话</span><strong>{{ overview.activeSessionCount }}</strong></div>
            <div class="admin-stat"><span>审计记录</span><strong>{{ overview.auditCount }}</strong></div>
          </div>

          <div class="admin-block">
            <div class="admin-block-head">
              <strong>用户列表（脱敏）</strong>
              <form class="admin-search" @submit.prevent="loadAdminData">
                <input v-model="userQuery" type="text" maxlength="32" placeholder="按用户名或 ID 搜索" />
                <button type="submit" class="mini-tool-btn" :disabled="busy">查询</button>
                <button v-if="userQuery" type="button" class="mini-tool-btn" :disabled="busy" @click="resetUserFilter">重置</button>
              </form>
            </div>
            <p v-if="adminLoading && adminUsers.length === 0" class="admin-empty" role="status">正在加载用户列表…</p>
            <p v-else-if="adminUsers.length === 0" class="admin-empty">
              {{ userQuery ? `未找到匹配「${userQuery}」的用户。` : '暂无注册用户。' }}
            </p>
            <ul v-else class="admin-list">
              <li v-for="user in adminUsers" :key="user.id" class="admin-row">
                <div class="admin-row-info">
                  <span class="admin-row-title">
                    <strong>{{ user.username }}</strong>
                    <span class="role-badge" :class="user.role === 'admin' ? 'is-admin' : 'is-player'">{{ user.role === 'admin' ? '管理员' : '玩家' }}</span>
                    <span v-if="user.disabled" class="status-disabled">已停用</span>
                  </span>
                  <span class="account-meta">
                    {{ user.id }} · 已通 {{ user.completedCount }}/30<template v-if="user.phoneMasked"> · {{ user.phoneMasked }}</template>
                  </span>
                </div>
                <div v-if="user.id !== session.user.id" class="admin-row-actions">
                  <template v-if="pendingToggleUserId !== user.id">
                    <button type="button" class="mini-tool-btn" :class="{ 'char-delete': !user.disabled }" @click="pendingToggleUserId = user.id">
                      {{ user.disabled ? '启用' : '停用' }}
                    </button>
                  </template>
                  <template v-else>
                    <button type="button" class="mini-tool-btn" @click="pendingToggleUserId = null">取消</button>
                    <button type="button" class="mini-tool-btn char-delete" :disabled="busy" @click="toggleUserDisabled(user)">
                      确认{{ user.disabled ? '启用' : '停用' }}
                    </button>
                  </template>
                </div>
              </li>
            </ul>
          </div>

          <div class="admin-block">
            <div class="admin-block-head">
              <strong>安全审计日志</strong>
              <form class="admin-search" @submit.prevent="loadAdminData">
                <input v-model="logQuery" type="text" maxlength="32" placeholder="筛选动作或详情" />
                <button type="submit" class="mini-tool-btn" :disabled="busy">筛选</button>
                <button v-if="logQuery" type="button" class="mini-tool-btn" :disabled="busy" @click="resetLogFilter">重置</button>
              </form>
            </div>
            <p v-if="adminLoading && auditLogs.length === 0" class="admin-empty" role="status">正在加载审计日志…</p>
            <p v-else-if="auditLogs.length === 0" class="admin-empty">
              {{ logQuery ? `未找到匹配「${logQuery}」的审计记录。` : '暂无审计记录。' }}
            </p>
            <ul v-else class="admin-list admin-log-list">
              <li v-for="log in auditLogs" :key="log.id" class="admin-log-row">
                <span class="admin-log-time">{{ formatTime(log.ts) }}</span>
                <span class="admin-log-action" :data-status="log.status >= 400 ? 'warn' : 'ok'">{{ log.action }}</span>
                <span class="admin-log-status">{{ log.status }}</span>
                <span class="admin-log-detail">{{ log.detail }}</span>
              </li>
            </ul>
          </div>
        </section>
      </template>

      <p v-if="errorMsg" class="account-feedback is-error" role="alert">{{ errorMsg }}</p>
      <p v-if="statusMsg" class="account-feedback is-status" role="status">{{ statusMsg }}</p>
    </div>
  </dialog>
</template>
