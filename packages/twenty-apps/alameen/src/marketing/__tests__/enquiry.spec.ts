import { expect, it } from 'vitest';

import { type Enquiry, followViewing, receiveComment, transfer } from 'src/marketing/enquiry';
import type { ReleaseCalendar, ReleaseReceipt } from 'src/marketing/release-contract';
import { prompts } from 'src/vivia/answer';

const now = new Date('2026-11-01T12:00:00Z');
const receipt: ReleaseReceipt = {
  campaignId: 'downtown', listingId: 'flat', channel: 'FACEBOOK_PAGE', account: 'page', version: 'approved',
  id: 'published', postId: 'reservation', publisher: 'postiz-test', link: null, acceptedAt: now.toISOString(),
  cutId: 'cut', mediaRevision: 2, exportId: 'reel', sha256: 'digest',
};
const calendar: ReleaseCalendar = {
  campaignId: 'downtown', available: true, name: 'وسط البلد', revision: 3, terms: '', reel: null, photos: [], cancellations: [],
  entries: [{
    channel: 'FACEBOOK_PAGE', account: 'page', copy: 'السعر المعلن: 2000000 جنيه', cairo: '2026-11-01T13:00',
    format: 'REEL', photoId: null, id: 'slot', url: '/approved', version: 'approved', status: 'CONFIRMED', receipt,
  }],
};
const context = {
  buyerId: 'buyer', calendars: [calendar], evidence: [], now, repliesAllowed: true,
  listing: {
    id: 'flat', propertyId: 'property', status: 'AVAILABLE', updatedAt: now.toISOString(), lastConfirmedAt: now.toISOString(),
    property: { id: 'property', deletedAt: null }, viviaReady: true,
    limitedReplies: 'on:flat:property:11111111-1111-4111-8111-111111111111', installmentYears: null, askingPrice: { amountMicros: '2000000000000', currencyCode: 'EGP' },
  },
};
const price = { account: 'page', post: 'published', conversationId: 'conversation', messageId: '1', words: 'بكام؟' };
const terms = { ...price, messageId: '2', words: prompts.terms };
const viewing = { id: 'visit', buyerId: 'buyer', listingId: 'flat', status: 'BOOKED' };

const receive = (previous: Enquiry | null, comment = price, facts = context): Enquiry => {
  const next = receiveComment(previous, comment, facts);
  if (next.status === 'UNRESOLVED') throw new Error('Expected a linked conversation');
  return next;
};

it('keeps one public reply on replay and one private clarification for repeated missing terms', () => {
  const answered = receive(null);
  expect(receive(answered)).toMatchObject({
    status: 'ANSWERED', receipt, turns: [{ receivedAt: now.toISOString(), repliedAt: now.toISOString(), reply: 'السعر المطلوب ٢٬٠٠٠٬٠٠٠ جنيه.' }],
  });
  const pending = receive(answered, terms);
  const again = receive(pending, { ...terms, messageId: '3', words: 'ينفع تقسيط على 5 سنين؟' });
  expect(again.status).toBe('UNANSWERED');
  expect(again.turns.filter((turn) => turn.reply)).toHaveLength(1);
  expect(again.turns.filter((turn) => turn.privateQuestion)).toHaveLength(1);
  expect(receive(transfer(again), { ...price, messageId: '4' }).turns[3].reply).toBeUndefined();
});

it('leaves unknown, ambiguous and unconfirmed posts unresolved and prevents buyer reassignment', () => {
  const unconfirmed: ReleaseCalendar = { ...calendar, entries: [{ ...calendar.entries[0], status: 'UNVERIFIED' }] };
  const unresolved = { status: 'UNRESOLVED' };
  for (const calendars of [[], [calendar, calendar], [unconfirmed]]) {
    expect(receiveComment(null, price, { ...context, calendars })).toEqual(unresolved);
  }
  expect(receiveComment(null, { ...price, post: 'reservation' }, context)).toEqual(unresolved);
  expect(receiveComment(null, { ...price, account: 'other' }, context)).toEqual(unresolved);
  expect(receiveComment(receive(null), terms, { ...context, buyerId: 'other' })).toEqual(unresolved);
});

it('withholds stale, changed and paused public answers', () => {
  const stale = { ...calendar, entries: [{ ...calendar.entries[0], url: null }] };
  for (const facts of [
    { ...context, calendars: [stale] },
    { ...context, repliesAllowed: false },
    { ...context, listing: { ...context.listing, limitedReplies: 'off:paused' } },
    { ...context, listing: { ...context.listing, propertyId: 'other' } },
    { ...context, listing: { ...context.listing, askingPrice: { currencyCode: 'EGP', amountMicros: '5000000' } } },
    { ...context, now: new Date('2027-01-01') },
  ]) expect(receive(null, price, facts).turns[0].reply).toBeUndefined();
});

it('credits only attendance on the booking linked after transfer', () => {
  const enquiry = receive(null);
  const done = { ...viewing, status: 'DONE' };
  expect(followViewing(enquiry, viewing).status).toBe('ANSWERED');
  expect(followViewing(transfer(enquiry), done).status).toBe('TRANSFERRED');
  const booked = followViewing(transfer(enquiry), viewing);
  expect(booked.status).toBe('BOOKED');
  for (const change of [{ id: 'other' }, { buyerId: 'other' }, { listingId: 'other' }, { status: 'CONFIRMED' }]) {
    expect(followViewing(booked, { ...done, ...change }).status).toBe('BOOKED');
  }
  const missed = followViewing(booked, { ...viewing, status: 'NO_SHOW' });
  expect(followViewing(missed, done).status).toBe('NO_SHOW');
  const held = followViewing(booked, done);
  expect(followViewing(held, done)).toMatchObject({ status: 'HELD', viewingId: 'visit', receipt });
});
