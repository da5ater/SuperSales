import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { type OpsEventRow } from 'src/command-center/emit';
import { HELP } from 'src/realtor-line/answer';
import { parseQuestion } from 'src/realtor-line/ask';
import { answerInbound, type Env } from 'src/realtor-line/line';
import { type MediaApi, realtorMediaId } from 'src/realtor-line/media';
import { draftRecordIds, type PublishApi } from 'src/realtor-line/publish';
import { LISTING_FIELDS, MY_LISTING_FIELDS, OWNER_FIELDS, type ReadApi, WISH_FIELDS } from 'src/realtor-line/tools';

const NOW = new Date('2026-12-16T10:00:00Z');
const id = (n: number) => `a1a00000-0000-4000-8000-0000000b18${String(n).padStart(2, '0')}`;
const [ALI, BADR, OWNER, BUYER, AREA, CHEAP_A, CHEAP_B, DEAR, WISH] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(id);
const egp = (value: number) => ({ amountMicros: value * 1_000_000, currencyCode: 'EGP' });
const phones = (digits: string) => ({ primaryPhoneNumber: digits, primaryPhoneCallingCode: '+20', primaryPhoneCountryCode: 'EG', additionalPhones: [] });
const OWNER_NAME = { firstName: 'مالك', lastName: 'تجربة' };
const BUYER_NAME = { firstName: 'مشتري', lastName: 'سري' };
const OWNER_PHONE = '1099990083';
const BUYER_PHONE = '1099990084';
const flat = (listing: string, by: string, price: number) => ({
  id: listing,
  status: 'AVAILABLE',
  dealType: 'SALE',
  askingPrice: egp(price),
  listedAt: '2026-12-10T08:00:00Z',
  sourcedById: by,
  // The fake hands back every column, owner included: the code, not the selection, must keep it out.
  owner: { name: OWNER_NAME, phones: phones(OWNER_PHONE) },
  property: { propertyType: 'APARTMENT', areaId: AREA, sizeM2: 120, rooms: 3, street: 'شارع الجيش' },
});

// A Twenty with the rows above. It applies the filters the tools send, and logs every read.
const twenty = () => {
  const tables: Record<string, Record<string, unknown>[]> = {
    people: [
      { id: ALI, name: { firstName: 'وسيط', lastName: 'أ' }, brokerStatus: 'OUR_REALTOR', phones: phones('1099990081') },
      { id: BADR, name: { firstName: 'وسيط', lastName: 'ب' }, brokerStatus: 'OUR_REALTOR', phones: { ...phones('01099990099'), additionalPhones: [{ number: '1099990082', callingCode: '+20', countryCode: 'EG' }] } },
      { id: OWNER, name: OWNER_NAME, brokerStatus: null, phones: phones(OWNER_PHONE) },
    ],
    areas: [{ id: AREA, name: 'وسط البلد - دسوق (عينة)', medianPricePerM2: egp(14_000) }],
    listings: [flat(CHEAP_A, ALI, 1_500_000), flat(CHEAP_B, BADR, 1_800_000), flat(DEAR, ALI, 2_600_000)],
    wishes: [
      { id: WISH, status: 'ACTIVE', dealType: 'SALE', propertyTypes: ['APARTMENT'], budgetMin: egp(0), budgetMax: egp(2_000_000), buyer: { id: BUYER, name: BUYER_NAME, phones: phones(BUYER_PHONE) }, wishAreas: { edges: [{ node: { areaId: AREA } }] } },
    ],
    listingSeens: [{ listingId: CHEAP_A }, { listingId: CHEAP_A }],
    viewings: [{ listingId: CHEAP_A }],
    listingQuestions: [],
  };
  const reads: { plural: string; fields: string; filter: string }[] = [];
  const where = (filter: string) => (row: Record<string, unknown>) =>
    [...filter.matchAll(/(\w+): \{ eq: "?([\w.-]+)"? \}/g)].every(([, field, value]) => row[field] === value);
  let uploads = 0;
  const api: ReadApi & PublishApi & MediaApi = {
    readAll: vi.fn(async (plural: string, fields: string, filter = '{}') => {
      reads.push({ plural, fields, filter });
      return (tables[plural] ?? []).filter(where(filter)) as never;
    }),
    readWhereIn: vi.fn(async (plural: string, fields: string, field: string, values: readonly string[], extra = '') => {
      reads.push({ plural, fields, filter: `${field} in ${values.join(',')} ${extra}` });
      return (tables[plural] ?? []).filter((row) => values.includes(row[field] as string)).filter(where(extra)) as never;
    }),
    createMany: vi.fn(async (_singular: string, plural: string, rows: readonly Record<string, unknown>[]) => {
      const table = (tables[plural[0].toLowerCase() + plural.slice(1)] ??= []);
      if (rows.some((row) => table.some((existing) => existing.id === row.id))) throw new Error('A duplicate entry was detected');
      table.push(...rows);
      return rows.length;
    }),
    // Twenty's update with publish's guard: only rows with no listing yet.
    updateByValue: vi.fn(async (_singular: string, plural: string, changes: readonly { id: string }[], data: (value: never) => Record<string, unknown>) => {
      const hit = (tables[plural[0].toLowerCase() + plural.slice(1)] ?? []).filter((row) => changes.some((change) => change.id === row.id) && !row.listingId);
      for (const row of hit) Object.assign(row, data(true as never));
      return hit.length;
    }),
    uploadFile: vi.fn(async () => `file-${++uploads}`),
  };
  return { api, reads, tables };
};

