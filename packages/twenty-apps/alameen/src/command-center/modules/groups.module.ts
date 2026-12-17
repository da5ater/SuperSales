import { defineModule, job } from 'src/command-center/contract';
import { GROUPS_DECISIONS } from 'src/command-center/groups/decisions';
import { LOGIC_FUNCTION_B15 } from 'src/ids';

// The Facebook groups (B15, #77): posts come in through POST /s/group-posts, group-sort sorts them, and a request
// becomes a Wish with no buyer and a reply waiting on اليوم; a listing becomes a Sighting with no poster; a broker
// post becomes its poster's Office. Private until Mohamed says the family feed should see
// group requests (#49).
export const groups = defineModule({
  id: 'groups',
  label: 'الجروبات',
  pulse: 'private',
  // No event of its own: the CRM's wish.created reports each wish group-sort makes.
  events: {},
  commands: {},
  decisions: GROUPS_DECISIONS,
  reactions: {},
  health: { jobs: { groupSort: { quietMinutes: 30 }, groupReply: { quietMinutes: 30 } } },
  // The replies kill switch: off stops group-reply, and the desktop watcher turns it off itself on a checkpoint
  // (POST /s/group-replies-pause).
  switches: { replies: { label: 'ردود الجروبات', jobs: ['groupReply'] } },
  jobs: {
    groupSort: job('ترتيب بوستات الجروبات', { function: LOGIC_FUNCTION_B15.groupSort }),
    groupReply: job('ردود الجروبات (تجربة)', { function: LOGIC_FUNCTION_B15.groupReply }),
    // The desktop's Facebook watcher (packages/alameen-desktop/jobs): a process, so it writes its own jobRun row
    // through the API and looks for a stop between groups.
    watcher: job('قراية الجروبات', { process: 'desktop-job:group-watcher.mjs' }, { stop: true, heartbeatSeconds: 60 }),
  },
  writes: [
    'group.*', // group-posts: a group's first post makes it
    'groupPost.*', // group-posts: each post once
    'groupPost.name', // group-sort, once per post; the rest once too, and replyStatus is then the decision's
    'groupPost.label',
    'groupPost.extracted',
    'groupPost.sortedBy',
    'groupPost.sortedAt',
    'groupPost.wish',
    'groupPost.sighting',
    'groupPost.office', // group-sort: the poster's office, when we know it
    'groupPost.template',
    'groupPost.draftReply',
    'groupPost.sourceCode',
    'groupPost.topMatches',
    'groupPost.replyStatus', // group-sort: OPEN or NONE at sort time; decisions: رديت, OPEN to REPLIED
    'groupPost.sortFailures', // group-sort: a run that failed on the post
    'groupPost.sortError',
    'groupPost.agentAction', // group-reply: shadow mode, once per post
    'groupPost.agentReply',
    'groupPost.agentAt',
    'groupPost.agentMark', // decisions: صح on اليوم; غلط is Mohamed's edit
    'wish.*', // group-sort: a request's wish, with no buyer
    'wishArea.*', // group-sort: its areas
    'sighting.*', // group-sort: a listing's sighting, with no poster and no Property
    'company.*', // group-sort: a broker post's office, made once by its Facebook page
  ],
});
