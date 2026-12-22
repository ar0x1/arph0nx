/**
 * arph0nx Firestore Security Rules Test Specification (Phase 0 / Phase 5)
 *
 * Designed for execution against the Firebase Local Emulator Suite using:
 *   npm install --save-dev @firebase/rules-unit-testing vitest
 *   firebase emulators:exec --only firestore "npx vitest run firestore.rules.test.ts"
 *
 * Not imported into the Vite app bundle so runtime dependencies stay lean.
 */

export interface SecurityRuleAssertion {
  id: string;
  description: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: {
    uid?: string;
    email?: string;
    email_verified?: boolean;
  } | null;
  expected: 'ALLOW' | 'DENY';
  payloadSummary?: string;
}

export const DIRTY_DOZEN_CASES: SecurityRuleAssertion[] = [
  {
    id: 'DD-01',
    description: 'Self-admin role injection on user profile creation',
    operation: 'create',
    path: 'users/attacker-1',
    auth: { uid: 'attacker-1', email: 'attacker@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary: 'Includes shadow keys role:"admin" and isAdmin:true rejected by hasOnly().',
  },
  {
    id: 'DD-02',
    description: 'Self-approval on track creation by non-admin user',
    operation: 'create',
    path: 'tracks/track-evil',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary: 'moderationStatus:"approved" and rightsStatus:"authorized" blocked for non-admin.',
  },
  {
    id: 'DD-03',
    description: 'Spoofed admin email (verified or not) — emails never grant admin (M7)',
    operation: 'get',
    path: 'systemSettings/global',
    auth: { uid: 'spoof-1', email: 'killtoneizuku@gmail.com', email_verified: true },
    expected: 'DENY',
    payloadSummary:
      'No /admins/{uid} document → DENY regardless of token email or verification (Milestone 7 removed the owner-email fallback).',
  },
  {
    id: 'DD-04',
    description: 'Cross-user PII email document read',
    operation: 'get',
    path: 'users/victim-1/private/info',
    auth: { uid: 'attacker-1', email: 'attacker@example.com', email_verified: true },
    expected: 'DENY',
  },
  {
    id: 'DD-05',
    description: 'Cross-user playlist ownership hijack',
    operation: 'update',
    path: 'playlists/pl-victim',
    auth: { uid: 'attacker-1', email: 'attacker@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary: 'Attempts to mutate userId to attacker-1.',
  },
  {
    id: 'DD-06',
    description: 'Public read of non-music content entry',
    operation: 'get',
    path: 'tracks/vlog-001',
    auth: null,
    expected: 'DENY',
    payloadSummary: 'Document has isMusicRelated:false.',
  },
  {
    id: 'DD-07',
    description: 'Shadow field injection on user profile update',
    operation: 'update',
    path: 'users/user-1',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary: 'Attempts to add credits:9999 or mutate accountStatus.',
  },
  {
    id: 'DD-08',
    description: 'Backdated client timestamp spoofing on report create',
    operation: 'create',
    path: 'reports/rep-spoof',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary: 'createdAt != request.time.',
  },
  {
    id: 'DD-09',
    description: 'ID poisoning with invalid characters / excessive length',
    operation: 'get',
    path: 'tracks/invalid$id!with*symbols',
    auth: null,
    expected: 'DENY',
    payloadSummary: 'Rejected by isValidId().',
  },
  {
    id: 'DD-10',
    description: 'Unbounded playlist trackIds array exhaustion (500 IDs)',
    operation: 'update',
    path: 'playlists/pl-user-1',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary: 'Rejected by isValidStringList(data.trackIds, 100).',
  },
  {
    id: 'DD-11',
    description: 'Admin audit log tampering / deletion',
    operation: 'delete',
    path: 'adminLogs/log-001',
    auth: { uid: 'admin-1', email: 'admin-1@arph0nx.test', email_verified: true },
    expected: 'DENY',
    payloadSummary: 'Append-only log forbids update and delete even for admins.',
  },
  {
    id: 'DD-12',
    description: 'Report status forgery on create',
    operation: 'create',
    path: 'reports/rep-forged',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary: 'status:"resolved" rejected; must be "open" on create.',
  },
  // ── Milestone 6 additions (Admin Control Center) ──────────────────────────
  {
    id: 'M6-01',
    description: 'Playlist owner self-features their playlist',
    operation: 'update',
    path: 'playlists/pl-user-1',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary:
      'isFeatured is outside the owner affectedKeys allow-list — only the admin branch may write it.',
  },
  {
    id: 'M6-02',
    description: 'Non-admin files a report with an invented category',
    operation: 'create',
    path: 'reports/rep-badcat',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary: 'category:"gaming" is not in the ReportCategory enum.',
  },
  {
    id: 'M6-03',
    description: 'Reporter attempts to resolve their own report',
    operation: 'update',
    path: 'reports/rep-user-1',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary: 'report update branch requires isAdmin() — reporters cannot triage.',
  },
  {
    id: 'M6-04',
    description: 'Non-admin attempts to append an audit log entry',
    operation: 'create',
    path: 'adminLogs/log-forged',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary: 'adminLogs create requires isAdmin() and actorId == request.auth.uid.',
  },
];

export const POSITIVE_BASELINE_CASES: SecurityRuleAssertion[] = [
  {
    id: 'OK-01',
    description: 'Anonymous user reads approved music track',
    operation: 'get',
    path: 'tracks/seed-phonk-001',
    auth: null,
    expected: 'ALLOW',
  },
  {
    id: 'OK-02',
    description: 'Anonymous user reads active genre',
    operation: 'get',
    path: 'genres/drift-phonk',
    auth: null,
    expected: 'ALLOW',
  },
  {
    id: 'OK-03',
    description: 'Verified owner reads own private PII doc',
    operation: 'get',
    path: 'users/user-1/private/info',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'ALLOW',
  },
  {
    id: 'OK-04',
    description: 'Verified user submits pending unverified track',
    operation: 'create',
    path: 'tracks/sub-001',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'ALLOW',
  },
  {
    id: 'OK-05',
    description: 'Verified admin reads system settings',
    operation: 'get',
    path: 'systemSettings/global',
    auth: { uid: 'admin-1', email: 'admin-1@arph0nx.test', email_verified: true },
    expected: 'ALLOW',
  },
  // ── Milestone 6 additions ─────────────────────────────────────────────────
  {
    id: 'OK-06',
    description: 'Admin resolves a report with a documented resolution note',
    operation: 'update',
    path: 'reports/rep-open-1',
    auth: { uid: 'admin-1', email: 'admin-1@arph0nx.test', email_verified: true },
    expected: 'ALLOW',
    payloadSummary:
      'status + resolution + updatedAt are the only mutable keys; resolution is optional string ≤500.',
  },
  {
    id: 'OK-07',
    description: 'Verified user files a duplicate-track report (new category)',
    operation: 'create',
    path: 'reports/rep-dup-1',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'ALLOW',
    payloadSummary: 'category:"duplicate" accepted; reporterId forced to caller; status must be open.',
  },
  {
    id: 'OK-08',
    description: 'Admin appends an audit entry with reason and change summary',
    operation: 'create',
    path: 'adminLogs/log-m6-1',
    auth: { uid: 'admin-1', email: 'admin-1@arph0nx.test', email_verified: true },
    expected: 'ALLOW',
    payloadSummary:
      'Optional reason/changeSummary strings ≤500 allowed alongside the required base keys.',
  },
  {
    id: 'OK-09',
    description: 'Admin features a curated playlist',
    operation: 'update',
    path: 'playlists/pl-official-1',
    auth: { uid: 'admin-1', email: 'admin-1@arph0nx.test', email_verified: true },
    expected: 'ALLOW',
    payloadSummary: 'Admin branch may write optional boolean isFeatured (owners never can).',
  },
  // ── Milestone 7 additions ─────────────────────────────────────────────────
  {
    id: 'M7-01',
    description: 'Cross-user favorites hijack: attacker updates victim favorites doc',
    operation: 'update',
    path: 'favorites/fav-user1-1',
    auth: { uid: 'attacker-1', email: 'attacker@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary:
      'Seed favorites/fav-user1-1 owned by user-1; update requires isOwner(userId) or isAdmin() — cross-user writes DENY.',
  },
  {
    id: 'M7-02',
    description: 'Cross-user history read: attacker queries victim listeningHistory',
    operation: 'list',
    path: 'listeningHistory',
    auth: { uid: 'attacker-1', email: 'attacker@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary:
      'List rule enforces resource.data.userId == request.auth.uid per document; seed entries owned by user-1 so the query cannot satisfy the owner filter.',
  },
  {
    id: 'M7-03',
    description: 'Admin RBAC is email-agnostic: neutral-email account with /admins doc is admin',
    operation: 'get',
    path: 'systemSettings/global',
    auth: { uid: 'admin-2', email: 'ops@arph0nx.test', email_verified: true },
    expected: 'ALLOW',
    payloadSummary:
      'Seed /admins/admin-2; authorization comes only from the allowlist document, never from the email address.',
  },
  {
    id: 'M7-04',
    description: 'Removed owner-email fallback stays dead: owner email WITHOUT /admins doc',
    operation: 'get',
    path: 'systemSettings/global',
    auth: { uid: 'legacy-owner', email: 'killtoneizuku@gmail.com', email_verified: true },
    expected: 'DENY',
    payloadSummary:
      'Regression guard: the pre-M7 owner-email branch would ALLOW here; current isAdmin() reads only /admins/{uid}.',
  },
  {
    id: 'M7-05',
    description: 'Non-admin verified user cannot read admin audit log',
    operation: 'get',
    path: 'adminLogs/log-m6-1',
    auth: { uid: 'user-1', email: 'user@example.com', email_verified: true },
    expected: 'DENY',
    payloadSummary: 'adminLogs read requires isAdmin(); audit trail invisible to regular users.',
  },
];
