import { type Api } from 'src/command-center/contract';
import { contactEligibility, type ContactPurpose, type Proof } from 'src/decisions/contact-permission';
import { PERSON_B63, PERSON_B64 } from 'src/ids';
import { TIME_ZONE } from 'src/jobs/monthly-target';
import { STANDARD } from 'src/make-it-ours/state';
import { readViewerAccess, type ViewerAccess } from 'src/roles/viewer';

export const activeContact = 'deletedAt: { is: NULL }, mergedIntoId: { is: NULL }';
export const permissionDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date());
const proof = {
  whatsappConsentAt: PERSON_B63.whatsappConsentAt,
  whatsappConsentHow: PERSON_B63.whatsappConsentHow,
  whatsappConsentScope: PERSON_B63.whatsappConsentScope,
  whatsappWithdrawnAt: PERSON_B63.whatsappWithdrawnAt,
} satisfies Record<keyof Proof, string>;
export const proofFields = Object.keys(proof).join(' ');
export const proofIds = Object.values(proof);
const { object } = STANDARD.person;

export const canReadProof = (viewer: ViewerAccess) => viewer.canRead(object)
  && [PERSON_B64.mergedInto, ...proofIds].every((id) => viewer.canReadField(object, id));

export const checkContactPermission = async (api: Api, personId: string, purpose: ContactPurpose): Promise<boolean> => {
  try {
    if (!personId || !purpose || !canReadProof(await readViewerAccess(api))) return false;
    const [person] = await api.readWhereIn<Proof & { id: string }>('people', `id ${proofFields}`, 'id', [personId], activeContact);
    return person?.id === personId && contactEligibility(person, permissionDay(), purpose) === 'eligible';
  } catch {
    return false;
  }
};
