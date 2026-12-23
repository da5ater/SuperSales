// Pure logic of the vault importer (#52): reads text, returns the rows to create. No fs, no network, so a
// rerun over the same vault plans the same rows and the tests need no stack. import-vault.mjs does the I/O.
// The vault's exact column names and frontmatter keys were not known when this was written, so every key and
// every select value is matched through alias tables (English key, Twenty field name, Arabic label). A value
// that matches nothing is reported in `unknown` and left out: nothing is guessed.
import { createHash } from 'node:crypto';

// phone.ts sits in a package with no "type" field, so Node warns it reparsed the file as a module: a line that
// would only confuse someone reading the plan. Every other warning still prints.
const printers = process.listeners('warning');
process.removeAllListeners('warning');
process.on('warning', (warning) => warning.code === 'MODULE_TYPELESS_PACKAGE_JSON' || printers.forEach((print) => print(warning)));
const { phoneKey, phoneKeys } = await import('../../packages/twenty-apps/alameen/src/jobs/phone.ts');

// Twenty refuses a create of more than 200 rows (QUERY_MAX_RECORDS).
export const MAX_RECORDS_PER_REQUEST = 200;
export const chunk = (rows, size = MAX_RECORDS_PER_REQUEST) => {
  const parts = [];
  for (let start = 0; start < rows.length; start += size) parts.push(rows.slice(start, start + size));
  return parts;
};

// Twenty 2.9 names the NoteTarget column of a custom object `target<Object>Id`: a custom object's default
// relations are built as morph fields named `target${capitalize(nameSingular)}` with join column `<name>Id`
// (packages/twenty-server/.../build-default-relation-flat-field-metadatas-for-custom-object.util.ts, and
// person-merge-run.ts writes `targetPersonId` the same way).
export const CALL_NOTE_TARGET_FIELD = 'targetCallId';

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const asciiDigits = (text) =>
  String(text).replace(/[٠-٩۰-۹]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit) >= 0 ? ARABIC_DIGITS.indexOf(digit) : PERSIAN_DIGITS.indexOf(digit)));

// Keys and values compare equal across case, spaces, punctuation, Arabic digits and the common Arabic letter variants.
const fold = (text) =>
  asciiDigits(text)
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]/gu, '');

export const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  const endRow = () => {
    row.push(field);
    field = '';
    if (row.some((cell) => cell.trim() !== '')) rows.push(row);
    row = [];
  };
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index++;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') endRow();
    else if (char !== '\r') field += char;
  }
  if (field !== '' || row.length) endRow();
  return rows;
};

// The app's own phone key (src/jobs/phone.ts, loaded through Node's type stripping), so the importer and the
// person merge agree on what one phone is: placeholders (01000000000) and area-less landlines have no key.
// Only Egyptian numbers are imported; the rest are reported.
export const normalizePhone = (raw) => {
  if (raw === null || raw === undefined) return null;
  const key = phoneKey({ number: String(raw) });
  if (!key?.startsWith('+20')) return null;
  return { primaryPhoneNumber: key.slice(3), primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20' };
};

// The local numbers of every phone a stored record has (primary and additional), for matching the vault's.
export const localNumbersOf = (phones) =>
  phoneKeys(phones ? { additionalPhones: null, ...phones } : null).filter((key) => key.startsWith('+20')).map((key) => key.slice(3));

const unwikilink = (value) => value.replace(/\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_, target, alias) => (alias ?? target).trim());
const unquote = (value) => {
  const text = value.trim();
  return /^(".*"|'.*')$/s.test(text) ? text.slice(1, -1) : text;
};
const splitInlineList = (inner) => {
  const items = [];
  let current = '';
  let quote = null;
  for (const char of inner) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === ',' || char === '،') {
      items.push(current);
      current = '';
    } else current += char;
  }
  items.push(current);
  return items.map((item) => unwikilink(item.trim())).filter((item) => item !== '');
};

