// Nudges on the realtor line (B18 slice 5, #90). Pure. A realtor who went quiet in the middle of adding a flat gets
// the open question again: the next missing fact in #44 order, "same one?", or the card still waiting for "تمام".
// One nudge per silence, at most NUDGES_PER_DAY a Cairo day, none in quiet hours, and only inside WhatsApp's 24 h
// window, where a free text may still be sent (past it a nudge needs a template, which the pushes slice brings).
import { TIME_ZONE } from 'src/jobs/monthly-target';
import { type AreaRef } from 'src/realtor-line/ask';
import { type AskedFact, missingFacts, QUESTION } from 'src/realtor-line/facts';
import { foldDraft, type IntakeEvent, listingName } from 'src/realtor-line/intake';

const HOUR = 3_600_000;
// Quiet this long after his last message before the first nudge.
export const NUDGE_AFTER_MS = 2 * HOUR;
// WhatsApp's customer service window, less one run of the job (every 15 minutes) so a send never lands past it.
export const WINDOW_MS = 24 * HOUR;
const WINDOW_MARGIN_MS = HOUR / 4;
export const NUDGES_PER_DAY = 2;
// Cairo wall clock: no nudge from 22:00 until 09:00.
export const QUIET_FROM_HOUR = 22;
export const QUIET_UNTIL_HOUR = 9;

// What the nudge asked: a fact, "same one?" or the card's "تمام".
export type NudgeAsk = AskedFact | 'dupe' | 'confirm';
// day: the Cairo date it counts against; nth: its place that day (1 or 2), which is also its event's dedupe key,
// so two runs at once send it once.
export type RealtorNudged = { v: 1; draftId: string; ask: NudgeAsk; day: string; nth: number };
export type NudgeEvent = { occurredAt: string; payload: RealtorNudged };

export type NudgeSkip = 'noDraft' | 'quiet' | 'recent' | 'window' | 'nudged' | 'cap';
export type NudgePlan = { kind: 'send'; payload: RealtorNudged; text: string } | { kind: 'skip'; reason: NudgeSkip };

const CAIRO = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' });

// The Cairo date (YYYY-MM-DD) and hour of an instant.
export const cairoClock = (at: Date) => {
  const parts = Object.fromEntries(CAIRO.formatToParts(at).map((part) => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
};

export const isQuiet = (now: Date) => {
  const { hour } = cairoClock(now);
  return hour >= QUIET_FROM_HOUR || hour < QUIET_UNTIL_HOUR;
};

const CANCEL_LINE = 'ولو مش عايزه ابعت "الغي".';

// The nudge for one realtor now, from his intake events and his nudges. Events after `now` are not seen, so a run
// with an earlier clock (verify) reads the line as it was then.
export const planNudge = (intakes: readonly IntakeEvent[], nudges: readonly NudgeEvent[], areas: readonly AreaRef[], now: Date): NudgePlan => {
  const at = now.getTime();
  const seen = intakes.filter((event) => Date.parse(event.occurredAt) <= at);
  const state = foldDraft(seen, now);
  if (state.kind === 'none') return { kind: 'skip', reason: 'noDraft' };
  if (isQuiet(now)) return { kind: 'skip', reason: 'quiet' };
  const lastAt = Math.max(...seen.map((event) => Date.parse(event.occurredAt)));
  if (at - lastAt < NUDGE_AFTER_MS) return { kind: 'skip', reason: 'recent' };
  if (at - lastAt > WINDOW_MS - WINDOW_MARGIN_MS) return { kind: 'skip', reason: 'window' };
  const past = nudges.filter((nudge) => Date.parse(nudge.occurredAt) <= at);
  if (past.some((nudge) => Date.parse(nudge.occurredAt) > lastAt)) return { kind: 'skip', reason: 'nudged' };
  const { day } = cairoClock(now);
  const today = past.filter((nudge) => nudge.payload.day === day).length;
  if (today >= NUDGES_PER_DAY) return { kind: 'skip', reason: 'cap' };

  const name = listingName(state.facts, areas);
  const missing = missingFacts(state.facts)[0] as AskedFact | undefined;
  const [ask, text]: [NudgeAsk, string] =
    state.kind === 'confirmDup'
      ? ['dupe', `لسه مستني ردك على العرض اللي بتضيفه (${name}): هي دي نفس الشقة اللي عندنا؟ رد بـ "أيوه" أو "لا".`]
      : state.kind === 'collecting' && missing
        ? [missing, `العرض اللي بتضيفه (${name}) لسه ناقص.\nفاضل: ${QUESTION[missing]}\n${CANCEL_LINE}`]
        : ['confirm', `ملخص العرض اللي بتضيفه (${name}) لسه مستني منك "تمام" عشان ينزل. عايز تعدل حاجة؟ ابعتها. ${CANCEL_LINE}`];
  return { kind: 'send', payload: { v: 1, draftId: state.draftId, ask, day, nth: today + 1 }, text };
};
