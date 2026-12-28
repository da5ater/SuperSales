import { beforeEach, expect, it, vi } from 'vitest';

import { LISTING, MARKETING_CAMPAIGN } from 'src/ids';
import route from 'src/logic-functions/shoot-brief.logic-function';
import { type BriefReply, editText, fields, regenerate, toggleSuggestions } from 'src/marketing/brief/draft';
import { answers, approvalWindow, prompts } from 'src/vivia/answer';

const api = vi.hoisted(() => ({ readAll: vi.fn(), updateByValue: vi.fn(), access: vi.fn() }));
vi.mock('src/jobs/api', async (original) => ({ ...await original<typeof import('src/jobs/api')>(), createApi: () => api }));
vi.mock('src/roles/viewer', async (original) => ({ ...await original<typeof import('src/roles/viewer')>(), readViewerAccess: api.access }));

const listingId = 'a87153ea-4e1f-4e55-8c5b-2e0dceda7a55';
const campaignId = '448aab7a-5444-4b69-969f-8eec7f0e5c5d';
const request = (data = {}) =>
  route.config.handler({ body: { campaignId, listingId, action: 'read', ...data } } as Parameters<typeof route.config.handler>[0]) as Promise<BriefReply>;
const open = async () => {
  const reply = await request();
  if (!reply.ok) throw Error(reply.reason);
  return reply;
};
const propertyId = 'flat';
const now = Date.now();
const listing = {
  id: listingId, propertyId, property: { id: propertyId, deletedAt: null }, status: 'AVAILABLE', lastConfirmedAt: new Date(now - 1000).toISOString(),
  askingPrice: { amountMicros: '2000000000000', currencyCode: 'EGP' }, installmentYears: 5,
  owner: 'private-owner', bottomPrice: 'private-floor',
};
const question = { id: 'terms', listingId, question: prompts.terms, answer: answers.terms.yes, answerApproval: '' };
const questions = [{ ...question, question: prompts.gas, answer: 'private-answer' }, question, { ...question, question: 'private-recording' }];
const access = { canRead: () => true, canReadField: () => true, canUpdateField: () => true };
const card = { listingId, updatedAt: new Date(now).toISOString(), briefRevision: 0, shootBrief: '' };

beforeEach(() => {
  vi.resetAllMocks();
  api.access.mockResolvedValue(access);
  const stored = { ...card };
  api.readAll.mockImplementation(async (type: string, _fields: string, filter: string) => {
    if (type === 'marketingCampaigns') return filter.includes(campaignId) ? [stored] : [];
    if (type === 'listings' && filter.includes(listingId)) return [listing];
    if (type === 'listingQuestions' && filter.includes(listingId)) return questions;
    throw Error(type);
  });
  api.updateByValue.mockImplementation(async (_type, _plural, [change], data, guard) => {
    if (change.id !== campaignId || !guard.includes(`briefRevision: { eq: ${stored.briefRevision} }`)) return 0;
    Object.assign(stored, data(change.value));
    return 1;
  });
});

it('keeps a blank brief manual and shares only this campaign’s edits', async () => {
  const first = await open();
  expect(fields.every((field) => first.draft[field] === '')).toBe(true);
  const draft = editText(first.draft, 'script', 'وريني التقسيمة');
  expect(await request({ ...first, action: 'save', draft })).toMatchObject({ ok: true, revision: 1 });
  expect((await open()).draft).toEqual(draft);
  expect(await request({ ...first, action: 'save' })).toEqual({ ok: false, reason: 'conflict' });
  expect(await request({ campaignId: listingId })).toMatchObject({ ok: false, reason: 'unavailable' });
});

it('uses the recording focus and real buyer topics, preserving manual text and deletions through a second suggestion', async () => {
  const first = await open();
  expect(first.evidence).toMatchObject({ price: '٢٬٠٠٠٬٠٠٠ جنيه', terms: null, asked: ['gas', 'terms'] });
  expect(JSON.stringify(first)).not.toContain('private-');
  const generated = toggleSuggestions({ ...first.draft, focus: 'light' }, first.evidence);
  expect(generated.script).toContain('النور الطبيعي');
  expect(generated.hook2).toContain('عداد الغاز');
  expect(generated.questions).toContain('طريقة الدفع إيه؟');
  expect(new Set([generated.hook1, generated.hook2, generated.hook3]).size).toBe(3);
  const mine = editText(editText(generated, 'hook1', 'اختار مكانك'), 'cover', '');
  const changed = regenerate(mine, first.evidence, 'hook2');
  expect(changed.hook2).not.toEqual(generated.hook2);
  expect(regenerate(changed, first.evidence, 'hook1')).toEqual(changed);
  const draft = toggleSuggestions(changed, first.evidence);
  expect(draft.suggestions).toBe(false);
  await request({ ...first, action: 'save', draft });
  const reopened = await open();
  expect(reopened.draft).toEqual(draft);
  expect(toggleSuggestions(reopened.draft, reopened.evidence)).toMatchObject({ hook1: 'اختار مكانك', cover: '' });
  expect(JSON.stringify(api.updateByValue.mock.calls)).not.toMatch(/private-|٢٬٠٠٠|جنيه|تقسيط/);
});

