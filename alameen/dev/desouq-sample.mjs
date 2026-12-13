// The Desouk sample (B7, #37): a market big and messy enough to test every module on (ruling #8). Made-up
// names, every one ending in (عينة), no real people from the research; phones +2010999900<20-49> for people
// and <90-91> for offices (verify's probes use 5x-8x). seed.mjs adds these rows to its own sample, so they get
// its fixed-id, create-once rule: a rerun writes nothing.
// The messy cases the modules must survive:
//   - one flat posted in 3 Facebook groups by 2 offices' brokers at 3 prices (flatThreeGroups),
//   - a price climbing 3M → 3.5M → 4.5M → 5M over two months (houseClimb),
//   - a "للبيع السريع" drop from 2.4M to 1.9M (flatFastSale),
//   - 4 brokers whose one phone is on posts of many different properties (broker likelihood HIGH),
//   - 5 listings last confirmed over 30 days ago (the freshness job unconfirms them and books a call),
//   - wishes that match listings and fresh sightings, and two that match nothing,
//   - viewings (done, no-show, booked, cancelled) and deals whose commission is part paid or not paid at all.
// Times are relative to the run that creates a row. Usage: import { desouqSample } and pass seed.mjs's helpers.
import { sampleId } from './sample-id.mjs';

const id = (row) => sampleId('desouq', row);
const arabic = (n) => n.toLocaleString('ar-EG', { useGrouping: false });

const AREAS = {
  galaa: ['شارع الجلاء - دسوق', 'DESOUK_CITY'],
  station: ['المحطة - دسوق', 'DESOUK_CITY'],
  corniche: ['الكورنيش - دسوق', 'DESOUK_CITY'],
  maahad: ['المعهد الديني - دسوق', 'DESOUK_CITY'],
  shabas: ['شباس عمير', 'VILLAGE'],
  mahalla: ['محلة أبو علي', 'VILLAGE'],
  kafr: ['كفر الشيخ - المدينة', 'GOVERNORATE'],
};

const OFFICES = {
  fajr: ['مكتب الفجر للعقارات', 'galaa', '90'],
  baraka: ['مكتب البركة', 'station', '91'],
};