const ENV: Env = { WA_REALTOR_PHONE_NUMBER_ID: '555', WA_ACCESS_TOKEN: 'secret-token', WA_GRAPH_URL: 'http://127.0.0.1:9', APP_URL: 'https://crm.example.com' };
const VOICE_ENV: Env = { ...ENV, VOICE_BASE_URL: 'http://127.0.0.1:9/v1', VOICE_API_KEY: 'voice-key', VOICE_MODEL: 'whisper-1' };

// What the fake speech-to-text hears in each voice note, by media id; a voice note not listed answers 500.
const TRANSCRIPTS: Record<string, string> = {
  '801': 'عندي شقة للبيع في وسط البلد ٢٠٠م ٤ أوض',
  '802': 'عندنا شقة ٣ أوض تحت ٢ مليون؟',
  '803': 'تمام',
};

// The line with a fake Twenty, an event table keyed by id, and a fake Graph API.
const line = (env: Env = ENV) => {
  const { api, reads, tables } = twenty();
  const events = new Map<string, OpsEventRow>();
  const sent: { url: string; to: string; body: string; auth: string }[] = [];
  const downloads: { url: string; auth: string }[] = [];
  const heard: { auth: string; model: unknown; language: unknown; name: string; type: string }[] = [];
  const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
    const auth = (init.headers as Record<string, string>).Authorization;
    if (url === 'http://127.0.0.1:9/v1/audio/transcriptions') {
      const form = init.body as FormData;
      const file = form.get('file') as File;
      heard.push({ auth, model: form.get('model'), language: form.get('language'), name: file.name, type: file.type });
      const said = TRANSCRIPTS[(await file.text()).replace('bytes of ', '')];
      return said === undefined ? new Response('{}', { status: 500 }) : Response.json({ text: said });
    }
    // Graph's media lookup, then the file it points at: each media id's bytes are its own, so no two collide.
    const lookup = url.match(/^http:\/\/127\.0\.0\.1:9\/(\d+)$/);
    if (lookup) {
      if (lookup[1] === '404') return new Response('{}', { status: 404 });
      const mimeType = lookup[1].startsWith('7') ? 'video/mp4' : lookup[1].startsWith('8') ? 'audio/ogg; codecs=opus' : 'image/jpeg';
      return Response.json({ id: lookup[1], url: `http://127.0.0.1:9/file/${lookup[1]}`, mime_type: mimeType, file_size: 4 });
    }
    if (url.startsWith('http://127.0.0.1:9/file/')) {
      downloads.push({ url, auth });
      return new Response(new TextEncoder().encode(`bytes of ${url.split('/').pop()!.replace(/^9/, '')}`));
    }
    const payload = JSON.parse(String(init.body));
    sent.push({ url, to: payload.to, body: payload.text.body, auth: (init.headers as Record<string, string>).Authorization });
    return new Response('{}', { status: 200 });
  });
  // The event table the line reads its drafts back from, as emit() writes it.
  const record = async (row: OpsEventRow) => {
    if (events.has(row.id)) return 0;
    events.set(row.id, row);
    (tables.opsEvents ??= []).push(row);
    return 1;
  };
  let clock = 0;
  // One webhook with one message of any type; `content` is its type and body, as Meta sends them.
  const post = (content: Record<string, unknown>, messageId: string, from = '201099990081', numberId = '555') =>
    answerInbound(
      { api, record, fetch: fetchImpl as unknown as typeof fetch, env, now: NOW },
      JSON.stringify({
        entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: numberId }, messages: [{ id: messageId, from, timestamp: String(NOW.getTime() / 1000 - 600 + clock++), ...content }] } }] }],
      }),
    );
  const ask = (text: string, from = '201099990081', messageId = `wamid.${text.length}${from}`, numberId = '555') =>
    post({ type: 'text', text: { body: text } }, messageId, from, numberId);
  return { ask, post, sent, downloads, heard, events, reads, tables, api };
};

