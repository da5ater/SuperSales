import { defineModule, event } from 'src/command-center/contract';
import { LOGIC_FUNCTION_B18 } from 'src/ids';
import { type AskKind } from 'src/realtor-line/ask';
import { type ToolName } from 'src/realtor-line/tools';

// The realtor line (B18, #90): our realtors ask the CRM on WhatsApp. Every answer is one event, so who asked what
// and which records the answer showed stay on record. Private: a realtor's questions are not the family feed.
export type RealtorAsked = {
  v: 1;
  messageId: string;
  // The first 500 characters.
  question: string;
  kind: AskKind;
  tools: ToolName[];
  recordIds: string[];
  answered: boolean;
};

const KIND_LABEL: Record<AskKind, string> = {
  listings: 'عروض',
  wishes: 'طلبات',
  price: 'سعر متر',
  mine: 'عروضه',
  unknown: 'سؤال مش مفهوم',
};

export const realtor = defineModule({
  id: 'realtor',
  label: 'خط الوسطاء',
  pulse: 'private',
  events: {
    asked: event<RealtorAsked>({
      version: 1,
      subject: 'person',
      source: { jobs: [LOGIC_FUNCTION_B18.realtorLine] },
      line: (payload) => `وسيط سأل على الخط عن ${KIND_LABEL[payload.kind]}`,
    }),
  },
  commands: {},
  decisions: {},
  reactions: {},
  // A webhook route, not a scheduled job: its silence says nothing, so no health job and no switch yet.
  health: { jobs: {} },
  switches: {},
  jobs: {},
  // Read-only: its one write is the asked event, through emit() (crm's opsEvent.*).
  writes: [],
});
