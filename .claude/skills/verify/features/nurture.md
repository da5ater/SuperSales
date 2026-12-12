# Nurture list (تواصل شهري)

Owners and past clients we have not talked to in a while, for the monthly home-value message (#68). The app only lists them; nothing is sent from here.

## Sub-features

- `nurture-group` نتابعه ليه on a person: مالك (owns a listing, or ever came to us as a seller) or عميل قديم (party to a closed deal, or a buyer at صفقة). Brokers, our realtors and spam get neither.
- `last-contact` آخر تواصل: the latest answered call (an unanswered call or wrong number does not count), question the person asked, or deal agreed with them.
- `due` نكلمه من: last contact (or the day the person was added) plus `NURTURE_DAYS` (app variable, default 30).
- `view` تواصل شهري on الناس: people whose نكلمه من has passed, longest-waiting first.

All three fields are written by the daily `nurture` job (06:45 worker time). It writes a row only when one of them changes, so the list moves with the clock without a nightly rewrite; a hand edit lasts until the next run.

## How to get to it (user POV)

- الناس, view picker, تواصل شهري.
- Change the number of days in Settings, Applications, عقارات الأمين, `NURTURE_DAYS`; it applies on the next run.

## Driving it with verify.mjs

Steps from `nurture.mjs`: `nurture-due`, `nurture-call-resets`, `nurture-leaves-group`, `cleanup-nurture`. `--only sign-in,nurture-due,nurture-call-resets,nurture-leaves-group,cleanup-nurture`.

- **Due.** `nurture-due`: a seller at ضاع added 40 days ago is مالك and due from day 30, on تواصل شهري after a reload; a buyer at صفقة called 5 days ago is عميل قديم but not due; a broker and a plain buyer are not marked. A second run writes nothing.
- **Call resets.** `nurture-call-resets`: an unanswered call leaves the owner due; an answered call sets آخر تواصل and takes them off the list while another due owner stays.
- **Leaves.** `nurture-leaves-group`: marking the owner سمسار clears all three fields on the next run.

## Gotchas

- Time passing is simulated with an old createdAt on the probe; the job runs at the real clock.
- The view filter is "نكلمه من in the past", so a person never marked (null) never shows.