// key: [first name, phone suffix, fields]. Brokers post; owners own listings; buyers have wishes.
const PEOPLE = {
  // Four outside brokers, each one phone on posts of several different properties.
  brokerReda: ['رضا السمسار', '20', { companyId: 'fajr', brokerStatus: 'BROKER' }],
  brokerShaaban: ['شعبان السمسار', '21', { companyId: 'baraka' }],
  brokerGamal: ['جمال السمسار', '22', {}],
  brokerWael: ['وائل السمسار', '23', {}],
  // Owners, across the seller stages (most listed with us).
  ownerFathy: ['فتحي', '24', { sellerStage: 'LISTED', leadSource: 'SIGN' }],
  ownerNabil: ['نبيل', '25', { sellerStage: 'LISTED', leadSource: 'GROUP' }],
  ownerSamira: ['سميرة', '26', { sellerStage: 'LISTED', leadSource: 'REFERRAL' }],
  ownerKhaled: ['خالد', '27', { sellerStage: 'LISTED', leadSource: 'POST' }],
  ownerMona: ['منى', '28', { sellerStage: 'LISTED', leadSource: 'PAGE_DM' }],
  ownerHassan: ['حسن', '29', { sellerStage: 'LISTED', leadSource: 'DIRECT_OUTREACH' }],
  ownerIbrahim: ['إبراهيم', '30', { sellerStage: 'LISTED', leadSource: 'DAD' }],
  ownerZeinab: ['زينب', '31', { sellerStage: 'SHOOT_BOOKED', leadSource: 'SIGN', temperature: 'HOT' }],
  ownerMagdy: ['مجدي', '32', { sellerStage: 'CALL', leadSource: 'GROUP', temperature: 'WARM', priceWanted: 2_800_000 }],
  ownerSafaa: ['صفاء', '33', { sellerStage: 'QUALIFIED', leadSource: 'AD' }],
  ownerTarek: ['طارق', '34', { sellerStage: 'STARTED', leadSource: 'AD', temperature: 'RESEARCHING' }],
  ownerRagab: ['رجب', '35', { sellerStage: 'LOST', leadSource: 'SIGN' }],
  // A neighbour who sends us people (before Yasser, whom he sent: a row links only rows made before it).
  neighbourSaad: ['سعد', '48', {}],
  // Buyers, across the buyer stages.
  buyerAmira: ['أميرة', '36', { buyerStage: 'QUALIFIED', temperature: 'HOT', leadSource: 'GROUP' }],
  buyerMostafa: ['مصطفى', '37', { buyerStage: 'CALL_BOOKED', temperature: 'WARM', leadSource: 'AD' }],
  buyerNour: ['نور', '38', { buyerStage: 'CALL', temperature: 'WARM', leadSource: 'PAGE_DM' }],
  buyerYasser: ['ياسر', '39', { buyerStage: 'FEE_AGREED', temperature: 'HOT', leadSource: 'REFERRAL' }],
  buyerDina: ['دينا', '40', { buyerStage: 'VIEWING', temperature: 'HOT', leadSource: 'POST' }],
  buyerOsama: ['أسامة', '41', { buyerStage: 'DEAL', temperature: 'HOT', leadSource: 'GROUP' }],
  buyerRana: ['رنا', '42', { buyerStage: 'DEAL', temperature: 'WARM', leadSource: 'SIGN' }],
  buyerKarim: ['كريم', '43', { buyerStage: 'STARTED', temperature: 'RESEARCHING', leadSource: 'AD' }],
  buyerHoda: ['هدى', '44', { buyerStage: 'QUALIFIED', temperature: 'WARM', leadSource: 'GROUP' }],
  buyerSherif: ['شريف', '45', { buyerStage: 'LOST', leadSource: 'AD' }],
  buyerAya: ['آية', '46', { buyerStage: 'QUALIFIED', temperature: 'WARM', leadSource: 'DAD' }],
  buyerWalid: ['وليد', '47', { buyerStage: 'CALL', temperature: 'WARM', leadSource: 'DIRECT_OUTREACH' }],
  // A buyer who must sell their flat first (on both boards).
  bothAdel: ['عادل التاجر', '49', { buyerStage: 'QUALIFIED', sellerStage: 'QUALIFIED', temperature: 'WARM', leadSource: 'REFERRAL' }],
};

const TYPE_NAME = { APARTMENT: 'شقة', HOUSE: 'بيت', BUILDING_LAND: 'أرض مباني', AGRICULTURAL_LAND: 'أرض زراعية', SHOP: 'محل', BUILDING: 'عمارة', FACTORY: 'مصنع' };

