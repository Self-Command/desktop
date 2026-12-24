/**
 * Stage ids the local ledger writes (`cmd` in ledger.jsonl) mapped onto the official
 * `settings.usage.on.*` labels. Unknown stages fall back to `other` so a new kind of
 * work never prints a raw stage id to a learner.
 */
const STAGE_BUCKET: Record<string, string> = {
  companion_ask: 'chat',
  expand: 'lessons',
  expand_node: 'lessons',
  expand_block: 'lessons',
  rewrite_block: 'lessons',
  regenerate: 'lessons',
  relabel: 'lessons',
  higher_order: 'lessons',
  outline: 'courses',
  clarify: 'courses',
  companion_propose: 'courses',
  companion_goal: 'courses',
  companion_check_write: 'checks',
  companion_check_grade: 'checks',
  companion_check_follow_up: 'checks',
  grade: 'checks',
  companion_signals: 'material',
  companion_exam_pdf: 'material',
  companion_gaps: 'maps',
  companion_map: 'maps',
  illustrate: 'pictures',
  companion_draw: 'drawings',
}

export function stageBucket(stage: string): string {
  return STAGE_BUCKET[stage] ?? 'other'
}

export function stageLabelKey(stage: string): string {
  return `settings.usage.on.${stageBucket(stage)}`
}
