// The lead lifecycle's decisions (#57, #56): the reminder tasks of quiet leads and today's booked appointments,
// read from the records themselves. كلمته logs the contact as a Call, which starts a new period for the
// lead-lifecycle job, and closes the reminder; both writes are guarded, so a double click logs one Call.
import { type Api, type DecisionItem, type Price } from 'src/command-center/contract';
import { about, stage } from 'src/command-center/crm/labels';
import { readContacts, responseEvidence, type ResponsePerson } from 'src/command-center/crm/response';
import { isolate } from 'src/command-center/emit';
import { uid } from 'src/ids';
import { createOnce } from 'src/jobs/api';
import { type ChainStep, LEAD_TASK_KIND, STEP_LINE } from 'src/jobs/lead-lifecycle';

const UNKNOWN: Price = { amount: null, currency: null };
const NAME = 'name { firstName lastName }';
const PHONE = 'phones { primaryPhoneNumber primaryPhoneCallingCode }';

type FullName = { firstName: string | null; lastName: string | null } | null;
type Phones = { primaryPhoneNumber: string | null; primaryPhoneCallingCode: string | null } | null;

export type LeadPersonRow = ResponsePerson & {
  id: string;
  name: FullName;
  phones: Phones;
  buyerStage: string | null;
  sellerStage: string | null;
};
export type LeadTaskRow = {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt?: string;
  assignee?: { name: FullName } | null;
  dueAt: string | null;
  taskTargets: { edges: { node: { targetPersonId: string | null } }[] };
};
export type BookingPersonRow = LeadPersonRow & { bookedAt: string; lostReason: string | null };

const PERSON_FIELDS = `id ${NAME} ${PHONE} buyerStage sellerStage`;

const fullName = (name: FullName) => `${name?.firstName ?? ''} ${name?.lastName ?? ''}`.trim();
const phoneOf = (phones: Phones) => (phones?.primaryPhoneNumber ? `${phones.primaryPhoneCallingCode ?? ''}${phones.primaryPhoneNumber}` : null);

// "Today" is the worker's local day, like the CRM's other decisions.
const dayBounds = (now: Date) => {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(now);
  end.setHours(24, 0, 0, 0);
  return { start: start.toISOString(), end: end.toISOString() };
};
const onlyId = (id: string | undefined) => (id ? `, id: { eq: "${id}" }` : '');

const detailOf = (person: LeadPersonRow) => {
  const phone = phoneOf(person.phones);
  const parts = [
    person.buyerStage ? `مشتري: ${stage('buyer', person.buyerStage)}` : null,
    person.sellerStage ? `بايع: ${stage('seller', person.sellerStage)}` : null,
    phone ? isolate(phone) : null,
  ];
  return parts.filter(Boolean).join(' · ') || null;
};

// One reminder task and its person -> the queue item. The task's title holds the step and the reason the job
// wrote; the name is the person's current one. The version is the task's createdAt: a new step is a new task.
export const reminderItem = (task: LeadTaskRow, person: LeadPersonRow | null, step: ChainStep): DecisionItem => {
  const what = task.title?.split(': ')[0] || STEP_LINE[step];
  return {
    recordId: task.id,
    version: task.createdAt,
    line: about(what, person ? fullName(person.name) : ''),
    detail: person ? detailOf(person) : null,
    money: UNKNOWN,
    dueAt: task.dueAt,
    open: person ? { subject: 'person', id: person.id } : { subject: 'task', id: task.id },
  };
};

// The booked call (buyer) or shoot (seller); the stage says which.
const bookingLine = (person: LeadPersonRow) =>
  person.sellerStage === 'SHOOT_BOOKED' && person.buyerStage !== 'CALL_BOOKED' ? 'تصوير النهارده' : person.buyerStage === 'CALL_BOOKED' ? 'مكالمة النهارده' : 'معاد النهارده';

export const bookingItem = (person: BookingPersonRow): DecisionItem => ({
  recordId: person.id,
  version: person.bookedAt,
  line: about(bookingLine(person), fullName(person.name)),
  detail: detailOf(person),
  money: UNKNOWN,
  dueAt: person.bookedAt,
  open: { subject: 'person', id: person.id },
});

