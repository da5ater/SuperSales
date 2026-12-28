# Feature map

Maintained source of what to verify. One file per user-facing feature; each says how a user reaches it and what end state proves it.

- [people.md](people.md) - sign in, People table, create, open and delete a person. Driven by `verify.mjs` today.
- [record-tabs.md](record-tabs.md) - Client, Properties and Office tabs, keyboard access to More and narrow screens. Driven by `record-tabs.mjs`.
- [stack.md](stack.md) - the local stack itself: up, down, data survives a restart.
- [make-it-ours.md](make-it-ours.md) - the workspace as Al-Amin's own: menu order, Opportunity off, Companies as المكاتب, the اليوم page with its owner calls due in القرارات, call tasks assigned per CALL_ASSIGNEE_EMAIL, sample records trashed on a new workspace. Driven by `make-it-ours.mjs`.
- [listings.md](listings.md) - the Desouk market objects of the alameen app: Property, Sighting (price history), Listing, Area, the four-proofs view, the workspace boundary. Driven by `listings.mjs`.
- [events.md](events.md) - الأحداث: the command center's event list, rows written by the CRM triggers and the match and freshness jobs, once each. Driven by `events.mjs`; load numbers from `events-load.mjs`.
- [decisions.md](decisions.md) - القرارات on اليوم: one ranked queue of every module's decisions (money x urgency) with approve, edit, skip and snooze. Driven by `decisions.mjs`.
- [trust.md](trust.md) - the موثّق badge on a listing: papers seen, visit approved by Mohamed, confirmed available, each dated; lapses 30 days (sale) or 14 (rent) after the last confirmation; the صورة الزيارة decision only the Admin approves; badged first on the realtor line. Driven by `trust.mjs`.
- [leads.md](leads.md) - buyers' and sellers' boards, the العميل tab, wishes with several areas, auto matches and their match and follow-up decisions in القرارات; the lead lifecycle: booked time, the reminder chain of a quiet lead, objections and lost reasons counted, first-reply time. Driven by `leads.mjs` and `lead-lifecycle.mjs`.
- [commission.md](commission.md) - Commission receipts, terms, corrections and reversals on Money, checked against the linked deal and monthly report.
- [splits.md](splits.md) - المشاركات مع المكاتب: the split agreed before a listing goes to another office, filled into deals on it; a realtor's usual share; money paid out to a partner. Driven by `splits.mjs`.
- [offered.md](offered.md) - الترشيحات: which listing was proposed to which buyer, when, and the answer; a buyer is never matched again to a listing proposed to them. Driven by `offered.mjs`.
- [buyers-waiting.md](buyers-waiting.md) - مستنيين ده: how many buyers wait on a listing or property, from their open matches, on its page. Driven by `buyers-waiting.mjs`.
- [pulse.md](pulse.md) - النبض and جديد on اليوم: the live event feed (a private module's events never show) and the strip of listings made or listed in the last 48 h, live, per-user seen, with شافه on a listing. Driven by `pulse.mjs`.
- [running.md](running.md) - شغال دلوقتي on اليوم: every background job run going on now, live, with its step, progress and heartbeat, red when it stops beating, and أوقف on the jobs that stop between their units; every job registered in the module contract. Driven by `running.mjs`.
- [health.md](health.md) - صحة الأقسام on اليوم: one card per module saying whether it ran lately, and the kill switches that keep a module's jobs off (النشر التلقائي, فيفيا, المطابقة), which stop runs in flight. Driven by `health.mjs`.
- [listing-media.md](listing-media.md) - what Vivia answers from: a Listing's photos by shot, videos, posts, Q&A, and the sayable/private boundary. Driven by `listing-media.mjs`.
- [marketing.md](marketing.md) - التسويق from the board, Today and a listing. Two Arabic sessions plan and edit one shared shoot. Driven by `marketing.mjs`.
- [media-revisions.md](media-revisions.md) - private footage, subtitle and cover changes, exact export approval, and recovery. Driven by `media-revisions.mjs`.
- [release-calendar.md](release-calendar.md) - weekly planning, Today approvals and withdrawal with a simulated provider.
- [posts.md](posts.md) - the post helper: files dropped on a listing become checked media and draft posts on اليوم, published to the Facebook Page in one click. Driven by `posts.mjs` against a stand-in Graph API.
- [group-posts.md](group-posts.md) - the Facebook groups: posts in through /s/group-posts, sorted by the AI provider or the local rules, a request becomes a Wish with no buyer and a nudge with a drafted reply on اليوم. Driven by `group-posts.mjs`.
- [group-replies.md](group-replies.md) - ردود الجروبات in shadow mode: the reply agent decides once per request post what it would send (by the group's reply mode, in working hours, capped), رد الوكيل on اليوم to mark it right, the kill switch, and the watcher's checkpoint pausing it. Driven by `group-replies.mjs`.
- [realtor-line.md](realtor-line.md) - the realtor line: our realtors ask the CRM on WhatsApp through /s/realtor-line (signed, public), four read-only tools, owners only on their own listings, one event per answer; and listing intake by text (draft, "same one?", summary card, تمام). Driven by `realtor-line.mjs` against a stand-in Graph API.
- [brokers.md](brokers.md) - calls on a person, broker likelihood from the different flats a poster posts, the السماسرة view, the person role fields and جابه on a listing. Driven by `brokers.mjs`.
- [deals.md](deals.md) - viewings, deals and their payments: expected vs collected commission per side from the deal-money job, the uncollected view, deals in the area median. Driven by `deals.mjs`.
- [fee.md](fee.md) - the fee agreed before a viewing (#69): fee %, date and call on the viewing, booked viewings with no fee flagged on اليوم and in معاينات من غير عمولة. Driven by `fee.mjs`.
- [approved-script.md](approved-script.md) - private call script approval, simulated WhatsApp, linked buyer and deal records and the free versus paid viewing comparison. Driven by `approved-script.mjs`.
- [variables.md](variables.md) - offer variables: the Variable object with its status, keep and drop rules, check-after day and test log; the variables live on a Deal or a Call from their المتغيرات tabs, counted on the variable's page. Driven by `variables.mjs`.
- [referrals.md](referrals.md) - referral tracking: who sent a lead (جه عن طريق, رشّح لنا on the العميل tab) and the reward owed or paid on a Deal, with the owed view. Driven by `referrals.mjs`.
- [nurture.md](nurture.md) - تواصل شهري: owners and past clients with no contact in NURTURE_DAYS, from the daily nurture job, for the monthly home-value message. Driven by `nurture.mjs`.
- [stage-gaps.md](stage-gaps.md) - ناقص للمرحلة: what a buyer's or seller's stage still needs filled in (chips on the العميل tab, the boards and ناقصهم بيانات), and تقدم فيفيا, a listing's Vivia checklist as a percentage. Driven by `stage-gaps.mjs`.
- [views.md](views.md) - the salesperson screens: لوحة الحالة on العروض, عروض محتاجة تأكيد, مشترين سخنين, the Property page tabs in call order, and السوق. Driven by `views.mjs`.
- [buyer-money.md](buyer-money.md) - a buyer's money: ready or must sell first (linked to the seller lead, both ways), visit or videos only, the down payment and installment years they can manage, which matching reads for an installments wish. Driven by `buyer-money.mjs`.

- [reports.md](reports.md) - الفلوس and القمع, two pages of chart widgets: money expected, collected and owed; people per stage, calls, viewings, supply and demand per area. Driven by `reports.mjs`.
- [person-merge.md](person-merge.md) - one person per phone: people sharing a phone (any way it is typed) merged into the oldest, every record moved to it, differences kept in a Note and the event, the duplicate in the trash with اتدمج في. Driven by `person-merge.mjs`.
- [whatsapp.md](whatsapp.md) - WhatsApp consent (day and how) and membership of the leads-only group and the broadcast list on a person, and the واتساب view. Driven by `whatsapp.mjs`.
- [call-fields.md](call-fields.md) - the call template's fields on a Call (seller or buyer, lead source, length, commitment 1-10, magic statement heard, recording consent) and the funnel version on the lead and the deal. Driven by `call-fields.mjs`.
- [roles.md](roles.md) - the team's roles: what the agent (مندوب) and Dad (شريك) see in the menu, on record pages, through the record API and the app's routes; the owner's money hidden from the agent. Driven by `roles.mjs`.
- [rtl.md](rtl.md) - Arabic by default, right to left, `<bdi>` around names, the English verify login. Driven by `rtl.mjs`; screenshots by `rtl-shots.mjs`.

Add a file here when a piece adds a feature, with its steps in a new step module that registers itself (`export const group`, see the verify SKILL.md).
