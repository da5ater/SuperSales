// The person-merge jobs' event (#64), from what the run merged. Pure: the run passes these rows to emitFromJob().
import { type OpsEventRow } from 'src/command-center/emit';
import { crmEvent } from 'src/command-center/registry';
import { type Conflict } from 'src/jobs/person-merge';

// One per duplicate ever: keyed on the duplicate, so a rerun that finishes a killed merge writes nothing new.
export const personMerged = (m: {
  keeperId: string;
  keeperName: string;
  duplicateId: string;
  duplicateName: string;
  conflicts: readonly Conflict[];
  at: Date;
}): OpsEventRow[] => [
  crmEvent('person.merged', {
    subjectId: m.keeperId,
    occurredAt: m.at,
    payload: {
      v: 1,
      name: m.keeperName,
      duplicateId: m.duplicateId,
      duplicateName: m.duplicateName,
      conflicts: m.conflicts.map(({ field, keeperValue, value }) => ({ field, keeperValue, value })),
    },
    refs: { personId: m.keeperId },
    dedupeKey: m.duplicateId,
  }),
];
