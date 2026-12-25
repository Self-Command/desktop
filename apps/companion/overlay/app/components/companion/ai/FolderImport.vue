<script setup lang="ts">
/**
 * "Build from a folder": pick a folder as a .zip, or browse the read-only
 * `BILIMIND_IMPORT_ROOT` on this server, then start the build in the chat
 * (progress, stop and retry live in the thread the composer already draws).
 *
 * When the host has no server import root, the browser is not offered: the
 * dialog keeps the upload path and says plainly why server folders are
 * missing. Nothing here is a button that does nothing.
 */
import type { FolderSelection, FolderServerListing } from '~/companion/folder'
import {
  FOLDER_MAX_DEPTH,
  FOLDER_MAX_FILES,
  FOLDER_READABLE_LABEL,
  FOLDER_ZIP_MAX_BYTES,
  browseFolderServer,
  cancelFolderBuild,
  folderErrorStatus,
  folderErrorText,
  getFolderBuildStatus,
  isFolderAbort,
  pickFolder,
  uploadFolderZip,
} from '~/companion/folder'
import { useAiThread } from '~/companion/ai/thread'
import { useAi } from '~/companion/ai/state'
import { sizeLabel } from '~/companion/words'

const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ started: [] }>()

const thread = useAiThread()
const ai = useAi()
const route = useRoute()
const toast = useToast()

type Mode = 'upload' | 'server'
type ServerPhase = 'loading' | 'ready' | 'unavailable' | 'error'

const mode = ref<Mode>('upload')
const modeModel = computed({
  get: () => mode.value,
  set: (value: string) => {
    mode.value = value === 'server' ? 'server' : 'upload'
  },
})
const selection = ref<FolderSelection | null>(null)

/* -- Upload ------------------------------------------------------------------ */

const fileInput = ref<HTMLInputElement | null>(null)
const file = ref<File | null>(null)
const fileProblem = ref<string | null>(null)
const dragging = ref(false)
const uploading = ref(false)
const uploadProgress = ref(0)
const uploadError = ref<{ message: string; status: number } | null>(null)
const uploadRetryable = computed(
  () => uploadError.value !== null && (uploadError.value.status === 0 || uploadError.value.status >= 500),
)
let uploadAbort: AbortController | null = null
let dragDepth = 0

/* -- Server folder ----------------------------------------------------------- */

const serverPhase = ref<ServerPhase>('loading')
const listing = ref<FolderServerListing | null>(null)
const serverReason = ref<string | null>(null)
const serverError = ref<string | null>(null)
const openingPath = ref<string | null>(null)
const picking = ref(false)
const pickError = ref<string | null>(null)
let serverRequest = 0
let lastServerPath = ''

/* -- Build ------------------------------------------------------------------- */

const status = ref<{ running: boolean; building: { id: string; title: string } | null } | null>(null)
const starting = ref(false)
const buildError = ref<string | null>(null)
const cancelling = ref(false)
let poll: ReturnType<typeof setInterval> | undefined

const serverAvailable = computed(() => serverPhase.value === 'ready' && Boolean(listing.value?.available))
const modeOptions = computed(() => {
  const out: { value: string; label: string; icon?: string }[] = [{ value: 'upload', label: 'Upload .zip', icon: 'upload' }]
  if (serverAvailable.value) out.push({ value: 'server', label: 'Server folder', icon: 'archive' })
  return out
})
const building = computed(() => (status.value?.running ? status.value.building : null))
const blockedReason = computed(() => {
  if (thread.busy.value) return 'BiliMind is still answering or building a course. Wait for it to finish, then try again.'
  const b = building.value
  if (b) return `A course is already being built${b.title ? ` from “${b.title}”` : ''}. Wait for it to finish, or cancel it above.`
  if (status.value?.running) return 'A course is already being built from a folder. Wait for it to finish, or cancel it above.'
  return null
})

const fileSize = computed(() => (file.value ? sizeLabel(file.value.size) || '0 KB' : ''))

