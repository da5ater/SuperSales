import { defineLogicFunction } from 'twenty-sdk/define';

import { DEAL, LOGIC_FUNCTION, PERSON, PERSON_B11, PERSON_B6C, POST, VIEWING } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { DEAL_OFF, postReport, type ReportLead, type ReportPost, VIEWING_DONE } from 'src/jobs/post-report';
import { STANDARD } from 'src/make-it-ours/state';
import { mayRead, readViewerAccess } from 'src/roles/viewer';

const PERSON_OBJECT = STANDARD.person.object;

// Everything the report reads, so a role that cannot see one of them gets null, not an error.
const OBJECTS = [PERSON_OBJECT, POST.object, VIEWING.object, DEAL.object];
const FIELDS = [
  { object: PERSON_OBJECT, field: PERSON_B11.sourcePost },
  { object: PERSON_OBJECT, field: PERSON_B6C.firstReplyAt },
  { object: PERSON_OBJECT, field: PERSON.leadSource },
  { object: POST.object, field: POST.field.channel },
  { object: POST.object, field: POST.field.postedAt },
  { object: VIEWING.object, field: VIEWING.field.buyer },
  { object: VIEWING.object, field: VIEWING.field.status },
  { object: DEAL.object, field: DEAL.field.buyer },
  { object: DEAL.object, field: DEAL.field.seller },
  { object: DEAL.object, field: DEAL.field.stage },
];

// POST /s/post-report: leads, replies, viewings and deals per post for the الإعلانات والبوستات widget on القمع,
// `{ report }`. Null for a caller whose role may not read what is counted (the route runs with the caller's role).
const handler = async () => {
  const api = createApi();
  if (!mayRead(await readViewerAccess(api), OBJECTS, FIELDS)) return { report: null };

  const leads = await api.readAll<ReportLead>('people', 'id sourcePostId firstReplyAt leadSource', '{ sourcePostId: { is: NOT_NULL } }');
  const leadIds = leads.map((lead) => lead.id);
  const postIds = [...new Set(leads.map((lead) => lead.sourcePostId).filter((id): id is string => id !== null))];
  const [posts, viewings, asBuyer, asSeller] = await Promise.all([
    api.readWhereIn<ReportPost>('posts', 'id name channel postedAt', 'id', postIds),
    api.readWhereIn<{ buyerId: string }>('viewings', 'buyerId', 'buyerId', leadIds, `, status: { eq: ${VIEWING_DONE} }`),
    api.readWhereIn<{ buyerId: string }>('deals', 'buyerId', 'buyerId', leadIds, `, stage: { neq: ${DEAL_OFF} }`),
    api.readWhereIn<{ sellerId: string }>('deals', 'sellerId', 'sellerId', leadIds, `, stage: { neq: ${DEAL_OFF} }`),
  ]);

  const viewed = new Set(viewings.map((viewing) => viewing.buyerId));
  const dealt = new Set([...asBuyer.map((deal) => deal.buyerId), ...asSeller.map((deal) => deal.sellerId)]);
  return { report: postReport(posts, leads, viewed, dealt) };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.postReport,
  name: 'post-report',
  description: 'The الإعلانات والبوستات widget on القمع: leads, replies, viewings and deals per post or ad',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/post-report', httpMethod: 'POST', isAuthRequired: true },
});
