// Steps for the realtor line (features/realtor-line.md, B18 #90): a stand-in WhatsApp Graph API on a free local port
// records each reply, the WA_* variables point the app at it, and signed webhook bodies go to /s/realtor-line with no
// Twenty token, as Meta sends them. Probe rows (two realtors, an owner, a buyer, an area, three flats, one wish) carry
// the run's stamp and +2010999900 8x phones; slice 2's steps add a flat by text, which makes an owner (…84), a
// property and a listing; slice 3's add another (owner …85) with two photos and a pin, which makes two media; slice
// 4's add one by voice note (owner …86) through a stand-in speech-to-text on the same fake server; slice 5's leave
// one of Badr's half-way and run the nudge job on a clock of its own.
// Cleanup destroys all of them, their matches and events, and puts the variables back.
import { createHash, createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { crc32, deflateSync } from 'node:zlib';

import { OURS, workspaceApi } from './api.mjs';

const PHONE_NUMBER_ID = '109999008000';
// Under 10 characters: Twenty then reads them back as the bare mask, like an empty secret (see setVariables).
const SECRET = 'vfy-sec';
const VERIFY_TOKEN = 'vfy-tok';
const MASK = '********';
const APP_URL = 'http://verify.local';
const VARIABLES = ['WA_REALTOR_PHONE_NUMBER_ID', 'WA_ACCESS_TOKEN', 'WA_APP_SECRET', 'WA_VERIFY_TOKEN', 'WA_GRAPH_URL', 'APP_URL', 'VOICE_BASE_URL', 'VOICE_API_KEY', 'VOICE_MODEL'];
const SECRETS = ['WA_ACCESS_TOKEN', 'WA_APP_SECRET', 'WA_VERIFY_TOKEN', 'VOICE_API_KEY'];
const PHONES = { ali: '1099990080', badr: '1099990081', owner: '1099990082', buyer: '1099990083', newOwner: '1099990084', mediaOwner: '1099990085', voiceOwner: '1099990086' };

// A valid 1×1 PNG of one colour, so media-file can make its thumbnail and each run's photos have bytes of their own.
const png = (red, green, blue) => {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from([0, red, green, blue]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

// Records every POST /<phoneNumberId>/messages, and serves the photos in `files` and the voice notes in `voices`
// (media id → bytes) the way Graph does: GET /<mediaId> gives a url, the url gives the bytes, both only with the
// line's token. POST /v1/audio/transcriptions stands in for the speech-to-text service: a voice note's bytes are a
// key of `said`, and it answers that text (500 for any other).
const VOICE_MIME = 'audio/ogg; codecs=opus';
const startFakeGraph = async () => {
  const sent = [];
  const files = new Map();
  const voices = new Map();
  const said = new Map();
  const heard = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      if (req.method === 'POST' && req.url === '/v1/audio/transcriptions') {
        const body = Buffer.concat(chunks).toString();
        const key = [...said.keys()].find((bytes) => body.includes(bytes));
        heard.push({ auth: req.headers.authorization, key });
        const ok = key !== undefined && req.headers.authorization === 'Bearer vfy-voice' && body.includes('name="model"');
        res.writeHead(ok ? 200 : 500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(ok ? { text: said.get(key) } : { error: { message: 'fake speech-to-text: no voice' } }));
      }
      const lookup = req.method === 'GET' && req.url.match(/^\/(file\/)?(\d+)$/);
      const known = lookup && (files.get(lookup[2]) ?? voices.get(lookup[2]));
      if (known && req.headers.authorization === 'Bearer vfy-acc') {
        const mimeType = voices.has(lookup[2]) ? VOICE_MIME : 'image/png';
        if (lookup[1]) {
          res.writeHead(200, { 'Content-Type': mimeType });
          return res.end(known);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ id: lookup[2], url: `http://127.0.0.1:${server.address().port}/file/${lookup[2]}`, mime_type: mimeType, file_size: known.length }));
      }
      const ok = req.method === 'POST' && req.url === `/${PHONE_NUMBER_ID}/messages`;
      if (ok) sent.push({ auth: req.headers.authorization, ...JSON.parse(Buffer.concat(chunks).toString()) });
      res.writeHead(ok ? 200 : 404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(ok ? { messages: [{ id: `wamid.out${sent.length}` }] } : { error: { message: `fake graph: no ${req.url}` } }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, sent, files, voices, said, heard, close: () => new Promise((resolve) => server.close(resolve)) };
};

export const realtorLineSteps = ({ SERVER, DEV }) => {
  const { graphql, metadata, removeEventsAbout, runJob } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const run = Date.now();
  const area = `منطقة تجربة ${run}`;
  const ids = {};
  const made = { saved: null, graph: null };

  let appId = null;
  const variables = async () => {
    appId ??= (await metadata(OURS, '{ findManyApplications { id name } }')).findManyApplications.find((a) => a.name === 'عقارات الأمين').id;
    return Object.fromEntries(
      (await metadata(OURS, `{ findOneApplication(id: "${appId}") { applicationVariables { key value } } }`)).findOneApplication.applicationVariables.map((v) => [v.key, v.value]),
    );
  };
  const setVariables = async (values) => {
    if (!made.saved) {
      const saved = await variables();
      // Twenty never reads a secret back, so it can't be restored: refuse to run over a real one. It shows a secret of
      // 10+ characters as its first characters and the mask, and anything shorter (empty, or this step's) as the mask.
      const set = SECRETS.filter((key) => saved[key] && saved[key] !== MASK);
      if (set.length) throw new Error(`${set.join(', ')} already set on this stack; the step would overwrite real keys. Clear them first.`);
      made.saved = saved;
    }
    for (const [key, value] of Object.entries(values)) {
      await metadata(OURS, 'mutation($k: String!, $v: String!, $a: UUID!) { updateOneApplicationVariable(key: $k, value: $v, applicationId: $a) }', { k: key, v: value, a: appId });
    }
    // The worker memoizes the workspace's variables for 10 s.
    await new Promise((resolve) => setTimeout(resolve, 11_000));
  };

  const create = async (object, data) => (await gql(`mutation($data: ${object}CreateInput!) { create${object}(data: $data) { id } }`, { data }))[`create${object}`].id;
  const person = (key, data = {}) =>
    create('Person', { name: { firstName: 'خط الوسطاء', lastName: `${key} ${run}` }, phones: { primaryPhoneNumber: PHONES[key], primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20' }, ...data });
  const egp = (value) => ({ amountMicros: value * 1_000_000, currencyCode: 'EGP' });
  const flat = async (key, by, price) => {
    ids[`${key}Property`] = await create('Property', { name: `عقار تجربة ${key} ${run}`, propertyType: 'APARTMENT', areaId: ids.area, sizeM2: 100, rooms: 3 });
    ids[key] = await create('Listing', { name: `عرض تجربة ${key} ${run}`, propertyId: ids[`${key}Property`], dealType: 'SALE', status: 'AVAILABLE', askingPrice: egp(price), ownerId: ids.owner, sourcedById: by });
  };

  // One signed webhook body from `from`, as Meta posts it: no Authorization, the signature over the exact bytes.
  // `text` is a string, or a whole message of another type ({ type: 'image', image: {...} }).
  // `sentAt` (ms) back-dates WhatsApp's timestamp, so the nudge step can play a draft on a clock of its own.
  const post = async (from, text, messageId, secret = SECRET, sentAt = Date.now()) => {
    const content = typeof text === 'string' ? { type: 'text', text: { body: text } } : text;
    const body = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_NUMBER_ID }, messages: [{ id: messageId, from, timestamp: String(Math.floor(sentAt / 1000)), ...content }] } }] }],
    });
    const signature = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
    const res = await fetch(`${SERVER}/s/realtor-line`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signature }, body });
    if (!res.ok) throw new Error(`POST /s/realtor-line answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res.json();
  };
  const asked = async (messageId) =>
    (await gql(`{ opsEvents(filter: { eventType: { eq: "realtor.asked" }, personId: { in: ${JSON.stringify([ids.ali, ids.badr])} } }, first: 200) { edges { node { id payload } } } }`)).opsEvents.edges
      .map((e) => e.node)
      .filter((e) => e.payload?.messageId === messageId);
  // A name, phone or its last four digits in `text`, links and ids left out (a uuid can hold any four digits).
  const leaks = (text, key, name) => {
    const plain = text.replace(/https?:\/\/\S+/g, '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '');
    return [name, PHONES[key], PHONES[key].slice(-4)].filter((part) => plain.includes(part));
  };
  const blockOf = (body, listing) => body.split('\n• ').find((block) => block.includes(listing)) ?? '';
  const message = (prefix) => `wamid.verify${run}${prefix}`;

  // The listing a reply links to.
  const linkedListing = (body) => body.match(/\/object\/listing\/([0-9a-f-]{36})/)?.[1] ?? null;
  // Ali's message, and the reply the fake got for it.
  const say = async (text, key) => {
    const before = made.graph.sent.length;
    const answer = await post(`20${PHONES.ali}`, text, message(key));
    if (answer.answered !== 1 || made.graph.sent.length !== before + 1) throw new Error(`"${text}" answered ${JSON.stringify(answer)}`);
    return made.graph.sent.at(-1).text.body;
  };
  // No digits in the name: a number typed right before the phone ("... 1781000000000 ٠109...") reads as one long
  // phone-like run and the owner's phone is lost (facts.ts phoneIn), so the run id is spelled in letters.
  const NEW_OWNER = `مالك جديد ${String(run).replace(/\d/g, (digit) => 'abcdefghij'[Number(digit)])}`;
  // The opening, two more messages and the owner: 200 m², 4 rooms, so none of the probe flats (100 m², 3) is the same.
  const sendFlat = async (prefix) => {
    await say(`عندي شقة للبيع في ${area} ٢٠٠م ٤ أوض`, `${prefix}1`);
    await say('الدور التاني لوكس مرخصة', `${prefix}2`);
    await say('ب ٣ مليون', `${prefix}3`);
    return say(`المالك ${NEW_OWNER} ٠${PHONES.newOwner}`, `${prefix}4`);
  };

  const removeProbes = async () => {
    const listings = ['cheapAli', 'cheapBadr', 'dear', 'added', 'withMedia', 'voiced'].map((k) => ids[k]).filter(Boolean);
    const people = ['ali', 'badr', 'owner', 'buyer', 'addedOwner', 'mediaOwner', 'voiceOwner'].map((k) => ids[k]).filter(Boolean);
    const destroy = (plural, field, values) => (values.length ? gql(`mutation { destroy${plural}(filter: { ${field}: { in: ${JSON.stringify(values)} } }) { id } }`) : null);
    // Events first, while their person and listing links still point at the probes; again at the end for late ones.
    const about = [...people, ...listings, ids.addedProperty, ids.withMediaProperty, ids.voicedProperty, ids.wish, ids.area, ...(ids.media ?? [])].filter(Boolean);
    const destroyEvents = () =>
      about.length ? gql(`mutation { destroyOpsEvents(filter: { or: [${['subjectId', 'personId', 'listingId'].map((f) => `{ ${f}: { in: ${JSON.stringify(about)} } }`).join(', ')}] }) { id } }`) : null;
    try {
      await destroyEvents();
      await destroy('Matches', 'buyerId', people);
      await destroy('Matches', 'listingId', listings);
      await destroy('WishAreas', 'wishId', ids.wish ? [ids.wish] : []);
      await destroy('Wishes', 'id', ids.wish ? [ids.wish] : []);
      await destroy('ListingSeens', 'listingId', listings);
      await destroy('Medias', 'id', ids.media ?? []);
      await destroy('Medias', 'checksum', ids.checksums ?? []);
      await destroy('Listings', 'id', listings);
      await destroy('Properties', 'id', ['cheapAliProperty', 'cheapBadrProperty', 'dearProperty', 'addedProperty', 'withMediaProperty', 'voicedProperty'].map((k) => ids[k]).filter(Boolean));
      await destroy('People', 'id', people);
      await destroy('Areas', 'id', ids.area ? [ids.area] : []);
      await destroyEvents();
      await removeEventsAbout(about);
      for (const key of Object.keys(ids)) delete ids[key];
    } finally {
      // The secrets held no real key before the step (setVariables refuses otherwise), so they go back to empty.
      if (made.saved) await setVariables(Object.fromEntries(VARIABLES.map((key) => [key, SECRETS.includes(key) ? '' : (made.saved[key] ?? '')])));
      made.saved = null;
      if (made.graph) await made.graph.close();
      made.graph = null;
    }
  };

  return Object.assign(
    [
      {
        // Probe rows, the stand-in Graph API and the variables that point the line at it.
        name: 'realtor-line-setup',
        async run() {
          made.graph = await startFakeGraph();
          await setVariables({
            WA_REALTOR_PHONE_NUMBER_ID: PHONE_NUMBER_ID,
            WA_ACCESS_TOKEN: 'vfy-acc',
            WA_APP_SECRET: SECRET,
            WA_VERIFY_TOKEN: VERIFY_TOKEN,
            WA_GRAPH_URL: made.graph.url,
            APP_URL,
            VOICE_BASE_URL: `${made.graph.url}/v1`,
            VOICE_API_KEY: 'vfy-voice',
            VOICE_MODEL: 'fake-whisper',
          });
          ids.area = await create('Area', { name: area });
          ids.ali = await person('ali', { brokerStatus: 'OUR_REALTOR' });
          ids.badr = await person('badr', { brokerStatus: 'OUR_REALTOR' });
          ids.owner = await person('owner');
          ids.buyer = await person('buyer');
          // The cheapest flats in the workspace, so they lead the five rows a reply shows.
          await flat('cheapAli', ids.ali, 1_001);
          await flat('cheapBadr', ids.badr, 1_002);
          await flat('dear', ids.ali, 2_500_000);
          ids.wish = await create('Wish', { name: `طلب تجربة ${run}`, buyerId: ids.buyer, dealType: 'SALE', status: 'ACTIVE', propertyTypes: ['APARTMENT'], budgetMax: egp(1_900_000) });
          await create('WishArea', { wishId: ids.wish, areaId: ids.area });
        },
      },
      {
        // The done-when question: both cheap flats, the dear one not, and the owner only on Ali's own flat.
        name: 'realtor-line-listings',
        async run() {
          const answer = await post(`20${PHONES.ali}`, 'عندنا شقة ٣ أوض تحت ٢ مليون؟', message('listings'));
          if (answer.answered !== 1) throw new Error(`the line answered ${JSON.stringify(answer)}`);
          const reply = made.graph.sent.at(-1);
          if (made.graph.sent.length !== 1 || reply.to !== `20${PHONES.ali}` || reply.auth !== 'Bearer vfy-acc') throw new Error(`the fake got ${JSON.stringify(made.graph.sent)}`);
          const body = reply.text.body;
          for (const listing of [ids.cheapAli, ids.cheapBadr]) if (!body.includes(`${APP_URL}/object/listing/${listing}`)) throw new Error(`no link to ${listing} in: ${body}`);
          if (body.includes(ids.dear)) throw new Error(`the 2.5M flat is in: ${body}`);
          const ownerName = `owner ${run}`;
          if (!blockOf(body, ids.cheapAli).includes(ownerName)) throw new Error(`no owner on Ali's own flat: ${body}`);
          const leaked = leaks(blockOf(body, ids.cheapBadr), 'owner', ownerName);
          if (leaked.length) throw new Error(`Badr's flat shows its owner (${leaked}) to Ali: ${body}`);
        },
      },
      {
        // A wishes question shows the wish and nothing of its buyer, in the reply or the event.
        name: 'realtor-line-wishes',
        async run() {
          await post(`20${PHONES.badr}`, `فيه طلبات على شقق في ${area}؟`, message('wishes'));
          const body = made.graph.sent.at(-1).text.body;
          if (!body.includes('طلب شغال')) throw new Error(`the wishes reply reads: ${body}`);
          const events = await asked(message('wishes'));
          if (events.length !== 1 || !events[0].payload.recordIds.includes(ids.wish)) throw new Error(`the event reads ${JSON.stringify(events)}`);
          const leaked = leaks(`${body}${JSON.stringify(events)}`, 'buyer', `buyer ${run}`);
          if (leaked.length) throw new Error(`the buyer leaked (${leaked}): ${body}`);
        },
      },
      {
        // A webhook retry of the same message sends nothing and writes no second event; a forged signature does nothing.
        name: 'realtor-line-replay-and-forgery',
        async run() {
          const before = made.graph.sent.length;
          const again = await post(`20${PHONES.ali}`, 'عندنا شقة ٣ أوض تحت ٢ مليون؟', message('listings'));
          if (again.answered !== 0 || made.graph.sent.length !== before) throw new Error(`the retry answered ${JSON.stringify(again)} and sent ${made.graph.sent.length - before}`);
          if ((await asked(message('listings'))).length !== 1) throw new Error('the retry wrote a second event');
          const forged = await post(`20${PHONES.ali}`, 'عندنا شقة؟', message('forged'), 'not-the-secret');
          if (forged.ok !== false || made.graph.sent.length !== before || (await asked(message('forged'))).length) throw new Error(`a forged body answered ${JSON.stringify(forged)}`);
        },
      },
      {
        // Meta's subscribe handshake: the challenge back for our verify token only.
        name: 'realtor-line-challenge',
        async run() {
          const get = async (token) => (await fetch(`${SERVER}/s/realtor-line?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=4242`)).text();
          const good = await get(VERIFY_TOKEN);
          const bad = await get('wrong');
          if (good !== '4242' || bad.includes('4242')) throw new Error(`the challenge answered ${JSON.stringify([good, bad])}`);
        },
      },
      {
        // Slice 2: a flat over four messages, the card, then تمام: one AVAILABLE listing sourced by Ali with an owner,
        // and nothing of the owner in any reply.
        name: 'realtor-line-intake',
        async run() {
          const card = await sendFlat('add');
          if (!card.includes('ملخص العرض')) throw new Error(`no summary card after the owner's phone: ${card}`);
          const done = await say('تمام', 'add5');
          ids.added = linkedListing(done);
          if (!done.startsWith('نزلت العرض') || !ids.added) throw new Error(`تمام answered: ${done}`);
          const listing = (await gql(`{ listings(filter: { id: { eq: "${ids.added}" } }) { edges { node { id status sourcedById ownerId propertyId } } } }`)).listings.edges[0]?.node;
          if (listing) Object.assign(ids, { addedOwner: listing.ownerId, addedProperty: listing.propertyId });
          if (!listing || listing.status !== 'AVAILABLE' || listing.sourcedById !== ids.ali || !listing.ownerId) throw new Error(`the listing reads ${JSON.stringify(listing)}`);
          // The command center lists it within 5 seconds: Twenty's listing.created and the line's own listed event.
          const deadline = Date.now() + 5000;
          let types = [];
          while (Date.now() < deadline) {
            types = (await gql(`{ opsEvents(filter: { subjectId: { eq: "${ids.added}" } }) { edges { node { eventType } } } }`)).opsEvents.edges.map((edge) => edge.node.eventType);
            if (types.includes('crm.listing.created') && types.includes('realtor.listed')) break;
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
          if (!types.includes('crm.listing.created') || !types.includes('realtor.listed')) throw new Error(`after 5 s the listing's events are ${JSON.stringify(types)}`);
          const replies = made.graph.sent.slice(-5).map((reply) => reply.text.body).join('\n');
          const leaked = leaks(replies, 'newOwner', NEW_OWNER);
          if (leaked.length) throw new Error(`the owner leaked into a reply (${leaked}): ${replies}`);
        },
      },
      {
        // The same flat again is asked about ("same one?") with a link to the listing just made; أيوه closes it.
        name: 'realtor-line-intake-duplicate',
        async run() {
          const asked = await sendFlat('dup');
          if (!asked.includes('هي دي نفس الشقة؟') || linkedListing(asked) !== ids.added) throw new Error(`the same flat again answered: ${asked}`);
          if (leaks(asked, 'newOwner', NEW_OWNER).length) throw new Error(`"same one?" names the owner: ${asked}`);
          const closed = await say('أيوه', 'dup5');
          if (!closed.includes('عندنا بالفعل')) throw new Error(`أيوه answered: ${closed}`);
          const count = (await gql(`{ listings(filter: { sourcedById: { eq: "${ids.ali}" } }) { totalCount } }`)).listings.totalCount;
          if (count !== 3) throw new Error(`Ali has ${count} listings, expected his two probes and the one added`);
        },
      },
      {
        // Slice 3: a photo opens a draft, a second photo and a pin follow, then the facts and تمام. The listing has
        // both photos, internal, on it and its property, and the property has the pin.
        name: 'realtor-line-media',
        async run() {
          const [first, second] = [`${run}1`, `${run}2`].map((id) => id.slice(-12));
          // Colours from the run's milliseconds, so no two runs (or a run's leftovers) share bytes.
          const [red, green, blue] = [run % 256, Math.floor(run / 256) % 256, Math.floor(run / 65536) % 256];
          for (const [id, bytes] of [[first, png(red, green, blue)], [second, png(255 - red, 255 - green, 255 - blue)]]) {
            made.graph.files.set(id, bytes);
            // Cleanup finds the line's media by these, even when the step fails before the listing exists.
            (ids.checksums ??= []).push(createHash('sha256').update(bytes).digest('hex'));
          }
          const photo = (id, caption) => ({ type: 'image', image: { id, mime_type: 'image/png', ...(caption ? { caption } : {}) } });
          const opened = await say(photo(first, `شقة للبيع في ${area} ٣٠٠م ٥ أوض`), 'media1');
          if (!opened.includes('• صورة') || !opened.includes('فاضل: السعر المطلوب كام؟')) throw new Error(`a photo with a caption answered: ${opened}`);
          await say(photo(second), 'media2');
          const pinned = await say({ type: 'location', location: { latitude: 31.1311, longitude: 30.6461 } }, 'media3');
          if (!pinned.includes('الموقع: متسجل على الخريطة')) throw new Error(`the pin answered: ${pinned}`);
          await say('الدور الخامس سوبر لوكس مرخصة ب ٤ مليون', 'media4');
          const card = await say(`المالك ${NEW_OWNER} ٠${PHONES.mediaOwner}`, 'media5');
          if (!card.includes('ملخص العرض') || !card.includes('• الصور: 2')) throw new Error(`the card reads: ${card}`);
          const done = await say('تمام', 'media6');
          ids.withMedia = linkedListing(done);
          if (!done.startsWith('نزلت العرض') || !ids.withMedia) throw new Error(`تمام answered: ${done}`);
          const listing = (await gql(`{ listings(filter: { id: { eq: "${ids.withMedia}" } }) { edges { node { ownerId propertyId } } } }`)).listings.edges[0]?.node;
          if (listing) Object.assign(ids, { mediaOwner: listing.ownerId, withMediaProperty: listing.propertyId });
          const property = (await gql(`{ properties(filter: { id: { eq: "${listing?.propertyId}" } }) { edges { node { latitude longitude } } } }`)).properties.edges[0]?.node;
          if (property?.latitude !== 31.1311 || property?.longitude !== 30.6461) throw new Error(`the property's pin reads ${JSON.stringify(property)}`);
          const media = (await gql(`{ medias(filter: { listingId: { eq: "${ids.withMedia}" } }) { edges { node { id kind visibility propertyId file { fileId } } } } }`)).medias.edges.map((edge) => edge.node);
          ids.media = media.map((row) => row.id);
          const wrong = media.filter((row) => row.kind !== 'PHOTO' || row.visibility !== 'INTERNAL' || row.propertyId !== listing.propertyId || !row.file?.length);
          if (media.length !== 2 || wrong.length) throw new Error(`the listing's media read ${JSON.stringify(media)}`);
        },
      },
      {
        // Slice 4: a voice note opens the flat, text adds the rest, a voice "تمام" publishes; every voice reply starts
        // with what was heard. A voice note the service cannot hear asks for it again.
        name: 'realtor-line-voice',
        async run() {
          const voice = (key, text) => {
            const id = `${run}${key}`.slice(-12);
            const bytes = `vfy-voice-${run}-${key}`;
            made.graph.voices.set(id, Buffer.from(bytes));
            if (text) made.graph.said.set(bytes, text);
            return { type: 'audio', audio: { id, mime_type: VOICE_MIME, voice: true } };
          };
          const opener = `عندي شقة للبيع في ${area} ١٥٠م ٢ أوض`;
          const opened = await say(voice('7', opener), 'voice1');
          if (!opened.startsWith(`سمعت: «${opener}»`) || !opened.includes('فاضل: ')) throw new Error(`a voice note answered: ${opened}`);
          await say('الدور التاني لوكس مرخصة', 'voice2');
          await say('ب ٣ مليون', 'voice3');
          const card = await say(`المالك ${NEW_OWNER} ٠${PHONES.voiceOwner}`, 'voice4');
          if (!card.includes('ملخص العرض')) throw new Error(`the card reads: ${card}`);
          const done = await say(voice('8', 'تمام'), 'voice5');
          ids.voiced = linkedListing(done);
          if (!done.includes('نزلت العرض') || !ids.voiced) throw new Error(`a voice تمام answered: ${done}`);
          const listing = (await gql(`{ listings(filter: { id: { eq: "${ids.voiced}" } }) { edges { node { status sourcedById ownerId propertyId } } } }`)).listings.edges[0]?.node;
          if (listing) Object.assign(ids, { voiceOwner: listing.ownerId, voicedProperty: listing.propertyId });
          if (listing?.status !== 'AVAILABLE' || listing.sourcedById !== ids.ali) throw new Error(`the voiced listing reads ${JSON.stringify(listing)}`);
          if (made.graph.heard.some((call) => call.auth !== 'Bearer vfy-voice')) throw new Error(`the speech-to-text got ${JSON.stringify(made.graph.heard)}`);
          const unheard = await say(voice('9', null), 'voice6');
          if (unheard !== 'مسمعتش الرسالة الصوتية كويس. ابعتها تاني أو اكتبها.') throw new Error(`an unheard voice note answered: ${unheard}`);
          const events = await asked(message('voice6'));
          if (events.length !== 1 || events[0].payload.voice !== 'unheard' || events[0].payload.question !== '') throw new Error(`the unheard note's event reads ${JSON.stringify(events)}`);
        },
      },
      {
        // Slice 5: Badr stops halfway through a flat. On a clock two days back (so the job's own 15-minute runs never
        // see his draft inside WhatsApp's 24 h window), the job asks his open question after 2 h of silence or more, once per
        // silence, at most twice a Cairo day, and never in quiet hours.
        name: 'realtor-line-nudge',
        async run() {
          const HOUR = 3_600_000;
          const day = new Date();
          // 08:00 UTC two days ago: 10:00 or 11:00 in Cairo, so every run below but the last is outside quiet hours.
          const start = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - 2, 8);
          const clock = (hours) => new Date(start + hours * HOUR).toISOString();
          const badr = async (text, key, hours) => {
            const answer = await post(`20${PHONES.badr}`, text, message(key), SECRET, start + hours * HOUR);
            if (answer.answered !== 1) throw new Error(`Badr's "${text}" answered ${JSON.stringify(answer)}`);
            return made.graph.sent.at(-1).text.body;
          };
          const nudge = async (hours, want) => {
            const before = made.graph.sent.length;
            const summary = await runJob('realtor-line-nudge', { now: clock(hours) });
            for (const [key, value] of Object.entries(want)) {
              const got = key === 'sent' || key === 'off' ? summary[key] : summary.skipped?.[key];
              if (got !== value) throw new Error(`the nudge at +${hours} h read ${JSON.stringify(summary)}, expected ${key} ${value}`);
            }
            return made.graph.sent.slice(before).filter((reply) => reply.to === `20${PHONES.badr}`).map((reply) => reply.text.body);
          };
          const opened = await badr(`عندي شقة للبيع في ${area} ٩٠ متر`, 'nudge1', 0);
          if (!opened.includes('فاضل: السعر المطلوب كام؟')) throw new Error(`Badr's opener answered: ${opened}`);
          const first = await nudge(3, { sent: 1 });
          if (first.length !== 1 || !first[0].includes('فاضل: السعر المطلوب كام؟') || !first[0].includes(`${area}`)) throw new Error(`the first nudge reads ${JSON.stringify(first)}`);
          await nudge(3.5, { sent: 0, nudged: 1 });
          await badr('ب ٢ مليون', 'nudge2', 4);
          const second = await nudge(6.5, { sent: 1 });
          if (second.length !== 1 || !second[0].includes('فاضل: كام أوضة؟')) throw new Error(`the second nudge reads ${JSON.stringify(second)}`);
          await badr('٣', 'nudge3', 7);
          await nudge(10, { sent: 0, cap: 1 });
          // 22:00 UTC is midnight or 01:00 in Cairo.
          await nudge(14, { sent: 0, off: 'quiet' });
          // 15:30 UTC the next day: past WhatsApp's 24 h window since his last message, so no free text may go.
          // He drops out of the job's 24 h read; the 23¾ h margin inside the window is unit-tested (nudge.spec.ts).
          const late = await nudge(31.5, { sent: 0 });
          if (late.length) throw new Error(`a nudge went past the 24 h window: ${JSON.stringify(late)}`);
          const events = (await gql(`{ opsEvents(filter: { eventType: { eq: "realtor.nudged" }, subjectId: { eq: "${ids.badr}" } }) { edges { node { payload } } } }`)).opsEvents.edges.map((edge) => edge.node.payload);
          const nths = events.map((payload) => payload.nth).sort();
          if (nths.join() !== '1,2' || events.some((payload) => payload.day !== clock(0).slice(0, 10))) throw new Error(`Badr's nudge events read ${JSON.stringify(events)}`);
          const closed = await badr('الغي', 'nudge4', 8);
          if (!closed.includes('لغيت العرض')) throw new Error(`الغي answered: ${closed}`);
        },
      },
      {
        name: 'cleanup-realtor-line',
        async run() {
          const people = [ids.ali, ids.badr, ids.addedOwner, ids.mediaOwner, ids.voiceOwner].filter(Boolean);
          const listings = [ids.added, ids.withMedia, ids.voiced].filter(Boolean);
          await removeProbes();
          const left = (await gql(`{ people(filter: { id: { in: ${JSON.stringify(people)} } }) { edges { node { id } } } }`)).people.edges;
          if (left.length) throw new Error('probe people are left after cleanup');
          const events = (await gql(`{ opsEvents(filter: { subjectId: { in: ${JSON.stringify([...people, ...listings])} } }) { edges { node { id } } } }`)).opsEvents.edges;
          if (events.length) throw new Error(`${events.length} probe events are left after cleanup`);
          const rows = listings.length ? (await gql(`{ listings(filter: { id: { in: ${JSON.stringify(listings)} } }) { totalCount } }`)).listings.totalCount : 0;
          if (rows) throw new Error('the added listings are left after cleanup');
          const media = ids.media?.length ? (await gql(`{ medias(filter: { id: { in: ${JSON.stringify(ids.media)} } }) { totalCount } }`)).medias.totalCount : 0;
          if (media) throw new Error('the line\'s media are left after cleanup');
        },
      },
    ],
    { cleanup: removeProbes },
  );
};

// Registers this module's steps with verify.mjs (groups.mjs). After group-posts (175): no page, API only.
export const group = {
  name: 'realtor-line',
  order: 178,
  steps: realtorLineSteps,
  scope: [
    { glob: 'packages/twenty-apps/alameen/src/realtor-line/**', why: 'the line: webhook, parser, tools, replies' },
    { glob: 'packages/twenty-apps/alameen/src/logic-functions/realtor-line*.ts', why: 'the two routes and the nudge job' },
    { glob: 'packages/twenty-apps/alameen/src/command-center/modules/realtor.module.ts', why: 'the asked, intake, listed and nudged events, the nudge job and its switch' },
    { glob: 'packages/twenty-apps/alameen/src/groups/{rules,sort}.ts', why: 'the phrase rules the question parser reuses' },
    { glob: 'packages/twenty-apps/alameen/src/jobs/{phone,market}.ts', why: 'the phone key that finds the realtor; the rules\' land units' },
    { glob: 'packages/twenty-apps/alameen/src/fields/property-types.ts', why: 'the property type labels on the cards' },
    { glob: 'packages/twenty-apps/alameen/src/media/**', why: 'media-file hashes and thumbnails the photos the line stores' },
  ],
};
