import { type Stage } from 'src/jobs/deal-money';

export const REFERRAL_SALE_STAGES: readonly Stage[] = ['AGREED', 'CONTRACT_SIGNED', 'CLOSED'];
export const MAX_REFERRAL_TERMS = 500;
export const MAX_REFERRAL_QUERY = 100;

export type ReferralPerson = { id: string; name: string };
export type ReferralDeal = {
  id: string;
  name: string;
  version: string;
  buyer: ReferralPerson | null;
  buyerChanged: boolean;
  recipientChanged: boolean;
  introducer: ReferralPerson | null;
  recipient: ReferralPerson | null;
  amount: number | null;
  terms: string | null;
  status: 'UNAPPROVED' | 'OWED' | 'PAID';
  paidAt: string | null;
  canApprove: boolean;
  canSettle: boolean;
};
export type ReferralObligation = {
  id: `referral:${string}`;
  kind: 'referral';
  dealId: string;
  amount: number;
};
export type ReferralRequest =
  | { action?: 'read' }
  | { action: 'search'; query: string }
  | { action: 'approve'; dealId: string; version: string; recipientId: string; amount: number; terms: string }
  | { action: 'settle'; dealId: string; version: string };
export type ReferralResponse = {
  deals: ReferralDeal[] | null;
  obligations: ReferralObligation[];
  subtotal: number;
  people?: ReferralPerson[];
  error?: 'invalid' | 'conflict' | 'forbidden';
};