export const parseNote = (text) => {
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const match = source.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!match) return { frontmatter: {}, body: source.trim() };
  const frontmatter = {};
  let listKey = null;
  for (const line of match[1].split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = line.match(/^\s+-\s*(.*)$/) ?? (listKey ? line.match(/^-\s*(.*)$/) : null);
    if (item && listKey) {
      frontmatter[listKey].push(unwikilink(unquote(item[1])));
      continue;
    }
    const pair = line.match(/^([^:\s][^:]*?)\s*:\s*(.*)$/);
    if (!pair) continue;
    const [, key, rawValue] = pair;
    const value = rawValue.trim();
    listKey = null;
    if (value === '') {
      frontmatter[key] = [];
      listKey = key;
    } else if (value.startsWith('[') && value.endsWith(']') && !value.startsWith('[[')) frontmatter[key] = splitInlineList(value.slice(1, -1));
    else frontmatter[key] = unwikilink(unquote(value));
  }
  // A key with no value and no list items is an empty string, not an empty list.
  for (const key of Object.keys(frontmatter)) if (Array.isArray(frontmatter[key]) && frontmatter[key].length === 0) frontmatter[key] = '';
  return { frontmatter, body: source.slice(match[0].length).trim() };
};

export const vaultId = (kind, key) => {
  const hash = createHash('sha256').update(`alameen-vault:${kind}:${key}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
};

// Option lists copied from the app's field files (packages/twenty-apps/alameen/src/{objects,fields}).
const CHANNEL = [['PHONE', 'تليفون'], ['WHATSAPP', 'واتساب'], ['MESSENGER', 'ماسنجر'], ['IN_PERSON', 'مقابلة']];
const OUTCOME = [['NO_ANSWER', 'مردش'], ['CALL_BACK', 'نكلمه تاني'], ['INTERESTED', 'مهتم'], ['BOOKED', 'حجز معاد'], ['NOT_INTERESTED', 'مش مهتم'], ['WRONG_NUMBER', 'رقم غلط']];
const EMOTION = [['EXCITED', 'متحمس'], ['CALM', 'هادي'], ['HESITANT', 'متردد'], ['SUSPICIOUS', 'شاكك'], ['ANNOYED', 'متضايق']];
const BRANCH = [['SELLER', 'بايع'], ['BUYER', 'مشتري']];
const COMMITMENT = Array.from({ length: 10 }, (_, index) => [`SCORE_${index + 1}`, String(index + 1)]);
const LEAD_SOURCE = [['AD', 'إعلان'], ['POST', 'بوست'], ['GROUP', 'جروب'], ['PAGE_DM', 'رسالة للصفحة'], ['DIRECT_OUTREACH', 'احنا كلمناه'], ['REFERRAL', 'ترشيح'], ['SIGN', 'يافطة'], ['DAD', 'بابا']];
const CONSENT = [['YES', 'وافق'], ['NO', 'رفض']];
const OBJECTIONS = [['NO_MIDDLEMAN', 'مش عايز وسيط'], ['SELL_MYSELF', 'هيبيع بنفسه'], ['REFUSED_FEE', 'رفض العمولة'], ['FAMILY_DECISION', 'لازم يرجع للعيلة'], ['LOW_BUDGET', 'الميزانية قليلة'], ['OTHER', 'اعتراض تاني']];
const STAGE = [['AGREED', 'اتفقنا'], ['CONTRACT_SIGNED', 'اتكتب العقد'], ['CLOSED', 'خلصت'], ['FELL_THROUGH', 'اتفركشت']];
const DEAL_TYPE = [['SALE', 'بيع'], ['RENT', 'إيجار']];
const PROPERTY_FOUND_VIA = [['OWNER', 'المالك'], ['OTHER_OFFICE', 'مكتب تاني'], ['FACEBOOK_GROUP', 'جروب فيسبوك'], ['SIGN', 'يافطة'], ['OUR_DEAL', 'صفقة لينا'], ['REFERRAL', 'ترشيح']];

const PHONE_KEYS = ['phone', 'رقم', 'الرقم', 'التليفون', 'number', 'mobile', 'تليفون'];

// Each spec: the Twenty field (or helper id), its key aliases, and how its value is read.
const CALL_SPECS = [
  { id: 'name', kind: 'text', keys: ['summary', 'الخلاصة', 'title', 'name'] },
  { id: 'calledAt', kind: 'date', keys: ['date', 'calledAt', 'التاريخ', 'وقت المكالمة'] },
  { id: 'person', kind: 'text', keys: ['person', 'client', 'العميل', 'الاسم'] },
  { id: 'personPhone', kind: 'phone', keys: PHONE_KEYS },
  { id: 'channel', kind: 'select', keys: ['channel', 'الوسيلة'], options: CHANNEL },
  { id: 'outcome', kind: 'select', keys: ['outcome', 'النتيجة'], options: OUTCOME },
  { id: 'emotion', kind: 'select', keys: ['emotion', 'حالته'], options: EMOTION },
  { id: 'scriptVersion', kind: 'text', keys: ['scriptVersion', 'script', 'نسخة السكريبت'] },
  { id: 'offerVersion', kind: 'text', keys: ['offerVersion', 'offer', 'نسخة العرض'] },
  { id: 'funnelVersion', kind: 'text', keys: ['funnelVersion', 'funnel', 'نسخة الفانل'] },
  { id: 'branch', kind: 'select', keys: ['branch', 'بايع ولا مشتري'], options: BRANCH, extraValues: { SELLER: ['بائع', 'البايع'], BUYER: ['المشتري'] } },
  { id: 'leadSource', kind: 'select', keys: ['leadSource', 'source', 'جه منين'], options: LEAD_SOURCE },
  { id: 'durationMinutes', kind: 'integer', keys: ['durationMinutes', 'duration', 'المدة', 'المدة دقايق'] },
  { id: 'commitment', kind: 'select', keys: ['commitment', 'الالتزام', 'الالتزام من ١٠'], options: COMMITMENT },
  { id: 'magicStatementHeard', kind: 'boolean', keys: ['magicStatementHeard', 'magicStatement', 'قال الجملة السحرية'] },
  { id: 'recordingConsent', kind: 'select', keys: ['recordingConsent', 'consent', 'موافق على التسجيل'], options: CONSENT },
  { id: 'objections', kind: 'multi', keys: ['objections', 'اعتراضات', 'اعتراضات سمعناها'], options: OBJECTIONS },
];

const DEAL_SPECS = [
  { id: 'name', kind: 'text', keys: ['title', 'الاسم', 'name', 'الصفقة'] },
  { id: 'stage', kind: 'select', keys: ['stage', 'المرحلة'], options: STAGE },
  { id: 'dealType', kind: 'select', keys: ['dealType', 'type', 'بيع ولا إيجار'], options: DEAL_TYPE },
  { id: 'agreedAt', kind: 'date', keys: ['agreedAt', 'date', 'اتفقنا يوم', 'التاريخ'] },
  { id: 'askingPrice', kind: 'money', keys: ['askingPrice', 'asking', 'السعر المطلوب'] },
  { id: 'soldPrice', kind: 'money', keys: ['soldPrice', 'sold', 'اتباع بكام'] },
  { id: 'buyerFoundVia', kind: 'select', keys: ['buyerFoundVia', 'المشتري جه منين'], options: LEAD_SOURCE },
  { id: 'propertyFoundVia', kind: 'select', keys: ['propertyFoundVia', 'العقار جه منين'], options: PROPERTY_FOUND_VIA },
  { id: 'funnelVersion', kind: 'text', keys: ['funnelVersion', 'funnel', 'نسخة الفانل'] },
  { id: 'buyer', kind: 'text', keys: ['buyer', 'المشتري'] },
  { id: 'buyerPhone', kind: 'phone', keys: ['buyerPhone', 'تليفون المشتري'] },
  { id: 'seller', kind: 'text', keys: ['seller', 'البايع', 'البائع'] },
  { id: 'sellerPhone', kind: 'phone', keys: ['sellerPhone', 'تليفون البايع'] },
  { id: 'notes', kind: 'text', keys: ['notes', 'ملاحظات'] },
];

// Obsidian's own bookkeeping keys: never a vault field, so never worth an `unknown` line.
const IGNORED_KEYS = new Set(['tags', 'tag', 'aliases', 'alias', 'cssclasses', 'created', 'modified', 'kind']);

const keyIndex = (specs) => {
  const index = new Map();
  for (const spec of specs) for (const key of spec.keys) if (!index.has(fold(key))) index.set(fold(key), spec);
  return index;
};
const CALL_KEYS = keyIndex(CALL_SPECS);
const DEAL_KEYS = keyIndex(DEAL_SPECS);

const optionLookup = (spec) => {
  const lookup = new Map();
  for (const [value, label] of spec.options) {
    lookup.set(fold(value), value);
    lookup.set(fold(label), value);
    for (const extra of spec.extraValues?.[value] ?? []) lookup.set(fold(extra), value);
  }
  return lookup;
};
const LOOKUPS = new Map([...CALL_SPECS, ...DEAL_SPECS].filter((spec) => spec.options).map((spec) => [spec, optionLookup(spec)]));

const scalar = (value) => (Array.isArray(value) ? value.join(', ') : value).trim();

const parseDate = (raw) => {
  const text = asciiDigits(raw).trim().replace(/\//g, '-');
  let iso = null;
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(text)) {
    const [year, month, day] = text.split('-');
    iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T12:00:00+02:00`;
  } else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(text)) {
    // A time with no offset is Cairo time, the way Mohamed wrote it.
    iso = `${text.replace(' ', 'T')}${text.length === 16 ? ':00' : ''}+02:00`;
  } else if (/^\d{4}-\d{2}-\d{2}T/.test(text)) iso = text;
  return iso && !Number.isNaN(Date.parse(iso)) ? iso : null;
};