it('answers only one approved, current, matching installment question', async () => {
  const proof = { id: 'terms', listingId, propertyId, source: 'owner', topic: 'terms', decision: 'yes', from: now - 1000, until: now - 1000 + approvalWindow };
  const approved = { ...question, answerApproval: JSON.stringify(proof) };
  for (const [rows, terms] of [[[approved], answers.terms.yes], [[approved, question], null]] as const) {
    api.readAll.mockResolvedValueOnce([card]).mockResolvedValueOnce([listing]).mockResolvedValueOnce(rows);
    expect((await open()).evidence.terms).toEqual(terms ? { id: 'terms', answer: terms } : null);
  }
});

it.each(['مقدم ٥٠ ألف جنيه', 'كاش فقط', '01099990023', 'تقسيط', 'private@example.test'])('rejects private or unverified copy %s', async (text) => {
  const first = await open();
  for (const key of ['questions', 'page']) {
    expect(await request({ ...first, action: 'save', draft: { ...first.draft, [key]: text } })).toEqual({ ok: false, reason: 'invalid' });
  }
  api.readAll.mockResolvedValueOnce([{ ...card, shootBrief: JSON.stringify({ listingId, draft: { ...first.draft, page: text } }) }]);
  expect(await request()).toEqual({ ok: false, reason: 'invalid' });
  expect(api.updateByValue).not.toHaveBeenCalled();
});

it('rejects restricted viewers before reading the listing or draft', async () => {
  for (const blocked of [LISTING.field.askingPrice, MARKETING_CAMPAIGN.field.shootBrief]) {
    api.access.mockResolvedValueOnce({ ...access, canReadField: (_object: string, id: string) => id !== blocked });
    expect(await request()).toEqual({ ok: false, reason: 'forbidden' });
  }
  expect(api.readAll).not.toHaveBeenCalled();
});

it('rechecks price, withdrawal and a racing write before accepting saved work', async () => {
  const first = await open();
  const save = { ...first, action: 'save' };
  const stale = { ...listing, lastConfirmedAt: '2001-01-01' };
  api.readAll.mockResolvedValueOnce([card]).mockResolvedValueOnce([stale]);
  expect((await open()).evidence.price).toBeNull();
  api.readAll.mockResolvedValueOnce([card]).mockResolvedValueOnce([stale]);
  expect(await request(save)).toEqual({ ok: false, reason: 'conflict' });
  api.readAll.mockResolvedValueOnce([card]).mockResolvedValueOnce([{ ...listing, status: 'WITHDRAWN' }]);
  expect(await request(save)).toEqual({ ok: false, reason: 'unavailable' });
  expect(api.updateByValue).not.toHaveBeenCalled();
  api.updateByValue.mockResolvedValueOnce(0);
  expect(await request(save)).toEqual({ ok: false, reason: 'conflict' });
});

it('removes price and approved terms when the linked property is trashed', async () => {
  const proof = { id: 'terms', listingId, propertyId, source: 'owner', topic: 'terms', decision: 'yes', from: now - 1000, until: now - 1000 + approvalWindow };
  const removed = { ...listing, property: { id: propertyId, deletedAt: new Date().toISOString() } };
  api.readAll.mockResolvedValueOnce([card]).mockResolvedValueOnce([removed])
    .mockResolvedValueOnce([{ ...question, answerApproval: JSON.stringify(proof) }]);
  expect((await open()).evidence).toMatchObject({ price: null, terms: null });
});

it('reopens the buyer shot when a new topic appears, preserving the other checks', async () => {
  const first = await open();
  const draft = { ...first.draft, shots: [true, true, true, true] };
  expect(await request({ ...first, action: 'save', draft })).toMatchObject({ ok: true });
  expect((await open()).draft.shots).toEqual(draft.shots);
  questions.push({ ...question, question: prompts.floor });
  try {
    expect((await open()).draft.shots).toEqual([true, true, false, true]);
  } finally {
    questions.pop();
  }
});
