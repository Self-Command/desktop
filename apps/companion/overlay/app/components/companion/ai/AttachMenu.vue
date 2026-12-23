<script setup lang="ts">
/**
 * The composer's "+": everything the chat can be given, and the one mode it
 * can be put in, in one short list. ChatGPT's + menu, in BiliMind's words:
 *
 *   Make a course            the next message drafts a course, whatever it says
 *   ─────
 *   Upload files             PDFs, slides, documents, images
 *   Attach notes             pages, whiteboards and files from Notes
 *   Add a link · Paste text · A Moodle course · A calendar link
 *   ─────
 *   Connect your school…  ›  Moodle, timetable, email, photo (a second page)
 *
 * The composer owns what each choice does (`choose`); this is only the
 * list. A popover above the + on a desktop, and a bottom sheet on a phone,
 * because a popover in a sheet over a keyboard has nowhere to go. "Connect
 * your school" slides to its own page of four doors rather than opening a
 * second menu, so the way back is one tap and the list never doubles.
 */
import type { ConnectKind } from '~/companion/create'
import { useCompanion } from '~/companion/store'
// Google
import { googleAvailable, preloadGoogle } from '~/companion/google/drive'

export type AttachChoice =
  | 'course'
  | 'files'
  | 'notes'
  | 'link'
  | 'paste'
  | 'moodle'
  | 'calendar'
  // Google
  | 'drive'
  | `connect:${ConnectKind}`

const props = withDefaults(
  defineProps<{
    /** "Make a course" is on. */
    course?: boolean
    placement?: 'up' | 'down'
  }>(),
  { placement: 'up' },
)

const emit = defineEmits<{ choose: [choice: AttachChoice] }>()

const open = defineModel<boolean>('open', { default: false })

const c = useCompanion()
const isPhone = useIsPhone()
const { t } = useI18n()
const root = ref<HTMLElement | null>(null)
const page = ref<'main' | 'school'>('main')

/**
 * The desktop popover is teleported to <body> and placed from the trigger, so it is not trapped
 * in the composer's `isolate` stacking context (on Today, the "Get set up" card painted over it).
 */
const pop = ref<HTMLElement | null>(null)
const popStyle = ref<Record<string, string>>({})

function triggerEl(): HTMLElement | null {
  return root.value?.querySelector<HTMLElement>('button[aria-haspopup="menu"]') ?? null
}

function placePopover(): void {
  const anchor = root.value?.getBoundingClientRect()
  if (!anchor) return
  const margin = 8
  const width = Math.min(300, window.innerWidth - 32)
  const left = Math.max(margin, Math.min(anchor.left, window.innerWidth - width - margin))
  const style: Record<string, string> = { left: `${left}px`, width: `${width}px` }
  if (props.placement === 'up') style.bottom = `${Math.max(margin, window.innerHeight - anchor.top + margin)}px`
  else style.top = `${anchor.bottom + margin}px`
  popStyle.value = style
}

function onViewportChange(): void {
  if (open.value && !isPhone.value) placePopover()
}

/**
 * Self-hosted M1 has no FolderDeps: "Build from a folder" keeps its row and explains itself in a
 * dialog instead of calling the folder picker. The exported row, keyboard model and other rows
 * stay as they are.
 */
const folderOpen = ref(false)
let folderReturnFocus: HTMLElement | null = null

function hintFor(row: Row): string {
  return row.key === 'moodle' ? t('selfhosted.folder.short') : row.hint
}

function openFolder(event: Event): void {
  // The composer's box focuses its text box on any click inside it; this click opens a dialog instead.
  event.stopPropagation()
  folderReturnFocus = event.currentTarget as HTMLElement | null
  open.value = false
  folderOpen.value = true
}

function closeFolder(): void {
  folderOpen.value = false
}

function chooseFolderUpload(): void {
  folderReturnFocus = null
  folderOpen.value = false
  emit('choose', 'files')
}

watch(folderOpen, async (isOpen) => {
  if (isOpen) return
  const fallback = folderReturnFocus
  folderReturnFocus = null
  if (!fallback) return
  await nextTick()
  ;(triggerEl() ?? fallback).focus({ preventScroll: true })
})