const parseMoney = (raw) => {
  const text = asciiDigits(raw)
    .toLowerCase()
    .replace(/جنيه|جنية|egp|ج\.م|جم|le\b/g, '')
    .replace(/[,٬]/g, '')
    .replace(/٫/g, '.')
    .replace(/(?<=\d)\s+(?=\d)/g, '')
    .trim();
  const match = text.match(/^(\d+(?:\.\d+)?)\s*(k|m|ألف|الف|مليون)?$/);
  if (!match) return null;
  const multiplier = { k: 1e3, 'ألف': 1e3, 'الف': 1e3, m: 1e6, 'مليون': 1e6 }[match[2]] ?? 1;
  return { amountMicros: Math.round(Number(match[1]) * multiplier * 1e6), currencyCode: 'EGP' };
};

const parseBoolean = (raw) => {
  const word = fold(raw);
  if (['yes', 'true', 'نعم', 'ايوه', 'ايوا', 'اه', '1', 'وافق'].includes(word)) return true;
  if (['no', 'false', 'لا', 'لأ', '0', 'رفض'].includes(word)) return false;
  return null;
};

const compact = (row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0)));

// Reads a note's frontmatter through a spec table. Returns the parsed values by spec id and the unknown lines.
const readFields = (frontmatter, keys, source) => {
  const values = {};
  const unknown = [];
  for (const [key, rawValue] of Object.entries(frontmatter)) {
    const spec = keys.get(fold(key));
    if (!spec) {
      if (!IGNORED_KEYS.has(key.trim().toLowerCase())) unknown.push({ source, key });
      continue;
    }
    if (spec.id in values) continue;
    const text = scalar(rawValue);
    if (text === '') continue;
    const bad = (label = key) => unknown.push({ source, key: `${label}=${text}` });
    switch (spec.kind) {
      case 'text':
      case 'phone':
        values[spec.id] = text;
        break;
      case 'date': {
        const iso = parseDate(text);
        if (iso) values[spec.id] = iso;
        else bad();
        break;
      }
      case 'money': {
        const money = parseMoney(text);
        if (money) values[spec.id] = money;
        else bad();
        break;
      }
      case 'integer': {
        const number = Number(asciiDigits(text).replace(/[^\d.]/g, ''));
        if (Number.isFinite(number) && /\d/.test(text)) values[spec.id] = Math.round(number);
        else bad();
        break;
      }
      case 'boolean': {
        const flag = parseBoolean(text);
        if (flag === null) bad();
        else values[spec.id] = flag;
        break;
      }
      case 'select': {
        const lookup = LOOKUPS.get(spec);
        // "7/10" is a commitment score written as a fraction.
        const option = lookup.get(fold(spec.id === 'commitment' ? text.replace(/\/\s*10$/, '') : text));
        if (option) values[spec.id] = option;
        else bad();
        break;
      }
      case 'multi': {
        const lookup = LOOKUPS.get(spec);
        const items = (Array.isArray(rawValue) ? rawValue : text.split(/[,،|;]/)).map((item) => item.trim()).filter(Boolean);
        const found = [];
        for (const item of items) {
          const option = lookup.get(fold(item));
          if (option) found.push(option);
          else unknown.push({ source, key: `${key}=${item}` });
        }
        if (found.length) values[spec.id] = [...new Set(found)];
        break;
      }
    }
  }
  return { values, unknown };
};

