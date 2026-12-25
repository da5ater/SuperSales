import { describe, expect, it } from 'vitest';

import { type FamilyResult } from 'src/family-intake/contract';
import { type Api } from 'src/family-intake/inbox';
import { familyIntake } from 'src/family-intake/review';
import { MEDIA } from 'src/ids';
import { NO_ACCESS } from 'src/roles/viewer';

const viewer = { canRead: () => true, canUpdate: () => true, canReadField: () => true, canUpdateField: () => true };
const first = (result: FamilyResult) => {
  if (!result.ok) throw new Error(result.reason);
  expect(result.items).toHaveLength(1);
  return result.items[0];
};
const facts = { floor: 0, price: 1_600_000, sizeM2: 125 };
const updatedAt = '2026-01-01T00:00:00.000Z';

const fixture = () => {
  const events: unknown[] = [];
  const marks: Record<string, unknown>[] = [];
  const listings = ['a', 'b'].map((id) => ({
    id, name: id, updatedAt, askingPrice: null,
    property: { id: 'flat-' + id, propertyType: 'APARTMENT', updatedAt, floor: null, sizeM2: null },
  }));
  const media = ['audio', '1', '2', '3', '4', '5', '6'].map((id) => ({
    id, updatedAt, kind: id === 'audio' ? 'VOICE_NOTE' : 'PHOTO', listingId: null, propertyId: null,
    file: [{ fileId: id, url: 'file-' + id }], thumbnail: [{ url: 'thumb-' + id }],
  }));
  const message = (messageId: string, text: string, kind = 'text', listingIds = ['a'], source = 'dad', conversationId = 'chat', subjectId = 'thread') => {
    events.unshift({
      occurredAt: new Date(Date.parse(updatedAt) + events.length * 1000).toISOString(), subjectId,
      payload: { conversationId, messageId, text, sender: source === 'dad' ? 'بابا' : 'وسيط', source, listingIds, kind, mediaId: kind === 'text' ? undefined : messageId },
    });
  };
  const rows: Record<string, { id: unknown }[] | Record<string, unknown>[]> = {
    listings, properties: listings.map((row) => row.property), medias: media, decisionMarks: marks,
  };
  const api: Api = {
    readAll: async <T>() => [...events] as T[],
    readWhereIn: async <T>(table: string, _fields: string, key: string, ids: readonly string[]) =>
      structuredClone(rows[table].filter((row) => ids.includes(String(Reflect.get(row, key))))) as T[],
    createMany: async (_type, _plural, data) => marks.push(...structuredClone(data)) && data.length,
    updateByValue: async (_type, plural, changes, data, guard) => {
      for (const { id, value } of changes) {
        const row = rows[plural[0].toLowerCase() + plural.slice(1)].find((entry) => entry.id === id);
        if (!row) throw new Error('missing record');
        const floor = guard?.match(/floor: \{ eq: (\d+)/)?.[1];
        if (floor && Reflect.get(row, 'floor') !== Number(floor)) return 0;
        Object.assign(row, data(value));
      }
      return changes.length;
    },
  };
  const read = async () => first(await familyIntake(api, viewer, { action: 'read' }));
  return { message, read, api, media, listings, marks };
};

describe('family intake', () => {
  it('keeps private files detached until the operator picks a candidate and confirms the corrected facts', async () => {
    const { api, message, media, listings, read } = fixture();
    for (const id of ['4', '3', '5', '3', '1', '6', '2']) message(id, '', 'photo', ['a', 'b']);
    message('audio', 'شقة ١٢٠ متر بسعر ١٥٠٠٠٠٠ جنيه', 'voice', ['a', 'b']);
    const item = await read();
    expect(item.question?.text).toBe('تقصد أنهي شقة؟');
    expect(item.proposed).toEqual({ sizeM2: 120, price: 1_500_000, floor: null });
    expect(item.evidence.map((entry) => entry.url)).toEqual(['thumb-4', 'thumb-3', 'thumb-5', 'thumb-1', 'thumb-6', 'thumb-2', 'file-audio']);
    const command = { action: 'confirm', id: item.id, version: item.version, listingId: '', facts } as const;
    expect(await familyIntake(api, viewer, command)).toEqual({ ok: false, reason: 'invalid' });
    expect(media.every((row) => row.listingId === null)).toBe(true);
    const saved = first(await familyIntake(api, viewer, { ...command, listingId: 'b' }));
    expect(saved.confirmed).toBe(true);
    expect(saved.candidates).toEqual([{ listingId: 'b', name: 'b', propertyId: 'flat-b', current: facts }]);
    expect(media.every((row) => row.listingId === 'b' && row.propertyId === 'flat-b')).toBe(true);
    expect(listings[0].property.floor).toBeNull();
    expect(await familyIntake(api, viewer, { ...command, listingId: 'a' })).toEqual({ ok: false, reason: 'changed' });
  });

  it('keeps both approved questions when the family identifies the flat', async () => {
    const { api, message, read, marks } = fixture();
    const authorize = async () => {
      const { id, version, question } = await read();
      expect(question?.authorized).toBe(false);
      const item = first(await familyIntake(api, viewer, { action: 'authorize', id, version }));
      expect(item.question?.authorized).toBe(true);
    };
    message('audio', 'شقة ١٢٠ متر بسعر ١٥٠٠٠٠٠ جنيه', 'voice', ['a', 'b']);
    await authorize();
    message('choice', 'a');
    await authorize();
    expect(marks.map((mark) => JSON.parse(String(mark.version)))).toMatchObject([
      { transport: 'test', recipient: 'بابا', text: 'تقصد أنهي شقة؟', listingIds: ['a', 'b'] },
      { transport: 'test', recipient: 'بابا', text: 'الشقة في الدور الكام؟', listingIds: ['a'] },
    ]);
    expect(marks[0].id).not.toBe(marks[1].id);
    marks.reverse();
    expect((await read()).question?.authorized).toBe(true);
  });

  it('logs only an authorized test question and keeps each broker reply separate from the verified floor', async () => {
    const { api, message, read, marks, listings } = fixture();
    message('audio', 'شقة ١٢٠ متر بسعر ١٥٠٠٠٠٠ جنيه', 'voice');
    let item = await read();
    expect(marks).toHaveLength(0);
    expect(item.question).toEqual({ recipient: 'بابا', text: 'الشقة في الدور الكام؟', authorized: false });
    const act = async (action: 'authorize' | 'defer' | 'reject' | 'accept') =>
      first(await familyIntake(api, viewer, { action, id: item.id, version: item.version }));
    item = await act('authorize');
    expect(item.question?.authorized).toBe(true);
    expect(JSON.parse(String(marks[0].version))).toMatchObject({ recipient: 'بابا', text: 'الشقة في الدور الكام؟', transport: 'test', listingIds: ['a'] });
    message('reply', 'الدور التالت');
    message('reply', 'الدور التالت');
    item = await read();
    expect(item.question).toBeNull();
    expect(item.proposed.floor).toBe(3);
    item = first(await familyIntake(api, viewer, { action: 'confirm', listingId: 'a', id: item.id, version: item.version, facts: { ...facts, floor: 3 } }));
    message('outside', 'الدور الخامس', 'text', ['a'], 'broker');
    item = await read();
    expect(item.conflict).toEqual({ floor: 5, status: 'pending' });
    item = await act('defer');
    expect(item.conflict?.status).toBe('deferred');
    item = await act('reject');
    expect(item.conflict?.status).toBe('rejected');
    expect(listings[0].property.floor).toBe(3);
    message('second', 'الدور السابع', 'text', ['a'], 'broker');
    item = await read();
    item = await act('accept');
    expect(item.candidates[0].current.floor).toBe(7);
    expect(item.proposed.floor).toBe(3);
    expect(item.evidence.map((entry) => entry.messageId)).toEqual(['audio', 'reply', 'outside', 'second']);
  });

  it('keeps broker evidence without letting it choose or hide the family flat', async () => {
    const { message, read } = fixture();
    message('dad', 'الدور التالت', 'text', ['a', 'b']);
    message('outside', 'الدور الخامس', 'text', ['b'], 'broker');
    const ambiguous = await read();
    expect(ambiguous.candidates.map((row) => row.listingId)).toEqual(['a', 'b']);
    expect(ambiguous.question?.text).toBe('تقصد أنهي شقة؟');
    message('choice', 'a');
    const resolved = await read();
    expect(resolved.candidates.map((row) => row.listingId)).toEqual(['a']);
    expect(resolved.evidence[1]).toMatchObject({ source: 'broker', text: 'الدور الخامس' });
    expect(resolved.conflict).toBeNull();
  });

  it.each(['reject', 'defer'] as const)('allows %s after an interrupted broker acceptance', async (action) => {
    const { message, read, api, marks } = fixture();
    message('dad', 'أرضي');
    const { id, version } = await read();
    first(await familyIntake(api, viewer, { action: 'confirm', listingId: 'a', id, version, facts }));
    message('outside', 'الدور الخامس', 'text', ['a'], 'broker');
    const write = api.updateByValue;
    api.updateByValue = async (type, plural, changes, data, guard) => {
      if (type === 'Property' || action === 'defer') throw new Error('interrupted');
      return write(type, plural, changes, data, guard);
    };
    expect(await familyIntake(api, viewer, { action: 'accept', id, version: (await read()).version })).toEqual({ ok: false, reason: 'failed' });
    api.updateByValue = write;
    if (action === 'defer') {
      const claim = marks.find((row) => row.name === 'family.conflict.thread');
      if (!claim) throw new Error('Missing broker claim');
      const active = await read();
      expect(await familyIntake(api, viewer, { action, id, version: active.version })).toEqual({ ok: false, reason: 'changed' });
      claim.version = JSON.stringify({ ...JSON.parse(String(claim.version)), at: new Date(0).toISOString() });
      message('later', 'الدور السابع', 'text', ['a'], 'broker');
    }
    const item = first(await familyIntake(api, viewer, { action, id, version: (await read()).version }));
    expect(item.conflict).toEqual(action === 'reject' ? { floor: 5, status: 'rejected' } : { floor: 7, status: 'deferred' });
    expect(item.candidates[0].current.floor).toBe(0);
  });

  it('records acceptance when the floor write succeeds but its response is lost', async () => {
    const { message, read, api } = fixture();
    message('dad', 'أرضي');
    const { id, version } = await read();
    first(await familyIntake(api, viewer, { action: 'confirm', listingId: 'a', id, version, facts }));
    message('outside', 'الدور الخامس', 'text', ['a'], 'broker');
    const write = api.updateByValue;
    api.updateByValue = async (type, plural, changes, data, guard) => {
      const count = await write(type, plural, changes, data, guard);
      if (type === 'Property') throw new Error('lost response');
      return count;
    };
    await familyIntake(api, viewer, { action: 'accept', id, version: (await read()).version });
    const item = await read();
    expect(item.conflict).toEqual({ floor: 5, status: 'accepted' });
    expect(item.candidates[0].current.floor).toBe(5);
  });

  it('stops asking after a ground-floor reply even when rooms are unknown', async () => {
    const { message, read, listings } = fixture();
    message('audio', 'شقة ١٢٠ متر بسعر ١٥٠٠٠٠٠ جنيه', 'voice');
    expect((await read()).question?.text).toBe('الشقة في الدور الكام؟');
    message('reply', '٠');
    expect(await read()).toMatchObject({ proposed: { floor: 0 }, question: null });
    expect(listings[0].property.floor).toBeNull();
  });

  it.each(['SHOP', 'AGRICULTURAL_LAND', 'HOUSE'])('withdraws the apartment question after a switch to %s', async (type) => {
    const { api, message, read, listings, marks } = fixture();
    message('audio', 'شقة ١٢٠ متر بسعر ١٥٠٠٠٠٠ جنيه', 'voice');
    const { id, version, question } = await read();
    expect(question?.text).toBe('الشقة في الدور الكام؟');
    listings[0].property.propertyType = type;
    expect(await familyIntake(api, viewer, { action: 'read' })).toMatchObject({ ok: true, items: [] });
    expect(await familyIntake(api, viewer, { action: 'authorize', id, version })).toEqual({ ok: false, reason: 'changed' });
    expect(marks).toHaveLength(0);
  });

  it('uses the known floor when interpreting an area reply', async () => {
    const { message, listings, read } = fixture();
    Object.assign(listings[0].property, { floor: 0 });
    message('reply', '٤٥');
    expect((await read()).proposed).toEqual({ floor: 0, sizeM2: 45, price: null });
  });

  it('limits all evidence to the same conversation and shared candidates', async () => {
    const { message, read, api } = fixture();
    message('1', '', 'photo', ['b']);
    message('audio', '', 'voice', ['a', 'b']);
    expect((await read()).candidates.map((row) => row.listingId)).toEqual(['b']);
    message('reply', '٣', 'text', ['b'], 'dad', 'other');
    expect(await familyIntake(api, viewer, { action: 'read' })).toMatchObject({ items: [] });
  });

  it('keeps unrelated offers and their files separate in one conversation', async () => {
    const { message, api, media } = fixture();
    message('1', '', 'photo');
    message('2', '', 'photo', ['b'], 'dad', 'chat', 'other');
    message('audio', '', 'voice', ['b']);
    const item = first(await familyIntake(api, viewer, { action: 'read' }));
    expect(item.id).toBe('other');
    first(await familyIntake(api, viewer, { action: 'confirm', listingId: 'b', id: item.id, version: item.version, facts }));
    expect(media.filter((row) => row.listingId).map((row) => row.id)).toEqual(['2']);
  });

  it('requires confirmation of late photos without replaying facts', async () => {
    const { message, read, api, media, listings } = fixture();
    message('audio', 'الدور التالت', 'voice');
    const confirm = async () => {
      const { id, version } = await read();
      return first(await familyIntake(api, viewer, { action: 'confirm', listingId: 'a', id, version, facts }));
    };
    expect((await confirm()).confirmed).toBe(true);
    Object.assign(listings[0].property, { floor: 7 });
    message('1', '', 'photo');
    expect(await read()).toMatchObject({ confirmed: false, proposed: { floor: 7 } });
    expect(media[1].listingId).toBeNull();
    expect((await confirm()).confirmed).toBe(true);
    expect(listings[0].property.floor).toBe(7);
    expect(media[1].listingId).toBe('a');
  });

  it.each(['Property', 'Media'])('restores facts and allows immediate retry on a stale %s', async (stale) => {
    const { message, read, api, listings } = fixture();
    message('1', '', 'photo');
    const confirm = async () => {
      const { id, version } = await read();
      return familyIntake(api, viewer, { action: 'confirm', listingId: 'a', id, version, facts });
    };
    const write = api.updateByValue;
    api.updateByValue = async (type, plural, changes, data, guard) =>
      type === stale ? 0 : write(type, plural, changes, data, guard);
    expect(await confirm()).toEqual({ ok: false, reason: 'changed' });
    expect(listings[0]).toMatchObject({ askingPrice: null, property: { floor: null, sizeM2: null } });
    api.updateByValue = write;
    expect(first(await confirm()).confirmed).toBe(true);
  });

  it('rejects a file claimed by two offers', async () => {
    const { api, message } = fixture();
    message('1', '', 'photo');
    message('1', '', 'photo', ['a'], 'dad', 'chat', 'other');
    expect(await familyIntake(api, viewer, { action: 'read' })).toMatchObject({ items: [] });
  });

  it.each(['Property', 'Media'])('recovers after interruption before writing %s', async (interrupted) => {
    const { api, message, listings, media, read } = fixture();
    message('1', '', 'photo');
    const item = await read();
    const command = { action: 'confirm', listingId: 'a', id: item.id, version: item.version, facts } as const;
    const write = api.updateByValue;
    let interrupt = true;
    api.updateByValue = async (type, plural, changes, data, guard) => {
      if (interrupt && type === interrupted) {
        interrupt = false;
        Object.assign(listings[0].property, { floor: 8 });
        throw new Error('interrupted');
      }
      return write(type, plural, changes, data, guard);
    };
    expect(await familyIntake(api, viewer, command)).toEqual({ ok: false, reason: 'failed' });
    expect(listings[0]).toMatchObject({ askingPrice: null, property: { floor: 8, sizeM2: null } });
    expect(media[1].listingId).toBeNull();
    expect(await familyIntake(api, viewer, command)).toEqual({ ok: false, reason: 'changed' });
    const version = (await read()).version;
    const retry = first(await familyIntake(api, viewer, { ...command, version, facts: { ...facts, floor: 8 } }));
    expect(retry.confirmed).toBe(true);
    expect(retry.candidates[0].current.floor).toBe(8);
  });

  it.each([
    { lost: 'Listing', newerFloor: null, newerSize: null },
    { lost: 'Property', newerFloor: null, newerSize: null },
    { lost: 'Property', newerFloor: 8, newerSize: null },
    { lost: 'Property', newerFloor: null, newerSize: 134 },
  ])('recovers a lost $lost response with newer floor $newerFloor or area $newerSize', async ({ lost, newerFloor, newerSize }) => {
    const { api, message, read, listings } = fixture();
    message('dad', 'أرضي');
    const { id, version } = await read();
    const write = api.updateByValue;
    api.updateByValue = async (type, plural, changes, data, guard) => {
      const count = await write(type, plural, changes, data, guard);
      if (type === lost) {
        api.updateByValue = write;
        if (newerFloor !== null) Object.assign(listings[0].property, { floor: newerFloor });
        if (newerSize !== null) Object.assign(listings[0].property, { sizeM2: newerSize });
        throw new Error('lost response');
      }
      return count;
    };
    const command = { action: 'confirm', listingId: 'a', id, version, facts } as const;
    expect(await familyIntake(api, viewer, command)).toEqual({ ok: false, reason: 'failed' });
    const item = await read();
    expect(item.confirmed).toBe(false);
    expect(item.candidates[0].current).toEqual({ price: null, floor: newerFloor, sizeM2: newerSize });
    expect(await familyIntake(api, viewer, command)).toEqual({ ok: false, reason: 'changed' });
  });

  it.each([true, false])('preserves confirmed facts after a lost response with mark readable = %s', async (readable) => {
    const { api, message, read } = fixture();
    message('dad', 'أرضي');
    const { id, version } = await read();
    const write = api.updateByValue;
    const lookup = api.readWhereIn;
    api.updateByValue = async (type, plural, changes, data, guard) => {
      const count = await write(type, plural, changes, data, guard);
      if (type === 'DecisionMark') {
        if (!readable) api.readWhereIn = async () => { throw new Error('offline'); };
        throw new Error('lost response');
      }
      return count;
    };
    await familyIntake(api, viewer, { action: 'confirm', listingId: 'a', id, version, facts });
    api.readWhereIn = lookup;
    const item = await read();
    expect(item.confirmed).toBe(true);
    expect(item.candidates[0].current).toEqual(facts);
  });

  it('pins a partially attached batch to its original property on retry', async () => {
    const { api, message, media, read } = fixture();
    message('1', '', 'photo', ['a', 'b']);
    message('2', '', 'photo', ['a', 'b']);
    const write = api.updateByValue;
    api.updateByValue = async (type, plural, changes, data, guard) =>
      write(type, plural, type === 'Media' ? changes.slice(0, 1) : changes, data, guard);
    const { id, version } = await read();
    const command = { action: 'confirm', listingId: 'a', id, version, facts } as const;
    expect(await familyIntake(api, viewer, command)).toEqual({ ok: false, reason: 'changed' });
    const next = await read();
    expect(next.candidates.map((row) => row.listingId)).toEqual(['a']);
    expect(await familyIntake(api, viewer, { ...command, version: next.version, listingId: 'b' })).toEqual({ ok: false, reason: 'invalid' });
    expect(first(await familyIntake(api, viewer, { ...command, version: next.version })).confirmed).toBe(true);
    expect(media.slice(1, 3).map((row) => row.propertyId)).toEqual(['flat-a', 'flat-a']);
  });

  it('denies outsiders, hidden media and stale questions after a reply', async () => {
    const { api, message, read, marks } = fixture();
    message('audio', 'شقة ١٢٠ متر بسعر ١٥٠٠٠٠٠ جنيه', 'voice');
    const denied = { ok: false, reason: 'access' };
    expect(await familyIntake(api, NO_ACCESS, { action: 'read' })).toEqual(denied);
    expect(await familyIntake(api, { ...viewer, canReadField: (_, field) => field !== MEDIA.field.file }, { action: 'read' })).toEqual(denied);
    const { id, version } = await read();
    message('reply', 'أرضي');
    expect((await read()).question).toBeNull();
    expect(await familyIntake(api, viewer, { action: 'authorize', id, version })).toEqual({ ok: false, reason: 'changed' });
    expect(marks).toHaveLength(0);
  });
});
