// The local acceptance and usage log (AC-MET-01): append-only JSONL in the data root, plus a summary that reads the
// spend ledger for AI calls and costs. Nothing is uploaded anywhere; no key, password, token or request body is ever
// written — `message` is redacted before it lands.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { redact } from '@bilimind/engine/config'
import { readLedger } from '@bilimind/engine/ledger'

export type EventOutcome = 'ok' | 'error' | 'blocked'

export interface LogInput {
  kind: string
  action: string
  outcome: string
  message?: string
  [key: string]: unknown
}

export interface LogEvent {
  id: string
  at: string
  kind: string
  action: string
  outcome: string
  [key: string]: unknown
}

export interface LogQuery {
  kind?: string
  since?: string
  limit?: number
}

interface LedgerLine {
  ts?: string
  cost_usd?: number
  cached?: boolean
}

export interface LogSummary {
  ai: {
    calls: number
    cached: number
    failures: number
    blocked: number
    cost_usd: number
    today: { date: string; calls: number; cost_usd: number }
  }
  backup: { runs: number; failed: number; last_at: string | null }
  restore: { runs: number; failed: number; last_at: string | null }
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6

export function createAcceptanceLog(file: string) {
  mkdirSync(dirname(file), { recursive: true })

  function all(): LogEvent[] {
    if (!existsSync(file)) return []
    let text: string
    try { text = readFileSync(file, 'utf8') } catch { return [] }
    const events: LogEvent[] = []
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue
      try {
        const parsed = JSON.parse(line) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) events.push(parsed as LogEvent)
      } catch { /* a torn last line is skipped */ }
    }
    return events
  }

  function record(input: LogInput): LogEvent {
    const event: LogEvent = { id: randomUUID(), at: new Date().toISOString(), ...input }
    if (typeof event.message === 'string') event.message = redact(event.message).slice(0, 300)
    try {
      appendFileSync(file, `${JSON.stringify(event)}\n`, { encoding: 'utf8', mode: 0o600 })
    } catch { /* the log must never fail the operation it describes */ }
    return event
  }

  function query(args: LogQuery = {}): { events: LogEvent[]; total: number } {
    const sinceMs = args.since ? Date.parse(args.since) : null
    const filtered = all().filter((event) => {
      if (args.kind && event.kind !== args.kind) return false
      if (sinceMs !== null && Date.parse(event.at) < sinceMs) return false
      return true
    })
    const limit = args.limit ?? 100
    return { events: filtered.reverse().slice(0, limit), total: filtered.length }
  }

  function summary(ledgerPath: string): LogSummary {
    const events = all()
    let entries: LedgerLine[] = []
    try { entries = existsSync(ledgerPath) ? readLedger({ ledgerPath } as never) as LedgerLine[] : [] } catch { entries = [] }
    const today = new Date().toISOString().slice(0, 10)
    let calls = 0; let cached = 0; let cost = 0; let todayCalls = 0; let todayCost = 0
    for (const entry of entries) {
      if (entry.cached) { cached += 1; continue }
      const usd = Number(entry.cost_usd) || 0
      calls += 1
      cost += usd
      if (typeof entry.ts === 'string' && entry.ts.slice(0, 10) === today) { todayCalls += 1; todayCost += usd }
    }
    const aiEvents = events.filter((event) => event.kind === 'ai')
    const byKind = (kind: string) => {
      const list = events.filter((event) => event.kind === kind)
      return { runs: list.length, failed: list.filter((event) => event.outcome === 'error').length, last_at: list.at(-1)?.at ?? null }
    }
    return {
      ai: {
        calls,
        cached,
        failures: aiEvents.filter((event) => event.outcome === 'error').length,
        blocked: aiEvents.filter((event) => event.outcome === 'blocked').length,
        cost_usd: round6(cost),
        today: { date: today, calls: todayCalls, cost_usd: round6(todayCost) },
      },
      backup: byKind('backup'),
      restore: byKind('restore'),
    }
  }

  function exportLog(format: 'jsonl' | 'json', ledgerPath: string): { body: string; contentType: string; filename: string } {
    const events = all()
    const date = new Date().toISOString().slice(0, 10)
    if (format === 'json') {
      const body = JSON.stringify({ generated_at: new Date().toISOString(), summary: summary(ledgerPath), events }, null, 2)
      return { body, contentType: 'application/json; charset=utf-8', filename: `bilimind-logs-${date}.json` }
    }
    return {
      body: events.map((event) => JSON.stringify(event)).join('\n') + (events.length ? '\n' : ''),
      contentType: 'application/x-ndjson; charset=utf-8',
      filename: `bilimind-logs-${date}.jsonl`,
    }
  }

  return { file, record, all, query, summary, export: exportLog }
}

export type AcceptanceLog = ReturnType<typeof createAcceptanceLog>