const last = <TItem>(items: readonly TItem[]): TItem => items[items.length - 1];

// No name or phone of these people, nor the last four digits of the phone, anywhere in `text`.
const leaks = (text: string, person: { name: { firstName: string; lastName: string }; phone: string }) =>
  [person.name.firstName, person.name.lastName, person.phone, person.phone.slice(-4)].filter((part) => text.includes(part));

describe('the realtor line', () => {
  it('answers "3 rooms under 2M" with both cheap flats, and the owner only on the asker\'s own', async () => {
    const { ask, sent, events } = line();
    expect(await ask('عندنا شقة ٣ أوض تحت ٢ مليون؟')).toEqual({ ok: true, answered: 1, skipped: 0 });

    expect(sent).toHaveLength(1);
    const [{ url, to, body, auth }] = sent;
    expect([url, to, auth]).toEqual(['http://127.0.0.1:9/555/messages', '201099990081', 'Bearer secret-token']);
    expect(body).toContain(`https://crm.example.com/object/listing/${CHEAP_A}`);
    expect(body).toContain(`https://crm.example.com/object/listing/${CHEAP_B}`);
    expect(body).not.toContain(DEAR);
    // One owner line, right after Ali's own listing.
    expect(body.split('المالك:')).toHaveLength(2);
    const ownBlock = body.split('\n• ').find((block) => block.includes(CHEAP_A))!;
    expect(ownBlock).toContain(`مالك تجربة +20${OWNER_PHONE}`);
    expect(leaks(body.split('\n• ').find((block) => block.includes(CHEAP_B))!, { name: OWNER_NAME, phone: OWNER_PHONE })).toEqual([]);

    const [event] = events.values();
    expect(event).toMatchObject({ eventType: 'realtor.asked', subjectId: ALI, personId: ALI, payload: { kind: 'listings', tools: ['searchListings'], recordIds: [CHEAP_A, CHEAP_B], answered: true } });
    expect(leaks(JSON.stringify(event), { name: OWNER_NAME, phone: OWNER_PHONE })).toEqual([]);
  });

  // #114: a listing we checked (موثّق) is quoted first, with the day the owner last confirmed it.
  it('ranks a badged listing above a cheaper one and says موثّق with its confirmation day; a lapsed badge counts for nothing', async () => {
    const { ask, sent, tables } = line();
    const [cheapA, cheapB, dear] = tables.listings as Record<string, unknown>[];
    Object.assign(cheapB, { trustedUntil: '2027-01-09T08:00:00Z', lastConfirmedAt: '2026-12-10T08:00:00Z' });
    Object.assign(cheapA, { trustedUntil: '2026-12-15T08:00:00Z', lastConfirmedAt: '2026-11-15T08:00:00Z' });
    Object.assign(dear, { trustedUntil: '2027-01-09T08:00:00Z', lastConfirmedAt: '2026-12-10T08:00:00Z' });
    await ask('فيه شقق تحت ٢ مليون؟');

    const blocks = sent[0].body.split('\n• ');
    const order = [CHEAP_B, CHEAP_A].map((listing) => blocks.findIndex((block) => block.includes(listing)));
    expect(order[0]).toBeLessThan(order[1]);
    expect(blocks.find((block) => block.includes(CHEAP_B))).toContain('✓ موثّق، اتأكد 10 ديسمبر');
    expect(blocks.find((block) => block.includes(CHEAP_A))).not.toContain('موثّق');
    // The price filter still holds: a badge does not bring in a listing over the asked price.
    expect(sent[0].body).not.toContain(DEAR);
  });

  it('never shows another realtor\'s owner: Badr (on an additional phone) sees the owner on his flat only', async () => {
    const { ask, sent, reads } = line();
    await ask('فيه شقق تحت ٢ مليون؟', '201099990082');
    const block = (listing: string) => sent[0].body.split('\n• ').find((b) => b.includes(listing))!;
    expect(block(CHEAP_B)).toContain('المالك: مالك تجربة');
    expect(leaks(block(CHEAP_A), { name: OWNER_NAME, phone: OWNER_PHONE })).toEqual([]);
    // The owner query asked for Badr's listing only, guarded on Badr.
    expect(reads.filter((r) => r.fields === OWNER_FIELDS).map((r) => r.filter)).toEqual([`id in ${CHEAP_B} sourcedById: { eq: "${BADR}" }`]);
  });

  it('answers a wishes question with no buyer name or phone, in the reply or the event', async () => {
    const { ask, sent, events } = line();
    await ask('فيه طلبات على شقق في وسط البلد؟');
    expect(sent[0].body).toContain('فيه 1 طلب شغال');
    expect(sent[0].body).toContain('لحد 2 مليون');
    for (const text of [sent[0].body, JSON.stringify([...events.values()])]) expect(leaks(text, { name: BUYER_NAME, phone: BUYER_PHONE })).toEqual([]);
  });

  it('sends one reply and writes one event for a webhook retry of the same message', async () => {
    const { ask, sent, events } = line();
    expect((await ask('عندنا شقة؟', '201099990081', 'wamid.SAME')).answered).toBe(1);
    expect(await ask('عندنا شقة؟', '201099990081', 'wamid.SAME')).toEqual({ ok: true, answered: 0, skipped: 1 });
    expect([sent.length, events.size]).toEqual([1, 1]);
  });

  it('answers no one off the list, and nothing sent to another number', async () => {
    const { ask, sent, events } = line();
    await ask('عندنا شقة؟', `20${OWNER_PHONE}`);
    await ask('عندنا شقة؟', '201099990077');
    await ask('عندنا شقة؟', '201099990081', 'wamid.other', '777');
    expect([sent.length, events.size]).toEqual([0, 0]);
    const closed = line({ ...ENV, WA_REALTOR_PHONE_NUMBER_ID: '' });
    await closed.ask('عندنا شقة؟');
    expect(closed.sent).toHaveLength(0);
  });

  it('keeps the event when the send fails, and logs no token', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ask, sent, events } = line({ ...ENV, WA_GRAPH_URL: 'http://evil.example.com' });
    expect((await ask('عندنا شقة؟')).ok).toBe(true);
    expect([sent.length, events.size]).toEqual([0, 1]);
    expect(String(error.mock.calls[0])).not.toContain('secret-token');
    error.mockRestore();
  });

  it('helps with a question it cannot read, and reports the realtor\'s own listings', async () => {
    const { ask, sent, events } = line();
    await ask('صباح الخير');
    expect(sent[0].body).toBe(HELP);
    expect([...events.values()][0].payload).toMatchObject({ kind: 'unknown', tools: [], answered: false });
    await ask('ايه اخبار عروضي؟');
    expect(sent[1].body).toContain('عروضك (2)');
    expect(sent[1].body).toContain('شقة · وسط البلد - دسوق (عينة) · 120 م²: متاح، بقاله 6 يوم، اتفتح 2 مرة، 1 معاينة، 0 سؤال');
  });

  it('prices a street from three listings on it, and falls back to the area', async () => {
    const { ask, sent } = line();
    await ask('سعر المتر في شارع الجيش بكام؟');
    expect(sent[0].body).toContain('من 3 عرض، الثقة ضعيفة');
    expect(sent[0].body).toContain('والوسط 15 ألف');
    await ask('المتر بكام في شارع البحر في وسط البلد؟');
    expect(sent[1].body).toContain('حوالي 14 ألف');
  });
});

