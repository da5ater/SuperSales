import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { POST, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = POST.field;

export default defineView({
  universalIdentifier: uid('view.posts'),
  name: 'كل المنشورات',
  objectUniversalIdentifier: POST.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconSpeakerphone',
  position: 0,
  fields: columns('view.posts', [F.name, F.listing, F.channel, F.postType, F.url, F.postedAt, F.ctaKeyword]),
  sorts: [{ universalIdentifier: uid('view.posts.sort.postedAt'), fieldMetadataUniversalIdentifier: F.postedAt, direction: ViewSortDirection.DESC }],
});
