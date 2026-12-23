import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CALL_NOTE_TARGET_FIELD, chunk, localNumbersOf, normalizePhone, parseCsv, parseNote, planImport, vaultId } from './vault-import.mjs';

const none = { officeIdByPhone: new Map(), personIdByPhone: new Map() };
const callNote = (frontmatter, body = '') => ({ path: '07 Calls/x.md', text: `---\n${frontmatter}\n---\n${body}` });
const dealNote = (frontmatter, body = '') => ({ path: '05 Deals/y.md', text: `---\n${frontmatter}\n---\n${body}` });

test('parseCsv reads quotes, BOM, CRLF and drops blank lines', () => {
  const rows = parseCsv('\uFEFFname,phone\r\n"A, B",""\r\n\r\n"say ""hi""",2\r\n');
  assert.deepEqual(rows, [['name', 'phone'], ['A, B', ''], ['say "hi"', '2']]);
});

test('normalizePhone accepts every way Mohamed writes an Egyptian number', () => {
  for (const raw of ['01099990074', '+201099990074', '00201099990074', '201099990074', '1099990074', '010 9999-0074', '(010) 999.90074', '٠١٠٩٩٩٩٠٠٧٤', '۰۱۰۹۹۹۹۰۰۷۴']) {
    assert.deepEqual(normalizePhone(raw), { primaryPhoneNumber: '1099990074', primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20' }, raw);
  }
});

test('normalizePhone keys a number the way the app does: a landline with its area code, no placeholder, no foreign number', () => {
  assert.equal(normalizePhone('02 2999 9007').primaryPhoneNumber, '229999007');
  // An 8-digit local number (no area code), an unknown mobile prefix, placeholders and foreign numbers have no key.
  for (const raw of ['', '12345', '29999007', '01399990074', '01000000000', '01234567890', '+97150999007', 'abc']) assert.equal(normalizePhone(raw), null, raw);
});

test('parseNote reads scalars, quotes, inline and dash lists, wikilinks and the body', () => {
  const { frontmatter, body } = parseNote('---\ntitle: "مكالمة: أولى"\ntags: [a, "b c"]\nobjections:\n  - x\n  - [[y|why]]\nperson: [[عميل (عينة)]]\nempty:\n---\n\nthe body\n');
  assert.deepEqual(frontmatter, { title: 'مكالمة: أولى', tags: ['a', 'b c'], objections: ['x', 'why'], person: 'عميل (عينة)', empty: '' });
  assert.equal(body, 'the body');
  assert.deepEqual(parseNote('just text'), { frontmatter: {}, body: 'just text' });
});

test('vaultId is a stable uuid per kind and key', () => {
  assert.match(vaultId('call', 'a.md'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(vaultId('call', 'a.md'), vaultId('call', 'a.md'));
  assert.notEqual(vaultId('call', 'a.md'), vaultId('deal', 'a.md'));
});

test('brokers: every name and phone alias works, extra columns are reported once', () => {
  for (const [nameKey, phoneKey] of [['name', 'phone'], ['الاسم', 'الرقم'], ['اسم', 'رقم'], ['office', 'mobile'], ['المكتب', 'التليفون'], ['Name', 'Number']]) {
    const plan = planImport({ brokersCsv: `${nameKey},${phoneKey},zone\nA (عينة),01099990060,x\nB (عينة),01099990061,y\n`, existing: none });
    assert.deepEqual(plan.companies.map((row) => row.name), ['A (عينة)', 'B (عينة)'], nameKey);
    assert.equal(plan.companies[0].officeType, 'OFFICE');
    assert.equal(plan.companies[0].id, vaultId('office', '1099990060'));
    assert.deepEqual(plan.unknown, [{ source: 'brokers.csv', key: 'zone' }]);
  }
});

test('brokers: duplicate phone is one office, bad phone is skipped with a reason, missing name gets a placeholder', () => {
  const plan = planImport({ brokersCsv: 'name,phone\nA (عينة),01099990060\nA again (عينة),+20 10 9999 0060\nBad (عينة),123\n,٠١٠٩٩٩٩٠٠٦٣\n', existing: none });
  assert.equal(plan.companies.length, 2);
  assert.equal(plan.companies[0].name, 'A (عينة)');
  assert.equal(plan.companies[1].name, 'مكتب 1099990063');
  assert.equal(plan.skipped.length, 2);
  assert.match(plan.skipped.find((entry) => entry.source.endsWith('row 4')).reason, /bad phone "123"/);
  assert.match(plan.skipped.find((entry) => entry.source.endsWith('row 3')).reason, /one office/);
});

test('brokers: a phone already on an office creates nothing and says so', () => {
  const plan = planImport({ brokersCsv: 'name,phone\nA (عينة),01099990060\nB (عينة),01099990061\n', existing: { ...none, officeIdByPhone: new Map([['1099990060', 'existing-id']]) } });
  assert.deepEqual(plan.companies.map((row) => row.name), ['B (عينة)']);
  assert.match(plan.skipped[0].reason, /already in the workspace/);
});

test('brokers: a header without a phone column is reported, not guessed', () => {
  const plan = planImport({ brokersCsv: 'name,city\nA,B\n', existing: none });
  assert.equal(plan.companies.length, 0);
  assert.match(plan.skipped[0].reason, /no phone column/);
});

test('450 offices chunk into 200, 200 and 50', () => {
  const lines = Array.from({ length: 450 }, (_, index) => `Office ${index} (عينة),0101000${String(index).padStart(4, '0')}`);
  const plan = planImport({ brokersCsv: `name,phone\n${lines.join('\n')}\n`, existing: none });
  assert.equal(plan.companies.length, 450);
  assert.deepEqual(chunk(plan.companies).map((part) => part.length), [200, 200, 50]);
});

test('call: every key alias and select value form lands on the right field', () => {
  const english = planImport({ calls: [callNote('date: 2026-12-10\nsummary: S\nchannel: whatsapp\noutcome: BOOKED\nemotion: calm\nbranch: seller\nleadSource: post\ncommitment: 7\nrecordingConsent: yes\nmagicStatementHeard: true\ndurationMinutes: 12\nscriptVersion: v3\nobjections: [no middleman, REFUSED_FEE]')], existing: none }).calls[0];
  const arabic = planImport({ calls: [callNote('وقت المكالمة: ٢٠٢٦-١٢-١٠\nالخلاصة: S\nالوسيلة: واتساب\nالنتيجة: حجز معاد\nحالته: هادي\nبايع ولا مشتري: بايع\nجه منين: بوست\nالالتزام: ٧\nموافق على التسجيل: وافق\nقال الجملة السحرية: نعم\nالمدة: 12\nنسخة السكريبت: v3\nاعتراضات: [مش عايز وسيط, رفض العمولة]')], existing: none }).calls[0];
  assert.deepEqual(arabic, english);
  assert.deepEqual({ ...english, id: undefined }, {
    id: undefined, name: 'S', calledAt: '2026-12-10T12:00:00+02:00', channel: 'WHATSAPP', outcome: 'BOOKED', emotion: 'CALM', branch: 'SELLER', leadSource: 'POST',
    commitment: 'SCORE_7', recordingConsent: 'YES', magicStatementHeard: true, durationMinutes: 12, scriptVersion: 'v3', objections: ['NO_MIDDLEMAN', 'REFUSED_FEE'],
  });
});

test('call: name falls back to the file name, a full ISO date is kept, empty values are dropped', () => {
  const [call] = planImport({ calls: [{ path: '07 Calls/2026-12-10 أحمد.md', text: '---\ncalledAt: 2026-12-10T09:30:00+02:00\nchannel:\n---\n' }], existing: none }).calls;
  assert.equal(call.name, '2026-12-10 أحمد');
  assert.equal(call.calledAt, '2026-12-10T09:30:00+02:00');
  assert.equal('channel' in call, false);
});

test('call: no date skips the note with a reason; templates and non-markdown files are skipped silently', () => {
  const plan = planImport({ calls: [callNote('summary: S'), { path: '07 Calls/_Call template.md', text: '---\ndate:\n---' }, { path: '07 Calls/pic.png', text: 'x' }], existing: none });
  assert.equal(plan.calls.length, 0);
  assert.deepEqual(plan.skipped, [{ source: '07 Calls/x.md', reason: 'no usable date (calledAt is required)' }]);
});

test('call: an unmatched value or key is reported and left out, never guessed', () => {
  const plan = planImport({ calls: [callNote('date: 2026-12-10\nchannel: carrier pigeon\nmood: odd\ncommitment: 11\nobjections: [refused fee, nonsense]\ntags: [x]')], existing: none });
  const [call] = plan.calls;
  assert.equal('channel' in call, false);
  assert.equal('commitment' in call, false);
  assert.deepEqual(call.objections, ['REFUSED_FEE']);
  assert.deepEqual(plan.unknown.map((entry) => entry.key).sort(), ['channel=carrier pigeon', 'commitment=11', 'mood', 'objections=nonsense']);
});

test('call: the body becomes a note attached to the call', () => {
  const plan = planImport({ calls: [callNote('date: 2026-12-10\nsummary: S', 'He wants a flat.')], existing: none });
  const [call] = plan.calls;
  const [note] = plan.notes;
  assert.deepEqual(note, { id: vaultId('note', '07 Calls/x.md'), title: 'S', bodyV2: { markdown: 'He wants a flat.' } });
  assert.deepEqual(plan.noteTargets, [{ id: vaultId('note-target', '07 Calls/x.md'), noteId: note.id, [CALL_NOTE_TARGET_FIELD]: call.id }]);
  assert.equal(planImport({ calls: [callNote('date: 2026-12-10')], existing: none }).notes.length, 0);
});

test('people: one per phone across notes, existing phone reuses its id and creates nothing', () => {
  const calls = [callNote('date: 2026-12-10\nperson: عميل تالت (عينة)\nphone: 01099990070'), { path: '07 Calls/z.md', text: '---\ndate: 2026-12-11\nclient: عميل تالت (عينة)\nرقم: ٠١٠٩٩٩٩٠٠٧٠\n---' }];
  const plan = planImport({ calls, deals: [dealNote('buyer: عميل تالت (عينة)\nbuyerPhone: +201099990070')], existing: none });
  assert.equal(plan.people.length, 1);
  assert.deepEqual(plan.people[0].name, { firstName: 'عميل', lastName: 'تالت (عينة)' });
  assert.equal(plan.people[0].id, vaultId('person', '1099990070'));
  assert.equal(plan.calls[0].personId, plan.people[0].id);
  assert.equal(plan.deals[0].buyerId, plan.people[0].id);

  const reused = planImport({ calls, deals: [], existing: { ...none, personIdByPhone: new Map([['1099990070', 'person-existing']]), peopleById: new Map([['person-existing', plan.people[0]]]) } });
  assert.equal(reused.people.length, 0);
  assert.deepEqual(reused.calls.map((call) => call.personId), ['person-existing', 'person-existing']);
});

test('people: a name alone is keyed by the name, no name and no phone is no person, a bad phone is reported', () => {
  const plan = planImport({ calls: [callNote('date: 2026-12-10\nperson: منى (عينة)'), { path: '07 Calls/b.md', text: '---\ndate: 2026-12-10\n---' }, { path: '07 Calls/c.md', text: '---\ndate: 2026-12-10\nperson: سارة (عينة)\nphone: 99\n---' }], existing: none });
  assert.equal(plan.people[0].id, vaultId('person', 'name:منى (عينة)'));
  assert.equal('personId' in plan.calls[1], false);
  assert.equal(plan.calls[2].personId, vaultId('person', 'name:سارة (عينة)'));
  assert.match(plan.skipped[0].reason, /bad phone "99"/);
});

test('deal: stage, type, date, prices in every written form, people and notes', () => {
  const [deal] = planImport({ deals: [dealNote('title: D\nstage: اتكتب العقد\ndealType: rent\nagreedAt: 2026-12-14\naskingPrice: 2.5 مليون\nsoldPrice: ٢٬٤٠٠٬٠٠٠ جنيه\nbuyerFoundVia: بوست\npropertyFoundVia: owner\nseller: منى (عينة)\nsellerPhone: 01099990073', 'Deposit paid.')], existing: none }).deals;
  assert.equal(deal.name, 'D');
  assert.equal(deal.stage, 'CONTRACT_SIGNED');
  assert.equal(deal.dealType, 'RENT');
  assert.equal(deal.agreedAt, '2026-12-14T12:00:00+02:00');
  assert.deepEqual(deal.askingPrice, { amountMicros: 2.5e12, currencyCode: 'EGP' });
  assert.deepEqual(deal.soldPrice, { amountMicros: 2.4e12, currencyCode: 'EGP' });
  assert.equal(deal.buyerFoundVia, 'POST');
  assert.equal(deal.propertyFoundVia, 'OWNER');
  assert.equal(deal.sellerId, vaultId('person', '1099990073'));
  assert.equal(deal.notes, 'Deposit paid.');
});

test('deal: money suffixes and Arabic words', () => {
  const price = (text) => planImport({ deals: [dealNote(`soldPrice: ${text}`)], existing: none }).deals[0].soldPrice?.amountMicros;
  assert.equal(price('8k'), 8e9);
  assert.equal(price('٨ ألف'), 8e9);
  assert.equal(price('1.2m'), 1.2e12);
  assert.equal(price('3 مليون جنيه'), 3e12);
  assert.equal(price('1,500,000'), 1.5e12);
  assert.equal(price('a lot'), undefined);
});

test('deal: Arabic keys, name falls back to the file name, an unknown stage is reported', () => {
  const plan = planImport({ deals: [{ path: '05 Deals/شقة.md', text: '---\nالمرحلة: مجهول\nبيع ولا إيجار: بيع\nالمشتري: Hani\n---' }], existing: none });
  assert.equal(plan.deals[0].name, 'شقة');
  assert.equal(plan.deals[0].dealType, 'SALE');
  assert.equal('stage' in plan.deals[0], false);
  assert.deepEqual(plan.unknown, [{ source: '05 Deals/شقة.md', key: 'المرحلة=مجهول' }]);
  assert.equal(planImport({ deals: [{ path: '05 Deals/_Deal template.md', text: '---\ntitle: T\n---' }], existing: none }).deals.length, 0);
});

test('a rerun over the same vault plans exactly the same rows', () => {
  const input = {
    brokersCsv: 'name,phone\nA (عينة),01099990060\n',
    calls: [callNote('date: 2026-12-10\nperson: عميل (عينة)\nphone: 01099990070', 'body')],
    deals: [dealNote('title: D\nbuyer: عميل (عينة)\nbuyerPhone: 01099990070')],
    existing: none,
  };
  assert.deepEqual(planImport(input), planImport(input));
});

test('a note name saved decomposed (NFD, a Mac sync) gets the same id as its composed form', () => {
  const name = '07 Calls/إيجار.md';
  const composed = planImport({ calls: [{ path: name, text: '---\ndate: 2026-12-10\n---' }], existing: none }).calls[0].id;
  const decomposed = planImport({ calls: [{ path: name.normalize('NFD'), text: '---\ndate: 2026-12-10\n---' }], existing: none }).calls[0].id;
  assert.equal(decomposed, composed);
});

test('a call time with no offset is Cairo time, with or without seconds', () => {
  for (const date of ['2026-12-10 14:30', '2026-12-10T14:30', '2026-12-10 14:30:00']) {
    assert.equal(Date.parse(planImport({ calls: [callNote(`date: ${date}`)], existing: none }).calls[0].calledAt), Date.parse('2026-12-10T12:30:00Z'), date);
  }
});

test('a stored record is matched by every phone it has, and its placeholders by none', () => {
  const phones = { primaryPhoneNumber: '1099990075', primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20',
    additionalPhones: [{ number: '010 9999 0076', countryCode: 'EG', callingCode: '+20' }, { number: '01000000000', countryCode: 'EG', callingCode: '+20' }] };
  assert.deepEqual(localNumbersOf(phones), ['1099990075', '1099990076']);
  assert.deepEqual(localNumbersOf(null), []);
});

test('shared or reassigned lines hold the source for review without a call, private note or orphan deal contact', () => {
  const calls = [callNote('date: 2026-12-10\nperson: ابن عينة\nphone: 01099990070', 'Private')];
  const deals = [dealNote('buyer: شخص عينة\nbuyerPhone: 01099990071\nseller: ابن عينة\nsellerPhone: 01099990070')];
  for (const known of [null, 'father']) {
    const existing = { personIdByPhone: new Map([['1099990070', known]]), peopleById: new Map([['father', { name: { firstName: 'أب عينة' } }]]) };
    const plan = planImport({ calls, deals, existing });
    for (const group of ['people', 'calls', 'notes', 'noteTargets', 'deals']) assert.deepEqual(plan[group], []);
    assert.equal(plan.skipped.length, 2);
    assert.deepEqual(planImport({ calls, deals, existing }), plan);
  }
});

test('a later relative in the same batch cannot inherit the first caller history', () => {
  const calls = [callNote('date: 2026-12-10\nperson: أب عينة\nphone: 01099990070'),
    { path: '07 Calls/son.md', text: '---\ndate: 2026-12-11\nperson: ابن عينة\nphone: +201099990070\n---' }];
  const plan = planImport({ calls });
  assert.equal(plan.calls.length, 1);
  assert.equal(plan.skipped[0].source, calls[1].path);
});
