import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { MEDIA_SEND, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = MEDIA_SEND.field;

export default defineView({
  universalIdentifier: uid('view.mediaSends'),
  name: 'كل الإرسالات',
  objectUniversalIdentifier: MEDIA_SEND.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconSend',
  position: 0,
  fields: columns('view.mediaSends', [F.media, F.person, F.channel, F.sentAt, F.repliedWithin24h]),
  sorts: [{ universalIdentifier: uid('view.mediaSends.sort.sentAt'), fieldMetadataUniversalIdentifier: F.sentAt, direction: ViewSortDirection.DESC }],
});
