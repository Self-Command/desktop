// Port of BlockPayloadNormaliser.php for the enabled block types (engine-port.md §4 table). Aliases are folded
// into the canonical keys of core PAYLOAD_SCHEMAS; a payload that cannot be repaired returns null (the block is
// dropped, never the lesson). Optional keys are OMITTED rather than null, because the core schemas are
// `.optional()`. The page's WebAssembly sandbox runs javascript (bundled QuickJS), python (Pyodide), sql (sql.js)
// and html (no runtime: the markup is parsed, never executed), so code blocks are normalised per language and
// mode; a mode that does not fit its language is dropped with a reason. Playground keys are lower-cased.
import type { BlockType } from '@bilimind/core';
import { cap, compact, isObj, letter, number, stringList, text, textOf, words } from './util.ts';
import type { Raw } from './util.ts';

export interface PayloadContext {
  /** BCP-47 tag used when a speaking/dialogue/audio block names no language. */
  language: string;
}
export interface PayloadResult { payload: Raw | null; why?: string }

/** Mermaid diagram headers we are willing to persist (BlockPayloadNormaliser::MERMAID_HEADERS). */
export const MERMAID_HEADERS = ['flowchart', 'graph', 'sequencediagram', 'statediagram', 'statediagram-v2', 'classdiagram',
  'erdiagram', 'journey', 'gantt', 'pie', 'mindmap', 'timeline', 'quadrantchart', 'gitgraph', 'requirementdiagram'];

/** BlockPayloadNormaliser::isPlausibleMermaid (WP3's validate has its own copy for `check`). */
export function plausibleMermaid(source: string): boolean {
  if (source === '' || [...source].length > 6000) return false;
  const lines = source.split(/\r?\n/);
  if (lines.length > 60) return false;
  const header = (lines[0] ?? '').trim().toLowerCase().split(' ')[0]!.replace(/^[\s;]+|[\s;]+$/g, '');
  if (!MERMAID_HEADERS.includes(header)) return false;
  if (/<\s*(script|iframe|object|embed)/i.test(source)) return false;
  for (const [o, c] of [['[', ']'], ['(', ')'], ['{', '}']] as const) if (source.split(o).length !== source.split(c).length) return false;
  return (source.split('"').length - 1) % 2 === 0;
}

const FORBIDDEN_JS = ['import', 'require(', 'fetch(', 'xmlhttprequest', 'while', 'eval(', 'function(', '=>', 'settimeout',
  'setinterval', 'document', 'window', 'globalthis', 'localstorage', 'postmessage', 'worker', 'math.random', 'new function', 'constructor'];

/** BlockPayloadNormaliser::isSafeFormula: exactly `function compute(p) {...}`, no banned tokens, every p.x is an input. */
export function safeFormula(formula: string, keys: string[]): boolean {
  if (formula === '' || [...formula].length > 1200) return false;
  const m = /^function\s+compute\s*\(\s*([a-z_][a-z0-9_]*)\s*\)\s*\{([\s\S]+)\}\s*$/i.exec(formula);
  if (!m) return false;
  const [, param, body] = m as unknown as [string, string, string];
  const lower = body.toLowerCase();
  if (FORBIDDEN_JS.some(b => lower.includes(b)) || !lower.includes('return')) return false;
  const reads = [...body.matchAll(new RegExp(`\\b${param}\\s*\\.\\s*([a-z_][a-z0-9_]*)`, 'gi'))].map(r => r[1]!);
  return reads.length > 0 && reads.every(r => keys.includes(r));
}

const LANGUAGE_ALIASES: Record<string, string> = {
  js: 'javascript', node: 'javascript', nodejs: 'javascript', ecmascript: 'javascript', vanillajs: 'javascript',
  py: 'python', python3: 'python', py3: 'python', cpython: 'python',
  sqlite: 'sql', sqlite3: 'sql', postgres: 'sql', postgresql: 'sql', psql: 'sql', mysql: 'sql', tsql: 'sql', plsql: 'sql',
  htm: 'html', html5: 'html', css: 'html', markup: 'html',
};
const RUNNABLE = ['javascript', 'python', 'sql', 'html'];

