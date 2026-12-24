// `GET /companion/usage` on a self-hosted instance: the real spend from the ledger the CLI and Spending share.
// There is no official plan, quota or credit balance here, so nothing is faked: the two windows are today against
// the daily cap and this UTC week against seven daily caps, and `on` is this week's cost by stage.
import { readLedger, spentToday } from '@bilimind/engine/ledger'
import { join } from 'node:path'
import { capsOf } from './spend.ts'

const DAY = 86_400_000
const money = (n: number) => Math.round(n * 1e6) / 1e6

function utcWeek(now: number): { start: number; end: number } {
  const d = new Date(now)
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  const start = midnight - ((d.getUTCDay() + 6) % 7) * DAY
  return { start, end: start + 7 * DAY }
}

export function usageView(configDir: string, now = Date.now()) {
  const ledgerPath = join(configDir, 'ledger.jsonl')
  const config = { ledgerPath } as never
  const caps = capsOf(configDir)
  const entries = readLedger(config)
  const week = utcWeek(now)
  const todayKey = new Date(now).toISOString().slice(0, 10)

  let weekUsd = 0
  const byStage = new Map<string, number>()
  for (const entry of entries) {
    const at = Date.parse(String(entry.ts ?? ''))
    if (!Number.isFinite(at) || at < week.start || at >= week.end || at > now) continue
    const usd = Number(entry.cost_usd) || 0
    if (usd <= 0) continue
    weekUsd += usd
    const stage = typeof entry.cmd === 'string' && entry.cmd ? entry.cmd : 'other'
    byStage.set(stage, (byStage.get(stage) ?? 0) + usd)
  }

  const todayUsd = spentToday(config, new Date(now))
  const pct = (usd: number, cap: number) => Math.max(0, Math.min(100, Math.round((usd / cap) * 100)))
  const on = [...byStage]
    .map(([stage, usd]) => ({ stage, usd: money(usd), percent: weekUsd > 0 ? Math.round((usd / weekUsd) * 100) : 0 }))
    .sort((a, b) => b.usd - a.usd || a.stage.localeCompare(b.stage))
  const nextMidnight = Date.parse(`${todayKey}T00:00:00.000Z`) + DAY

  return {
    plan: 'local',
    plan_ai: true,
    own_key: true,
    self_hosted: true,
    session_hours: 24,
    session: { percent: pct(todayUsd, caps.dayUsd), resets_at: new Date(nextMidnight).toISOString() },
    week: { percent: pct(weekUsd, caps.dayUsd * 7), resets_at: new Date(week.end).toISOString() },
    credits: 0,
    credits_expire_at: null,
    packs: [],
    on,
    today_usd: money(todayUsd),
    week_usd: money(weekUsd),
    caps: { run_usd: caps.runUsd, day_usd: caps.dayUsd },
  }
}
