/**
 * The Integrations directory: one static list drives the 20 official entries, their
 * groups, icons, what each one can honestly do on a self-hosted instance, and the
 * button it offers. Names come from `selfhosted.m4.integrations.name.*`; descriptions
 * are the official `integrations.what.*` strings.
 */
export type IntegrationGroupKey = 'school' | 'calendar' | 'files' | 'learning' | 'cards' | 'ai' | 'messages'

export type IntegrationTier = 'connectable' | 'browser' | 'hosted'

export type IntegrationAction =
  /** Opens the sheet that says why a hosted/service-backed entry can't connect here. */
  | 'howItWorks'
  /** Timetable link (ics): add a link, sync, disconnect. */
  | 'timetable'
  /** Google Calendar subscription link: set up or manage. */
  | 'calendar'
  /** Google Classroom: status, connect, sync, disconnect. */
  | 'classroom'
  /** YouTube: add a video or playlist link. */
  | 'youtube'
  /** ChatGPT / Claude MCP connector. */
  | 'mcp'
  /** Quizlet: paste an export. */
  | 'pasteSet'
  /** Notion / Obsidian: open the import page. */
  | 'bringPages'
  /** Link-preview entries: add a link in Notes. */
  | 'addLink'
  /** OpenRouter / own key: jump to API keys. */
  | 'openKeys'

export interface IntegrationEntry {
  key: string
  group: IntegrationGroupKey
  icon: string
  tier: IntegrationTier
  action: IntegrationAction
  /** Hosted entries backed by a service this instance doesn't run. */
  limit?: 'hosted' | 'config'
}

export const INTEGRATION_GROUPS: readonly IntegrationGroupKey[] = [
  'school',
  'calendar',
  'files',
  'learning',
  'cards',
  'ai',
  'messages',
]

export const INTEGRATIONS: readonly IntegrationEntry[] = [
  // School
  { key: 'moodle', group: 'school', icon: 'book', tier: 'hosted', action: 'howItWorks', limit: 'hosted' },
  { key: 'classroom', group: 'school', icon: 'users', tier: 'connectable', action: 'classroom' },
  { key: 'timetable', group: 'school', icon: 'calendar', tier: 'connectable', action: 'timetable' },
  { key: 'teams', group: 'school', icon: 'users', tier: 'hosted', action: 'howItWorks', limit: 'hosted' },
  // Calendar
  { key: 'googlecalendar', group: 'calendar', icon: 'calendar', tier: 'connectable', action: 'calendar' },
  // Files & notes
  { key: 'googledrive', group: 'files', icon: 'file', tier: 'hosted', action: 'howItWorks', limit: 'config' },
  { key: 'googledocs', group: 'files', icon: 'file', tier: 'hosted', action: 'howItWorks', limit: 'config' },
  { key: 'notion', group: 'files', icon: 'workspace', tier: 'browser', action: 'bringPages' },
  { key: 'obsidian', group: 'files', icon: 'book', tier: 'browser', action: 'bringPages' },
  { key: 'dropbox', group: 'files', icon: 'upload', tier: 'browser', action: 'addLink' },
  // Videos & courses
  { key: 'youtube', group: 'learning', icon: 'video', tier: 'browser', action: 'youtube' },
  { key: 'khanacademy', group: 'learning', icon: 'play', tier: 'browser', action: 'addLink' },
  { key: 'coursera', group: 'learning', icon: 'play', tier: 'browser', action: 'addLink' },
  // Cards
  { key: 'quizlet', group: 'cards', icon: 'cards', tier: 'browser', action: 'pasteSet' },
  // AI assistants
  { key: 'chatgpt', group: 'ai', icon: 'chat', tier: 'hosted', action: 'mcp', limit: 'hosted' },
  { key: 'claude', group: 'ai', icon: 'chat', tier: 'hosted', action: 'mcp', limit: 'hosted' },
  { key: 'openrouter', group: 'ai', icon: 'key', tier: 'connectable', action: 'openKeys' },
  // Chat & email
  { key: 'telegram', group: 'messages', icon: 'send', tier: 'hosted', action: 'howItWorks', limit: 'hosted' },
  { key: 'whatsapp', group: 'messages', icon: 'chat', tier: 'hosted', action: 'howItWorks', limit: 'hosted' },
  { key: 'gmail', group: 'messages', icon: 'inbox', tier: 'hosted', action: 'howItWorks', limit: 'hosted' },
]

export function integrationNameKey(key: string): string {
  return `selfhosted.m4.integrations.name.${key}`
}

export function integrationWhatKey(key: string): string {
  return `integrations.what.${key}`
}

export function groupLabelKey(group: IntegrationGroupKey): string {
  return `integrations.groups.${group}`
}

/** Deep links that open an entry's sheet directly (`MORE_AI.apps`). */
export const DEEP_LINK_SHEETS: readonly string[] = ['chatgpt', 'claude']
