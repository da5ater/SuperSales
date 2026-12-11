import { defineView, ViewKey, ViewType } from 'twenty-sdk/define';

import { MEDIA, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = MEDIA.field;

export default defineView({
  universalIdentifier: uid('view.media'),
  name: 'كل الوسائط',
  objectUniversalIdentifier: MEDIA.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconPhoto',
  position: 0,
  fields: columns('view.media', [F.name, F.file, F.kind, F.stage, F.shot, F.visibility, F.listing, F.property, F.descriptionAr]),
});
