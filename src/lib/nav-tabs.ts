/**
 * Registry of every sidebar tab in the app, shared by the server (permission
 * validation in /api/users) and the client (ManageSidebar rendering + the
 * admin's user-permission picker in Administration → Users).
 *
 * A "group" is what the sidebar shows as a top-level entry (Industry, Hotel,
 * Small Enterprise, ...); each group owns the tabs rendered under it
 * (Survey / Manage / Records / Stats / ...). The Administration group is
 * admin-only and never grantable — user management stays with the admins.
 *
 * Tab permissions: a user's `allowedTabs` is a JSON array of item tab keys
 * (e.g. ["survey", "indData"]). null / undefined = the default visibility
 * rules (admins see everything, collectors see the non-adminOnly tabs).
 */

export interface NavTabDef {
  tab: string;
  label: string;
  /** Only visible to admins by default (Manage/Records/Stats/... pages). */
  adminOnly?: boolean;
}

export interface NavGroupDef {
  key: string;
  label: string;
  adminOnly?: boolean;
  /** Sidebar band: sector data collection vs. city initiatives. */
  section?: 'data' | 'initiatives' | 'admin';
  items: NavTabDef[];
}

export const NAV_GROUP_DEFS: NavGroupDef[] = [
  {
    key: 'industry',
    label: 'Industry',
    section: 'data',
    items: [
      { tab: 'survey', label: 'Survey' },
      { tab: 'indManage', label: 'Manage', adminOnly: true },
      { tab: 'indData', label: 'Records', adminOnly: true },
      { tab: 'indStats', label: 'Stats', adminOnly: true },
      { tab: 'attInd', label: 'Attendance' },
    ],
  },
  {
    key: 'hotel',
    label: 'Hotel',
    section: 'data',
    items: [
      { tab: 'hotelSurvey', label: 'Survey' },
      { tab: 'hotelManage', label: 'Manage', adminOnly: true },
      { tab: 'hotelData', label: 'Records', adminOnly: true },
      { tab: 'hotelStats', label: 'Stats', adminOnly: true },
      { tab: 'attHotel', label: 'Attendance' },
    ],
  },
  {
    key: 'health',
    label: 'Health',
    section: 'data',
    items: [
      { tab: 'healthSurvey', label: 'Survey' },
      { tab: 'healthManage', label: 'Manage', adminOnly: true },
      { tab: 'healthData', label: 'Records', adminOnly: true },
      { tab: 'healthStats', label: 'Stats', adminOnly: true },
    ],
  },
  {
    key: 'education',
    label: 'Education',
    section: 'data',
    items: [
      { tab: 'eduSurvey', label: 'Survey' },
      { tab: 'eduManage', label: 'Manage', adminOnly: true },
      { tab: 'eduData', label: 'Records', adminOnly: true },
      { tab: 'eduStats', label: 'Stats', adminOnly: true },
    ],
  },
  {
    key: 'agriculture',
    label: 'Agriculture',
    section: 'data',
    items: [
      { tab: 'agriSurvey', label: 'Survey' },
      { tab: 'agriManage', label: 'Manage', adminOnly: true },
      { tab: 'agriData', label: 'Records', adminOnly: true },
      { tab: 'agriStats', label: 'Stats', adminOnly: true },
    ],
  },
  {
    key: 'small-enterprise',
    label: 'Small Enterprise',
    section: 'initiatives',
    items: [
      { tab: 'mseSurvey', label: 'Survey' },
      { tab: 'mseManage', label: 'Manage', adminOnly: true },
      { tab: 'mseData', label: 'Records', adminOnly: true },
      { tab: 'mseTargets', label: 'Set Targets', adminOnly: true },
      { tab: 'mseDash', label: 'Performance Dashboard', adminOnly: true },
    ],
  },
  {
    key: 'bussa-goonofa',
    label: 'Bussa Goonofa / Charity',
    section: 'initiatives',
    items: [
      { tab: 'charityCampaignSet', label: 'Set Goal & Distribute', adminOnly: true },
      { tab: 'charityAchievements', label: 'Record Achievement' },
      { tab: 'charityManage', label: 'Manage', adminOnly: true },
      { tab: 'charityOfficeReport', label: 'Office Goal Report', adminOnly: true },
    ],
  },
  {
    key: 'administration',
    label: 'Administration',
    adminOnly: true,
    section: 'admin',
    items: [
      { tab: 'analytics', label: 'Analytics' },
      { tab: 'meetings', label: 'Meetings' },
      { tab: 'settings', label: 'Settings' },
      { tab: 'admin', label: 'Users' },
    ],
  },
];

/** Groups an admin may grant to non-admin users (Administration stays admin-only). */
export const GRANTABLE_GROUPS: NavGroupDef[] = NAV_GROUP_DEFS.filter(
  (g) => !g.adminOnly && g.section !== 'admin'
);

/** Every grantable item tab key (flattened, in sidebar order). */
export const GRANTABLE_TAB_KEYS: string[] = GRANTABLE_GROUPS.flatMap((g) =>
  g.items.map((i) => i.tab)
);

export function isGrantableTabKey(key: unknown): key is string {
  return typeof key === 'string' && GRANTABLE_TAB_KEYS.includes(key);
}

/**
 * Validate a `allowedTabs` payload coming from the admin UI.
 * - undefined  → null   (keep the default visibility)
 * - null       → null   (explicitly reset to the default visibility)
 * - string[]   → sanitized array of known grantable tab keys (deduped, order
 *   follows the sidebar registry). Empty input array → an empty array is
 *   returned so the caller can reject it (a user with zero tabs is a lockout).
 */
export function sanitizeAllowedTabs(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  for (const key of raw) {
    if (isGrantableTabKey(key) && !seen.has(key)) seen.add(key);
  }
  // Preserve the sidebar order so persisted configs stay stable.
  return GRANTABLE_TAB_KEYS.filter((k) => seen.has(k));
}

/** Parse the stored JSON string back to a key array (null when unset/invalid). */
export function parseAllowedTabs(raw: string | null | undefined): string[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const seen = new Set<string>();
    for (const key of parsed) {
      if (isGrantableTabKey(key) && !seen.has(key)) seen.add(key);
    }
    return GRANTABLE_TAB_KEYS.filter((k) => seen.has(k));
  } catch {
    return null;
  }
}
