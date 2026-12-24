import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { CALL, CALL_B59, CALL_B6C, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = CALL.field;

export default defineView({
  universalIdentifier: uid('view.calls'),
  name: 'كل المكالمات',
  objectUniversalIdentifier: CALL.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconPhoneCall',
  position: 0,
  fields: columns('view.calls', [
    F.name,
    F.person,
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
    CALL_B59.recordingConsent,
    F.recording,
  ]),
  sorts: [{ universalIdentifier: uid('view.calls.sort.calledAt'), fieldMetadataUniversalIdentifier: F.calledAt, direction: ViewSortDirection.DESC }],
});
