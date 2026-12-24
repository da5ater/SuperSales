import { type Api } from 'src/command-center/contract';
import { isolate } from 'src/command-center/emit';
import { uid } from 'src/ids';
import { REPLY_PROMISE_MINUTES } from 'src/jobs/lead-lifecycle';

export type ResponsePerson = {
  firstMessageAt?: string | null;
  bookedAt?: string | null;
  followUpAt?: string | null;
};

type Contact = { id: string; personId: string; inbound?: boolean; calledAt: string; outcome: string | null };
const meaningful = new Set(['SPOKE', 'CALL_BACK', 'INTERESTED', 'NOT_INTERESTED', 'BOOKED']);

export const readContacts = async (api: Api, people: string[]) => {
  const contacts = new Map<string, Contact[]>();
  const rows = await api.readWhereIn<Contact>('calls', 'id personId calledAt outcome', 'personId', people);
  for (const row of rows) {
    const list = contacts.get(row.personId) ?? [];
    list.push(row);
    contacts.set(row.personId, list);
  }
  const questions = await api.readWhereIn<{ id: string; askedById: string; askedAt: string }>(
    'listingQuestions', 'id askedById askedAt', 'askedById', people,
  );
  for (const question of questions) {
    const list = contacts.get(question.askedById) ?? [];
    list.push({ id: question.id, personId: question.askedById, inbound: true, calledAt: question.askedAt, outcome: null });
    contacts.set(question.askedById, list);
  }
  return contacts;
};

const timestamp = (value?: string | null) => value
  ? isolate(new Date(value).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }))
  : 'غير معروف';

// firstReplyAt counts even an unanswered attempt. Only an observed outcome
// after a recorded incoming message establishes the response interval.
export const responseEvidence = (person: ResponsePerson, calls: Contact[], now: Date, version: string, assignee = '') => {
  const incoming = person.firstMessageAt ? Date.parse(person.firstMessageAt) : null;
  const history = calls.filter((call) => Date.parse(call.calledAt) <= now.getTime() && (incoming === null || Date.parse(call.calledAt) >= incoming))
    .sort((a, b) => Date.parse(a.calledAt) - Date.parse(b.calledAt) || a.id.localeCompare(b.id));
  const exchanges = history.filter((call) => meaningful.has(call.outcome ?? ''));
  const first = incoming === null ? undefined : exchanges[0];
  const elapsed = incoming === null ? null : (first ? Date.parse(first.calledAt) : now.getTime()) - incoming;
  const attempt = history.find((call) => (!first || Date.parse(call.calledAt) < Date.parse(first.calledAt))
    && (call.outcome === 'NO_ANSWER' || call.outcome === 'WRONG_NUMBER'));
  const activity = history.filter((call) => call.inbound || meaningful.has(call.outcome ?? ''));
  const revision = incoming !== null || activity.length
    ? '|' + uid(JSON.stringify([person.firstMessageAt, activity.map(({ id, calledAt, outcome }) => [id, calledAt, outcome])]))
    : '';
  const responseLine = [
    'الوارد ' + timestamp(person.firstMessageAt),
    activity[activity.length - 1]?.inbound ? 'آخر سؤال وارد ' + timestamp(activity[activity.length - 1].calledAt) : null,
    'أول رد مؤكد ' + timestamp(first?.calledAt),
    elapsed !== null && elapsed >= 0 && (first || elapsed > REPLY_PROMISE_MINUTES * 60000)
      ? (first ? 'مدة الرد ' : 'من غير رد مؤكد بقاله ') + Math.round(elapsed / 60000) + ' دقيقة' : null,
    attempt ? (attempt.outcome === 'NO_ANSWER' ? 'محاولة بدون رد ' : 'رقم غلط ') + timestamp(attempt.calledAt) : null,
    'مسؤول المتابعة ' + (assignee ? isolate(assignee) : 'غير معروف'),
    'الحجز ' + timestamp(person.bookedAt),
    'المتابعة الجاية ' + timestamp(person.followUpAt),
    exchanges.length ? 'راجع آخر تواصل قبل ما تتصل' : 'راجع بيانات العميل واتصل بيه',
  ].filter(Boolean).join(' · ');
  return { version: version + revision, responseLine, latestExchangeAt: activity[activity.length - 1]?.calledAt ?? person.firstMessageAt ?? undefined };
};