// Slice 2: a realtor adds a flat by text. The area is the probe one, so the same flat is the seeded CHEAP_A.
describe('adding a listing on the line', () => {
  const OWNER_NEW = '1099990085';
  const add = async (ask: ReturnType<typeof line>['ask'], prefix: string) => {
    await ask('عندي شقة للبيع في وسط البلد ٢٠٠م ٤ أوض', '201099990081', `wamid.${prefix}1`);
    await ask('الدور التاني لوكس مرخصة ب ٣ مليون', '201099990081', `wamid.${prefix}2`);
    return ask(`المالك سامي تجربة ٠${OWNER_NEW}`, '201099990081', `wamid.${prefix}3`);
  };

  it('collects the facts over messages, shows the card, and publishes on تمام with the realtor as sourcedBy', async () => {
    const { ask, sent, events, tables } = line();
    await add(ask, 'a');
    expect(sent.map((s) => s.body)).toHaveLength(3);
    expect(sent[0].body).toContain('فاضل: السعر المطلوب كام؟');
    expect(sent[1].body).toContain('فاضل: رقم المالك إيه؟');
    expect(sent[2].body).toContain('ملخص العرض');
    expect(await ask('تمام', '201099990081', 'wamid.a4')).toEqual({ ok: true, answered: 1, skipped: 0 });

    const ids = draftRecordIds('wamid.a1');
    expect(tables.listings.find((row) => row.id === ids.listing)).toMatchObject({ sourcedById: ALI, ownerId: ids.owner, status: 'AVAILABLE', propertyId: ids.property });
    expect(sent[3].body).toBe(`نزلت العرض: شقة · وسط البلد - دسوق (عينة) · 200 م²\n  https://crm.example.com/object/listing/${ids.listing}`);
    const listed = [...events.values()].find((row) => row.eventType === 'realtor.listed')!;
    expect(listed).toMatchObject({ subjectId: ids.listing, personId: ALI, listingId: ids.listing, payload: { sourcedById: ALI, ownerReused: false, channel: 'realtor_line' } });

    // Nothing of the owner in any reply, event line or the listed event.
    const visible = [...sent.map((s) => s.body), ...[...events.values()].map((row) => row.name), JSON.stringify(listed)].join('\n');
    for (const part of ['سامي', 'تجربة', OWNER_NEW, '0085', '٠٠٨٥']) expect(visible).not.toContain(part);
  });

  it('does nothing on a webhook retry of any step, the تمام included', async () => {
    const { ask, sent, tables } = line();
    await add(ask, 'b');
    await ask('تمام', '201099990081', 'wamid.b4');
    const before = [sent.length, tables.listings.length, tables.properties?.length, tables.people.length];
    for (const n of [1, 2, 3, 4]) expect(await ask('تمام', '201099990081', `wamid.b${n}`)).toEqual({ ok: true, answered: 0, skipped: 1 });
    expect([sent.length, tables.listings.length, tables.properties?.length, tables.people.length]).toEqual(before);
  });

  it('asks "same one?" for a flat we list, naming no owner, and links it on yes', async () => {
    const { ask, sent, tables } = line();
    await ask('عندي شقة للبيع في وسط البلد ١٢٠م ٣ أوض الدور التاني لوكس مرخصة ب ١٫٥ مليون', '201099990081', 'wamid.c1');
    await ask('رقم المالك ٠١٠٩٩٩٩٠٠٨٥', '201099990081', 'wamid.c2');
    expect(sent[1].body).toContain('هي دي نفس الشقة؟');
    expect(sent[1].body).toContain(`https://crm.example.com/object/listing/${CHEAP_A}`);
    expect(leaks(sent[1].body, { name: OWNER_NAME, phone: OWNER_PHONE })).toEqual([]);
    await ask('أيوه', '201099990081', 'wamid.c3');
    expect(sent[2].body).toContain('عندنا بالفعل');
    expect(tables.listings).toHaveLength(3);
  });

  it('answers a flat described with no add phrase as a search, and تمام with no draft as help', async () => {
    const { ask, sent, events } = line();
    await ask('شقة ١٢٠م وسط البلد ٣ أوض ٢ مليون', '201099990081', 'wamid.d1');
    expect(sent[0].body).toContain('لقيت');
    await ask('تمام', '201099990081', 'wamid.d2');
    expect(sent[1].body).toBe(HELP);
    expect([...events.values()].map((row) => row.eventType)).toEqual(['realtor.asked', 'realtor.asked']);
  });

  it('keeps no phone in a question it stores', async () => {
    const { ask, events } = line();
    await ask('المالك رقمه ٠١٠٩٩٩٩٠٠٨٥ عندنا شقة؟', '201099990081', 'wamid.e1');
    expect(JSON.stringify([...events.values()])).not.toMatch(/0085|٠٠٨٥/);
  });
});

