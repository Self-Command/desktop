/**
 * The composer's "Build from a folder": the web build has no folder access yet (M1 cut line), so the
 * menu row explains that instead of asking the server. This returns null for any other caller, so
 * nothing fires `POST /companion/folders/pick` into a 404 or an unhandled rejection.
 */
export async function pickFolder(): Promise<{ id: string; title: string } | null> {
  return null
}
