import { defineView } from 'twenty-sdk/define';

import { CALL, CALL_B59, CALL_B6C, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const F = CALL.field;
export const CALL_FIELDS_VIEW = uid('view.call.fields');

// The البيانات widget on the Call page: when and how, then what came of it, then the versions used.
// The call template's fields (#59) sit with the part of the call they describe.
export default defineView(
  fieldsView(CALL_FIELDS_VIEW, 'بيانات المكالمة', CALL.object, [
    F.calledAt,
    F.channel,
    CALL_B59.branch,
    CALL_B59.leadSource,
    CALL_B59.durationMinutes,
    F.outcome,
    uid('call.callbackDueAt'),
    uid('call.manualTakeover'),
    CALL_B59.commitment,
    CALL_B59.magicStatementHeard,
    CALL_B6C.objections,
    F.emotion,
    F.scriptVersion,
    F.offerVersion,
    F.funnelVersion,
    uid('call.scriptEvidence'),
    CALL_B59.recordingConsent,
    F.recording,
    F.createdAt,
    F.createdBy,
    F.updatedAt,
    F.updatedBy,
  ]),
);
