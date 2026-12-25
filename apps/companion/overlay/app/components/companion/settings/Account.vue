<script setup lang="ts">
/**
 * Account: the single profile, the official learning archive, and the host's full backup,
 * restore and delete-all flows. Backup, restore and delete return a job that this screen
 * polls; a failure never looks like success and nothing is downloaded before a backup
 * job reaches `ready`.
 */
import { toApiError } from '~/composables/useApi'
import { storageFailureText } from '~/companion/storage-error'
import { forgetCompanion } from '~/companion/store'
import {
  dataFailure,
  jobFailure,
  useDataApi,
  type BackupResult,
  type DataErrorBody,
  type DataJob,
} from '~/companion/data/backup'

const DELETE_ITEMS = ['courses', 'notes', 'chats', 'cards', 'files', 'settings', 'logs', 'keys'] as const

const BACKUP_PHASES: Record<string, string> = {
  snapshot: 'selfhosted.m4.backup.phase.database',
  database: 'selfhosted.m4.backup.phase.database',
  files: 'selfhosted.m4.backup.phase.files',
  config: 'selfhosted.m4.backup.phase.config',
  logs: 'selfhosted.m4.backup.phase.logs',
  archive: 'selfhosted.m4.backup.phase.archive',
  finalize: 'selfhosted.m4.backup.phase.finalize',
}

const { t } = useI18n()
const auth = useAuth()
const toast = useToast()
const credentials = useCredentials()
const dataApi = useDataApi()
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')

const abort = new AbortController()
onBeforeUnmount(() => abort.abort())
let lastTrigger: HTMLElement | null = null

function rememberTrigger(event?: Event): void {
  const target = event?.currentTarget
  if (target instanceof HTMLElement) lastTrigger = target
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
}

/* -- Profile ----------------------------------------------------------------- */

const name = ref(auth.user.value?.name ?? '')
const nameError = ref<string | null>(null)
const savingName = ref(false)

watch(
  () => auth.user.value?.name,
  (value) => {
    if (value !== undefined && !savingName.value) name.value = value ?? ''
  },
)

const displayName = computed(() => auth.user.value?.name?.trim() || t('selfhosted.m4.team.you'))
const initials = computed(() => {
  const parts = displayName.value.split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return parts.slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join('')
})
const username = computed(() => auth.user.value?.email?.trim() ?? '')

async function saveName(): Promise<void> {
  if (savingName.value) return
  const value = name.value.trim()
  if (!value) {
    nameError.value = t('selfhosted.m4.account.nameRequired')
    return
  }
  savingName.value = true
  nameError.value = null
  try {
    await auth.updateProfile({ name: value })
    name.value = value
    toast.success(t('common.saved'))
  } catch (raw) {
    const apiError = toApiError(raw)
    if (apiError.status === 401) return
    nameError.value = storageFailureText(raw) ?? (apiError.message || t('common.notSaved'))
  } finally {
    savingName.value = false
  }
}

async function signOut(): Promise<void> {
  await auth.logout()
}

/* -- Full backup ------------------------------------------------------------- */

const backupBusy = ref(false)
const backupJob = ref<DataJob | null>(null)
const backupError = ref<DataErrorBody | null>(null)

const backupPercent = computed(() => Math.max(0, Math.min(100, Math.round(backupJob.value?.progress?.percent ?? 0))))
const backupPhaseText = computed(() => {
  const phase = backupJob.value?.phase ?? ''
  return t(BACKUP_PHASES[phase] ?? 'selfhosted.m4.backup.working')
})

function handleBackupError(error: unknown): void {
  if (isAbort(error)) return
  const apiError = toApiError(error)
  if (apiError.status === 401) return
  backupError.value = dataFailure(error)
}

