// The lead-lifecycle job's events, from what the job found and made. Pure: the job passes these rows to
// emitFromJob(). Each is keyed on what it reports, so a rerun builds the same ids and writes nothing.
import { type Side } from 'src/command-center/crm/labels';
import { type OpsEventRow } from 'src/command-center/emit';
import { crmEvent } from 'src/command-center/registry';
import { type ChainStep, type Reason } from 'src/jobs/lead-lifecycle';

export type RemindedRow = {
  personId: string;
  name: string;
  side: Side;
  stage: string;
  step: ChainStep;
  reason: Reason;
  anchor: Date;
  silentDays: number;
  // The task's createdAt: when the step was taken.
  at: Date;
};

// One row per step per period: the key holds the period's stage and anchor.
export const leadsReminded = (rows: readonly RemindedRow[]): OpsEventRow[] =>
  rows.map((r) =>
    crmEvent('lead.reminded', {
      subjectId: r.personId,
      occurredAt: r.at,
      payload: { v: 1, name: r.name, side: r.side, stage: r.stage, step: r.step, reason: r.reason, silentDays: r.silentDays },
      refs: { personId: r.personId },
      dedupeKey: `${r.side}.${r.stage}.${r.step}.${r.anchor.toISOString()}`,
    }),
  );

// Once per person ever: a later hand edit of either time adds none.
export const firstReplies = (rows: readonly { personId: string; name: string; at: Date; minutes: number; kept: boolean }[]): OpsEventRow[] =>
  rows.map((r) =>
    crmEvent('lead.first_reply', {
      subjectId: r.personId,
      occurredAt: r.at,
      payload: { v: 1, name: r.name, minutes: r.minutes, kept: r.kept },
      refs: { personId: r.personId },
      dedupeKey: 'first',
    }),
  );
