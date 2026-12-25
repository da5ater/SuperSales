import { randomUUID } from 'node:crypto';

import { PROPERTY_TYPES } from 'src/fields/property-types';
import { LISTING, PROPERTY, TYPE_QUESTION as Q, uid } from 'src/ids';
import { type createApi } from 'src/jobs/api';
import { type ViewerAccess } from 'src/roles/viewer';
import { textRevision } from 'src/vivia/update-guards';

type Api = Pick<ReturnType<typeof createApi>, 'readAll' | 'createMany' | 'updateByValue'>;
type Stamp = { actor: string; at: string };
type Example = Stamp & { listingId: string; channel: 'facebook' | 'call'; reference: string; note: string };
type Proposal = { detail: string; examples: Example[]; version: string } & (
  | { state: 'collecting' }
  | { state: 'pending'; question: string }
  | { state: 'approved' | 'dismissed'; question: string; decision: Stamp }
);
type Answer = Stamp & { answer: string; version: string };
type Row = { id: string; questionScope: string; reviewState: string };
type Question = Proposal & { id: string; answer?: Answer };
export type QuestionBoard = { propertyId: string; questions: Question[] };
export type QuestionResult = QuestionBoard | { error: 'access' | 'invalid' | 'changed' | 'duplicate' };
export type QuestionCommand =
  | { op: 'read' }
  | { op: 'record'; channel: Example['channel']; reference: string; note: string; detail: string }
  | { op: 'edit' | 'approve' | 'dismiss' | 'answer'; id: string; version: string; value?: string; answerVersion?: string };
export type QuestionRequest = { listingId?: unknown; propertyType?: unknown; propertyId?: unknown; command?: QuestionCommand };

const clean = (value: unknown, limit: number) => typeof value === 'string' && value.length <= limit ? value.trim() : '';
const key = (value: string) => value.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
const invalid = { error: 'invalid' } as const;
const changed = { error: 'changed' } as const;

export const typeQuestions = async (
  api: Api, viewer: ViewerAccess, actor: string | null, request: QuestionRequest, now: Date,
): Promise<QuestionResult> => {
  if (!actor || !viewer.canReadField(LISTING.object, LISTING.field.property) ||
    !viewer.canReadField(PROPERTY.object, PROPERTY.field.propertyType) ||
    !viewer.canUpdate(Q.object) || ![Q.field.reviewState, Q.field.questionScope].every((field) =>
      viewer.canReadField(Q.object, field) && viewer.canUpdateField(Q.object, field))) return { error: 'access' };

  const { listingId, propertyType, command } = request;
  if (typeof listingId !== 'string' || !/^[0-9a-f-]{36}$/i.test(listingId) || !command ||
    typeof propertyType !== 'string' || !PROPERTY_TYPES.some(([type]) => type === propertyType)) return invalid;
  const [listing] = await api.readAll<{ property: { id: string; propertyType: string } | null }>(
    'listings', 'id property { id propertyType }', `{ id: { eq: "${listingId}" } }`,
  );
  if (listing?.property?.propertyType !== propertyType) return changed;
  const propertyId = listing.property.id;
  if (command.op !== 'read' && request.propertyId !== propertyId) return changed;
  const answerScope = `${propertyType}:${propertyId}`;
  const rows = await api.readAll<Row>('typeQuestions', 'id questionScope reviewState',
    `{ questionScope: { in: ${JSON.stringify([propertyType, answerScope])} } }`);
  const answerId = (id: string) => uid(`type-answer.${propertyId}.${id}`);
  const find = (id: string, scope: string) => rows.find((row) => row.id === id && row.questionScope === scope);
  const board = (): QuestionBoard => ({
    propertyId,
    questions: rows.filter((row) => row.questionScope === propertyType).map((row) => {
      const proposal: Proposal = JSON.parse(row.reviewState);
      const answer = proposal.state === 'approved' && find(answerId(row.id), answerScope);
      return { ...proposal, id: row.id, answer: answer ? JSON.parse(answer.reviewState) : undefined };
    }),
  });
  if (command.op === 'read') return board();

  const stamp = { actor, at: now.toISOString() };
  const save = async (id: string, state: Proposal | Answer, name: string): Promise<QuestionResult> => {
    const questionScope = 'answer' in state ? answerScope : propertyType;
    const row = find(id, questionScope);
    const reviewState = JSON.stringify(state);
    const count = row
      ? await api.updateByValue('TypeQuestion', 'TypeQuestions', [{ id, value: reviewState }], (next) => ({ reviewState: next }),
          textRevision('reviewState', row.reviewState))
      : await api.createMany('TypeQuestion', 'TypeQuestions', [{ id, name, questionScope, reviewState }]);
    if (count !== 1) return changed;
    if (row) row.reviewState = reviewState;
    else rows.push({ id, questionScope, reviewState });
    return board();
  };

  const version = randomUUID();
  if (command.op === 'record') {
    const { channel } = command;
    const detail = clean(command.detail, 100);
    const reference = clean(command.reference, 200);
    const note = clean(command.note, 500);
    if (!detail || !reference || !note || (channel !== 'facebook' && channel !== 'call')) return invalid;
    const id = uid(`type-question.${propertyType}.${key(detail)}`);
    const row = find(id, propertyType);
    const prior: Proposal | undefined = row && JSON.parse(row.reviewState);
    const example = { ...stamp, channel, reference, note, listingId };
    if (!prior) return save(id, { state: 'collecting', detail, examples: [example], version }, detail);
    if (prior.examples.some((item) => item.channel === channel && key(item.reference) === key(reference))) return { error: 'duplicate' };
    if (prior.state === 'approved' || prior.state === 'dismissed') return changed;
    const question = prior.state === 'pending' ? prior.question : prior.detail.replace(/[؟?]+$/, '') + (/\p{Script=Arabic}/u.test(prior.detail) ? '؟' : '?');
    return save(id, { state: 'pending', question, detail: prior.detail, examples: [...prior.examples, example], version }, prior.detail);
  }

  const row = find(command.id, propertyType);
  if (!row) return changed;
  const prior: Proposal = JSON.parse(row.reviewState);
  if (prior.version !== command.version) return changed;
  if (command.op === 'answer') {
    if (prior.state !== 'approved' || typeof command.value !== 'string' || command.value.length > 500) return invalid;
    const id = answerId(row.id);
    const saved = find(id, answerScope);
    if ((saved && JSON.parse(saved.reviewState).version) !== command.answerVersion) return changed;
    return save(id, { ...stamp, answer: command.value.trim(), version }, prior.detail);
  }

  if (prior.state !== 'pending' || prior.examples.length < 2) return invalid;
  if (command.op === 'edit') {
    const question = clean(command.value, 200);
    return question ? save(row.id, { ...prior, question, version }, prior.detail) : invalid;
  }
  if (command.op !== 'approve' && command.op !== 'dismiss') return invalid;
  return save(row.id, { ...prior, state: command.op === 'approve' ? 'approved' : 'dismissed', decision: stamp, version }, prior.detail);
};
