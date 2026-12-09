import { STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { MATCH } from 'src/ids';
import { CALLS_DUE_VIEW } from 'src/views/today-calls-due.view';
import { FOLLOW_UPS_VIEW } from 'src/views/today-follow-ups.view';
import { NEW_MATCHES_VIEW } from 'src/views/today-new-matches.view';

// The sections of the اليوم page, top to bottom: each one a table of one view. A later piece adds a
// section with one view file and one entry here (new leads, viewings today, listings missing items, stuck
// leads). A section whose object does not exist yet is simply not listed.
export const SECTIONS = [
  {
    key: 'callsDue',
    title: 'مكالمات مستحقة',
    objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.task.universalIdentifier,
    viewUniversalIdentifier: CALLS_DUE_VIEW,
  },
  {
    key: 'newMatches',
    title: 'مطابقات جديدة',
    objectUniversalIdentifier: MATCH.object,
    viewUniversalIdentifier: NEW_MATCHES_VIEW,
  },
  {
    key: 'followUps',
    title: 'متابعات النهارده',
    objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
    viewUniversalIdentifier: FOLLOW_UPS_VIEW,
  },
] as const;