// key: [type, area, m², deal type, price in EGP (a month's rent for RENT)]. The first 25 are listed with us.
const PROPERTIES = {
  flatGalaa140: ['APARTMENT', 'galaa', 140, 'SALE', 1_900_000],
  flatGalaa110: ['APARTMENT', 'galaa', 110, 'SALE', 1_500_000],
  flatStation160: ['APARTMENT', 'station', 160, 'SALE', 2_300_000],
  flatStation95: ['APARTMENT', 'station', 95, 'SALE', 1_200_000],
  flatCorniche180: ['APARTMENT', 'corniche', 180, 'SALE', 3_200_000],
  flatCorniche130: ['APARTMENT', 'corniche', 130, 'SALE', 2_200_000],
  flatMaahad120: ['APARTMENT', 'maahad', 120, 'SALE', 1_600_000],
  flatMaahad150: ['APARTMENT', 'maahad', 150, 'SALE', 2_000_000],
  houseShabas200: ['HOUSE', 'shabas', 200, 'SALE', 1_400_000],
  houseMahalla250: ['HOUSE', 'mahalla', 250, 'SALE', 1_800_000],
  landGalaa300: ['BUILDING_LAND', 'galaa', 300, 'SALE', 4_500_000],
  landShabas600: ['AGRICULTURAL_LAND', 'shabas', 600, 'SALE', 1_100_000],
  shopStation40: ['SHOP', 'station', 40, 'SALE', 900_000],
  buildingMaahad400: ['BUILDING', 'maahad', 400, 'SALE', 7_500_000],
  flatGalaa125: ['APARTMENT', 'galaa', 125, 'SALE', 1_750_000],
  flatStation100: ['APARTMENT', 'station', 100, 'SALE', 1_350_000],
  flatCorniche150: ['APARTMENT', 'corniche', 150, 'SALE', 2_600_000],
  houseMahalla180: ['HOUSE', 'mahalla', 180, 'SALE', 1_300_000],
  landMahalla250: ['BUILDING_LAND', 'mahalla', 250, 'SALE', 1_250_000],
  flatGalaaRent: ['APARTMENT', 'galaa', 120, 'RENT', 4_000],
  flatStationRent: ['APARTMENT', 'station', 90, 'RENT', 3_000],
  flatCornicheRent: ['APARTMENT', 'corniche', 145, 'RENT', 6_500],
  shopGalaaRent: ['SHOP', 'galaa', 35, 'RENT', 5_000],
  flatMaahadRent: ['APARTMENT', 'maahad', 110, 'RENT', 3_500],
  houseShabasRent: ['HOUSE', 'shabas', 180, 'RENT', 2_500],
  // Seen on the market, not listed with us.
  flatThreeGroups: ['APARTMENT', 'station', 130, 'SALE', 1_950_000],
  houseClimb: ['HOUSE', 'corniche', 220, 'SALE', 5_000_000],
  flatFastSale: ['APARTMENT', 'galaa', 135, 'SALE', 1_900_000],
  flatMaahad90: ['APARTMENT', 'maahad', 90, 'SALE', 1_150_000],
  flatCorniche200: ['APARTMENT', 'corniche', 200, 'SALE', 3_600_000],
  landKafr500: ['BUILDING_LAND', 'kafr', 500, 'SALE', 6_000_000],
  factoryKafr: ['FACTORY', 'kafr', 1200, 'SALE', 12_000_000],
  flatKafr120: ['APARTMENT', 'kafr', 120, 'SALE', 1_700_000],
  houseShabas150: ['HOUSE', 'shabas', 150, 'SALE', 1_000_000],
  landMahalla1000: ['AGRICULTURAL_LAND', 'mahalla', 1000, 'SALE', 1_600_000],
  shopCorniche60: ['SHOP', 'corniche', 60, 'SALE', 1_500_000],
  flatStation120: ['APARTMENT', 'station', 120, 'SALE', 1_550_000],
  flatGalaa160: ['APARTMENT', 'galaa', 160, 'SALE', 2_250_000],
  flatStationRent2: ['APARTMENT', 'station', 105, 'RENT', 3_200],
  buildingGalaa300: ['BUILDING', 'galaa', 300, 'SALE', 6_500_000],
};

// key: [property, owner, listed days ago, last confirmed days ago, extra fields]. Five last confirmed over 30
// days ago (stale*), one reserved and one sold (their deals below), one with installments.
const LISTINGS = {
  galaa140: ['flatGalaa140', 'ownerFathy', 25, 4],
  galaa110: ['flatGalaa110', 'ownerNabil', 18, 2],
  station160: ['flatStation160', 'ownerSamira', 30, 6, { status: 'RESERVED' }],
  station95: ['flatStation95', 'ownerKhaled', 12, 1],
  corniche180: ['flatCorniche180', 'ownerMona', 40, 8, { downPaymentPercent: 0.3, installmentYears: 4 }],
  corniche130: ['flatCorniche130', 'ownerHassan', 22, 5],
  maahad120: ['flatMaahad120', 'ownerIbrahim', 50, 10, { status: 'SOLD' }],
  maahad150: ['flatMaahad150', 'ownerFathy', 15, 3, { negotiable: true }],
  shabas200: ['houseShabas200', 'ownerNabil', 20, 7],
  mahalla250: ['houseMahalla250', 'ownerSamira', 28, 9],
  landGalaa: ['landGalaa300', 'ownerKhaled', 35, 12],
  landShabas: ['landShabas600', 'ownerMona', 14, 6],
  shopStation: ['shopStation40', 'ownerHassan', 9, 2],
  buildingMaahad: ['buildingMaahad400', 'ownerIbrahim', 60, 14],
  galaa125: ['flatGalaa125', 'ownerNabil', 10, 1, { bumpFrequency: 'DAILY' }],
  galaaRent: ['flatGalaaRent', 'ownerFathy', 8, 2],
  stationRent: ['flatStationRent', 'ownerSamira', 11, 4],
  cornicheRent: ['flatCornicheRent', 'ownerMona', 16, 3],
  shopGalaaRent: ['shopGalaaRent', 'ownerKhaled', 6, 1],
  maahadRent: ['flatMaahadRent', 'ownerHassan', 19, 5],
  staleStation100: ['flatStation100', 'ownerKhaled', 70, 35],
  staleCorniche150: ['flatCorniche150', 'ownerMona', 90, 45],
  staleMahalla180: ['houseMahalla180', 'ownerIbrahim', 65, 33],
  staleLandMahalla: ['landMahalla250', 'ownerNabil', 120, 60],
  staleShabasRent: ['houseShabasRent', 'ownerFathy', 55, 38],
};