const baseName = (path) => path.split('/').pop();
const isNoteFile = (path) => baseName(path).toLowerCase().endsWith('.md') && !baseName(path).startsWith('_');
const stem = (path) => baseName(path).replace(/\.md$/i, '');

const BROKER_NAME_KEYS = new Set(['name', 'الاسم', 'اسم', 'office', 'المكتب'].map(fold));
const BROKER_PHONE_KEYS = new Set(['phone', 'رقم', 'الرقم', 'التليفون', 'number', 'mobile'].map(fold));
const BROKERS_SOURCE = 'brokers.csv';

const planOffices = (csv, existing, plan) => {
  const table = parseCsv(csv);
  if (!table.length) return;
  const header = table[0];
  const phoneColumn = header.findIndex((cell) => BROKER_PHONE_KEYS.has(fold(cell)));
  const nameColumn = header.findIndex((cell) => BROKER_NAME_KEYS.has(fold(cell)));
  if (phoneColumn < 0) {
    plan.skipped.push({ source: BROKERS_SOURCE, reason: `no phone column in the header (${header.join(' | ')})` });
    return;
  }
  header.forEach((cell, column) => {
    if (column !== phoneColumn && column !== nameColumn && cell.trim()) plan.unknown.push({ source: BROKERS_SOURCE, key: cell.trim() });
  });
  const firstRowOf = new Map();
  table.slice(1).forEach((cells, offset) => {
    const source = `${BROKERS_SOURCE} row ${offset + 2}`;
    const rawPhone = (cells[phoneColumn] ?? '').trim();
    const phones = normalizePhone(rawPhone);
    if (!phones) {
      plan.skipped.push({ source, reason: rawPhone ? `bad phone "${rawPhone}"` : 'no phone' });
      return;
    }
    const local = phones.primaryPhoneNumber;
    const name = nameColumn >= 0 ? (cells[nameColumn] ?? '').trim() : '';
    if (existing.officeIdByPhone.has(local)) {
      plan.skipped.push({ source, reason: `already in the workspace (${local})` });
      return;
    }
    const earlier = firstRowOf.get(local);
    if (earlier) {
      // The first named row wins; a later row only names an office the first left unnamed.
      if (name && earlier.unnamed) Object.assign(earlier, { unnamed: false }).row.name = name;
      plan.skipped.push({ source, reason: `same phone as ${earlier.source}, one office` });
      return;
    }
    const row = { id: vaultId('office', local), name: name || `مكتب ${local}`, phones, officeType: 'OFFICE' };
    firstRowOf.set(local, { source, row, unnamed: !name });
    plan.companies.push(row);
  });
};

