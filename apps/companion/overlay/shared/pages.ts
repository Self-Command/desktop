// The self-hosted build's public pages, which the sign-in guard reads. Only read-only shared courses are open to a
// visitor without a session; `/shared/<code>` and `/join/<code>` are matched by prefix in auth.global.ts, and these
// entries cover the bare routes the way the hosted site's public pages did.
export const PUBLIC_PAGES: { path: string }[] = [
  { path: '/shared' },
  { path: '/join' },
]