const selectionSummary = computed(() => {
  const sel = selection.value
  if (!sel) return ''
  const parts = [`${sel.files} readable file${sel.files === 1 ? '' : 's'} ready`]
  if (typeof sel.ignored === 'number' && sel.ignored > 0) parts.push(`${sel.ignored} ignored`)
  if (typeof sel.bytes === 'number' && sel.bytes > 0) parts.push(sizeLabel(sel.bytes))
  return parts.join(' · ')
})

const selectionSource = computed(() => {
  const sel = selection.value
  if (!sel) return ''
  if (sel.source === 'upload') return 'Uploaded .zip'
  if (sel.source === 'server') return sel.path ? `Server folder · /${sel.path}` : 'Server folder'
  return 'Folder'
})

const serverCanChoose = computed(
  () =>
    serverPhase.value === 'ready' &&
    Boolean(listing.value?.available) &&
    (listing.value?.files ?? 0) > 0 &&
    openingPath.value === null &&
    !picking.value,
)

const announcement = computed(() => {
  if (uploading.value) {
    return uploadProgress.value >= 100
      ? 'Uploaded. Checking and unpacking the folder.'
      : `Uploading ${uploadProgress.value} percent.`
  }
  if (picking.value) return 'Checking the folder.'
  if (openingPath.value !== null && serverPhase.value === 'ready') return 'Opening folder.'
  if (selection.value) return `${selection.value.title} is ready to build.`
  if (building.value) return `Building a course from ${building.value.title}.`
  return ''
})

/* -- Opening, closing ---------------------------------------------------------- */

function resetState(): void {
  mode.value = 'upload'
  selection.value = null
  file.value = null
  fileProblem.value = null
  dragging.value = false
  uploading.value = false
  uploadProgress.value = 0
  uploadError.value = null
  serverPhase.value = 'loading'
  listing.value = null
  serverReason.value = null
  serverError.value = null
  openingPath.value = null
  picking.value = false
  pickError.value = null
  status.value = null
  starting.value = false
  buildError.value = null
  cancelling.value = false
  lastServerPath = ''
}

function teardown(): void {
  uploadAbort?.abort()
  uploadAbort = null
  if (poll) clearInterval(poll)
  poll = undefined
}

watch(
  open,
  (isOpen) => {
    teardown()
    if (isOpen) {
      resetState()
      void loadServer('')
      void refreshStatus()
      poll = setInterval(() => void refreshStatus(), 4000)
    }
  },
  { immediate: true },
)

onBeforeUnmount(teardown)

/* -- Upload -------------------------------------------------------------------- */

function acceptFile(picked: File | null): void {
  uploadError.value = null
  uploadProgress.value = 0
  selection.value = null
  buildError.value = null
  file.value = picked
  fileProblem.value = null
  if (!picked) return
  if (!/\.zip$/i.test(picked.name)) {
    fileProblem.value = 'That file is not a .zip. Zip the folder first, then choose the .zip.'
    return
  }
  if (picked.size > FOLDER_ZIP_MAX_BYTES) {
    fileProblem.value = `That .zip is ${sizeLabel(picked.size)} — the limit is 50 MB.`
  }
}

function onPickFile(event: Event): void {
  const input = event.target as HTMLInputElement
  acceptFile(input.files?.[0] ?? null)
  input.value = ''
}

function onDragEnter(event: DragEvent): void {
  if (uploading.value) return
  if (event.dataTransfer && !Array.from(event.dataTransfer.types).includes('Files')) return
  dragDepth += 1
  dragging.value = true
}

function onDragLeave(): void {
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dragging.value = false
}

function onDrop(event: DragEvent): void {
  dragDepth = 0
  dragging.value = false
  if (uploading.value) return
  const files = Array.from(event.dataTransfer?.files ?? [])
  if (files.length > 1) {
    file.value = null
    fileProblem.value = 'Choose one .zip at a time.'
    uploadError.value = null
    return
  }
  acceptFile(files[0] ?? null)
}

function clearFile(): void {
  file.value = null
  fileProblem.value = null
  uploadError.value = null
  uploadProgress.value = 0
}