async function followBackup(started: DataJob): Promise<void> {
  backupJob.value = started
  const done = await dataApi.waitForJob(started.id, (job) => { backupJob.value = job }, { signal: abort.signal })
  if (done.state === 'failed') {
    backupError.value = jobFailure(done)
    return
  }
  const result = done.result as BackupResult | null
  if (!result?.backup_id) {
    backupError.value = { code: 'internal', message: t('selfhosted.m4.backup.failed'), retryable: true }
    return
  }
  await dataApi.downloadBackup(result.backup_id, result.filename)
  backupJob.value = null
  toast.success(t('selfhosted.m4.backup.done'))
}

async function runFullBackup(): Promise<void> {
  if (backupBusy.value) return
  backupBusy.value = true
  backupError.value = null
  backupJob.value = null
  try {
    const started = await dataApi.startBackup()
    await followBackup(started)
  } catch (error) {
    handleBackupError(error)
  } finally {
    backupBusy.value = false
  }
}

/** A backup started in another tab or before a reload: pick up its progress and finish it. */
async function resumeRunningBackup(): Promise<void> {
  try {
    const jobs = await dataApi.listJobs()
    const running = jobs.find((job) => job.state === 'running' && job.kind === 'backup')
    if (!running || backupBusy.value) return
    backupBusy.value = true
    backupError.value = null
    try {
      await followBackup(running)
    } catch (error) {
      handleBackupError(error)
    } finally {
      backupBusy.value = false
    }
  } catch {
    // The jobs list is a convenience; the screen works without it.
  }
}

onMounted(() => void resumeRunningBackup())

/* -- Restore ----------------------------------------------------------------- */

const restoreOpen = ref(false)
const restoreFile = ref<File | null>(null)
const restoreFileError = ref<string | null>(null)
const restoreBusy = ref(false)
const restorePhase = ref<'uploading' | 'validating' | 'restoring' | 'done' | null>(null)
const restorePercent = ref(0)
const restoreError = ref<string | null>(null)
const restoreDone = ref(false)

function openRestore(event?: Event): void {
  rememberTrigger(event)
  restoreFile.value = null
  restoreFileError.value = null
  restoreError.value = null
  restoreDone.value = false
  restorePhase.value = null
  restorePercent.value = 0
  restoreOpen.value = true
}

function closeRestore(): void {
  if (restoreBusy.value) return
  restoreOpen.value = false
  nextTick(() => lastTrigger?.focus())
}

function chooseFile(): void {
  if (restoreBusy.value) return
  fileInput.value?.click()
}

function pickFile(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  restoreFileError.value = null
  restoreError.value = null
  restoreDone.value = false
  if (!file) {
    restoreFile.value = null
    return
  }
  const looksZip = file.name.toLowerCase().endsWith('.zip')
    || file.type === 'application/zip'
    || file.type === 'application/x-zip-compressed'
  if (!looksZip) {
    restoreFile.value = null
    restoreFileError.value = t('selfhosted.m4.restore.badFile')
    input.value = ''
    return
  }
  restoreFile.value = file
}

function restorePhaseFor(phase: string): 'validating' | 'restoring' {
  return ['extract', 'validate', 'migrate'].includes(phase) ? 'validating' : 'restoring'
}

const restorePhaseText = computed(() => {
  switch (restorePhase.value) {
    case 'uploading':
      return t('selfhosted.m4.restore.phase.uploading')
    case 'validating':
      return t('selfhosted.m4.restore.phase.validating')
    case 'restoring':
      return t('selfhosted.m4.restore.phase.restoring')
    case 'done':
      return t('selfhosted.m4.restore.done')
    default:
      return t('selfhosted.m4.restore.phase.validating')
  }
})

