import { defineModule, event } from 'src/command-center/contract';
import { LOGIC_FUNCTION_B18 } from 'src/ids';
import { type AskKind } from 'src/realtor-line/ask';
import { type IntakeStep, type RealtorIntake } from 'src/realtor-line/intake';
import { type ToolName } from 'src/realtor-line/tools';

// The realtor line (B18, #90): our realtors ask the CRM on WhatsApp, and add listings to it. Every answer and every
// intake message is one event, so who asked or added what stays on record. Private: a realtor's questions are not the family feed.
export type RealtorAsked = {
  v: 1;
  messageId: string;
  // The first 500 characters.
  question: string;
  kind: AskKind;
  tools: ToolName[];
  recordIds: string[];
  answered: boolean;
  // Slice 4: asked by voice note. 'unheard': it could not be fetched or transcribed; 'off': voice is not set up.
  // Either way question is '' and nothing was asked.
  voice?: 'heard' | 'unheard' | 'off';
};

// A listing a realtor added on the line (slice 2). Ids only: who owns it stays on the listing.
export type RealtorListed = {
  v: 1;
  draftId: string;
  listingId: string;
  propertyId: string;
  ownerId: string;
  ownerReused: boolean;
  sourcedById: string;
  channel: 'realtor_line';
};

// What the realtor did, never what he sent: no owner, price or text in a line.
const STEP_LABEL: Record<IntakeStep, string> = {
  opened: 'وسيط بدأ يضيف عرض على الخط',
  facts: 'وسيط بعت تفاصيل عرض على الخط',
  dupAsked: 'سألنا الوسيط لو العرض متسجل قبل كده',
  dupNo: 'الوسيط قال إن العرض مش متسجل',
  summarized: 'بعتنا للوسيط ملخص العرض',
  cancelled: 'الوسيط لغى العرض',
  duplicate: 'الوسيط أكد إن العرض متسجل قبل كده',
  published: 'الوسيط أكد ملخص العرض',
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
      line: (payload) => (payload.voice === 'unheard' || payload.voice === 'off' ? 'وسيط بعت رسالة صوتية على الخط ومتسمعتش' : `وسيط سأل على الخط عن ${KIND_LABEL[payload.kind]}`),
    }),
    // One per message of a listing he is adding; the draft is the fold of these (src/realtor-line/intake.ts).
    intake: event<RealtorIntake>({
      version: 1,
      subject: 'person',
      source: { jobs: [LOGIC_FUNCTION_B18.realtorLine] },
      line: (payload) => STEP_LABEL[payload.step],
    }),
    listed: event<RealtorListed>({
      version: 1,
      subject: 'listing',
      source: { jobs: [LOGIC_FUNCTION_B18.realtorLine] },
      line: () => 'وسيط ضاف عرض جديد من خط الوسطاء',
    }),
  },
  commands: {},
  decisions: {},
  reactions: {},
  // A webhook route, not a scheduled job: its silence says nothing, so no health job and no switch yet.
  health: { jobs: {} },
  switches: {},
  jobs: {},
  // Its events go through emit() (crm's opsEvent.*). A "تمام" creates one owner (unless one live person has the
  // phone), one property and one listing (src/realtor-line/publish.ts), and links the draft's media to them. A photo
  // or video sent while adding is one internal media (src/realtor-line/media.ts).
  writes: ['person.*', 'property.*', 'listing.*', 'media.*'],
});