// Slice 3: photos, videos and a pin while adding. Each media id's file is its own bytes, so none is a duplicate.
describe('photos, video and a pin on the line', () => {
  const photo = (mediaId: string, caption?: string) => ({ type: 'image', image: { id: mediaId, mime_type: 'image/jpeg', ...(caption ? { caption } : {}) } });
  const PIN = { type: 'location', location: { latitude: 31.1311, longitude: 30.6461, name: 'محل ما', address: 'عنوان ما' } };

  it('ends a scripted chat of text, 5 photos and a pin in a listing with the photos internal on it and its property', async () => {
    const { ask, post, sent, tables, downloads } = line();
    await ask('عندي شقة للبيع في وسط البلد ٢٠٠م ٤ أوض', '201099990081', 'wamid.m1');
    for (const n of [1, 2, 3, 4, 5]) expect((await post(photo(`10${n}`), `wamid.p${n}`)).answered).toBe(1);
    await post(PIN, 'wamid.pin');
    await ask('الدور التاني لوكس مرخصة ب ٣ مليون', '201099990081', 'wamid.m2');
    await ask('المالك سامي تجربة ٠1099990085', '201099990081', 'wamid.m3');
    const card = last(sent).body;
    expect(card).toContain('ملخص العرض');
    expect(card).toContain('• الصور: 5');
    expect(card).toContain('• الموقع: متسجل على الخريطة');
    expect(sent[1].body).toContain('• صورة');
    await ask('تمام', '201099990081', 'wamid.m4');

    const ids = draftRecordIds('wamid.m1');
    expect(tables.listings.find((row) => row.id === ids.listing)).toMatchObject({ sourcedById: ALI, status: 'AVAILABLE' });
    expect(tables.properties.find((row) => row.id === ids.property)).toMatchObject({ latitude: 31.1311, longitude: 30.6461 });
    expect(tables.medias).toHaveLength(5);
    for (const media of tables.medias) {
      expect(media).toMatchObject({ kind: 'PHOTO', stage: 'RAW', visibility: 'INTERNAL', listingId: ids.listing, propertyId: ids.property });
    }
    expect(tables.medias.map((media) => media.id).sort()).toEqual([1, 2, 3, 4, 5].map((n) => realtorMediaId(`wamid.p${n}`)).sort());
    // The file is fetched with the line's token, and nothing of it goes into a reply.
    expect(downloads.every((download) => download.auth === 'Bearer secret-token')).toBe(true);
  });

  it('opens a draft from a photo alone, reads its caption as facts, and stores a video', async () => {
    const { post, sent, events, tables } = line();
    await post(photo('201', 'شقة للبيع في وسط البلد ٢٠٠م'), 'wamid.q1');
    const [opened] = [...events.values()];
    expect(opened.payload).toMatchObject({ step: 'opened', draftId: 'wamid.q1', delta: { propertyType: 'APARTMENT', sizeM2: 200 }, media: [{ id: realtorMediaId('wamid.q1'), kind: 'PHOTO' }] });
    expect(sent[0].body).toContain('فاضل: السعر المطلوب كام؟');
    await post({ type: 'video', video: { id: '7001', mime_type: 'video/mp4' } }, 'wamid.q2');
    expect(tables.medias.map((media) => media.kind)).toEqual(['PHOTO', 'VIDEO']);
    expect(sent[1].body).toContain('• فيديو');
  });

  it('stores a photo once on a webhook retry, and says so when a photo is already on file or never arrives', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ask, post, sent, tables, api } = line();
    await ask('عندي شقة للبيع', '201099990081', 'wamid.r1');
    await post(photo('301'), 'wamid.r2');
    expect(await post(photo('301'), 'wamid.r2')).toEqual({ ok: true, answered: 0, skipped: 1 });
    expect([tables.medias.length, (api.uploadFile as ReturnType<typeof vi.fn>).mock.calls.length]).toEqual([1, 1]);
    // The same picture again once it is on a listing: its checksum is on file.
    tables.medias[0].listingId = CHEAP_A;
    await post(photo('301'), 'wamid.r3');
    expect(last(sent).body).toContain('الملف ده عندنا قبل كده');
    await post(photo('404'), 'wamid.r4');
    expect(last(sent).body).toContain('الملف موصلنيش، ابعته تاني.');
    expect(tables.medias).toHaveLength(1);
    expect(String(error.mock.calls)).not.toContain('secret-token');
    error.mockRestore();
  });

  it('shows the card again when a photo comes after it, and publishes the files on the card shown', async () => {
    const { ask, post, sent, tables } = line();
    await ask('عندي شقة للبيع في وسط البلد ٢٠٠م ٤ أوض الدور التاني لوكس مرخصة ب ٣ مليون', '201099990081', 'wamid.s1');
    await ask('المالك ٠1099990085', '201099990081', 'wamid.s2');
    expect(last(sent).body).not.toContain('الصور');
    await post(photo('401'), 'wamid.s3');
    expect(last(sent).body).toContain('• الصور: 1');
    await ask('تمام', '201099990081', 'wamid.s4');
    expect(tables.medias[0]).toMatchObject({ listingId: draftRecordIds('wamid.s1').listing });
  });

  it('takes a photo left loose by a cancelled draft into the next one, and publishes it', async () => {
    const { ask, post, tables } = line();
    await ask('عندي شقة للبيع', '201099990081', 'wamid.u1');
    await post(photo('601'), 'wamid.u2');
    await ask('الغي', '201099990081', 'wamid.u3');
    await ask('عندي شقة للبيع في وسط البلد ٢٠٠م ٤ أوض الدور التاني لوكس مرخصة ب ٣ مليون', '201099990081', 'wamid.u4');
    await post(photo('601'), 'wamid.u5');
    await ask('المالك ٠1099990085', '201099990081', 'wamid.u6');
    await ask('تمام', '201099990081', 'wamid.u7');
    expect(tables.medias).toHaveLength(1);
    expect(tables.medias[0]).toMatchObject({ id: realtorMediaId('wamid.u2'), listingId: draftRecordIds('wamid.u4').listing });
  });

  it('leaves a media someone already put on a listing where it is', async () => {
    const { ask, post, tables } = line();
    await ask('عندي شقة للبيع في وسط البلد ٢٠٠م ٤ أوض الدور التاني لوكس مرخصة ب ٣ مليون', '201099990081', 'wamid.t1');
    await post(photo('501'), 'wamid.t2');
    tables.medias[0].listingId = CHEAP_A;
    await ask('المالك ٠1099990085', '201099990081', 'wamid.t3');
    await ask('تمام', '201099990081', 'wamid.t4');
    expect(tables.medias[0].listingId).toBe(CHEAP_A);
  });
});

