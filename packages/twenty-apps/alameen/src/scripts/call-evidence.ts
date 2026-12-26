import { type LogCall } from 'src/decisions/call-session';
import { CALL, DEAL, DEAL_VARIABLE, uid, VARIABLE } from 'src/ids';
import { type createApi, createOnce } from 'src/jobs/api';
import { type ViewerAccess } from 'src/roles/viewer';
import { approvedScripts } from 'src/scripts/approved';
import { matchesLink, readEvidence, type ScriptEvidence, scriptLink, validWords } from 'src/scripts/exposure';

type Api = ReturnType<typeof createApi>;
type Deal = { id: string; name: string; buyerId: string };

export const callScripts = async (api: Api, viewer: ViewerAccess, buyerId: string, linkingScript: boolean) => {
  const field = uid('call.scriptEvidence');
  if (!viewer.canReadField(CALL.object, field) || !viewer.canUpdateField(CALL.object, field)) return null;
  if (![VARIABLE.field.scriptDraft, VARIABLE.field.scriptRevision].every((id) =>
    viewer.canReadField(VARIABLE.object, id) && viewer.canUpdateField(VARIABLE.object, id))) return null;
  const options = await approvedScripts(api, viewer);
  const link = DEAL_VARIABLE.field;
  const canLink = (options.length > 0 || linkingScript) && [DEAL.field.name, DEAL.field.buyer].every((id) => viewer.canReadField(DEAL.object, id))
    && [link.name, link.deal, link.variable, link.shown].every((id) =>
      viewer.canReadField(DEAL_VARIABLE.object, id) && viewer.canUpdateField(DEAL_VARIABLE.object, id));
  const deals = canLink ? await api.readWhereIn<Deal>('deals', 'id name buyerId', 'buyerId', [buyerId]) : [];
  return { options, deals: deals.filter((deal) => deal.buyerId === buyerId) };
};

type Choices = Awaited<ReturnType<typeof callScripts>>;

export const recordScript = (choices: Choices, cmd: LogCall, buyerId: string, assignmentId: string, saved?: string): ScriptEvidence | null => {
  const selected = cmd.script;
  if (!selected || !choices) return null;
  if (!validWords(selected.words) || !validWords(selected.whatsapp) || typeof selected.dealId !== 'string') return null;
  const words = selected.words.trim();
  const whatsapp = selected.whatsapp.trim();
  const dealId = selected.dealId;
  if (cmd.outcome === 'NO_ANSWER' && (words || whatsapp)) return null;
  if (dealId && !choices.deals.some((deal) => deal.id === dealId && deal.buyerId === buyerId)) return null;
  if (saved) {
    const prior = readEvidence(saved, assignmentId);
    if (!prior || prior.buyerId !== buyerId || prior.calledAt !== cmd.calledAt || prior.versionId !== selected.versionId
      || prior.words !== words || prior.whatsapp !== whatsapp || prior.dealId !== dealId) return null;
    return prior;
  }
  const option = choices.options.find(({ versionId }) => versionId === selected.versionId);
  if (!option) return null;
  const start = Date.parse(cmd.calledAt);
  if (!(start > 0 && start >= Date.parse(option.approvedAt)) || new Date(start).toISOString() !== cmd.calledAt) return null;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(start);
  if (day < option.startsOn) return null;
  const { script, variableId, versionId } = option;
  return { assignmentId, buyerId, calledAt: cmd.calledAt, variableId, versionId, script, words, whatsapp, dealId };
};

export const linkScript = async (api: Api, evidence: ScriptEvidence) => {
  const link = scriptLink(evidence);
  await createOnce(api, 'DealVariable', 'DealVariables', [link]);
  const [saved] = await api.readWhereIn<typeof link>('dealVariables', 'id name dealId variableId shown', 'id', [link.id]);
  return matchesLink(link, saved);
};