async function submitRestore(): Promise<void> {
  if (restoreBusy.value) return
  const file = restoreFile.value
  if (!file) {
    restoreFileError.value = t('selfhosted.m4.restore.badFile')
    return
  }
  restoreBusy.value = true
  restoreError.value = null
  restoreDone.value = false
  restoreFileError.value = null
  restorePhase.value = 'uploading'
  restorePercent.value = 0
  try {
    const job = await dataApi.uploadRestore(file, (percent) => { restorePercent.value = percent })
    restorePhase.value = restorePhaseFor(job.phase)
    restorePercent.value = Math.max(0, Math.min(100, Math.round(job.progress?.percent ?? 0)))
    const done = await dataApi.waitForJob(job.id, (next) => {
      restorePhase.value = restorePhaseFor(next.phase)
      restorePercent.value = Math.max(0, Math.min(100, Math.round(next.progress?.percent ?? 0)))
    }, { signal: abort.signal })
    if (done.state === 'failed') {
      restoreError.value = jobFailure(done).message
      return
    }
    restorePhase.value = 'done'
    restorePercent.value = 100
    restoreDone.value = true
    window.setTimeout(() => window.location.reload(), 900)
  } catch (error) {
    if (isAbort(error)) return
    const apiError = toApiError(error)
    if (apiError.status === 401) return
    restoreError.value = dataFailure(error).message
    restorePhase.value = null
  } finally {
    restoreBusy.value = false
  }
}

/* -- Delete everything ------------------------------------------------------- */

const deleteOpen = ref(false)
const confirmText = ref('')
const confirmError = ref<string | null>(null)
const deleting = ref(false)
const deleteError = ref<string | null>(null)
const deletePercent = ref(0)

const canDelete = computed(() => confirmText.value.trim() === 'DELETE' && !deleting.value)

function openDelete(event?: Event): void {
  rememberTrigger(event)
  confirmText.value = ''
  confirmError.value = null
  deleteError.value = null
  deletePercent.value = 0
  deleteOpen.value = true
}

function closeDelete(): void {
  if (deleting.value) return
  deleteOpen.value = false
  nextTick(() => lastTrigger?.focus())
}