const group = (name, post) => ({ primaryLinkUrl: `https://www.facebook.com/groups/${name}/posts/${post}`, primaryLinkLabel: '' });
const GROUPS = ['desouk-akarat-sample', 'desouk-sale-rent-sample', 'kafrelsheikh-homes-sample', 'desouk-for-sale-sample'];

// The messy cases, by hand: [row, property, poster, source, days ago, price, extra fields].
const MESSY = [
  // One flat, three groups, two offices' brokers, three prices.
  ['threeGroupsReda1', 'flatThreeGroups', 'brokerReda', 'FACEBOOK_GROUP', 9, 1_950_000, { postUrl: group(GROUPS[0], 'sample-1001') }],
  ['threeGroupsReda2', 'flatThreeGroups', 'brokerReda', 'FACEBOOK_GROUP', 8, 2_000_000, { postUrl: group(GROUPS[1], 'sample-1002') }],
  ['threeGroupsShaaban', 'flatThreeGroups', 'brokerShaaban', 'FACEBOOK_GROUP', 6, 2_150_000, { postUrl: group(GROUPS[2], 'sample-1003') }],
  // A price that keeps climbing.
  ['climb1', 'houseClimb', 'brokerGamal', 'FACEBOOK_GROUP', 62, 3_000_000, { postUrl: group(GROUPS[0], 'sample-1011') }],
  ['climb2', 'houseClimb', 'brokerGamal', 'FACEBOOK_GROUP', 45, 3_500_000, { postUrl: group(GROUPS[0], 'sample-1012') }],
  ['climb3', 'houseClimb', 'brokerWael', 'FACEBOOK_GROUP', 24, 4_500_000, { postUrl: group(GROUPS[3], 'sample-1013') }],
  ['climb4', 'houseClimb', 'brokerGamal', 'FACEBOOK_GROUP', 5, 5_000_000, { postUrl: group(GROUPS[1], 'sample-1014') }],
  // A fast-sale drop by the owner.
  ['fastSale1', 'flatFastSale', null, 'OWNER', 26, 2_400_000, { notes: 'المالك عايز ٢٫٤ مليون (عينة)' }],
  ['fastSale2', 'flatFastSale', null, 'OWNER', 3, 1_900_000, { notes: 'للبيع السريع: نزل لـ ١٫٩ مليون (عينة)' }],
  // The same land as a sign and per m² at another office.
  ['landGalaaSign', 'landGalaa300', null, 'SIGN', 20, 4_600_000],
  ['landGalaaPerM2', 'landGalaa300', null, 'OTHER_OFFICE', 11, 15_500, { priceUnit: 'PER_M2' }],
];