// Slice 4: a voice note is transcribed and read as the text it said.
describe('voice notes on the line', () => {
  const voice = (mediaId: string) => ({ type: 'audio', audio: { id: mediaId, mime_type: 'audio/ogg; codecs=opus', voice: true } });
  const photo = (mediaId: string) => ({ type: 'image', image: { id: mediaId, mime_type: 'image/jpeg' } });

  it('ends a scripted chat of a voice note, Arabic text and 5 photos in a ready listing, the photos internal', async () => {
    const { ask, post, sent, events, tables, heard } = line(VOICE_ENV);
    expect((await post(voice('801'), 'wamid.v1')).answered).toBe(1);
    expect(sent[0].body.startsWith(`سمعت: «${TRANSCRIPTS['801']}»\n`)).toBe(true);
    expect(sent[0].body).toContain('فاضل: ');
    expect([...events.values()][0].payload).toMatchObject({ step: 'opened', draftId: 'wamid.v1', voice: true, delta: { propertyType: 'APARTMENT', sizeM2: 200, rooms: 4 } });
    // The key and the model go to the service, with the file named for its format.
    expect(heard).toEqual([{ auth: 'Bearer voice-key', model: 'whisper-1', language: 'ar', name: 'voice.ogg', type: 'audio/ogg; codecs=opus' }]);

    for (const n of [1, 2, 3, 4, 5]) await post(photo(`10${n}`), `wamid.vp${n}`);
    await ask('الدور التاني لوكس مرخصة ب ٣ مليون', '201099990081', 'wamid.v2');
    await ask('المالك سامي تجربة ٠1099990085', '201099990081', 'wamid.v3');
    expect(last(sent).body).toContain('• الصور: 5');
    // تمام said by voice publishes too.
    await post(voice('803'), 'wamid.v4');
    expect(last(sent).body).toContain('نزلت العرض');

    const ids = draftRecordIds('wamid.v1');
    expect(tables.listings.find((row) => row.id === ids.listing)).toMatchObject({ sourcedById: ALI, status: 'AVAILABLE', ownerId: ids.owner });
    expect(tables.medias).toHaveLength(5);
    for (const media of tables.medias) expect(media).toMatchObject({ kind: 'PHOTO', visibility: 'INTERNAL', listingId: ids.listing });
  });

  it('answers a question asked by voice, and keeps the transcript on its event', async () => {
    const { post, sent, events, heard } = line(VOICE_ENV);
    await post(voice('802'), 'wamid.v5');
    // A webhook retry of it is neither transcribed nor answered again.
    expect(await post(voice('802'), 'wamid.v5')).toEqual({ ok: true, answered: 0, skipped: 1 });
    expect([sent.length, heard.length]).toEqual([1, 1]);
    expect(sent[0].body).toContain(`https://crm.example.com/object/listing/${CHEAP_A}`);
    expect(sent[0].body.startsWith('سمعت: «')).toBe(true);
    expect([...events.values()][0]).toMatchObject({ eventType: 'realtor.asked', payload: { kind: 'listings', question: TRANSCRIPTS['802'], voice: 'heard', answered: true } });
  });

  it('asks for text when voice is not set up or not heard, once per message, and logs no key', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const off = line();
    await off.post(voice('801'), 'wamid.v6');
    expect(off.sent[0].body).toBe('الرسايل الصوتية لسه مش شغالة على الخط. اكتبها كتابة لو سمحت.');
    expect(off.heard).toHaveLength(0);
    expect([...off.events.values()][0].payload).toMatchObject({ question: '', answered: false, voice: 'off' });

    const { post, sent, events, heard } = line(VOICE_ENV);
    // 899 has no transcript: the service answers 500. 404 never downloads.
    for (const [mediaId, messageId] of [['899', 'wamid.v7'], ['404', 'wamid.v8']]) {
      await post(voice(mediaId), messageId);
      expect(last(sent).body).toBe('مسمعتش الرسالة الصوتية كويس. ابعتها تاني أو اكتبها.');
    }
    expect([...events.values()].map((event) => event.payload)).toEqual([
      expect.objectContaining({ messageId: 'wamid.v7', question: '', answered: false, voice: 'unheard' }),
      expect.objectContaining({ messageId: 'wamid.v8', question: '', answered: false, voice: 'unheard' }),
    ]);
    expect(heard).toHaveLength(1);
    // A retry is not transcribed again.
    expect(await post(voice('899'), 'wamid.v7')).toEqual({ ok: true, answered: 0, skipped: 1 });
    expect([sent.length, heard.length]).toEqual([2, 1]);
    expect(String(error.mock.calls)).not.toMatch(/voice-key|secret-token/);
    error.mockRestore();
  });

  it('never sends the key to a plain-http service off this machine', async () => {
    const { post, sent, heard } = line({ ...VOICE_ENV, VOICE_BASE_URL: 'http://stt.example.com/v1' });
    await post(voice('801'), 'wamid.v9');
    expect(heard).toHaveLength(0);
    expect(sent[0].body).toContain('مش شغالة');
  });
});