// Open reminder tasks of one step, due by the end of today, with their person.
export const readLeadReminders = async (api: Api, now: Date, step: ChainStep, only?: string): Promise<DecisionItem[]> => {
  const tasks = await api.readAll<LeadTaskRow>(
    'tasks',
    `id title createdAt updatedAt dueAt ${step === 'close' ? '' : 'assignee { name { firstName lastName } }'} taskTargets { edges { node { targetPersonId } } }`,
    `{ taskKind: { eq: ${LEAD_TASK_KIND[step]} }, status: { in: [TODO, IN_PROGRESS] }, dueAt: { lt: "${dayBounds(now).end}" }${onlyId(only)} }`,
  );
  const personOf = new Map(tasks.map((task) => {
    const ids = new Set(task.taskTargets.edges.map(({ node }) => node.targetPersonId).filter((id): id is string => !!id));
    return [task.id, ids.size === 1 ? [...ids][0] : null];
  }));
  const ids = [...new Set([...personOf.values()].filter((id): id is string => id !== null))];
  const fields = step === 'close' ? PERSON_FIELDS : `${PERSON_FIELDS} firstMessageAt bookedAt followUpAt`;
  const people = new Map((await api.readWhereIn<LeadPersonRow>('people', fields, 'id', ids)).map((p) => [p.id, p]));
  const contacts = step === 'close' ? null : await readContacts(api, [...people.keys()]);
  return tasks.map((task) => {
    const person = people.get(personOf.get(task.id) ?? '') ?? null;
    const item = reminderItem(task, person, step);
    if (!person || !contacts || !task.updatedAt) return item;
    const version = `${task.createdAt}|${task.updatedAt}|${person.id}`;
    return { ...item, ...responseEvidence(person, contacts.get(person.id) ?? [], now, version, fullName(task.assignee?.name ?? null)) };
  });
};

// Booked times within today, of people not lost on either side and not SPAM.
export const readBookings = async (api: Api, now: Date, only?: string): Promise<DecisionItem[]> => {
  const { start, end } = dayBounds(now);
  const people = await api.readAll<BookingPersonRow>(
    'people',
    `${PERSON_FIELDS} bookedAt lostReason`,
    // Twenty takes one operator per field in a filter object, so the two bounds go through and.
    `{ and: [{ bookedAt: { gte: "${start}" } }, { bookedAt: { lt: "${end}" } }]${onlyId(only)} }`,
  );
  return people.filter((p) => p.buyerStage !== 'LOST' && p.sellerStage !== 'LOST' && p.lostReason !== 'SPAM').map(bookingItem);
};

// The contact a person reports from القرارات, logged as a Call: a null outcome (result not recorded) counts as
// contact for the reminder chain. `key` names the answer, so a second click makes no second Call.
export const logContact = (api: Api, key: string, personId: string, now: Date) => {
  const call = { id: uid(key), name: 'متابعة من اليوم', personId, calledAt: now.toISOString(), channel: 'PHONE', outcome: null };
  return createOnce(api, 'Call', 'Calls', [call]);
};

// كلمته: the Call first, then the task DONE, guarded on it being open and the step it was read as. False when the
// task was already settled.
export const approveLeadReminder = (step: 'nudge' | 'escalation') => async (api: Api, recordId: string, now: Date, seen?: DecisionItem) => {
  const [item] = await readLeadReminders(api, now, step, recordId);
  if (!item || item.open.subject !== 'person') return false;
  if (seen && (seen.version !== item.version || seen.open.id !== item.open.id || seen.recordId !== recordId)) return false;
  const [createdAt, updatedAt] = item.version.split('|');
  const guard = updatedAt ? `, taskKind: { eq: ${LEAD_TASK_KIND[step]} }, updatedAt: { eq: "${updatedAt}" }` : '';
  await logContact(api, `call.fromReminder.${recordId}`, item.open.id, now);
  const closed = await api.updateByValueIds(
    'Task',
    'Tasks',
    [{ id: recordId, value: true }],
    () => ({ status: 'DONE' }),
    `status: { in: [TODO, IN_PROGRESS] }, createdAt: { eq: "${createdAt}" }${guard}`,
  );
  return closed.length > 0;
};