interface Row {
  key: AttachChoice
  icon: string
  title: string
  hint: string
  tone?: string
}

const ADD: Row[] = [
  { key: 'files', icon: 'upload', title: 'Upload files', hint: 'PDFs, slides, documents, images' },
  { key: 'notes', icon: 'notebook', title: 'Attach notes', hint: 'Pages, whiteboards and files from Notes' },
  { key: 'link', icon: 'link', title: 'Add a link', hint: 'A web page or a YouTube video, read when you send' },
  { key: 'paste', icon: 'paste', title: 'Paste text', hint: 'A syllabus, an announcement, an email' },
  { key: 'moodle', icon: 'folder', title: 'Build from a folder', hint: 'Every answer checked against your files' },
]

// Google: Drive under Upload files, only where Google is set up and its
// sign-in can open (a browser, not the desktop or phone app). Its scripts start
// loading when the menu opens, so Google's window opens close to the tap.
if (googleAvailable()) {
  ADD.splice(1, 0, { key: 'drive', icon: 'download', title: 'From Google Drive', hint: 'Files or a folder you pick' })
  watch(open, (now) => {
    if (now) preloadGoogle()
  })
}

/** A way already connected says so, so the learner sees what is already flowing in. */
function connected(kind: ConnectKind): { word: string; tone: string } | null {
  if (kind !== 'moodle' && kind !== 'ics') return null
  const conn = c.connections.value.find((x) => x.kind === kind)
  if (!conn) return null
  return conn.status === 'error'
    ? { word: 'Stopped working', tone: 'text-danger-text' }
    : { word: 'Connected', tone: 'text-success-text' }
}

const SCHOOL: { kind: ConnectKind; icon: string; title: string; hint: string }[] = [
  // shortcut: hidden until the inbound worker is live (docs/inbound-worker.md); restore this row then.
  { kind: 'photo', icon: 'camera', title: 'Exam timetable PDF', hint: 'The rows about your courses; you check them first' },
]

function choose(key: AttachChoice): void {
  open.value = false
  emit('choose', key)
}

watch(open, (now) => {
  if (!now) page.value = 'main'
  else if (!isPhone.value) placePopover()
})

/* -- Closing on a click outside, Esc, and the arrow keys ------------------------ */

function onPointerDown(event: PointerEvent): void {
  if (!open.value || isPhone.value) return
  const target = event.target as Node
  if (!root.value?.contains(target) && !pop.value?.contains(target)) open.value = false
}