async function uploadFile(): Promise<void> {
  const picked = file.value
  if (!picked || fileProblem.value || uploading.value) return
  // A rejected archive is refused for its content; only a transient failure is worth sending again.
  if (uploadError.value && !uploadRetryable.value) return
  const controller = new AbortController()
  uploadAbort = controller
  uploading.value = true
  uploadProgress.value = 0
  uploadError.value = null
  selection.value = null
  try {
    const result = await uploadFolderZip(picked, {
      signal: controller.signal,
      onProgress: (percent) => {
        uploadProgress.value = percent
      },
    })
    uploadProgress.value = 100
    selection.value = result
  } catch (error) {
    if (isFolderAbort(error)) {
      uploadProgress.value = 0
      return
    }
    uploadError.value = { message: folderErrorText(error), status: folderErrorStatus(error) }
  } finally {
    if (uploadAbort === controller) uploadAbort = null
    uploading.value = false
  }
}

function cancelUpload(): void {
  uploadAbort?.abort()
}

/* -- Server folder ------------------------------------------------------------- */

async function loadServer(path: string): Promise<void> {
  const request = ++serverRequest
  lastServerPath = path
  serverError.value = null
  pickError.value = null
  const navigating = listing.value !== null
  if (!navigating) serverPhase.value = 'loading'
  openingPath.value = path
  try {
    const data = await browseFolderServer(path)
    if (request !== serverRequest) return
    listing.value = data
    if (!data.available) {
      serverPhase.value = 'unavailable'
      serverReason.value = data.reason ?? 'Server folder browsing is not available on this instance.'
      if (mode.value === 'server') mode.value = 'upload'
    } else {
      serverPhase.value = 'ready'
      serverReason.value = null
    }
  } catch (error) {
    if (request !== serverRequest) return
    if (!navigating && folderErrorStatus(error) === 404) {
      serverPhase.value = 'unavailable'
      serverReason.value = 'This server does not offer folder browsing.'
      if (mode.value === 'server') mode.value = 'upload'
    } else if (navigating) {
      serverError.value = folderErrorText(error)
    } else {
      serverPhase.value = 'error'
      serverError.value = folderErrorText(error)
    }
  } finally {
    if (request === serverRequest) openingPath.value = null
  }
}

function retryServer(): void {
  void loadServer(lastServerPath || listing.value?.path || '')
}

async function chooseServerFolder(): Promise<void> {
  const current = listing.value
  if (!current || !serverCanChoose.value) return
  picking.value = true
  pickError.value = null
  buildError.value = null
  try {
    const picked = await pickFolder(current.path ?? '')
    if (!picked) {
      serverPhase.value = 'unavailable'
      serverReason.value = 'Server folder browsing is not available on this instance.'
      mode.value = 'upload'
      return
    }
    selection.value = picked
  } catch (error) {
    pickError.value = folderErrorText(error)
  } finally {
    picking.value = false
  }
}

/* -- Status and build ---------------------------------------------------------- */

async function refreshStatus(): Promise<void> {
  try {
    status.value = await getFolderBuildStatus()
  } catch {
    // No status route (older host) or offline: the dialog still works; the build itself reports failures.
    status.value = null
  }
}

async function stopBuild(): Promise<void> {
  if (cancelling.value) return
  cancelling.value = true
  try {
    const stopped = await cancelFolderBuild()
    if (stopped) toast.success({ title: 'Build cancelled', body: 'The course from the folder was stopped.' })
    await refreshStatus()
  } catch (error) {
    toast.error(folderErrorText(error))
    await refreshStatus()
  } finally {
    cancelling.value = false
  }
}

function chooseAnother(): void {
  selection.value = null
  buildError.value = null
  pickError.value = null
  uploadError.value = null
  uploadProgress.value = 0
  fileProblem.value = null
  file.value = null
}

