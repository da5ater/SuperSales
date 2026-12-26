import { validate } from 'uuid';

import { uid } from 'src/ids';

export type ScriptEvidence = {
  assignmentId: string;
  buyerId: string;
  calledAt: string;
  variableId: string;
  versionId: string;
  script: string;
  words: string;
  whatsapp: string;
  dealId: string;
};

export const validWords = (value: unknown): value is string => typeof value === 'string' && value.length <= 3000;

export const readEvidence = (value: string, callId: string): ScriptEvidence | null => {
  try {
    const evidence: ScriptEvidence = JSON.parse(value);
    const { assignmentId, buyerId, calledAt, variableId, versionId, script, words, whatsapp, dealId } = evidence;
    if (assignmentId !== callId || !validate(assignmentId) || !validate(buyerId) || !validate(variableId) || !validate(versionId)
      || (dealId !== '' && !validate(dealId)) || !validWords(script) || !script.trim() || !validWords(words) || !validWords(whatsapp)
      || typeof calledAt !== 'string' || !(Date.parse(calledAt) > 0) || new Date(calledAt).toISOString() !== calledAt) return null;
    return { assignmentId, buyerId, calledAt, variableId, versionId, script, words: words.trim(), whatsapp: whatsapp.trim(), dealId };
  } catch {
    return null;
  }
};

export const scriptLinkId = (callId: string) => uid('script-deal.' + callId);

export const scriptLink = ({ assignmentId, dealId, versionId, variableId }: ScriptEvidence) => ({
  id: scriptLinkId(assignmentId), dealId, variableId, shown: true,
  name: 'نسخة · Version ' + versionId + ' · مكالمة · Call ' + assignmentId,
});

export type ScriptLink = ReturnType<typeof scriptLink>;

export const matchesLink = (link: ScriptLink, saved?: ScriptLink) =>
  saved?.id === link.id && saved.shown && saved.dealId === link.dealId && saved.variableId === link.variableId && saved.name === link.name;
