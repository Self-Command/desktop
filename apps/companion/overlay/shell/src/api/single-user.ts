// The single-user surface data (AC-SU-09 / AC-SU-10): what classes, Team and Plan & billing show on an instance
// with one account, no hosted classes, no members to invite, no orders and no credits. It is derived from the same
// `me()` the account screens read, so the surfaces cannot disagree about who is signed in or what plan this is.
export interface SingleUserSource {
  user: { id: number; name: string; email?: string | null; locale?: string; avatar_url?: string | null }
  organization: { id: number; name: string; type?: string | null; role?: string; is_owner?: boolean; is_current?: boolean; plan?: string }
  subscription: { status?: string; plan?: string; plan_label?: string; interval?: string | null; is_active?: boolean }
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return parts.slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join('')
}

export function singleUserView(source: SingleUserSource) {
  const raw = String(source.user?.name ?? '').trim()
  const name = raw || 'You'
  const email = source.user?.email ?? ''
  return {
    single_user: true,
    user: {
      id: source.user.id,
      name,
      email,
      locale: source.user.locale ?? 'en',
      avatar_url: source.user.avatar_url ?? null,
    },
    organization: {
      id: source.organization.id,
      name: source.organization.name,
      type: source.organization.type ?? 'individual',
      role: source.organization.role ?? 'owner',
      is_owner: source.organization.is_owner ?? true,
      is_current: source.organization.is_current ?? true,
      plan: source.organization.plan ?? 'local',
      members_count: 1,
    },
    subscription: {
      status: source.subscription.status ?? 'active',
      plan: source.subscription.plan ?? 'local',
      plan_label: source.subscription.plan_label ?? 'Local',
      interval: source.subscription.interval ?? null,
      is_active: source.subscription.is_active ?? true,
    },
    team: {
      members: [{ name, email, role: 'owner', you: true, initials: initialsOf(name) }],
      members_count: 1,
      invites: [],
      invite_enabled: false,
    },
    classes: [],
    institutions: [],
    billing: {
      enabled: false,
      plan: 'local',
      orders: [],
      invoices: [],
      credits: 0,
      packs: [],
      currency: null,
    },
    capabilities: { invite: false, join_share: false, collaborate: false, purchase: false, billing: false },
  }
}
