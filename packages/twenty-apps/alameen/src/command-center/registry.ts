import { eventsOf } from 'src/command-center/emit';
import { crm } from 'src/command-center/modules/crm.module';

// Every module the command center knows. Slice 2 reads `decisions`, slice 3 the events' lines and subjects,
// slice 4 `health`.
export const MODULES = [crm] as const;

export const crmEvent = eventsOf(crm);