// The rest, spread by a fixed rule so the file stays readable: each broker cycles through properties, and
// some posts carry no poster (a sign, an owner, a referral). 59 rows, so 70 sightings with the messy ones.
const POSTERS = ['brokerReda', 'brokerShaaban', 'brokerGamal', 'brokerWael', null];
const SOURCES = ['FACEBOOK_GROUP', 'FACEBOOK_GROUP', 'FACEBOOK_GROUP', 'OTHER_OFFICE', 'SIGN', 'OWNER', 'REFERRAL'];
const SPREAD = Array.from({ length: 59 }, (_, n) => {
  const keys = Object.keys(PROPERTIES);
  const property = keys[(n * 7) % keys.length];
  const poster = POSTERS[n % POSTERS.length];
  const source = poster ? SOURCES[n % 4] : SOURCES[4 + (n % 3)];
  const daysAgo = 1 + ((n * 11) % 80);
  const price = Math.round((PROPERTIES[property][4] * (0.92 + ((n * 13) % 17) / 100)) / 1000) * 1000;
  return [`spread${n + 1}`, property, poster, source, daysAgo, price,
    source === 'FACEBOOK_GROUP' ? { postUrl: group(GROUPS[n % GROUPS.length], `sample-${2000 + n}`) } : {}];
});

// key: [buyer, deal type, types, areas, min, max, payment, extra]. The first seven match listings or fresh
// sightings; the factory and the village rent match nothing.
const WISHES = {
  amiraStation: ['buyerAmira', 'SALE', ['APARTMENT'], ['station', 'galaa'], 1_200_000, 2_000_000, 'CASH'],
  mostafaCorniche: ['buyerMostafa', 'SALE', ['APARTMENT'], ['corniche'], 2_000_000, 3_000_000, 'CASH'],
  nourInstallments: ['buyerNour', 'SALE', ['APARTMENT'], ['corniche', 'maahad'], 2_500_000, 3_300_000, 'INSTALLMENTS',
    { downPaymentMax: 1_000_000, installmentYearsMin: 3 }],
  yasserLand: ['buyerYasser', 'SALE', ['BUILDING_LAND'], ['galaa', 'mahalla'], 1_000_000, 5_000_000, 'CASH'],
  dinaHouse: ['buyerDina', 'SALE', ['HOUSE'], ['shabas', 'mahalla'], 1_000_000, 1_600_000, 'EITHER'],
  hodaRent: ['buyerHoda', 'RENT', ['APARTMENT'], ['galaa', 'station'], 2_500, 4_500, 'CASH'],
  ayaShop: ['buyerAya', 'SALE', ['SHOP'], ['station', 'corniche'], 700_000, 1_600_000, 'CASH'],
  walidFactory: ['buyerWalid', 'SALE', ['FACTORY'], ['station'], 5_000_000, 8_000_000, 'CASH'],
  adelRentVillage: ['bothAdel', 'RENT', ['APARTMENT'], ['mahalla'], 1_000, 2_000, 'CASH'],
  karimAny: ['buyerKarim', 'SALE', [], ['maahad', 'station'], 1_000_000, 1_700_000, 'CASH'],
};