function onKeydown(event: KeyboardEvent): void {
  if (!open.value) return
  if (event.key === 'Escape') {
    // The menu closes; the drawer or sheet around the composer stays.
    event.stopPropagation()
    event.preventDefault()
    if (page.value === 'school') page.value = 'main'
    else {
      open.value = false
      void nextTick(() => triggerEl()?.focus({ preventScroll: true }))
    }
    return
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const items = Array.from(pop.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
  if (!items.length) return
  event.preventDefault()
  const at = items.indexOf(document.activeElement as HTMLElement)
  const next = event.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length
  items[next]?.focus()
}

onMounted(() => {
  document.addEventListener('pointerdown', onPointerDown, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
})

// Opened from the keyboard: the first row takes the focus, so ↓ and Enter work at once.
watch([open, page], async ([now]) => {
  if (!now || isPhone.value) return
  await nextTick()
  if (!open.value) return
  placePopover()
  pop.value?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true })
})

const sheetOpen = computed({
  get: () => open.value && isPhone.value,
  set: (value) => {
    open.value = value
  },
})

const item =
  'flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-[11px] px-2 py-1.5 text-left transition-colors duration-120 outline-none hover:bg-surface-sunken focus-visible:bg-surface-sunken max-lg:min-h-12 max-lg:py-2'
const tile = 'grid size-8 shrink-0 place-items-center rounded-[9px] bg-surface-sunken text-text-soft'
</script>

<template>
  <div
    ref="root"
    class="relative"
    @keydown="onKeydown"
  >
    <slot />

    <Teleport to="body">
      <Transition
        enter-active-class="transition duration-150 ease-out"
        :enter-from-class="placement === 'up' ? 'opacity-0 translate-y-1 scale-[0.98]' : 'opacity-0 -translate-y-1 scale-[0.98]'"
        leave-active-class="transition duration-100 ease-in"
        leave-to-class="opacity-0"
      >
        <div
          v-if="open && !isPhone"
          ref="pop"
          :style="popStyle"
          :class="[
            'fixed z-40 max-w-[calc(100vw-32px)] rounded-[15px] bg-surface p-1.5 shadow-pop',
            placement === 'up' ? 'origin-bottom-left' : 'origin-top-left',
          ]"
          role="menu"
          aria-label="Add to the message"
          @keydown="onKeydown"
        >
        <template v-if="page === 'main'">
          <button
            type="button"
            role="menuitem"
            :class="item"
            :aria-checked="course"
            @click="choose('course')"
          >
            <span :class="[tile, course && 'bg-accent-soft text-accent-strong']">
              <UiIcon
                name="path"
                :size="16"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-[13.5px] font-semibold text-text">Make a course</span>
              <span class="block truncate text-[12px] text-text-muted">{{ course ? 'On: your next message drafts a course' : 'From what you say and add' }}</span>
            </span>
            <UiIcon
              v-if="course"
              name="check"
              :size="15"
              :stroke="2"
              class="shrink-0 text-accent-strong"
            />
          </button>

          <div class="mx-2 my-1 border-t border-border-rule" />

          <button
            v-for="row in ADD"
            :key="row.key"
            type="button"
            role="menuitem"
            :class="item"
            :aria-haspopup="row.key === 'moodle' ? 'dialog' : undefined"
            @click="row.key === 'moodle' ? openFolder($event) : choose(row.key)"
          >
            <span :class="tile">
              <CompanionIcon
                :name="row.icon"
                :size="16"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-[13.5px] font-medium text-text">{{ row.title }}</span>
              <span
                class="block text-[12px] text-text-muted"
                :class="row.key === 'moodle' ? '' : 'truncate'"
              >{{ hintFor(row) }}</span>
            </span>
            <UiBadge
              v-if="row.key === 'moodle'"
              size="xs"
              tone="neutral"
              class="shrink-0"
            >
              {{ t('selfhosted.folder.badge') }}
            </UiBadge>
          </button>

          <div class="mx-2 my-1 border-t border-border-rule" />

          <button
            type="button"
            role="menuitem"
            :class="item"
            aria-haspopup="menu"
            @click="page = 'school'"
          >
            <span :class="tile">
              <CompanionIcon
                name="plug"
                :size="16"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-[13.5px] font-medium text-text">Connect your school…</span>
              <span class="block truncate text-[12px] text-text-muted">Courses and deadlines that keep coming in</span>
            </span>
            <UiIcon
              name="chevron-right"
              :size="14"
              :stroke="2"
              class="shrink-0 text-text-faint"
            />
          </button>
        </template>

        <template v-else>
          <button
            type="button"
            role="menuitem"
            class="mb-1 flex h-9 w-full cursor-pointer items-center gap-1.5 rounded-[10px] px-2 text-[13px] font-semibold text-text transition-colors hover:bg-surface-sunken focus-visible:bg-surface-sunken"
            @click="page = 'main'"
          >
            <UiIcon
              name="chevron-left"
              :size="15"
              :stroke="2"
              class="text-text-faint"
            />
            Connect your school
          </button>
          <button
            v-for="door in SCHOOL"
            :key="door.kind"
            type="button"
            role="menuitem"
            :class="item"
            @click="choose(`connect:${door.kind}`)"
          >
            <span :class="tile">
              <CompanionIcon
                :name="door.icon"
                :size="16"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-[13.5px] font-medium text-text">{{ door.title }}</span>
              <span
                class="block truncate text-[12px]"
                :class="connected(door.kind)?.tone ?? 'text-text-muted'"
              >{{ connected(door.kind)?.word ?? door.hint }}</span>
            </span>
          </button>
        </template>
      </div>
      </Transition>
    </Teleport>

    <!-- Phone: the same list as a sheet. -->
    <UiSheet
      v-model:open="sheetOpen"
      :title="page === 'main' ? 'Add to your message' : 'Connect your school'"
    >
      <div class="mt-3 grid gap-0.5">
        <template v-if="page === 'main'">
          <button
            type="button"
            role="menuitem"
            :class="item"
            @click="choose('course')"
          >
            <span :class="[tile, 'size-10', course && 'bg-accent-soft text-accent-strong']">
              <UiIcon
                name="path"
                :size="18"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-[15px] font-semibold text-text">Make a course</span>
              <span class="block truncate text-[13px] text-text-muted">{{ course ? 'On: your next message drafts a course' : 'From what you say and add' }}</span>
            </span>
            <UiIcon
              v-if="course"
              name="check"
              :size="17"
              :stroke="2"
              class="shrink-0 text-accent-strong"
            />
          </button>
          <button
            v-for="row in ADD"
            :key="row.key"
            type="button"
            role="menuitem"
            :class="item"
            :aria-haspopup="row.key === 'moodle' ? 'dialog' : undefined"
            @click="row.key === 'moodle' ? openFolder($event) : choose(row.key)"
          >
            <span :class="[tile, 'size-10']">
              <CompanionIcon
                :name="row.icon"
                :size="18"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-[15px] font-medium text-text">{{ row.title }}</span>
              <span
                class="block text-[13px] text-text-muted"
                :class="row.key === 'moodle' ? '' : 'truncate'"
              >{{ hintFor(row) }}</span>
            </span>
            <UiBadge
              v-if="row.key === 'moodle'"
              size="xs"
              tone="neutral"
              class="shrink-0"
            >
              {{ t('selfhosted.folder.badge') }}
            </UiBadge>
          </button>
          <button
            type="button"
            role="menuitem"
            :class="item"
            @click="page = 'school'"
          >
            <span :class="[tile, 'size-10']">
              <CompanionIcon
                name="plug"
                :size="18"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-[15px] font-medium text-text">Connect your school…</span>
              <span class="block truncate text-[13px] text-text-muted">Moodle, timetable, email, a photo</span>
            </span>
            <UiIcon
              name="chevron-right"
              :size="16"
              :stroke="2"
              class="shrink-0 text-text-faint"
            />
          </button>
        </template>
        <template v-else>
          <button
            v-for="door in SCHOOL"
            :key="door.kind"
            type="button"
            role="menuitem"
            :class="item"
            @click="choose(`connect:${door.kind}`)"
          >
            <span :class="[tile, 'size-10']">
              <CompanionIcon
                :name="door.icon"
                :size="18"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-[15px] font-medium text-text">{{ door.title }}</span>
              <span
                class="block truncate text-[13px]"
                :class="connected(door.kind)?.tone ?? 'text-text-muted'"
              >{{ connected(door.kind)?.word ?? door.hint }}</span>
            </span>
          </button>
          <button
            type="button"
            class="mt-1 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-2 text-[14px] font-semibold text-brand"
            @click="page = 'main'"
          >
            <UiIcon
              name="chevron-left"
              :size="15"
              :stroke="2"
            />
            Back
          </button>
        </template>
      </div>
    </UiSheet>

    <UiModal
      v-model:open="folderOpen"
      size="sm"
      :title="t('selfhosted.folder.title')"
    >
      <p class="text-[14px] leading-relaxed text-text-muted">
        {{ t('selfhosted.folder.body') }}
      </p>
      <template #footer>
        <div class="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row">
          <UiBtn
            variant="secondary"
            size="lg"
            class="w-full sm:w-auto"
            @click="chooseFolderUpload"
          >
            {{ t('selfhosted.folder.upload') }}
          </UiBtn>
          <UiBtn
            variant="primary"
            size="lg"
            autofocus
            class="w-full sm:w-auto"
            @click="closeFolder"
          >
            {{ t('common.close') }}
          </UiBtn>
        </div>
      </template>
    </UiModal>
  </div>
</template>
