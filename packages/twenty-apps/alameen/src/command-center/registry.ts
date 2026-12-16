import { eventsOf } from 'src/command-center/emit';
import { crm } from 'src/command-center/modules/crm.module';
import { deals } from 'src/command-center/modules/deals.module';
import { groups } from 'src/command-center/modules/groups.module';
import { posts } from 'src/command-center/modules/posts.module';
import { realtor } from 'src/command-center/modules/realtor.module';
import { system } from 'src/command-center/modules/system.module';
import { vivia } from 'src/command-center/modules/vivia.module';

// Every module the command center knows. Slice 2 reads `decisions`, slice 3 the events' lines and subjects,
// slice 4 `health` and `jobs`.
export const MODULES = [crm, vivia, deals, posts, groups, realtor, system] as const;

export const crmEvent = eventsOf(crm);
