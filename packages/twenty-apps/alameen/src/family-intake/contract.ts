export type FamilyFacts = { floor: number | null; price: number | null; sizeM2: number | null };
export type ConfirmedFacts = { [K in keyof FamilyFacts]: number };

export type Evidence = {
  messageId: string;
  sender: string;
  at: string;
  text: string;
  source: 'dad' | 'broker';
  kind: 'voice' | 'photo' | 'text';
  url: string | null;
};

export type Candidate = { listingId: string; propertyId: string; name: string; current: FamilyFacts };

export type FamilyItem = {
  id: string;
  version: string;
  candidates: Candidate[];
  proposed: FamilyFacts;
  evidence: Evidence[];
  question: { recipient: string; text: string; authorized: boolean } | null;
  confirmed: boolean;
  attachmentsOnly: boolean;
  conflict: { floor: number; status: 'pending' | 'deferred' | 'accepted' | 'rejected' } | null;
};

export type FamilyRequest =
  | { action: 'read' }
  | { action: 'authorize' | 'accept' | 'reject' | 'defer'; id: string; version: string }
  | { action: 'confirm'; id: string; version: string; listingId: string; facts: ConfirmedFacts };

export type FamilyResult = { ok: true; locale: 'ar' | 'en'; items: FamilyItem[] } | { ok: false; reason: 'changed' | 'access' | 'invalid' | 'failed' };