export const planImport = ({ brokersCsv = null, calls = [], deals = [], existing = {} }) => {
  const officeIdByPhone = existing.officeIdByPhone ?? new Map();
  const personIdByPhone = existing.personIdByPhone ?? new Map();
  const plan = { companies: [], people: [], calls: [], deals: [], notes: [], noteTargets: [], skipped: [], unknown: [] };
  // NFC: a vault synced through a Mac can hold the same Arabic name decomposed, which would give it another id.
  if (brokersCsv) planOffices(brokersCsv.normalize('NFC'), { officeIdByPhone }, plan);

  const peopleById = new Map();
  const review = Symbol('review');
  const fullName = (row) => [row?.name?.firstName, row?.name?.lastName].filter(Boolean).join(' ').trim().replace(/\s+/g, ' ').normalize('NFC').toLowerCase();
  const resolvePerson = (name, rawPhone, source) => {
    let personName = (name ?? '').trim();
    let phoneText = (rawPhone ?? '').trim();
    if (!phoneText && /^[\d\s+\-().٠-٩۰-۹]{7,}$/.test(personName)) [phoneText, personName] = [personName, ''];
    const phones = phoneText ? normalizePhone(phoneText) : null;
    if (phoneText && !phones) plan.skipped.push({ source, reason: `bad phone "${phoneText}"${personName ? ', person matched by name only' : ''}` });
    const [firstName, ...rest] = personName.split(/\s+/);
    const nameInput = personName ? compact({ firstName, lastName: rest.join(' ') }) : undefined;
    if (phones) {
      const local = phones.primaryPhoneNumber;
      const known = personIdByPhone.get(local);
      const id = known ?? vaultId('person', local);
      const stored = existing.peopleById?.get(id);
      const row = stored ?? peopleById.get(id);
      if (known === null || (stored && !known) || (known && !stored) ||
          (row && (!nameInput || fullName(row) !== fullName({ name: nameInput })))) {
        plan.skipped.push({ source, reason: 'verify caller identity before importing this shared or changed number' });
        return review;
      }
      if (!row) peopleById.set(id, { id, name: nameInput, phones });
      return id;
    }
    if (!personName) return null;
    const id = vaultId('person', `name:${personName}`);
    if (!peopleById.has(id)) peopleById.set(id, { id, name: nameInput });
    return id;
  };

  for (const note of calls) {
    const [path, text] = [note.path.normalize('NFC'), note.text.normalize('NFC')];
    if (!isNoteFile(path)) continue;
    const { frontmatter, body } = parseNote(text);
    const { values, unknown } = readFields(frontmatter, CALL_KEYS, path);
    plan.unknown.push(...unknown);
    if (!values.calledAt) {
      plan.skipped.push({ source: path, reason: 'no usable date (calledAt is required)' });
      continue;
    }
    const personId = resolvePerson(values.person, values.personPhone, path);
    if (personId === review) continue;
    const { person, personPhone, ...fields } = values;
    const name = fields.name ?? stem(path);
    const id = vaultId('call', path);
    plan.calls.push(compact({ ...fields, id, name, personId }));
    if (body) {
      const noteId = vaultId('note', path);
      plan.notes.push({ id: noteId, title: name, bodyV2: { markdown: body } });
      plan.noteTargets.push({ id: vaultId('note-target', path), noteId, [CALL_NOTE_TARGET_FIELD]: id });
    }
  }

  for (const note of deals) {
    const [path, text] = [note.path.normalize('NFC'), note.text.normalize('NFC')];
    if (!isNoteFile(path)) continue;
    const { frontmatter, body } = parseNote(text);
    const { values, unknown } = readFields(frontmatter, DEAL_KEYS, path);
    plan.unknown.push(...unknown);
    const previousSize = peopleById.size;
    const buyerId = resolvePerson(values.buyer, values.buyerPhone, path);
    const sellerId = resolvePerson(values.seller, values.sellerPhone, path);
    if (buyerId === review || sellerId === review) {
      for (const id of [...peopleById.keys()].slice(previousSize)) peopleById.delete(id);
      continue;
    }
    const { buyer, buyerPhone, seller, sellerPhone, notes, ...fields } = values;
    // No deal field is required (stage, type and agreedAt default), so nothing here makes a note unimportable.
    plan.deals.push(compact({ ...fields, id: vaultId('deal', path), name: fields.name ?? stem(path), buyerId, sellerId, notes: body || notes }));
  }

  plan.people = [...peopleById.values()].map(compact);
  return plan;
};
