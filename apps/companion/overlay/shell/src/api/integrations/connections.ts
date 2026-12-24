// MCP connections and the derived connection state shared by every integration. Self-hosted runs no MCP server,
// so `GET /companion/mcp/connections` honestly lists only recorded `connections{kind:'mcp'}` rows (usually none),
// and disconnecting removes the record so the assistant has no standing grant left.
import { deleteRow } from '../rows.ts'
import { UUID } from '../rules.ts'
import type { Row, Store } from '../store.ts'
import { IntegrationError } from './errors.ts'

export interface McpConnection {
  id: string
  name: string
  connected_at: string | null
}

export function mcpConnections(store: Store): McpConnection[] {
  return store.live('connections')
    .filter((row) => row.kind === 'mcp')
    .sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')) || String(a.id).localeCompare(String(b.id)))
    .map((row) => ({
      id: row.id,
      name: typeof row.label === 'string' && row.label ? row.label : 'MCP client',
      connected_at: typeof row.meta?.connected_at === 'string' ? row.meta.connected_at : (typeof row.created_at === 'string' ? row.created_at : null),
    }))
}

/** Remove an MCP connection record; throws a 404-shaped failure when it does not exist (already disconnected). */
export function disconnectMcp(store: Store, id: string): Row {
  const row = UUID.test(id) ? store.get('connections', id) : null
  if (!row || row.kind !== 'mcp') throw new IntegrationError('not_found', 'MCP connection not found.')
  deleteRow(store, 'connections', row)
  return row
}
