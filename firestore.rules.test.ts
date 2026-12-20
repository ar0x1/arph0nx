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
    description: 'Spoofed admin email with email_verified: false',
    operation: 'get',
    path: 'systemSettings/global',
    auth: { uid: 'spoof-1', email: 'killtoneizuku@gmail.com', email_verified: false },
    expected: 'DENY',
    payloadSummary: 'isAdmin() requires request.auth.token.email_verified == true.',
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
    auth: { uid: 'admin-1', email: 'killtoneizuku@gmail.com', email_verified: true },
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
    auth: { uid: 'admin-1', email: 'killtoneizuku@gmail.com', email_verified: true },
    expected: 'ALLOW',
  },
];
