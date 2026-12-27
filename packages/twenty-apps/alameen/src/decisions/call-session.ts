import { type BuyerContext } from 'src/logic-functions/buyer-context.logic-function';

export type Wish = BuyerContext['requests'][number];
export type Option = Wish['matches'][number];
export type Intent = { wishId: string; note: string; listingId: string; stops: string[]; properties?: Record<string, string> };
export const blankIntent = (wishId: string): Intent => ({ wishId, note: '', listingId: '', stops: [] });
export const suitable = (option: Option) => option.live && option.status !== 'NOT_INTERESTED' && option.proposal !== 'NOT_INTERESTED' && option.listingId && option.propertyId && option.fit === 'EXACT' && typeof option.total === 'number';
export const cheaper = (wish: Wish, current: Option) => wish.matches.filter((other) =>
  suitable(other) && typeof other.total === 'number' && typeof current.total === 'number' && other.total < current.total &&
  other.propertyId !== current.propertyId);

export const results = { SPOKE: 'اتكلمنا', NO_ANSWER: 'مردش', CALL_BACK: 'نكلمه تاني' };
export type LogCall = {
  script?: { versionId: string; words: string; whatsapp: string; dealId: string };
  action: 'log'; token: string; calledAt: string; outcome: keyof typeof results;
  intents: Intent[]; objection: string; next: string; callback: string; priorFollowUp: string | null; manualTakeover: boolean;
};
export type Book = {
  action: 'book'; token: string; intent: Intent; realtorId: string; partnerId: string;
  time: string; agreement: string; payer: string; scope: string;
};
export type Change = { action: 'move' | 'cancel'; id: string; slotKey: string; revision: string; status: string; listingId: string; propertyId: string; time: string };
export type Command = LogCall | Book | Change;

export const cairoInstant = (input: string) => {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(input)) return null;
  const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' });
  const possible = ['+02:00', '+03:00'].map((offset) => new Date(input + offset))
    .filter((at) => Number.isFinite(at.valueOf()) && clock.format(at).replace(' ', 'T') === input);
  return possible.length === 1 ? possible[0].toISOString() : null;
};
