export const permissionMethods = ['WHATSAPP', 'CALL', 'IN_PERSON', 'OTHER'] as const;
export const permissionScopes = ['REQUEST_ONLY', 'SIMILAR_LISTINGS', 'HOME_VALUE'] as const;

export type PermissionCommand = { personId: string } & (
  | { action: 'read' | 'prepare' | 'withdraw' }
  | { action: 'record'; scope: typeof permissionScopes[number]; method: typeof permissionMethods[number] }
);

export type ContactPurpose = Exclude<typeof permissionScopes[number], 'REQUEST_ONLY'>;

export type Proof = {
  whatsappConsentAt: string | null;
  whatsappConsentHow: string | null;
  whatsappConsentScope: string | null;
  whatsappWithdrawnAt: string | null;
};

const validDay = (day: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);

export const contactEligibility = (person: Partial<Proof>, today: string, purpose: ContactPurpose = 'SIMILAR_LISTINGS') => {
  const { whatsappConsentAt: day, whatsappConsentHow: method, whatsappConsentScope: scope, whatsappWithdrawnAt: withdrawn } = person;
  if (withdrawn) return 'withdrawn';
  if (withdrawn !== null || !day || !method || !scope) return 'missing';
  if (!validDay(day) || !validDay(today) || day > today || !permissionMethods.some((key) => key === method)) return 'invalid';
  if (scope === 'REQUEST_ONLY') return 'requestOnly';
  if (scope !== 'SIMILAR_LISTINGS' && scope !== 'HOME_VALUE') return 'invalid';
  return scope === purpose ? 'eligible' : 'differentScope';
};

export type PermissionRow = Proof & {
  id: string;
  name: string;
  reason: ReturnType<typeof contactEligibility>;
  inLeadsGroup: boolean;
  onBroadcastList: boolean;
};

export type PermissionAnswer = { locale: string } & (
  | { ok: false; reason: 'restricted' | 'unavailable' }
  | { ok: true; person: PermissionRow; canWrite: boolean; rows?: PermissionRow[] }
);
