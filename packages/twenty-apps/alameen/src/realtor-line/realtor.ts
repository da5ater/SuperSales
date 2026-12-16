// Who is asking on the realtor line: resolved from the signed webhook's sender only, never from the message.
import { phoneKey, phoneKeys, type Phones } from 'src/jobs/phone';
import { type ReadApi } from 'src/realtor-line/tools';

export type Realtor = { personId: string; name: string };

export const REALTOR_FIELDS =
  'id name { firstName lastName } phones { primaryPhoneNumber primaryPhoneCountryCode primaryPhoneCallingCode additionalPhones }';

type Candidate = { id: string; name: { firstName: string | null; lastName: string | null } | null; phones: Phones };

// The one live Person marked وسيط معانا with this phone (primary or additional). Not on the list, or two people
// on one phone, is no one: the line then answers nothing.
export const findRealtor = async (api: ReadApi, waFrom: string): Promise<Realtor | null> => {
  const key = phoneKey({ number: `+${waFrom}` });
  if (!key) return null;
  const people = await api.readAll<Candidate>('people', REALTOR_FIELDS, '{ brokerStatus: { eq: OUR_REALTOR } }');
  const found = people.filter((person) => phoneKeys(person.phones).includes(key));
  if (found.length !== 1) return null;
  const [person] = found;
  return { personId: person.id, name: `${person.name?.firstName ?? ''} ${person.name?.lastName ?? ''}`.trim() };
};