describe('parseQuestion', () => {
  const areas = [{ id: AREA, name: 'وسط البلد - دسوق (عينة)' }];
  it('reads the filters of a listings question, Arabic digits and all', () => {
    expect(parseQuestion('عندنا شقة ٣ أوض تحت ٢ مليون؟', areas)).toEqual({ kind: 'listings', dealType: null, propertyTypes: ['APARTMENT'], areaIds: [], rooms: 3, priceMin: null, priceMax: 2_000_000 });
    expect(parseQuestion('محل للايجار في وسط البلد فوق 5 الاف', areas)).toMatchObject({ kind: 'listings', dealType: 'RENT', propertyTypes: ['SHOP'], areaIds: [AREA], priceMin: 5_000, priceMax: null });
    expect(parseQuestion('شقة اوضتين من ١ ل ١.٥ مليون', areas)).toMatchObject({ rooms: 2, priceMin: 1_000_000, priceMax: 1_500_000 });
  });

  it('tells the four kinds apart', () => {
    expect(parseQuestion('مين عايز ارض؟', areas)).toMatchObject({ kind: 'wishes' });
    expect(parseQuestion('سعر المتر في شارع الجيش؟', areas)).toEqual({ kind: 'price', street: 'الجيش', areaIds: [] });
    expect(parseQuestion('اخبار شققي ايه', areas)).toEqual({ kind: 'mine' });
    expect(parseQuestion('ازيك', areas)).toEqual({ kind: 'unknown' });
    expect(parseQuestion('حد طالب أرض زراعي؟', areas)).toMatchObject({ kind: 'wishes', propertyTypes: ['AGRICULTURAL_LAND'] });
    expect(parseQuestion('تمن المتر في شارع الجيش كام؟', areas)).toEqual({ kind: 'price', street: 'الجيش', areaIds: [] });
    expect(parseQuestion('المتر كام في شارع الجيش', areas)).toMatchObject({ kind: 'price', street: 'الجيش' });
    expect(parseQuestion('إيه أخبار الشقة اللي بعتهالك؟', areas)).toEqual({ kind: 'mine' });
    expect(parseQuestion('شقة', areas)).toEqual({ kind: 'unknown' });
  });
});