async function runDelete(): Promise<void> {
  if (deleting.value) return
  if (confirmText.value.trim() !== 'DELETE') {
    confirmError.value = t('selfhosted.m4.delete.errConfirm')
    return
  }
  deleting.value = true
  confirmError.value = null
  deleteError.value = null
  deletePercent.value = 0
  try {
    const started = await dataApi.startDelete()
    const done = await dataApi.waitForJob(started.id, (job) => {
      deletePercent.value = Math.max(0, Math.min(100, Math.round(job.progress?.percent ?? 0)))
    }, { signal: abort.signal })
    if (done.state === 'failed') {
      deleteError.value = jobFailure(done).message
      return
    }
    deleteOpen.value = false
    credentials.items.value = []
    await forgetCompanion()
    toast.success(t('selfhosted.m4.delete.done'))
    await navigateTo('/app')
  } catch (error) {
    if (isAbort(error)) return
    const apiError = toApiError(error)
    if (apiError.status === 401) return
    deleteError.value = dataFailure(error).message
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <section class="grid gap-8">
    <!-- Profile -->
    <section>
      <h2 class="t-head text-[19px]">
        {{ t('selfhosted.m4.account.profileTitle') }}
      </h2>
      <div class="mt-4 flex items-start gap-4">
        <span
          class="grid size-11 shrink-0 place-items-center rounded-full bg-brand-soft text-[15px] font-semibold text-brand"
          aria-hidden="true"
        >{{ initials }}</span>
        <div class="min-w-0 flex-1">
          <form
            class="flex flex-wrap items-end gap-3"
            novalidate
            @submit.prevent="saveName"
          >
            <div class="min-w-[200px] flex-1">
              <UiTextField
                v-model="name"
                :label="t('selfhosted.m4.account.nameLabel')"
                :error="nameError"
                :disabled="savingName"
                autocomplete="name"
              />
            </div>
            <UiBtn
              type="submit"
              variant="primary"
              :loading="savingName"
              :disabled="savingName || !name.trim()"
            >
              {{ t('common.save') }}
            </UiBtn>
          </form>
          <p class="mt-2 text-[13.5px] leading-relaxed text-text-muted">
            {{ t('selfhosted.m4.account.profileNote') }}
          </p>
          <p class="mt-1 text-[12.5px] leading-relaxed text-text-muted">
            {{ t('selfhosted.m4.account.avatarNote') }}
          </p>
          <dl
            v-if="username"
            class="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[13.5px]"
          >
            <dt class="text-text-muted">
              {{ t('selfhosted.m4.account.username') }}
            </dt>
            <dd class="min-w-0 break-words text-text">
              {{ username }}
            </dd>
          </dl>
          <div class="mt-3">
            <UiBtn
              variant="secondary"
              icon="logout"
              @click="signOut"
            >
              {{ t('settings.signOut') }}
            </UiBtn>
          </div>
        </div>
      </div>
    </section>

    <!-- Official learning archive (readable formats; not a restorable backup) -->
    <section>
      <CompanionSettingsBackup />
      <p class="mt-2 text-[12.5px] leading-relaxed text-text-muted">
        {{ t('selfhosted.m4.backup.archiveNote') }}
      </p>
    </section>

    <!-- Full backup -->
    <section class="border-t border-border-rule pt-6">
      <h3 class="text-[15px] font-semibold text-text">
        {{ t('selfhosted.m4.backup.fullTitle') }}
      </h3>
      <p class="mt-1 text-[14px] leading-relaxed text-text-muted">
        {{ t('selfhosted.m4.backup.fullText') }}
      </p>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <UiBtn
          variant="primary"
          icon="download"
          :loading="backupBusy"
          :disabled="backupBusy"
          class="max-sm:w-full"
          @click="runFullBackup"
        >
          {{ t('selfhosted.m4.backup.fullButton') }}
        </UiBtn>
      </div>

      <div
        v-if="backupBusy"
        class="mt-3 grid gap-1.5"
        :aria-busy="backupBusy || undefined"
      >
        <div
          class="h-1.5 overflow-hidden rounded-full bg-surface-track"
          role="progressbar"
          :aria-label="t('selfhosted.m4.backup.progressAria')"
          :aria-valuenow="backupPercent"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <div
            class="h-full rounded-full bg-inverse transition-[width] duration-300 motion-reduce:transition-none"
            :style="{ width: `${backupPercent}%` }"
          />
        </div>
        <p class="flex items-baseline justify-between gap-3 text-[13.5px] text-text-muted">
          <span>{{ backupPhaseText }}</span>
          <span class="num">{{ backupPercent }}%</span>
        </p>
      </div>

      <div
        v-if="backupError"
        role="alert"
        class="mt-3 flex flex-wrap items-center gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text"
      >
        <UiIcon
          name="alert"
          :size="14"
          class="mt-px shrink-0"
        />
        <span class="min-w-0 flex-1 break-words">
          {{ t('selfhosted.m4.backup.failed') }}
          <span
            v-if="backupError.message"
            class="block"
          >{{ backupError.message }}</span>
          <span
            v-if="backupError.code === 'storage_full'"
            class="block"
          >{{ t('selfhosted.m4.backup.storageHint') }}</span>
        </span>
        <UiBtn
          variant="danger"
          size="sm"
          :disabled="backupBusy"
          @click="runFullBackup"
        >
          {{ t('common.retry') }}
        </UiBtn>
      </div>
    </section>

    <!-- Restore -->
    <section class="border-t border-border-rule pt-6">
      <h3 class="text-[15px] font-semibold text-text">
        {{ t('selfhosted.m4.restore.title') }}
      </h3>
      <p class="mt-1 text-[14px] leading-relaxed text-text-muted">
        {{ t('selfhosted.m4.restore.intro') }}
      </p>
      <div class="mt-3">
        <UiBtn
          variant="secondary"
          icon="upload"
          class="max-sm:w-full"
          @click="openRestore($event)"
        >
          {{ t('selfhosted.m4.restore.open') }}
        </UiBtn>
      </div>
    </section>

    <!-- Danger zone: delete everything -->
    <section class="border-t border-border-rule pt-6">
      <h3 class="text-[15px] font-semibold text-text">
        {{ t('settings.delete.title') }}
      </h3>
      <p class="mt-1 text-[14px] leading-relaxed text-text-muted">
        {{ t('selfhosted.m4.delete.text') }}
      </p>
      <div class="mt-3">
        <UiBtn
          variant="danger"
          icon="trash"
          class="max-sm:w-full"
          @click="openDelete($event)"
        >
          {{ t('settings.delete.open') }}
        </UiBtn>
      </div>
    </section>

    <!-- Restore modal -->
    <UiModal
      v-model:open="restoreOpen"
      persistent
      size="compact"
      :title="t('selfhosted.m4.restore.title')"
      :description="t('selfhosted.m4.restore.intro')"
    >
      <div class="grid gap-4">
        <div class="grid gap-2">
          <input
            ref="fileInput"
            type="file"
            accept=".zip,application/zip"
            class="sr-only"
            :aria-label="t('selfhosted.m4.restore.chooseFile')"
            :disabled="restoreBusy"
            @change="pickFile"
          >
          <UiBtn
            variant="secondary"
            icon="upload"
            class="justify-self-start"
            :disabled="restoreBusy"
            @click="chooseFile"
          >
            {{ t('selfhosted.m4.restore.chooseFile') }}
          </UiBtn>
          <p
            v-if="restoreFile"
            class="text-[13px] break-all text-text-body"
          >
            {{ restoreFile.name }} · {{ formatBytes(restoreFile.size) }}
          </p>
          <p
            v-if="restoreFileError"
            role="alert"
            class="text-[12.5px] text-danger-text"
          >
            {{ restoreFileError }}
          </p>
          <UiBtn
            variant="ghost"
            icon="download"
            class="mt-1 justify-self-start"
            :loading="backupBusy"
            :disabled="restoreBusy || backupBusy"
            @click="runFullBackup"
          >
            {{ t('selfhosted.m4.backup.fullButton') }}
          </UiBtn>
          <p
            v-if="backupError"
            role="alert"
            class="text-[12.5px] break-words text-danger-text"
          >
            {{ t('selfhosted.m4.backup.failed') }} {{ backupError.message }}
          </p>
        </div>

        <div
          v-if="restoreBusy || restoreDone"
          class="grid gap-1.5"
          :aria-busy="restoreBusy || undefined"
        >
          <div
            class="h-1.5 overflow-hidden rounded-full bg-surface-track"
            role="progressbar"
            :aria-label="t('selfhosted.m4.restore.progressAria')"
            :aria-valuenow="restorePercent"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <div
              class="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
              :class="restoreDone ? 'bg-success-text' : 'bg-inverse'"
              :style="{ width: `${restorePercent}%` }"
            />
          </div>
          <p
            v-if="restoreBusy"
            class="flex items-baseline justify-between gap-3 text-[13.5px] text-text-muted"
          >
            <span>{{ restorePhaseText }}</span>
            <span class="num">{{ restorePercent }}%</span>
          </p>
        </div>
        <p
          v-if="restoreDone"
          role="status"
          class="text-[13.5px] font-medium text-success-text"
        >
          {{ t('selfhosted.m4.restore.done') }}
        </p>
        <p
          v-if="restoreError"
          role="alert"
          class="flex items-start gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text"
        >
          <UiIcon
            name="alert"
            :size="14"
            class="mt-px shrink-0"
          />
          <span class="min-w-0 flex-1 break-words">
            {{ t('selfhosted.m4.restore.failed') }}
            <span class="block">{{ restoreError }}</span>
          </span>
        </p>
      </div>
      <template #footer>
        <UiBtn
          variant="primary"
          autofocus
          :disabled="restoreBusy"
          @click="closeRestore"
        >
          {{ t('selfhosted.m4.restore.keep') }}
        </UiBtn>
        <UiBtn
          variant="danger"
          :loading="restoreBusy"
          :disabled="!restoreFile || restoreBusy || backupBusy"
          @click="submitRestore"
        >
          {{ t('selfhosted.m4.restore.confirm') }}
        </UiBtn>
      </template>
    </UiModal>

    <!-- Delete modal -->
    <UiModal
      v-model:open="deleteOpen"
      persistent
      size="compact"
      :title="t('selfhosted.m4.delete.title')"
    >
      <div class="grid gap-4">
        <ul class="list-disc space-y-1 pl-5 text-[13.5px] leading-relaxed text-text-body">
          <li
            v-for="item in DELETE_ITEMS"
            :key="item"
          >
            {{ t(`selfhosted.m4.delete.item.${item}`) }}
          </li>
        </ul>
        <p class="text-[13.5px] leading-relaxed text-text-muted">
          {{ t('selfhosted.m4.delete.stays') }}
        </p>

        <div class="rounded-[12px] border border-warn-line bg-warn-soft px-3.5 py-2.5 text-[13px] leading-relaxed text-warn-text">
          <p>{{ t('selfhosted.m4.delete.backupHint') }}</p>
          <UiBtn
            variant="secondary"
            size="sm"
            icon="download"
            class="mt-2"
            :loading="backupBusy"
            :disabled="deleting || backupBusy"
            @click="runFullBackup"
          >
            {{ t('selfhosted.m4.delete.backupFirst') }}
          </UiBtn>
        </div>

        <UiTextField
          v-model="confirmText"
          :label="t('selfhosted.m4.delete.typePhrase')"
          :error="confirmError"
          :disabled="deleting"
          autocomplete="off"
        />

        <p
          v-if="backupError"
          role="alert"
          class="flex items-start gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text"
        >
          <UiIcon
            name="alert"
            :size="14"
            class="mt-px shrink-0"
          />
          <span class="min-w-0 flex-1 break-words">{{ t('selfhosted.m4.backup.failed') }} {{ backupError.message }}</span>
        </p>

        <p
          v-if="deleteError"
          role="alert"
          class="flex items-start gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text"
        >
          <UiIcon
            name="alert"
            :size="14"
            class="mt-px shrink-0"
          />
          <span class="min-w-0 flex-1 break-words">
            {{ t('settings.delete.err') }}
            <span class="block">{{ deleteError }}</span>
          </span>
        </p>

        <div
          v-if="deleting"
          class="grid gap-1.5"
          aria-busy="true"
        >
          <span
            role="status"
            class="sr-only"
          >{{ t('selfhosted.m4.delete.working') }}</span>
          <div
            class="h-1.5 overflow-hidden rounded-full bg-surface-track"
            role="progressbar"
            :aria-label="t('selfhosted.m4.delete.working')"
            :aria-valuenow="deletePercent"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <div
              class="h-full rounded-full bg-danger-text transition-[width] duration-300 motion-reduce:transition-none"
              :style="{ width: `${deletePercent}%` }"
            />
          </div>
          <p class="text-[13.5px] text-text-muted">
            {{ t('selfhosted.m4.delete.working') }}
          </p>
        </div>
      </div>
      <template #footer>
        <UiBtn
          variant="primary"
          autofocus
          :disabled="deleting"
          @click="closeDelete"
        >
          {{ t('settings.delete.keep') }}
        </UiBtn>
        <UiBtn
          variant="danger"
          :loading="deleting"
          :disabled="!canDelete"
          @click="runDelete"
        >
          {{ t('settings.delete.confirm') }}
        </UiBtn>
      </template>
    </UiModal>
  </section>
</template>