/** The modes the page's sandbox actually runs for each language (useCodeExercise inferMode mirrors this). */
const CODE_MODES: Record<string, readonly string[]> = {
  javascript: ['function', 'script', 'debug'],
  python: ['function', 'script', 'debug'],
  sql: ['query'],
  html: ['build'],
};
const ALL_CODE_MODES = ['function', 'script', 'debug', 'query', 'build'];
const MODE_LANGUAGE: Record<string, string> = {
  function: 'python or javascript', script: 'python or javascript', debug: 'python or javascript',
  query: 'sql', build: 'html',
};

export function codeLanguageOf(payload: Raw): string | null {
  const lower = (text(payload, 'language') ?? 'javascript').toLowerCase();
  // "Python 3", "JavaScript (ES6)": the whole token stripped, then its first word, then the aliases
  for (const raw of [lower.replace(/[^a-z0-9]/g, ''), (lower.split(/[\s(/,]+/)[0] ?? '').replace(/[^a-z0-9]/g, '')]) {
    const lang = LANGUAGE_ALIASES[raw] ?? raw;
    if (RUNNABLE.includes(lang)) return lang;
  }
  return null;
}

/** Unique test names (core: grading counts passed names): a repeat gets " (2)", " (3)". */
function uniqueNames<T extends { name: string }>(tests: T[]): T[] {
  const seen = new Map<string, number>();
  return tests.map(t => {
    const n = (seen.get(t.name) ?? 0) + 1;
    seen.set(t.name, n);
    return n === 1 ? t : { ...t, name: `${t.name} (${n})` };
  });
}

const MAX_CODE_TESTS = 12;   // useCodeExercise MAX_CHECKS: a test beyond this would be declared but never run
const MAX_SCRIPT_TESTS = 8;  // useCodeExercise MAX_SCRIPT_CASES

const testName = (row: Raw, i: number): string => cap(text(row, 'name') ?? `test ${i + 1}`, 190, '');

/** function/debug: {name, call, expect}; `expect` must be present (null is a value). */
function callTests(v: unknown): { name: string; call: string; expect: unknown }[] {
  if (!Array.isArray(v)) return [];
  const out: { name: string; call: string; expect: unknown }[] = [];
  v.forEach((row, i) => {
    if (!isObj(row) || out.length >= MAX_CODE_TESTS) return;
    const call = text(row, 'call');
    if (call === null || !('expect' in row) || row.expect === undefined) return;
    out.push({ name: testName(row, i), call, expect: row.expect });
  });
  return uniqueNames(out);
}

/** script: one run per test; the program prints, and `expect` is its trimmed stdout. `stdin` is fed to it (python). */
function scriptTests(v: unknown): { name: string; expect: string | number | boolean; stdin?: string }[] {
  if (!Array.isArray(v)) return [];
  const out: { name: string; expect: string | number | boolean; stdin?: string }[] = [];
  v.forEach((row, i) => {
    if (!isObj(row) || out.length >= MAX_SCRIPT_TESTS) return;
    const expect = row.expect;
    if (typeof expect !== 'string' && typeof expect !== 'number' && typeof expect !== 'boolean') return;
    const stdin = typeof row.stdin === 'string' ? row.stdin : undefined;
    out.push({ name: testName(row, i), expect, ...(stdin !== undefined ? { stdin } : {}) });
  });
  return uniqueNames(out);
}

/** query: the rows the final statement must return; `columns` and `ordered` only when they are the answer. */
function queryTests(v: unknown): { name: string; expect_table: { columns?: string[]; rows: unknown[][]; ordered?: boolean } }[] {
  if (!Array.isArray(v)) return [];
  const out: { name: string; expect_table: { columns?: string[]; rows: unknown[][]; ordered?: boolean } }[] = [];
  v.forEach((row, i) => {
    if (!isObj(row) || out.length >= MAX_CODE_TESTS) return;
    const table = row.expect_table;
    if (!isObj(table) || !Array.isArray(table.rows)) return;
    const rows = table.rows.filter((r): r is unknown[] => Array.isArray(r));
    const columns = stringList(table.columns, 32);
    out.push({
      name: testName(row, i),
      expect_table: { rows, ...(columns.length ? { columns } : {}), ...(table.ordered === true ? { ordered: true } : {}) },
    });
  });
  return uniqueNames(out);
}

/** build: structural checks on the learner's markup — a selector, optionally narrowed by text or attribute. */
function buildTests(v: unknown): { name: string; selector: string; min_count?: number; text_contains?: string; attribute?: { name: string; value?: string } }[] {
  if (!Array.isArray(v)) return [];
  const out: { name: string; selector: string; min_count?: number; text_contains?: string; attribute?: { name: string; value?: string } }[] = [];
  v.forEach((row, i) => {
    if (!isObj(row) || out.length >= MAX_CODE_TESTS) return;
    const selector = text(row, 'selector');
    if (selector === null) return;
    const minCount = number(row.min_count);
    const textContains = text(row, 'text_contains');
    const attrName = isObj(row.attribute) ? text(row.attribute, 'name') : null;
    const attrValue = isObj(row.attribute) ? text(row.attribute, 'value') : null;
    out.push({
      name: testName(row, i),
      selector,
      ...(minCount !== null && Number.isInteger(minCount) && minCount > 0 ? { min_count: minCount } : {}),
      ...(textContains !== null ? { text_contains: textContains } : {}),
      ...(attrName !== null ? { attribute: { name: attrName, ...(attrValue !== null ? { value: attrValue } : {}) } } : {}),
    });
  });
  return uniqueNames(out);
}

/** Table-level clauses inside a CREATE TABLE body are not columns. */
const TABLE_CONSTRAINT = /^(?:primary|foreign|unique|check|constraint)\b/i;
const COLUMN_NAME = /^(?:["`\[]?)([A-Za-z_][\w$]*)/;

/** Split a CREATE TABLE body on the commas that separate definitions (not those inside types, parens or quotes). */
function splitColumns(body: string): string[] {
  const parts: string[] = [];
  let depth = 0, quote = '', cur = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (quote) {
      cur += ch;
      if (ch === quote) { if (body[i + 1] === quote) cur += body[++i]; else quote = ''; }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; cur += ch; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

/**
 * The tables a SQL exercise's `setup_sql` creates, for the "Tables you can query" panel. Read from the fixture
 * actually run so the schema on screen cannot drift from it; a form this does not understand is left out of the
 * panel rather than guessed at (the query still runs against it).
 */
export function sqlTables(setup: string, max = 6): { name: string; columns: string[] }[] {
  const tables: { name: string; columns: string[] }[] = [];
  const head = /create\s+table\s+(?:if\s+not\s+exists\s+)?["`\[]?([A-Za-z_][\w$]*)["`\]]?\s*\(/gi;
  let m: RegExpExecArray | null;
  while ((m = head.exec(setup)) && tables.length < max) {
    const start = head.lastIndex;
    let depth = 1, quote = '', i = start;
    for (; i < setup.length && depth > 0; i++) {
      const ch = setup[i]!;
      if (quote) { if (ch === quote) { if (setup[i + 1] === quote) i++; else quote = ''; } continue; }
      if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
    }
    if (depth !== 0) break;
    const columns: string[] = [];
    for (const def of splitColumns(setup.slice(start, i - 1))) {
      const t = def.trim();
      if (!t || TABLE_CONSTRAINT.test(t)) continue;
      const name = COLUMN_NAME.exec(t)?.[1];
      if (name && !columns.includes(name)) columns.push(name);
      if (columns.length >= 12) break;
    }
    head.lastIndex = i;
    if (columns.length) tables.push({ name: m[1]!, columns });
  }
  return tables;
}

/**
 * G2 review: a "Done looks like ..." line the model writes in prose contradicted its own tests (insert 49 "returns 2
 * at index 0" while the test expects 4 probes at index 2). The line is rebuilt from the first test, so it cannot.
 * Modes whose tests carry no `call` cannot back such a statement, so the line is removed rather than kept unverified.
 */
const DONE_LINE = /^[ \t>*_-]*(?:\*\*|__)?\s*done looks like\b.*$/gim;
export function doneFromTests(instructions: string, tests: { call?: string; expect?: unknown }[]): string {
  if (!DONE_LINE.test(instructions)) return instructions;
  DONE_LINE.lastIndex = 0;
  const t = tests[0];
  if (!t?.call) return instructions.replace(DONE_LINE, '').replace(/\n{3,}/g, '\n\n').trim();
  let shown: string;
  try { shown = JSON.stringify(t.expect) ?? String(t.expect); } catch { shown = String(t.expect); }
  return instructions.replace(DONE_LINE, `**Done looks like:** \`${t.call}\` returns \`${cap(shown, 160)}\`.`);
}

function code(p: Raw): PayloadResult {
  const instructions0 = text(p, 'instructions_markdown');
  if (instructions0 === null) return { payload: null, why: 'a code block had no instructions' };
  const language = codeLanguageOf(p);
  if (language === null) return { payload: null, why: `a code block in ${text(p, 'language') ?? 'an unknown language'} was dropped (the sandbox runs javascript, python, sql and html)` };

  const rawTests = Array.isArray(p.tests) ? p.tests : [];
  const declared = (text(p, 'mode') ?? '').toLowerCase();
  const allowed = CODE_MODES[language]!;
  let mode: string;
  if (allowed.includes(declared)) mode = declared;
  else if (ALL_CODE_MODES.includes(declared))
    return { payload: null, why: `a ${language} ${declared} exercise was dropped (${declared} exercises run in ${MODE_LANGUAGE[declared]})` };
  else if (declared === '')
    mode = allowed.length === 1 ? allowed[0]! : rawTests.some(t => isObj(t) && typeof t.stdin === 'string') ? 'script' : 'function';
  else mode = allowed[0]!;   // an unrecognised mode label falls back to the language's default, as before

  const calls = callTests(rawTests);
  const instructions = doneFromTests(instructions0, mode === 'function' || mode === 'debug' ? calls : []);
  const starter = text(p, 'starter_code') ?? '';
  const hints = stringList(p.hints, 3).map(h => cap(h, 200));
  const base = compact({ mode, language, starter_code: starter, instructions_markdown: instructions, hints: hints.length ? hints : null });

  if (mode === 'script') return { payload: compact({ ...base, tests: scriptTests(rawTests) }) };
  if (mode === 'query') {
    const setup = text(p, 'setup_sql');
    if (setup === null) return { payload: null, why: 'a sql query exercise had no setup_sql' };
    const setupSql = cap(setup, 8000, '');
    const tables = sqlTables(setupSql);
    return { payload: compact({ ...base, tests: queryTests(rawTests), setup_sql: setupSql, tables: tables.length ? tables : null }) };
  }
  if (mode === 'build') {
    const requirements = stringList(p.requirements, 6);
    return { payload: compact({ ...base, tests: buildTests(rawTests), requirements: requirements.length ? requirements : null }) };
  }
  const symptom = textOf(p, 'symptom_markdown', 'symptom');
  const runMode = mode === 'debug' && (symptom === null || starter.trim() === '') ? 'function' : mode;
  return { payload: compact({ ...base, mode: runMode, tests: calls, symptom_markdown: runMode === 'debug' ? symptom : null }) };
}

/** G2 review: "Four items. Two of them ..." goes stale when an item is excluded: count sentences are dropped. */
const COUNT_SENTENCE = /\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(items?|questions?|of them|of these)\b/i;
export function quizIntro(intro: string | null): string | null {
  if (!intro || !COUNT_SENTENCE.test(intro)) return intro;
  const kept = intro.split(/(?<=[.!?])\s+/).filter(sn => !COUNT_SENTENCE.test(sn)).join(' ').trim();
  return kept || null;
}

function walkthrough(p: Raw): PayloadResult {
  if (!Array.isArray(p.steps)) return { payload: null, why: 'a walkthrough had no steps' };
  const steps: Raw[] = [];
  p.steps.forEach((row, i) => {
    if (!isObj(row) || steps.length >= 12) return;
    const detail = textOf(row, 'detail_markdown', 'detail', 'markdown');
    if (detail === null) return;
    steps.push(compact({ n: steps.length + 1, title: text(row, 'title') ?? `Step ${i + 1}`, detail_markdown: detail,
      warning: text(row, 'warning'), check: textOf(row, 'check', 'verify') }));
  });
  return steps.length < 3 ? { payload: null, why: `a walkthrough had ${steps.length} usable steps (needs 3)` }
    : { payload: compact({ intro: text(p, 'intro'), steps }) };
}

function checklist(p: Raw): PayloadResult {
  if (!Array.isArray(p.items)) return { payload: null, why: 'a checklist had no items' };
  const items: Raw[] = [];
  for (const row of p.items) {
    const t = isObj(row) ? text(row, 'text') : typeof row === 'string' ? row.trim() : null;
    if (!t) continue;
    items.push(compact({ text: cap(t, 300), why: isObj(row) ? text(row, 'why') : null }));
    if (items.length >= 14) break;
  }
  return items.length < 3 ? { payload: null, why: `a checklist had ${items.length} usable items (needs 3)` }
    : { payload: compact({ title: text(p, 'title') ?? 'Before you move on', items, note: text(p, 'note') }) };
}

function diagram(p: Raw): PayloadResult {
  let source = textOf(p, 'source', 'mermaid', 'code');
  if (source === null) return { payload: null, why: 'a diagram had no Mermaid source' };
  source = source.replace(/^```(?:mermaid)?\s*|\s*```$/gm, '').trim();
  if (!plausibleMermaid(source)) return { payload: null, why: 'a diagram was dropped: its Mermaid source would not parse' };
  const caption = text(p, 'caption');
  return { payload: compact({ format: 'mermaid', source, caption,
    alt_text: textOf(p, 'alt_text', 'alt') ?? caption ?? 'A diagram of the mechanism this lesson explains.' }) };
}

/** G2 review: the player prints "<name> is best for <best_for>": "You cannot predict n" -> "you cannot predict n" (acronyms kept). */
export function bestFor(v: string | null): string | null {
  if (!v) return v;
  const t = v.replace(/^best for:?\s*/i, '');
  return /^[A-Z][a-z'’]*(\s|$|,)/.test(t) && !/^I(\s|')/.test(t) ? t[0]!.toLowerCase() + t.slice(1) : t;
}

function comparison(p: Raw): PayloadResult {
  const axes = stringList(p.axes, 6);
  if (axes.length < 2 || !Array.isArray(p.items)) return { payload: null, why: 'a comparison needs at least 2 axes and a list of items' };
  const items: Raw[] = [];
  for (const row of p.items) {
    if (!isObj(row)) continue;
    const name = textOf(row, 'name', 'title');
    if (name === null) continue;
    let values = stringList(row.values, axes.length);
    if (!values.length) continue;
    values = [...values.slice(0, axes.length), ...Array(Math.max(0, axes.length - values.length)).fill('—')];
    items.push(compact({ name, values, best_for: bestFor(textOf(row, 'best_for', 'use_when')) }));
    if (items.length >= 5) break;
  }
  return items.length < 2 ? { payload: null, why: 'a comparison had fewer than 2 usable items' }
    : { payload: compact({ intro: text(p, 'intro'), axes, items }) };
}

function cells(row: unknown[], width: number): string[] | null {
  const c = row.map(x => (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean' ? String(x).trim() : ''));
  if (!c.some(x => x !== '')) return null;
  return [...c.slice(0, width), ...Array(Math.max(0, width - c.length)).fill('')];
}

function referenceTable(p: Raw): PayloadResult {
  const columns = stringList(p.columns, 8);
  if (columns.length < 2 || !Array.isArray(p.rows)) return { payload: null, why: 'a reference table needs 2+ columns and rows' };
  const rows: string[][] = [];
  for (const row of p.rows) {
    const c = Array.isArray(row) ? cells(row, columns.length)
      : isObj(row) ? cells(columns.map(col => row[col] ?? ''), columns.length) : null;   // {"Column": "value"} rows
    if (c) rows.push(c);
    if (rows.length >= 20) break;
  }
  return rows.length < 2 ? { payload: null, why: 'a reference table had fewer than 2 rows' }
    : { payload: compact({ title: text(p, 'title') ?? 'Quick reference', columns, rows, note: text(p, 'note') }) };
}

function scenario(p: Raw): PayloadResult {
  const setup = textOf(p, 'setup_markdown', 'setup');
  if (setup === null || !Array.isArray(p.steps)) return { payload: null, why: 'a scenario had no setup or steps' };
  const steps: { id: string; prompt: string; options: Raw[] }[] = [];
  const ids = new Set<string>();
  p.steps.forEach((row, i) => {
    if (!isObj(row) || steps.length >= 6) return;
    const prompt = textOf(row, 'prompt', 'question');
    const options = scenarioOptions(row.options);
    if (prompt === null || options.length < 2) return;
    let id = text(row, 'id') ?? `s${i + 1}`;
    if (ids.has(id)) id = `s${i + 1}_${steps.length + 1}`;
    ids.add(id);
    steps.push({ id, prompt, options });
  });
  if (!steps.length) return { payload: null, why: 'a scenario had no step with 2+ options' };
  for (const st of steps) for (const o of st.options) if (o.next_id != null && !ids.has(String(o.next_id))) o.next_id = null;   // never a dead end
  return { payload: compact({ setup_markdown: setup, steps, debrief_markdown: textOf(p, 'debrief_markdown', 'debrief') }) };
}

function scenarioOptions(v: unknown): Raw[] {
  if (!Array.isArray(v)) return [];
  const out: Raw[] = [];
  const seen = new Set<string>();
  v.forEach((row, i) => {
    if (!isObj(row) || out.length >= 5) return;
    const t = textOf(row, 'text', 'label');
    if (t === null) return;
    const id = text(row, 'id') ?? letter(i);
    if (seen.has(id)) return;
    seen.add(id);
    const correct = row.correct === true || row.correct === 'true' || row.correct === 1 || row.correct === '1';
    out.push({ id, text: t, correct,
      outcome_markdown: textOf(row, 'outcome_markdown', 'outcome') ?? (correct ? 'This is the right call here.' : 'This is not the best call here.'),
      next_id: text(row, 'next_id') });
  });
  let seenCorrect = false;   // exactly one right answer per step: later ones are demoted
  for (const o of out) { if (o.correct && seenCorrect) o.correct = false; if (o.correct) seenCorrect = true; }
  return out;
}

function workedExample(p: Raw): PayloadResult {
  const problem = textOf(p, 'problem_markdown', 'problem');
  if (problem === null || !Array.isArray(p.steps)) return { payload: null, why: 'a worked example had no problem or steps' };
  const steps: { expression: string; explanation: string }[] = [];
  for (const row of p.steps) {
    if (!isObj(row)) continue;
    const expression = textOf(row, 'expression', 'math', 'code');
    const explanation = textOf(row, 'explanation', 'why');
    if (expression === null && explanation === null) continue;
    steps.push({ expression: expression ?? explanation ?? '', explanation: explanation ?? '' });
    if (steps.length >= 12) break;
  }
  if (steps.length < 2) return { payload: null, why: 'a worked example had fewer than 2 steps' };
  return { payload: { problem_markdown: problem, steps, answer: text(p, 'answer') ?? steps[steps.length - 1]!.expression,
    common_mistakes: stringList(p.common_mistakes, 5) } };
}

function playground(p: Raw): PayloadResult {
  let formula = textOf(p, 'formula_js', 'formula');
  const inputs: Raw[] = [];
  const seen = new Set<string>();
  const renames: [string, string][] = [];
  for (const row of Array.isArray(p.inputs) ? p.inputs : []) {
    if (!isObj(row) || inputs.length >= 3) continue;
    const raw = textOf(row, 'key', 'name');
    if (raw === null || !/^[a-z_][a-z0-9_]{0,31}$/i.test(raw)) continue;
    const key = raw.toLowerCase();                       // HACKATHON: core requires lower-case keys
    if (seen.has(key)) continue;
    const min = number(row.min) ?? 0;
    const max = number(row.max) ?? min + 100;
    if (max <= min) continue;
    const step = number(row.step) ?? Math.round(((max - min) / 100) * 1e4) / 1e4;
    const def = number(row.default) ?? Math.round(((min + max) / 2) * 1e4) / 1e4;
    seen.add(key);
    if (key !== raw) renames.push([raw, key]);
    inputs.push(compact({ key, label: text(row, 'label') ?? key, min, max, step: step > 0 ? step : 1, default: Math.max(min, Math.min(max, def)), unit: text(row, 'unit') }));
  }
  if (formula === null || !inputs.length) return { payload: null, why: 'a playground had no formula or no usable inputs' };
  formula = formula.replace(/^```(?:js|javascript)?\s*|\s*```$/gm, '').trim();
  for (const [from, to] of renames) formula = formula.replace(new RegExp(`\\.\\s*${from}\\b`, 'g'), `.${to}`);
  if (!safeFormula(formula, inputs.map(i => String(i.key)))) return { payload: null, why: 'a playground was dropped: its formula is not a safe `function compute(i) {...}`' };
  return { payload: compact({ inputs, formula_js: formula, output_label: text(p, 'output_label') ?? 'Result', output_unit: text(p, 'output_unit'),
    guidance_markdown: textOf(p, 'guidance_markdown', 'guidance') ?? 'Drag the sliders and watch where the result changes fastest.' }) };
}

function timeline(p: Raw): PayloadResult {
  if (!Array.isArray(p.events)) return { payload: null, why: 'a timeline had no events' };
  const events: Raw[] = [];
  for (const row of p.events) {
    if (!isObj(row)) continue;
    const when = textOf(row, 'when', 'date', 'year');
    const title = textOf(row, 'title', 'event');
    if (when === null || title === null) continue;
    events.push({ when: cap(when, 60, ''), title, detail: textOf(row, 'detail', 'description') ?? '' });
    if (events.length >= 12) break;
  }
  return events.length < 3 ? { payload: null, why: 'a timeline had fewer than 3 events' } : { payload: { events } };
}

const languageTag = (p: Raw, ctx: PayloadContext) => cap(textOf(p, 'language', 'lang') ?? ctx.language, 32, '');

function audio(p: Raw, ctx: PayloadContext): PayloadResult {
  const script = textOf(p, 'script_markdown', 'script');
  if (script === null || words(script) < 20) return { payload: null, why: 'an audio script was under 20 words' };
  const spoken = script.replace(/```[\s\S]*?```/g, '').replace(/[*_`#>]+/g, '').replace(/\[(.*?)\]\(.*?\)/g, '$1').replace(/\s{2,}/g, ' ').trim();
  if (!spoken) return { payload: null, why: 'an audio script was empty once markdown was stripped' };
  return { payload: compact({ script_markdown: spoken, voice_hint: text(p, 'voice_hint'), language: languageTag(p, ctx),
    duration_estimate_s: Math.max(15, Math.round(words(spoken) / 2.5)) }) };
}

function speaking(p: Raw, ctx: PayloadContext): PayloadResult {
  const raw = Array.isArray(p.items) ? p.items : Array.isArray(p.phrases) ? p.phrases : null;
  if (!raw) return { payload: null, why: 'a speaking block had no items' };
  const items: Raw[] = [];
  for (const row of raw) {
    const t = isObj(row) ? textOf(row, 'text', 'phrase') : typeof row === 'string' ? row.trim() : null;
    if (!t) continue;
    items.push(compact({ text: cap(t, 240, ''), translation: isObj(row) ? textOf(row, 'translation', 'gloss') : null,
      phonetic: isObj(row) ? textOf(row, 'phonetic', 'ipa') : null }));
    if (items.length >= 12) break;
  }
  return items.length < 2 ? { payload: null, why: 'a speaking block had fewer than 2 phrases' }
    : { payload: compact({ intro_markdown: textOf(p, 'intro_markdown', 'intro'), language: languageTag(p, ctx), items, voice_hint: text(p, 'voice_hint') }) };
}

function dialogue(p: Raw, ctx: PayloadContext): PayloadResult {
  const scenarioText = textOf(p, 'scenario_markdown', 'scenario');
  const goal = textOf(p, 'goal', 'objective');
  if (scenarioText === null || goal === null) return { payload: null, why: 'a dialogue had no scenario or goal' };
  const hints = stringList(Array.isArray(p.hints) ? p.hints : p.useful_phrases, 6);
  return { payload: compact({
    scenario_markdown: scenarioText, language: languageTag(p, ctx),
    ai_role: textOf(p, 'ai_role', 'tutor_role') ?? 'your conversation partner',
    learner_role: textOf(p, 'learner_role', 'your_role') ?? 'you',
    goal, opening_line: textOf(p, 'opening_line', 'opener'), hints: hints.length ? hints : null,
  }) };
}

function misconception(p: Raw): PayloadResult {
  const belief = textOf(p, 'belief', 'misconception');
  const seems = textOf(p, 'why_it_seems_right', 'grain_of_truth');
  const isTrue = textOf(p, 'what_is_true', 'correction_markdown');
  if (belief === null || seems === null || isTrue === null) return { payload: null, why: 'a misconception lacked its belief, grain of truth or correction' };
  return { payload: compact({ belief, why_it_seems_right: seems, what_is_true: isTrue, tell: textOf(p, 'tell', 'how_to_catch_it') }) };
}

const need = (p: Raw, key: string, build: () => Raw, what: string): PayloadResult =>
  text(p, key) === null ? { payload: null, why: what } : { payload: build() };

const ILLUSTRATION_INTENTS = ['depiction', 'contrast', 'scene', 'metaphor'];

function illustration(p: Raw): PayloadResult {
  const subject = textOf(p, 'subject', 'what_to_draw');
  const alt = textOf(p, 'alt_text', 'alt');
  if (subject === null || alt === null) return { payload: null, why: 'an illustration needs a subject and alt_text' };
  const rawIntent = textOf(p, 'intent')?.toLowerCase();
  const intent = rawIntent && ILLUSTRATION_INTENTS.includes(rawIntent) ? rawIntent : 'depiction';
  const points: Raw[] = [];
  for (const row of Array.isArray(p.points) ? p.points : []) {
    if (!isObj(row)) continue;
    const x = number(row.x_pct ?? row.x);
    const y = number(row.y_pct ?? row.y);
    const label = textOf(row, 'label', 'text');
    if (x === null || y === null || label === null) continue;
    points.push(compact({ x_pct: Math.max(0, Math.min(100, x)), y_pct: Math.max(0, Math.min(100, y)), label: cap(label, 120, ''), detail: textOf(row, 'detail', 'why') }));
    if (points.length >= 6) break;
  }
  return { payload: compact({ subject: cap(subject, 600, ''), alt_text: cap(alt, 1200, ''), caption: textOf(p, 'caption'), intent,
    points: points.length ? points : null }) };
}

function exam(p: Raw): PayloadResult {
  const intro = textOf(p, 'intro', 'description');
  const raw = number(p.time_limit_minutes ?? p.time_limit);
  const minutes = raw !== null && raw >= 1 && raw <= 600 ? Math.round(raw) : null;
  return { payload: compact({ intro: intro ? cap(intro, 600, '') : null, time_limit_minutes: minutes }) };
}

/** The research-backed types need a live research list; this build runs no research stage, so a block is refused
 * with a reason instead of persisted as an empty shell. */
function needsResearch(type: string): PayloadResult {
  return { payload: null, why: `a ${type} block needs the research stage, which this build does not run` };
}

/** One payload, by type. Unknown/disabled types are the caller's business (they never reach here). */
export function normalisePayload(type: BlockType, payload: unknown, ctx: PayloadContext): PayloadResult {
  const p: Raw = isObj(payload) ? payload : {};
  switch (type) {
    case 'explainer': return need(p, 'markdown', () => ({ markdown: text(p, 'markdown')! }), 'an explainer was empty');
    case 'example': return need(p, 'markdown', () => ({ title: text(p, 'title') ?? 'Worked example', markdown: text(p, 'markdown')! }), 'an example had no markdown');
    case 'key_points': { const points = stringList(p.points, 12); return points.length ? { payload: { points } } : { payload: null, why: 'key points were empty' }; }
    case 'analogy': {
      const md = textOf(p, 'markdown', 'analogy_markdown'), lim = textOf(p, 'breaks_down_when', 'limits');
      return md === null || lim === null ? { payload: null, why: 'an analogy without `breaks_down_when` was dropped' } : { payload: { markdown: md, breaks_down_when: lim } };
    }
    case 'misconception': return misconception(p);
    case 'walkthrough': return walkthrough(p);
    case 'checklist': return checklist(p);
    case 'project': return need(p, 'brief_markdown', () => ({ title: text(p, 'title') ?? 'Project', brief_markdown: text(p, 'brief_markdown')!,
      deliverables: stringList(p.deliverables, 8) }), 'a project had no brief');
    case 'code': return code(p);
    case 'diagram': return diagram(p);
    case 'timeline': return timeline(p);
    case 'comparison': return comparison(p);
    case 'reference_table': return referenceTable(p);
    case 'flashcards': {
      const cards: { front: string; back: string }[] = [];
      for (const row of Array.isArray(p.cards) ? p.cards : []) {
        const front = text(row, 'front'), back = text(row, 'back');
        if (front !== null && back !== null) cards.push({ front, back });
        if (cards.length >= 20) break;
      }
      return cards.length ? { payload: { cards } } : { payload: null, why: 'flashcards had no complete card' };
    }
    case 'scenario': return scenario(p);
    case 'worked_example': return workedExample(p);
    case 'playground': return playground(p);
    case 'speaking': return speaking(p, ctx);
    case 'dialogue': return dialogue(p, ctx);
    case 'quiz': return { payload: compact({ intro: quizIntro(text(p, 'intro')) }) };
    case 'audio': return audio(p, ctx);
    case 'reflection': return need(p, 'prompt', () => ({ prompt: text(p, 'prompt')! }), 'a reflection had no prompt');
    case 'exam': return exam(p);
    case 'illustration': return illustration(p);
    case 'annotated_media': case 'video': case 'resource': return needsResearch(type);
  }
}
