import { describe, expect, it } from 'vitest';

import { TYPE_QUESTION } from 'src/ids';
import { NO_ACCESS } from 'src/roles/viewer';
import { type QuestionCommand, type QuestionResult, typeQuestions } from 'src/vivia/type-questions';

const listingId = '11111111-1111-4111-8111-111111111111';
const now = new Date('2026-12-21T13:10:00Z');
const admin = { canRead: () => true, canUpdate: () => true, canReadField: () => true, canUpdateField: () => true };
const facebook = { op: 'record', channel: 'facebook', detail: 'Parking', reference: 'post-1', note: 'Is there parking?' } as const;
const call = { ...facebook, channel: 'call', detail: ' parking ', reference: 'call-2', note: 'How many spaces are included?' } as const;
const question = (result: QuestionResult) => {
  if ('error' in result) throw new Error(result.error);
  return result.questions[0];
};

function fixture() {
  const property = { id: 'property-one', propertyType: 'SHOP' };
  const records: Record<string, unknown>[] = [];
  const api: Parameters<typeof typeQuestions>[0] = {
    readAll: async <T>(plural: string) => structuredClone(plural === 'listings' ? [{ property }] : records) as T[],
    createMany: async (singular, _plural, rows) => {
      expect(singular).toBe('TypeQuestion');
      records.push(...structuredClone(rows));
      return rows.length;
    },
    updateByValue: async (singular, _plural, changes, data, guard) => {
      expect(singular).toBe('TypeQuestion');
      for (const change of changes) {
        const record = records.find((row) => row.id === change.id)!;
        expect(guard).toContain(JSON.stringify(record.reviewState));
        Object.assign(record, data(change.value));
      }
      return changes.length;
    },
  };
  const run = (command: QuestionCommand = { op: 'read' }) => typeQuestions(api, admin, 'operator', {
    listingId, propertyId: property.id, propertyType: property.propertyType, command,
  }, now);
  return { run, api, property, records };
}

describe('questions from repeated objections', () => {
  it('groups distinct original sources, never treats a repost as support and requires approval of the latest wording', async () => {
    const { run } = fixture();
    const first = question(await run(facebook));
    expect(first.state).toBe('collecting');
    expect(await run({ ...facebook, reference: ' POST-1 ', note: 'Reposted' })).toEqual({ error: 'duplicate' });
    expect(await run({ op: 'approve', id: first.id, version: first.version })).toEqual({ error: 'invalid' });
    const pending = question(await run(call));
    expect(pending).toMatchObject({
      state: 'pending', question: 'Parking?', examples: [
        { channel: 'facebook', note: facebook.note, reference: 'post-1', listingId, at: now.toISOString() },
        { channel: 'call', note: call.note, reference: 'call-2' },
      ],
    });
    const target = { id: pending.id, version: pending.version };
    expect(await run({ ...target, op: 'answer', value: '1' })).toEqual({ error: 'invalid' });
    const edited = question(await run({ ...target, op: 'edit', value: 'Parking spaces?' }));
    expect(await run({ ...target, op: 'approve' })).toEqual({ error: 'changed' });
    expect(question(await run({ ...target, op: 'approve', version: edited.version }))).toMatchObject({
      state: 'approved', question: 'Parking spaces?', examples: pending.examples, decision: { actor: 'operator' },
    });
  });

  it('keeps answers on the original property, including zero, and protects newer answers across tabs', async () => {
    const { run, property } = fixture();
    await run(facebook);
    const { id, version } = question(await run(call));
    const approved = question(await run({ op: 'approve', id, version }));
    const zero = { op: 'answer', id, version: approved.version, value: '0' } as const;
    const saved = question(await run(zero));
    expect(saved.answer?.answer).toBe('0');
    expect(await run({ ...zero, value: '4' })).toEqual({ error: 'changed' });
    property.propertyType = 'APARTMENT';
    expect(await run()).toMatchObject({ questions: [] });
    expect(await run(zero)).toEqual({ error: 'changed' });
    property.propertyType = 'SHOP';
    property.id = 'property-two';
    expect(question(await run()).answer).toBeUndefined();
    property.id = 'property-one';
    expect(question(await run()).answer?.answer).toBe('0');
    expect(question(await run({ ...zero, value: '', answerVersion: saved.answer?.version })).answer?.answer).toBe('');
  });

  it('ignores broken evidence and unrelated rows without replacing the original record', async () => {
    const { run, records } = fixture();
    await run(facebook);
    const pending = question(await run(call));
    const approved = question(await run({ op: 'approve', id: pending.id, version: pending.version }));
    records.push({ ...records[0], id: 'unrelated' });
    await run({ ...facebook, detail: 'Access' });
    for (const reviewState of [
      null, '{', 'null', JSON.stringify({ ...approved, decision: null }),
      JSON.stringify({ ...approved, examples: [approved.examples[0], approved.examples[0]] }),
      JSON.stringify({ ...approved, examples: [null, approved.examples[1]] }),
      JSON.stringify({ ...approved, detail: 'Another topic' }),
    ]) {
      records[0].reviewState = reviewState;
      expect(await run()).toMatchObject({ questions: [{ detail: 'Access' }] });
      expect(await run(facebook)).toEqual({ error: 'changed' });
      expect(records[0].reviewState).toBe(reviewState);
    }
  });

  it('does not present or overwrite a damaged answer', async () => {
    const { run, records } = fixture();
    await run(facebook);
    const pending = question(await run(call));
    const { id, version } = question(await run({ op: 'approve', id: pending.id, version: pending.version }));
    const answer = { op: 'answer', id, version, value: '0' } as const;
    await run(answer);
    records[1].reviewState = JSON.stringify({ answer: 'invented', version });
    expect(question(await run()).answer).toBeUndefined();
    expect(await run(answer)).toEqual({ error: 'changed' });
  });

  it('keeps dismissed examples without turning them into questions', async () => {
    const { run } = fixture();
    await run(facebook);
    const { id, version } = question(await run(call));
    const dismissed = question(await run({ op: 'dismiss', id, version }));
    expect(await run({ op: 'approve', id, version: dismissed.version })).toEqual({ error: 'invalid' });
    expect(question(await run())).toMatchObject({ state: 'dismissed', examples: dismissed.examples });
  });

  it('blocks restricted seats, relinked listings and mismatched types', async () => {
    const { api, property, records } = fixture();
    const request = { listingId, propertyId: property.id, propertyType: 'SHOP', command: facebook };
    for (const viewer of [NO_ACCESS, { ...admin, canUpdate: (id: string) => id !== TYPE_QUESTION.object }]) {
      expect(await typeQuestions(api, viewer, 'operator', request, now)).toEqual({ error: 'access' });
    }
    for (const patch of [{ propertyType: 'APARTMENT' }, { propertyId: 'previous-property' }]) {
      expect(await typeQuestions(api, admin, 'operator', { ...request, ...patch }, now)).toEqual({ error: 'changed' });
      expect(await typeQuestions(api, admin, 'operator', { ...request, ...patch, command: { op: 'read' } }, now)).toEqual({ error: 'changed' });
    }
    expect(records).toEqual([]);
  });
});
