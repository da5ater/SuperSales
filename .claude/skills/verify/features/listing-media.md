# Listing media (what Vivia answers from)

B9 of the `alameen` app (#45): each Listing is the one record Vivia answers from. Five objects: الوسائط (Media, one file each: a photo, video, design, paper scan or voice note), المنشورات (Post, a listing's post on one channel), الإحصائيات (Post stat, a post's numbers at one time), الأسئلة (Listing Q&A, a buyer's question and our approved answer) and الإرسالات (Media send, a file sent to a person). Steps live in `listing-media.mjs`.

## Sub-features

- `vivia-tab` the فيفيا tab on a Listing page: الصور (its photos by shot, then order), الفيديوهات (its edited and published videos), البوستات (its posts, newest first, with their links) and الأسئلة (its questions, newest first; an empty answer means open). The "+" of each table creates a row already linked to the listing (and a photo or video already of that kind).
- `media` a Media's النوع (صورة, فيديو, تصميم, ورق, رسالة صوتية) is what the file is; المرحلة (خام, متعدل, اتنشر) how far along. مين يشوفه starts داخلي; only a person sets it to عام. A Listing's media are what Vivia may send; a Property's media are its library (papers, raw clips).
- `vivia-boundary` `src/vivia/sayable.ts` classifies every field of Listing, Property, Media, Post and Listing Q&A as sayable or private, and the build fails on a field nobody classified (the type on an `ids.ts` key, the manifest test on any declared field). `buildViviaContext` (`src/vivia/context.ts`) copies only sayable fields and only media that are عام, hashed, live, with a file, on this listing and not a paper scan (ورق or shot الورق); only answered questions. `viviaQuery` selects only sayable columns and the gates, never a file's signed url, and reads media with a root query filtered on the server to عام, hashed and live ones of this listing, oldest first, at most 200.
- `readiness` جاهز لفيفيا and الناقص لفيفيا on each Listing (its البيانات and the فيفيا tab), and the view جاهزية فيفيا on العروض (available listings, not ready first). The checklist: a property with منطقة, مساحة, عدد الأوض, دور (الأرضي counts), تشطيب and حالة الترخيص; a price; five عام photos with الريسبشن, المطبخ, الحمام, الفيو and العمارة; one عام edited or published video; confirmed within 30 days. A photo or video counts only when Vivia could send it. Written by listing-readiness (on a listing's price, property or confirmation, and nightly at 06:10 for every listing), property-readiness and media-readiness; each writes only listings whose result changed.
- `open-questions` the view أسئلة مستنية جواب on الأسئلة: questions with no answer, oldest first.

Private (Mohamed, 2026-12-09): on Listing أقل سعر, صافي للمالك, خطة تخفيض السعر, ورقة العمولة, المالك, فرق عن السوق %; on Property باسم مين, ورثة أو شركاء لازم يوافقوا, ملاحظات, حالته في السوق, تقديرنا and اتقدر يوم, سعر السوق التقديري, الظهورات, عروضنا and its media library; on Media its fingerprint and WhatsApp cache; who created or edited any record. Everything else Vivia may say.

## How to get to it (user POV)

- Open a Listing (العروض, then a row), tab فيفيا. Add a photo with "+" under الصور, upload its file, pick اللقطة, and set مين يشوفه to عام.
- A question: "+" under الأسئلة, type it; the answer typed later is what Vivia will say word for word.

## Driving it with verify.mjs

Preconditions: `up.sh` finished (its seed adds the sample: on the flat listing six عام photos, one per shot, an internal paper scan, one post with a link, one answered and one open question).

- **Tab.** `listing-vivia-tab`: the sample listing's فيفيا tab after a reload lists the six photos in shot order and not the paper scan, the post with its link, and both questions with the answer; the page is right-to-left.
- **Checklist.** `listing-checklist`: through the API a probe property with every fact, a listing on it, five عام photos (one per shot) and an internal edited video. Within 60 s the listing lacks only فيديو متعدل, and its فيفيا tab after a reload shows ناقص فيديو متعدل. The video made عام: ready, and the chip is gone after a reload. Internal again: back to lacking it. Confirmed 31 days ago: it lacks the confirmation too. Every change gets there through the triggers alone. Then listing-readiness runs now twice; the second run writes nothing.
- **Cleanup.** `cleanup-listing-media`: destroys the probe media (their files go too) and soft-deletes the probe listing and property.
- **Boundary.** `vivia-context-boundary`: runs `yarn vitest run src/vivia` in the app with the sample listing: the sentinel test (no private sentinel, internal, unhashed, trashed, fileless, paper or other-listing media, or open question in a context, and every sayable sentinel in it) and `live.spec.ts`, which runs `viviaQuery` on the stack and finds no private column in the answer.
