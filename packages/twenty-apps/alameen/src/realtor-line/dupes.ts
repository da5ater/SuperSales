// Is the flat a realtor is adding one we already list (B18 slice 2, #90)? Reads only. The index holds every open
// (متاح) listing with its property's facts and its owner's phone keys; the match is pure. Sightings are left out: a
// realtor may not see the market's posts, and a "same one?" naming one would leak it.
import { egpAmount, type Money } from 'src/jobs/api';
import { phoneKeys, type Phones } from 'src/jobs/phone';
import { type DraftFacts } from 'src/realtor-line/facts';
import { type ReadApi } from 'src/realtor-line/tools';
import { type PropertyType } from 'src/groups/sort';

export type DupeRow = {
  listingId: string;
  price: number | null;
  propertyType: PropertyType | null;
  areaId: string | null;
  sizeM2: number | null;
  rooms: number | null;
  floor: number | null;
  ownerKeys: string[];
};

export const DUPE_FIELDS =
  'id askingPrice { amountMicros currencyCode } property { propertyType areaId sizeM2 rooms floor } owner { phones { primaryPhoneNumber primaryPhoneCountryCode primaryPhoneCallingCode additionalPhones } }';

type Row = {
  id: string;
  askingPrice: Money;
  property: { propertyType: PropertyType | null; areaId: string | null; sizeM2: number | null; rooms: number | null; floor: number | null } | null;
  owner: { phones: Phones } | null;
};

export const readDupeIndex = async (api: ReadApi): Promise<DupeRow[]> =>
  (await api.readAll<Row>('listings', DUPE_FIELDS, '{ status: { eq: AVAILABLE } }')).map((row) => ({
    listingId: row.id,
    price: egpAmount(row.askingPrice),
    propertyType: row.property?.propertyType ?? null,
    areaId: row.property?.areaId ?? null,
    sizeM2: row.property?.sizeM2 ?? null,
    rooms: row.property?.rooms ?? null,
    floor: row.property?.floor ?? null,
    ownerKeys: row.owner ? phoneKeys(row.owner.phones) : [],
  }));

const sameWhenBoth = (a: number | null | undefined, b: number | null | undefined) => a === undefined || a === null || b === null || b === undefined || a === b;

// Same area, type and size within 5%, and the same rooms and floor where both are known; or the same owner phone.
// After one "لا" the owner phone alone stops counting: an owner with three listings would otherwise ask once per listing.
export const isDupe = (row: DupeRow, facts: DraftFacts, byPhone = true) => {
  if (byPhone && facts.ownerPhone && row.ownerKeys.includes(facts.ownerPhone)) return true;
  if (!facts.areaId || !facts.propertyType || !facts.sizeM2 || !row.sizeM2) return false;
  return (
    row.areaId === facts.areaId &&
    row.propertyType === facts.propertyType &&
    Math.abs(row.sizeM2 - facts.sizeM2) <= facts.sizeM2 * 0.05 &&
    sameWhenBoth(row.rooms, facts.rooms) &&
    sameWhenBoth(row.floor, facts.floor)
  );
};

// The first open listing the draft may be, skipping the ones the realtor already said it is not.
export const findDupe = (index: readonly DupeRow[], facts: DraftFacts, rejected: readonly string[]): DupeRow | null =>
  index.find((row) => !rejected.includes(row.listingId) && isDupe(row, facts, rejected.length === 0)) ?? null;
