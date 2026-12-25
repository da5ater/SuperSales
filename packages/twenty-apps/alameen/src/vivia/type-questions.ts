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
type Row = { id: string; questionScope: string; reviewState: string | null };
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

const questionId = (type: string, detail: string) => uid(`type-question.${type}.${key(detail)}`);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const stamped = (value: unknown): value is Stamp & Record<string, unknown> => record(value) && !!clean(value.actor, 200) &&
  typeof value.at === 'string' && Number.isFinite(Date.parse(value.at));
const exampleOf = (value: unknown): value is Example => record(value) && stamped(value) &&
  typeof value.listingId === 'string' && uuid.test(value.listingId) && (value.channel === 'facebook' || value.channel === 'call') &&
  !!clean(value.reference, 200) && !!clean(value.note, 500);

const isProposal = (value: unknown): value is Proposal => {
  if (!record(value) || !clean(value.detail, 100) || 'answer' in value ||
      !Array.isArray(value.examples) || !value.examples.every(exampleOf)) return false;
  const sources = new Set(value.examples.map((item) => `${item.channel}:${key(item.reference)}`));
  if (value.state === 'collecting') return value.examples.length === 1;
  if (sources.size < 2 || sources.size !== value.examples.length || !clean(value.question, 200)) return false;
  return value.state === 'pending' || ((value.state === 'approved' || value.state === 'dismissed') && stamped(value.decision));
};

const parseState = (row: Row, type: string): Proposal | Answer | undefined => {
  if (!row.reviewState) return;
  let value: unknown;
  try {
    value = JSON.parse(row.reviewState);
  } catch {
    return;
  }
  if (!record(value) || typeof value.version !== 'string' || !uuid.test(value.version)) return;
  if (row.questionScope === type) {
    if (isProposal(value) && row.id === questionId(type, value.detail)) return value;
  } else if (stamped(value) && typeof value.answer === 'string' && value.answer.length <= 500) {
    return { actor: value.actor, at: value.at, version: value.version, answer: value.answer };
  }
};

export const typeQuestions = async (
  api: Api, viewer: ViewerAccess, actor: string | null, request: QuestionRequest, now: Date,
): Promise<QuestionResult> => {
  if (!actor || !viewer.canReadField(LISTING.object, LISTING.field.property) ||
    !viewer.canReadField(PROPERTY.object, PROPERTY.field.propertyType) ||
    !viewer.canUpdate(Q.object) || ![Q.field.reviewState, Q.field.questionScope].every((field) =>
      viewer.canReadField(Q.object, field) && viewer.canUpdateField(Q.object, field))) return { error: 'access' };

  const { listingId, propertyType, command } = request;
  if (typeof listingId !== 'string' || !uuid.test(listingId) || !command ||
    typeof propertyType !== 'string' || !PROPERTY_TYPES.some(([type]) => type === propertyType)) return invalid;
  const [listing] = await api.readAll<{ property: { id: string; propertyType: string } | null }>(
    'listings', 'id property { id propertyType }', `{ id: { eq: "${listingId}" } }`,
  );
  if (listing?.property?.propertyType !== propertyType) return changed;
  const propertyId = listing.property.id;
  if (request.propertyId !== propertyId) return changed;
  const answerScope = `${propertyType}:${propertyId}`;
  const rows = await api.readAll<Row>('typeQuestions', 'id questionScope reviewState',
    `{ questionScope: { in: ${JSON.stringify([propertyType, answerScope])} } }`);
  const answerId = (id: string) => uid(`type-answer.${propertyId}.${id}`);
  const proposals = new Map<string, Proposal>();
  const answers = new Map<string, Answer>();
  for (const row of rows) {
    if (row.questionScope !== propertyType && row.questionScope !== answerScope) continue;
    const state = parseState(row, propertyType);
    if (!state) continue;
    if ('answer' in state) answers.set(row.id, state);
    else proposals.set(row.id, state);
  }
  const board = (): QuestionBoard => ({
    propertyId,
    questions: Array.from(proposals, ([id, proposal]) => ({
      ...proposal, id, answer: proposal.state === 'approved' ? answers.get(answerId(id)) : undefined,
    })),
  });
  if (command.op === 'read') return board();

  const stamp = { actor, at: now.toISOString() };
  const save = async (id: string, state: Proposal | Answer, name: string): Promise<QuestionResult> => {
    const questionScope = 'answer' in state ? answerScope : propertyType;
    const row = rows.find((item) => item.id === id);
    if (row && !(questionScope === answerScope ? answers : proposals).has(id)) return changed;
    const reviewState = JSON.stringify(state);
    const count = row
      ? await api.updateByValue('TypeQuestion', 'TypeQuestions', [{ id, value: reviewState }], (next) => ({ reviewState: next }),
          textRevision('reviewState', row.reviewState))
      : await api.createMany('TypeQuestion', 'TypeQuestions', [{ id, name, questionScope, reviewState }]);
    if (count !== 1) return changed;
    if ('answer' in state) answers.set(id, state);
    else proposals.set(id, state);
    return board();
  };

  const version = randomUUID();
  if (command.op === 'record') {
    const { channel } = command;
    const detail = clean(command.detail, 100);
    const reference = clean(command.reference, 200);
    const note = clean(command.note, 500);
    if (!detail || !reference || !note || (channel !== 'facebook' && channel !== 'call')) return invalid;
    const id = questionId(propertyType, detail);
    const prior = proposals.get(id);
    const example = { ...stamp, channel, reference, note, listingId };
    if (!prior) return save(id, { state: 'collecting', detail, examples: [example], version }, detail);
    if (prior.examples.some((item) => item.channel === channel && key(item.reference) === key(reference))) return { error: 'duplicate' };
    if (prior.state === 'approved' || prior.state === 'dismissed') return changed;
    const question = prior.state === 'pending' ? prior.question : prior.detail.replace(/[؟?]+$/, '') + (/\p{Script=Arabic}/u.test(prior.detail) ? '؟' : '?');
    return save(id, { state: 'pending', question, detail: prior.detail, examples: [...prior.examples, example], version }, prior.detail);
  }

  const prior = proposals.get(command.id);
  if (!prior || prior.version !== command.version) return changed;
  if (command.op === 'answer') {
    if (prior.state !== 'approved' || typeof command.value !== 'string' || command.value.length > 500) return invalid;
    const id = answerId(command.id);
    if (answers.get(id)?.version !== command.answerVersion) return changed;
    return save(id, { ...stamp, answer: command.value.trim(), version }, prior.detail);
  }

  if (prior.state !== 'pending' || prior.examples.length < 2) return invalid;
  if (command.op === 'edit') {
    const question = clean(command.value, 200);
    return question ? save(command.id, { ...prior, question, version }, prior.detail) : invalid;
  }
  if (command.op !== 'approve' && command.op !== 'dismiss') return invalid;
  return save(command.id, { ...prior, state: command.op === 'approve' ? 'approved' : 'dismissed', decision: stamp, version }, prior.detail);
};
