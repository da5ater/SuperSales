import { STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { CALLS_DUE_VIEW } from 'src/views/today-calls-due.view';

// The sections of the اليوم page, top to bottom: each one a table of one view. A later piece adds a
// section with one view file and one entry here (new leads, viewings today, listings missing items, new
// matches, follow-ups, stuck leads). A section whose object does not exist yet is simply not listed.
export const SECTIONS = [
  {
    key: 'callsDue',
    title: 'مكالمات مستحقة',
    objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.task.universalIdentifier,
    viewUniversalIdentifier: CALLS_DUE_VIEW,
  },
] as const;
