/**
 * The app's Markdown renderer. The parser and the safe inline/block renderers live in
 * `../companion/imports/markdown` so the web host can use the same code on imported Notion pages; this wrapper adds
 * only the Vue reactive helper and keeps every export the screens already import.
 */
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { parseMarkdown, renderInline, escapeHtml, markdownToText, type MdToken } from '../companion/imports/markdown'

export * from '../companion/imports/markdown'

export function useMarkdown() {
  return {
    parse: parseMarkdown,
    renderInline,
    escapeHtml,
    toText: markdownToText,
    /** Reactive helper: `const tokens = md.tokens(() => block.payload.markdown)`. */
    tokens: (source: MaybeRefOrGetter<string | null | undefined>) =>
      computed<MdToken[]>(() => parseMarkdown(toValue(source) ?? '')),
  }
}