// The structure behind the privacy rules: the selections, and no write anywhere under src/realtor-line.
describe('what the line can read and write', () => {
  it('selects no owner outside the owner query, and no buyer, notes, record name or private price', () => {
    for (const fields of [LISTING_FIELDS, WISH_FIELDS, MY_LISTING_FIELDS, OWNER_FIELDS]) {
      expect(fields).not.toMatch(/\b(buyer|notes|bottomPrice|netPriceToSeller|priceDropPlan|askingGapPercent|titleHolder|coOwners)\b/);
    }
    for (const fields of [LISTING_FIELDS, WISH_FIELDS, MY_LISTING_FIELDS]) expect(fields).not.toMatch(/\b(owner|name)\b/);
  });

  it('writes records only in publish.ts and media.ts, through createOnce and one media link guarded on no listing', () => {
    const dir = join(__dirname, '..');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
      const code = readFileSync(join(dir, file), 'utf8');
      const linked = file === 'publish.ts' ? code.replace(/api\.updateByValue\(\s*'Media',[\s\S]*?', listingId: \{ is: NULL \}',\s*\)/, '') : code;
      expect(linked, file).not.toMatch(/\b(createMany|updateByValue\w*|emit|emitFromJob|gql|metadata)\(|mutation/);
      if (!['publish.ts', 'media.ts'].includes(file)) expect(code, file).not.toMatch(/\bcreateOnce\(|uploadFile\(/);
    }
  });
});
