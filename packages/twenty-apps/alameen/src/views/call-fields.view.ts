import { defineView } from 'twenty-sdk/define';

import { CALL, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const F = CALL.field;
export const CALL_FIELDS_VIEW = uid('view.call.fields');

// The البيانات widget on the Call page: when and how, then what came of it, then the versions used.
export default defineView(
  fieldsView(CALL_FIELDS_VIEW, 'بيانات المكالمة', CALL.object, [
    F.calledAt,
    F.channel,
    F.outcome,
    F.emotion,
    F.scriptVersion,
    F.offerVersion,
    F.funnelVersion,
    F.recording,
    F.createdAt,
    F.createdBy,
    F.updatedAt,
    F.updatedBy,
  ]),
);
