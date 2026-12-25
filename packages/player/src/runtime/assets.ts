// Object images (img/obj-*.webp) sit beside index.html in the desktop folder build. A single-file export has no
// folder to sit in: it embeds them in <script id="bm-assets" type="application/json"> as data: URLs, and this map
// swaps the relative path for the embedded one. Absent that script, the relative path is returned unchanged.
let map: Record<string, string> | null = null;

export function assetUrl(path: string): string {
  if (map === null) {
    try {
      const raw = typeof document !== 'undefined' ? document.getElementById('bm-assets')?.textContent : null;
      map = raw ? JSON.parse(raw) as Record<string, string> : {};
    } catch { map = {}; }
  }
  return map[path] ?? path;
}

/** True in a single-file export: it asks nothing of the network (no CDN Mermaid, no relative files). */
export function isOfflineExport(): boolean {
  try { return typeof document !== 'undefined' && document.getElementById('bm-assets') !== null; } catch { return false; }
}
