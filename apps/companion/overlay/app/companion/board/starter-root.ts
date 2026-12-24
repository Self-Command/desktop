/**
 * The placeholder mind root a board opens with when it has no template
 * (`buildStarter`): one leaf named after the board, so a fresh whiteboard does
 * not open empty. `markStarterRoot` remembers which root that was, and the
 * board's AI replaces it on its first map instead of growing a second tree
 * beside it (O-2).
 */
import { change, readObject, type BoardParts, type MindObj } from './model'

export const STARTER_ROOT = 'starter_root'

interface StarterRootMark {
  id: string
  /** The placeholder's text when the starter wrote it; an edit means it's the reader's now. */
  text: string
}

function mindObjects(parts: BoardParts): MindObj[] {
  const out: MindObj[] = []
  parts.objects.forEach((m) => {
    if (m.get('kind') === 'mind') out.push(readObject(m) as MindObj)
  })
  return out
}

function leafRoot(nodes: MindObj[], id: string): MindObj | null {
  const root = nodes.find((n) => n.id === id && n.parent === null)
  if (!root || root.source || root.hint) return null
  if (nodes.some((n) => n.parent === id)) return null
  return root
}

/** Remember the placeholder `buildStarter` wrote, so renaming the board does not lose track of it. */
export function markStarterRoot(parts: BoardParts, id: string, text: string): void {
  const mark: StarterRootMark = { id, text }
  change(parts, () => parts.meta.set(STARTER_ROOT, mark))
}

/** Drop the mark once the map has replaced the placeholder with a real tree. */
export function clearStarterRoot(parts: BoardParts): void {
  if (parts.meta.has(STARTER_ROOT)) change(parts, () => parts.meta.delete(STARTER_ROOT))
}

/**
 * The board's placeholder root, if it is still one: a root with no children
 * that nothing has edited. Boards opened before the mark existed are
 * recognised by the starter's own naming: the only root, named as the board.
 */
export function placeholderRoot(parts: BoardParts): string | null {
  const nodes = mindObjects(parts)
  const mark = parts.meta.get(STARTER_ROOT) as StarterRootMark | undefined
  if (mark && typeof mark === 'object' && typeof mark.id === 'string') {
    const root = leafRoot(nodes, mark.id)
    return root && root.text === mark.text ? root.id : null
  }
  const title = String(parts.meta.get('title') ?? '').trim().toLowerCase()
  if (!title) return null
  const roots = nodes.filter((n) => n.parent === null)
  if (roots.length !== 1) return null
  const root = leafRoot(nodes, roots[0]!.id)
  return root && root.text.trim().toLowerCase() === title ? root.id : null
}