export const desouqSample = ({ daysAgo, egp, phone }) => {
  const area = (key) => id(`area-${key}`);
  const office = (key) => id(`office-${key}`);
  const person = (key) => id(`person-${key}`);
  const property = (key) => id(`property-${key}`);
  const listing = (key) => id(`listing-${key}`);
  const wish = (key) => id(`wish-${key}`);
  const viewing = (key) => id(`viewing-${key}`);
  const deal = (key) => id(`deal-${key}`);
  const nameOf = (key) => `${PEOPLE[key][0]} (عينة)`;
  const propertyName = (key) => {
    const [type, at, size] = PROPERTIES[key];
    return `${TYPE_NAME[type]} ${arabic(size)} متر - ${AREAS[at][0]} (عينة)`;
  };
  const listingName = (key) => {
    const [propertyKey] = LISTINGS[key];
    return `${PROPERTIES[propertyKey][3] === 'RENT' ? 'إيجار' : 'بيع'} ${propertyName(propertyKey)}`;
  };
  const personFields = ({ companyId, priceWanted, ...rest }) => ({
    ...rest,
    ...(companyId && { companyId: office(companyId) }),
    ...(priceWanted && { priceWanted: egp(priceWanted) }),
  });
  const sighting = ([row, propertyKey, poster, source, days, price, extra = {}]) => ({
    id: id(`sighting-${row}`),
    name: `${source === 'FACEBOOK_GROUP' ? 'بوست' : source === 'SIGN' ? 'يافطة' : 'عرض'} ${propertyName(propertyKey)}`,
    propertyId: property(propertyKey),
    ...(poster && { posterId: person(poster) }),
    source,
    dealType: PROPERTIES[propertyKey][3],
    priceUnit: 'TOTAL',
    price: egp(price),
    seenAt: daysAgo(days),
    ...extra,
  });

  return {
    areas: Object.entries(AREAS).map(([key, [name, ring]]) => ({ id: area(key), name: `${name} (عينة)`, ring })),
    companies: Object.entries(OFFICES).map(([key, [name, at, phoneSuffix]]) => ({
      id: office(key), name: `${name} (عينة)`, officeType: 'OFFICE', relationship: 'NONE', areaId: area(at), phones: phone(phoneSuffix),
    })),
    people: Object.entries(PEOPLE).map(([key, [first, phoneSuffix, fields]]) => ({
      id: person(key), name: { firstName: first, lastName: '(عينة)' }, phones: phone(phoneSuffix), ...personFields(fields),
      ...(key === 'buyerYasser' && { referredById: person('neighbourSaad') }),
    })),
    properties: Object.entries(PROPERTIES).map(([key, [propertyType, at, sizeM2]]) => ({
      id: property(key), name: propertyName(key), propertyType, areaId: area(at), sizeM2,
    })),
    listings: Object.entries(LISTINGS).map(([key, [propertyKey, owner, listed, confirmed, extra = {}]]) => ({
      id: listing(key), name: listingName(key), propertyId: property(propertyKey), ownerId: person(owner),
      dealType: PROPERTIES[propertyKey][3], status: 'AVAILABLE', askingPrice: egp(PROPERTIES[propertyKey][4]),
      // Made the day it was listed, so the 48-hour جديد strip holds only what a test adds, not the whole sample.
      createdAt: daysAgo(listed), listedAt: daysAgo(listed), lastConfirmedAt: daysAgo(confirmed), ...extra,
    })),
    sightings: [...MESSY, ...SPREAD].map(sighting),
    wishes: Object.entries(WISHES).map(([key, [buyer, dealType, propertyTypes, , min, max, paymentMode, extra = {}]]) => ({
      id: wish(key), name: `طلب ${nameOf(buyer)}`, buyerId: person(buyer), dealType, propertyTypes,
      budgetMin: egp(min), budgetMax: egp(max), paymentMode,
      ...(extra.downPaymentMax && { downPaymentMax: egp(extra.downPaymentMax) }),
      ...(extra.installmentYearsMin && { installmentYearsMin: extra.installmentYearsMin }),
    })),
    wishAreas: Object.entries(WISHES).flatMap(([key, [, , , areas]]) => areas.map((at) => ({
      id: id(`wish-area-${key}-${at}`), name: `${AREAS[at][0]} (عينة)`, wishId: wish(key), areaId: area(at),
    }))),
    viewings: [
      { id: viewing('dinaShabas'), name: `${nameOf('buyerDina')} تعاين ${propertyName('houseShabas200')}`, startsAt: daysAgo(2), status: 'DONE',
        mode: 'IN_PERSON', outcome: 'THINKING', buyerId: person('buyerDina'), propertyId: property('houseShabas200'), listingId: listing('shabas200'),
        feePercent: 1, feeAgreedAt: daysAgo(3) },
      { id: viewing('yasserLandNoShow'), name: `${nameOf('buyerYasser')} يعاين ${propertyName('landGalaa300')}`, startsAt: daysAgo(4), status: 'NO_SHOW',
        mode: 'IN_PERSON', buyerId: person('buyerYasser'), propertyId: property('landGalaa300'), listingId: listing('landGalaa'), feePercent: 1, feeAgreedAt: daysAgo(6) },
      { id: viewing('amiraStation95'), name: `${nameOf('buyerAmira')} تعاين ${propertyName('flatStation95')}`, startsAt: daysAgo(-1), status: 'BOOKED',
        mode: 'IN_PERSON', buyerId: person('buyerAmira'), propertyId: property('flatStation95'), listingId: listing('station95') },
      { id: viewing('mostafaCancelled'), name: `${nameOf('buyerMostafa')} يعاين ${propertyName('flatCorniche130')}`, startsAt: daysAgo(1), status: 'CANCELLED',
        mode: 'VIDEO', buyerId: person('buyerMostafa'), propertyId: property('flatCorniche130'), listingId: listing('corniche130') },
    ],
    // The sold flat: buyer paid part of their 1%, the seller nothing yet. The reserved flat: contract signed,
    // nothing paid. A rent: agreed, only a deposit in.
    deals: [
      { id: deal('maahadSold'), name: `بيع ${propertyName('flatMaahad120')} لـ${nameOf('buyerOsama')}`, stage: 'CLOSED', dealType: 'SALE',
        propertyId: property('flatMaahad120'), listingId: listing('maahad120'), buyerId: person('buyerOsama'), sellerId: person('ownerIbrahim'),
        soldPrice: egp(1_550_000), askingPrice: egp(1_600_000), agreedAt: daysAgo(9), buyerFoundVia: 'GROUP', propertyFoundVia: 'OWNER' },
      { id: deal('stationReserved'), name: `بيع ${propertyName('flatStation160')} لـ${nameOf('buyerRana')}`, stage: 'CONTRACT_SIGNED', dealType: 'SALE',
        propertyId: property('flatStation160'), listingId: listing('station160'), buyerId: person('buyerRana'), sellerId: person('ownerSamira'),
        soldPrice: egp(2_250_000), askingPrice: egp(2_300_000), agreedAt: daysAgo(3), buyerFoundVia: 'SIGN', propertyFoundVia: 'REFERRAL' },
      { id: deal('cornicheRent'), name: `إيجار ${propertyName('flatCornicheRent')} لـ${nameOf('buyerHoda')}`, stage: 'AGREED', dealType: 'RENT',
        propertyId: property('flatCornicheRent'), listingId: listing('cornicheRent'), buyerId: person('buyerHoda'), sellerId: person('ownerMona'),
        soldPrice: egp(6_500), buyerAgreedAmount: egp(6_500), sellerAgreedAmount: egp(3_250), agreedAt: daysAgo(1) },
    ],
    dealPayments: [
      { id: id('payment-maahadBuyerPart'), name: `جزء عمولة ${nameOf('buyerOsama')}`, dealId: deal('maahadSold'), purpose: 'BUYER_COMMISSION',
        amount: egp(7_500), paidAt: daysAgo(8), method: 'CASH' },
      { id: id('payment-cornicheDeposit'), name: `عربون ${nameOf('buyerHoda')}`, dealId: deal('cornicheRent'), purpose: 'DEPOSIT',
        amount: egp(2_000), paidAt: daysAgo(1), method: 'WALLET' },
    ],
  };
};

// The ids verify checks: the stale listings the freshness job must flag, the brokers it must rank HIGH, the
// wishes auto-match must match and the two it must not.
export const DESOUQ = {
  staleListings: Object.keys(LISTINGS).filter((key) => key.startsWith('stale')).map((key) => id(`listing-${key}`)),
  brokers: Object.keys(PEOPLE).filter((key) => key.startsWith('broker')).map((key) => id(`person-${key}`)),
  matchingWishes: ['amiraStation', 'mostafaCorniche', 'nourInstallments', 'yasserLand', 'dinaHouse', 'hodaRent', 'ayaShop', 'karimAny'].map((key) => id(`wish-${key}`)),
  unmatchedWishes: ['walidFactory', 'adelRentVillage'].map((key) => id(`wish-${key}`)),
  climbProperty: id('property-houseClimb'),
  people: Object.keys(PEOPLE).map((key) => id(`person-${key}`)),
  properties: Object.keys(PROPERTIES).map((key) => id(`property-${key}`)),
  listings: Object.keys(LISTINGS).map((key) => id(`listing-${key}`)),
  sightings: [...MESSY, ...SPREAD].map(([row]) => id(`sighting-${row}`)),
};
