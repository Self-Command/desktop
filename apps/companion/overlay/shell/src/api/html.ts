// HTML materials never stay HTML on this origin: the page's visible text is pulled out and stored as plain text (R5).
// Raw markup, scripts, styles and embedded documents are dropped before anything reaches disk.

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', copy: '©', reg: '®', trade: '™',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  bull: '•', middot: '·', deg: '°', plusmn: '±', times: '×', divide: '÷',
  euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', para: '¶',
}

const DROPPED = 'script|style|noscript|template|svg|iframe|object'
const DROPPED_NAMES = new Set(DROPPED.split('|'))
const RAW_DROPPED = new Set(['script', 'style'])
const RCDATA = 'title|textarea'
const BLOCKS = 'address|article|aside|blockquote|br|caption|dd|details|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul'
// Attributes may carry `>` inside quotes; a tag only ends at an unquoted `>`.
const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`
const DROPPED_PAIR = new RegExp(`<(${DROPPED})\\b${ATTRS}>[\\s\\S]*?<\\/\\1\\s*>`, 'gi')
// One RCDATA block or one complete tag at a time: a `<svg>` inside a quoted attribute value or `<title>` is not a tag.
const SCAN = new RegExp(`<(${RCDATA})\\b${ATTRS}>[\\s\\S]*?(?:<\\/\\1\\s*>|$)|<!${ATTRS}>|<\\?[\\s\\S]*?\\?>|<(\\/?)([a-zA-Z][a-zA-Z0-9-]*)${ATTRS}>`, 'gi')
const DROPPED_TAG = new RegExp(`<\\/?(?:${DROPPED}|embed)\\b${ATTRS}>`, 'gi')
const BLOCK_TAG = new RegExp(`<\\/?(?:${BLOCKS})\\b${ATTRS}>`, 'gi')
const ANY_TAG = new RegExp(`<\\/?[a-zA-Z]${ATTRS}>`, 'g')

export type HtmlText = { ok: true; text: string } | { ok: false; reason: string }

const UNDECODABLE = 'That HTML file could not be decoded as text. Save it as UTF-8 and try again.'
const NO_TEXT = 'That HTML page has no readable text to save.'

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, entity: string) => {
    if (entity[0] === '#') {
      const code = entity[1] === 'x' || entity[1] === 'X' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10)
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match
      try { return String.fromCodePoint(code) } catch { return match }
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match
  })
}

/** UTF-8 (BOM included) unless the document's first `<meta>` names another charset; undecodable bytes are an error, never mojibake. */
function decode(bytes: Buffer): { ok: true; html: string } | { ok: false; reason: string } {
  let label = 'utf-8'
  let utf8Bom = false
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) utf8Bom = true
  else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) label = 'utf-16le'
  else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) label = 'utf-16be'
  if (!utf8Bom && !label.startsWith('utf-16')) {
    const head = bytes.toString('latin1', 0, Math.min(bytes.length, 4096))
    const declared = /<meta\b[^>]*\bcharset\s*=\s*["']?\s*([a-z0-9._:-]+)/i.exec(head)?.[1]
    if (declared) label = declared.toLowerCase()
  }
  let decoder: TextDecoder
  try { decoder = new TextDecoder(label, { fatal: true }) } catch { decoder = new TextDecoder('utf-8', { fatal: true }) }
  try { return { ok: true, html: decoder.decode(bytes) } } catch { return { ok: false, reason: UNDECODABLE } }
}

function textOf(html: string): string {
  const plain = html
    .replace(BLOCK_TAG, '\n')
    .replace(ANY_TAG, '')
    .replace(/<![^>]*>/g, ' ')
    .replace(/<\?[\s\S]*?\?>/g, ' ')
  return decodeEntities(plain)
    .replace(/\r\n?/g, '\n')
    .split('\n').map((line) => line.replace(/[\t\u00a0 ]+/g, ' ').trim()).join('\n')
    .replace(/[^\P{C}\n]/gu, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Cuts the page at the first dropped element left open; quoted attribute values and RCDATA text are not tags. */
function truncateUnclosed(page: string): string {
  SCAN.lastIndex = 0
  for (let m = SCAN.exec(page); m; m = SCAN.exec(page)) {
    if (!m[3] || m[2]) continue // RCDATA block, declaration, or closing tag
    const name = m[3].toLowerCase()
    if (!DROPPED_NAMES.has(name)) continue
    // An unclosed script/style swallows the rest of the page, as it does in a browser; even `<script/>`.
    if (m[0].endsWith('/>') && !RAW_DROPPED.has(name)) continue
    return page.slice(0, m.index) + '\n'
  }
  return page
}

/** Visible text of an HTML document: `<title>` first when present, then the `<body>` text. */
export function extractHtml(bytes: Buffer): HtmlText {
  const decoded = decode(bytes)
  if (!decoded.ok) return decoded
  let page = decoded.html.replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
  page = page.replace(DROPPED_PAIR, '\n')
  page = truncateUnclosed(page)
  page = page.replace(DROPPED_TAG, '\n')
  const title = textOf(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(page)?.[1] ?? '')
  const body = new RegExp(`<body\\b${ATTRS}>([\\s\\S]*?)(?:<\\/body\\s*>|$)`, 'i').exec(page)
  const region = body
    ? body[1]!
    : page.replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, '\n').replace(/<head\b[^>]*>[\s\S]*$/i, '\n')
  const text = [title, textOf(region)].filter(Boolean).join('\n')
  return text ? { ok: true, text } : { ok: false, reason: NO_TEXT }
}