async function startBuild(): Promise<void> {
  const chosen = selection.value
  if (!chosen || starting.value) return
  if (blockedReason.value) {
    buildError.value = blockedReason.value
    return
  }
  starting.value = true
  buildError.value = null
  try {
    // Today's own ask box does not draw the shared thread: start a new chat there and open it.
    const fromToday = (route.path === '/app' || route.path === '/app/') && !ai.visible.value
    if (fromToday) thread.reset(true)
    emit('started')
    open.value = false
    thread.send(`Build a course from ${chosen.title}.`, {
      attachments: [{ kind: 'moodle', label: chosen.title, subject_id: chosen.id }],
    })
    if (fromToday) ai.show()
    await nextTick()
    thread.focus()
  } catch (error) {
    buildError.value = folderErrorText(error)
  } finally {
    starting.value = false
  }
}
</script>

<template>
  <UiModal
    v-model:open="open"
    title="Build from a folder"
    description="Turn a folder of PDFs, slides, notes or pages into a course."
    size="md"
  >
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ announcement }}
    </p>

    <input
      ref="fileInput"
      type="file"
      accept=".zip,application/zip"
      class="hidden"
      @change="onPickFile"
    >

    <div class="grid gap-4">
      <!-- A build already running on the server: visible here too, with a way to stop it. -->
      <div
        v-if="building || status?.running"
        class="flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-brand-soft px-3.5 py-2.5 text-[13px] leading-snug text-text-body"
        role="status"
      >
        <span class="min-w-0 flex-1">
          <template v-if="building?.title">
            Building a course from “{{ building.title }}”… This can take several minutes.
          </template>
          <template v-else>
            A course is being built from a folder. This can take several minutes.
          </template>
        </span>
        <UiBtn
          size="xs"
          variant="secondary"
          :loading="cancelling"
          @click="stopBuild"
        >
          Cancel build
        </UiBtn>
      </div>

      <!-- Source switcher, or the honest reason server folders are not offered. -->
      <div
        v-if="!selection"
        class="flex min-h-[34px] flex-wrap items-center gap-2"
      >
        <UiSegmented
          v-if="serverAvailable"
          v-model="modeModel"
          :options="modeOptions"
          label="Folder source"
          size="sm"
        />
        <template v-else-if="serverPhase === 'loading'">
          <UiSkeleton
            w="150px"
            h="14px"
            rounded="full"
          />
          <span class="sr-only">Checking for server folders…</span>
        </template>
        <template v-else-if="serverPhase === 'unavailable'">
          <p class="flex items-start gap-2 text-[12.5px] leading-relaxed text-text-muted">
            <UiIcon
              name="archive"
              :size="14"
              class="mt-0.5 shrink-0 text-text-faint"
            />
            <span>
              Server folders aren't available on this instance.
              <template v-if="serverReason && !/not available|does not offer/i.test(serverReason)">
                {{ serverReason }}
              </template>
              Upload a .zip instead.
            </span>
          </p>
        </template>
        <template v-else>
          <p class="flex flex-wrap items-center gap-2 text-[12.5px] text-text-muted">
            <UiIcon
              name="alert"
              :size="14"
              class="shrink-0 text-text-faint"
            />
            <span>Couldn't check for server folders.{{ serverError ? ` ${serverError}` : '' }}</span>
            <UiBtn
              size="xs"
              variant="ghost"
              icon="refresh"
              @click="retryServer"
            >
              Check again
            </UiBtn>
          </p>
        </template>
      </div>

      <!-- Ready to build: what was chosen, and the one commit button. -->
      <template v-if="selection">
        <div class="rounded-[16px] bg-surface-chrome p-4 shadow-[inset_0_0_0_1px_var(--border-strong)]">
          <div class="flex items-start gap-3">
            <span class="grid size-10 shrink-0 place-items-center rounded-[11px] bg-surface text-sky-ink shadow-[0_0_0_1px_var(--border),var(--shadow-card)]">
              <UiIcon
                name="archive"
                :size="18"
              />
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-[15px] leading-snug font-semibold text-text">
                {{ selection.title }}
              </p>
              <p class="mt-0.5 text-[13px] text-text-muted">
                {{ selectionSummary }}
              </p>
              <p class="mt-0.5 truncate text-[12.5px] text-text-faint">
                {{ selectionSource }}
              </p>
            </div>
          </div>
          <p class="mt-3 text-[12.5px] leading-relaxed text-text-muted">
            Building sends these files to your AI provider and can take several minutes. It keeps going if you leave the chat, and you can stop it at any time.
          </p>
        </div>

        <div
          v-if="buildError || blockedReason"
          class="rounded-[12px] bg-warn-soft px-3 py-2.5 text-[13px] leading-relaxed text-warn-text"
          role="alert"
        >
          {{ buildError || blockedReason }}
        </div>
      </template>

      <!-- Upload a folder zip. -->
      <template v-else-if="mode === 'upload'">
        <div
          class="rounded-[16px] border-[1.5px] border-dashed px-4 py-6 text-center transition-colors duration-150"
          :class="dragging ? 'border-brand bg-brand-soft' : 'border-border-dashed bg-surface-sunken/60'"
          @dragenter.prevent="onDragEnter"
          @dragover.prevent
          @dragleave="onDragLeave"
          @drop.prevent="onDrop"
        >
          <span
            class="mx-auto grid size-11 place-items-center rounded-full shadow-[inset_0_0_0_1px_var(--border)]"
            :class="uploading ? 'bg-brand-soft text-brand' : 'bg-surface text-text-soft'"
          >
            <UiIcon
              :name="uploading ? 'loader' : 'upload'"
              :size="19"
              :class="uploading && 'animate-spin-slow'"
            />
          </span>
          <p class="mt-3 text-[14.5px] font-semibold text-text">
            {{ dragging ? 'Drop the .zip here' : 'Drop a folder .zip here' }}
          </p>
          <p class="mt-1 text-[12.5px] text-text-muted">
            or
          </p>
          <UiBtn
            variant="secondary"
            size="sm"
            icon="upload"
            class="mt-2"
            :disabled="uploading"
            @click="fileInput?.click()"
          >
            Choose a .zip
          </UiBtn>
        </div>

        <p class="text-[12.5px] leading-relaxed text-text-muted">
          Up to 50 MB, {{ FOLDER_MAX_FILES }} files and {{ FOLDER_MAX_DEPTH }} folder levels deep.
          BiliMind reads {{ FOLDER_READABLE_LABEL }} files; hidden files and folders are ignored.
        </p>

        <!-- The selected archive, its upload progress and its failures. -->
        <div
          v-if="file"
          class="rounded-[14px] bg-surface-chrome p-3 shadow-[inset_0_0_0_1px_var(--border-strong)]"
        >
          <div class="flex items-start gap-3">
            <span class="grid size-9 shrink-0 place-items-center rounded-[10px] bg-surface text-text-soft shadow-[0_0_0_1px_var(--border)]">
              <UiIcon
                name="archive"
                :size="16"
              />
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-[14px] font-semibold text-text">
                {{ file.name }}
              </p>
              <p class="text-[12.5px] text-text-muted">
                {{ fileSize }}
              </p>
            </div>
            <button
              v-if="!uploading"
              type="button"
              class="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-text-faint transition-colors outline-none hover:bg-surface-sunken hover:text-text focus-visible:bg-surface-sunken focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand max-lg:size-10"
              :aria-label="`Remove ${file.name}`"
              :title="`Remove ${file.name}`"
              @click="clearFile"
            >
              <UiIcon
                name="x"
                :size="14"
              />
            </button>
          </div>

          <div
            v-if="uploading"
            class="mt-3"
          >
            <div
              class="h-[4px] overflow-hidden rounded-full bg-surface-track"
              role="progressbar"
              :aria-valuenow="uploadProgress"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-label="uploadProgress >= 100 ? 'Checking and unpacking the folder' : 'Uploading the folder zip'"
            >
              <div
                v-if="uploadProgress < 100"
                class="h-full rounded-full bg-brand transition-[width] duration-200 ease-out"
                :style="{ width: `${uploadProgress}%` }"
              />
              <div
                v-else
                class="animate-shimmer h-full w-full bg-brand"
              />
            </div>
            <p class="mt-1.5 text-[12.5px] text-text-muted">
              {{ uploadProgress >= 100 ? 'Uploaded. Checking and unpacking the folder…' : `Uploading… ${uploadProgress}%` }}
            </p>
          </div>
        </div>

        <div
          v-if="fileProblem"
          class="rounded-[12px] bg-danger-soft px-3 py-2.5 text-[13px] leading-relaxed text-danger-text"
          role="alert"
        >
          <p>{{ fileProblem }}</p>
          <UiBtn
            variant="secondary"
            size="xs"
            icon="upload"
            class="mt-2"
            @click="fileInput?.click()"
          >
            Choose another file
          </UiBtn>
        </div>

        <div
          v-else-if="uploadError"
          class="rounded-[12px] bg-danger-soft px-3 py-2.5 text-[13px] leading-relaxed text-danger-text"
          role="alert"
        >
          <p>{{ uploadError.message }}</p>
          <UiBtn
            variant="secondary"
            size="xs"
            icon="upload"
            class="mt-2"
            @click="fileInput?.click()"
          >
            Choose another file
          </UiBtn>
        </div>
      </template>

      <!-- Browse the server's read-only import root. -->
      <template v-else>
        <div
          v-if="serverPhase === 'loading'"
          class="grid gap-3 rounded-[14px] bg-surface-chrome p-4 shadow-[inset_0_0_0_1px_var(--border-strong)]"
          aria-busy="true"
        >
          <UiSkeleton
            :lines="3"
            h="0.85rem"
          />
        </div>

        <div
          v-else-if="serverPhase === 'error' && !listing"
          class="rounded-[12px] bg-danger-soft px-3 py-2.5 text-[13px] leading-relaxed text-danger-text"
          role="alert"
        >
          <p>{{ serverError || 'Server folders didn’t load.' }}</p>
          <UiBtn
            variant="secondary"
            size="xs"
            icon="refresh"
            class="mt-2"
            @click="retryServer"
          >
            Try again
          </UiBtn>
        </div>

        <template v-else-if="listing">
          <div
            class="rounded-[14px] bg-surface-chrome p-4 shadow-[inset_0_0_0_1px_var(--border-strong)]"
            :aria-busy="openingPath !== null || picking || undefined"
          >
            <div class="flex items-start gap-2">
              <UiBtn
                v-if="listing.parent !== null"
                variant="ghost"
                size="sm"
                icon="chevron-left"
                :disabled="openingPath !== null || picking"
                @click="loadServer(listing.parent ?? '')"
              >
                Up
              </UiBtn>
              <div class="min-w-0 flex-1">
                <p class="truncate text-[15px] leading-snug font-semibold text-text">
                  {{ listing.title || 'Import root' }}
                </p>
                <p class="mt-0.5 truncate text-[12.5px] text-text-muted">
                  /{{ listing.path || '' }} · {{ listing.files }} readable file{{ listing.files === 1 ? '' : 's' }}
                </p>
              </div>
            </div>

            <ul
              v-if="listing.dirs.length"
              class="mt-3 divide-y divide-border-rule overflow-hidden rounded-[12px] shadow-[inset_0_0_0_1px_var(--border)]"
            >
              <li
                v-for="dir in listing.dirs"
                :key="dir.path"
              >
                <button
                  type="button"
                  class="flex min-h-11 w-full cursor-pointer items-center gap-3 bg-surface px-3 py-2 text-left transition-colors outline-none hover:bg-surface-mute focus-visible:bg-surface-mute focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand disabled:cursor-default disabled:opacity-60"
                  :disabled="openingPath !== null || picking"
                  :aria-label="`Open folder ${dir.name}`"
                  @click="loadServer(dir.path)"
                >
                  <span class="grid size-8 shrink-0 place-items-center rounded-[9px] bg-surface-sunken text-text-soft">
                    <UiIcon
                      name="archive"
                      :size="15"
                    />
                  </span>
                  <span class="min-w-0 flex-1 truncate text-[14px] font-medium text-text">{{ dir.name }}</span>
                  <span class="num shrink-0 text-[12.5px] text-text-muted">{{ dir.files }} file{{ dir.files === 1 ? '' : 's' }}</span>
                  <UiIcon
                    name="chevron-right"
                    :size="14"
                    class="shrink-0 text-text-faint"
                  />
                </button>
              </li>
            </ul>

            <p
              v-if="!listing.dirs.length && openingPath === null"
              class="mt-3 text-[13px] text-text-muted"
            >
              No subfolders here.
            </p>

            <p
              v-if="listing.files === 0"
              class="mt-3 rounded-[12px] bg-surface-sunken px-3 py-2.5 text-[12.5px] leading-relaxed text-text-muted"
            >
              No readable files in this folder. Open a subfolder with files to build from.
            </p>
            <p
              v-else
              class="mt-3 text-[12.5px] leading-relaxed text-text-muted"
            >
              BiliMind reads the {{ listing.files }} readable file{{ listing.files === 1 ? '' : 's' }} in this folder and its subfolders (up to {{ FOLDER_MAX_FILES }} files, {{ FOLDER_MAX_DEPTH }} levels deep). Hidden files and folders are ignored.
            </p>

            <p
              v-if="openingPath !== null && openingPath !== listing.path"
              class="mt-2 text-[12.5px] text-text-muted"
              role="status"
            >
              Opening folder…
            </p>
          </div>

          <div
            v-if="serverError"
            class="rounded-[12px] bg-danger-soft px-3 py-2.5 text-[13px] leading-relaxed text-danger-text"
            role="alert"
          >
            <p>{{ serverError }}</p>
            <UiBtn
              variant="secondary"
              size="xs"
              icon="refresh"
              class="mt-2"
              @click="retryServer"
            >
              Try again
            </UiBtn>
          </div>

          <div
            v-if="pickError"
            class="rounded-[12px] bg-danger-soft px-3 py-2.5 text-[13px] leading-relaxed text-danger-text"
            role="alert"
          >
            {{ pickError }}
          </div>
        </template>
      </template>
    </div>

    <template #footer>
      <div class="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:items-center sm:justify-end">
        <template v-if="selection">
          <UiBtn
            variant="secondary"
            size="lg"
            class="w-full sm:w-auto"
            :disabled="starting"
            @click="chooseAnother"
          >
            Choose another
          </UiBtn>
          <UiBtn
            variant="primary"
            size="lg"
            class="w-full sm:w-auto"
            :loading="starting"
            :disabled="Boolean(blockedReason)"
            @click="startBuild"
          >
            Build the course
          </UiBtn>
        </template>

        <template v-else-if="mode === 'upload'">
          <template v-if="uploading">
            <UiBtn
              variant="secondary"
              size="lg"
              class="w-full sm:w-auto"
              @click="cancelUpload"
            >
              Cancel upload
            </UiBtn>
          </template>
          <template v-else>
            <UiBtn
              variant="ghost"
              size="lg"
              class="w-full sm:w-auto"
              @click="open = false"
            >
              Cancel
            </UiBtn>
            <UiBtn
              v-if="!uploadError || uploadRetryable"
              variant="primary"
              size="lg"
              class="w-full sm:w-auto"
              :disabled="!file || Boolean(fileProblem)"
              @click="uploadFile"
            >
              {{ uploadError ? 'Try again' : 'Upload .zip' }}
            </UiBtn>
          </template>
        </template>

        <template v-else>
          <UiBtn
            variant="ghost"
            size="lg"
            class="w-full sm:w-auto"
            @click="open = false"
          >
            Cancel
          </UiBtn>
          <UiBtn
            variant="primary"
            size="lg"
            class="w-full sm:w-auto"
            :loading="picking"
            :disabled="!serverCanChoose"
            @click="chooseServerFolder"
          >
            Choose this folder
          </UiBtn>
        </template>
      </div>
    </template>
  </UiModal>
</template>
