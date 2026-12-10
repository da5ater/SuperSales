import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { CALL, CALL_B6C, uid } from 'src/ids';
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
    F.outcome,
    CALL_B6C.objections,
    F.emotion,
    F.scriptVersion,
    F.offerVersion,
    F.funnelVersion,
    F.recording,
  ]),
  sorts: [{ universalIdentifier: uid('view.calls.sort.calledAt'), fieldMetadataUniversalIdentifier: F.calledAt, direction: ViewSortDirection.DESC }],
});
