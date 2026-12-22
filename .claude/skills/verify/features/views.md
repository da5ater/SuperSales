# Salesperson screens (B16 slice 1)

The screens a non-technical salesperson works from, built only from Twenty's own blocks (#82, mockups at https://claude.ai/artifact/GBpTepqQHShnmZ1Cm5MULB). Steps live in `views.mjs`.

## Sub-features

- `listings-board` لوحة الحالة on العروض: a kanban with one column per status (متاح, محتاج تأكيد, محجوز, اتباع, اتسحب). The card shows the name, السعر المطلوب, البيع ولا الإيجار, آخر تأكيد and فرق عن السوق.
- `to-reconfirm` عروض محتاجة تأكيد on العروض: the listings in محتاج تأكيد, oldest confirmation first.
- `hot-buyers` مشترين سخنين on الناس: people who are سخن and in a buyer stage other than صفقة and ضاع, next follow-up first.
- `property-tabs` the Property page in call order: العقار (on the full page Twenty pins it as the left panel), الورق, السعر (with the عروضنا card), الصور, سجل الأسعار, كمان, then النشاط, المهام, الملاحظات, الملفات. Each fields tab shows only its own fields.
- `today-side-widgets` two lists beside القرارات on اليوم: مكالمات النهارده (people whose follow-up is overdue or due today, or booked today, unless a stage is ضاع or the lost reason is سبام; oldest follow-up first) and عروض ناقصها حاجة لفيفيا (available listings Vivia can't answer from yet, with what each lacks).
- `today-viewings-deals` two widgets on اليوم: المعاينات الجاية (booked or confirmed viewings from today on, the soonest first; done, cancelled and past days stay out) and الصفقات الشغالة (a bar per stage counting deals still اتفقنا or اتكتب العقد; the salesperson seat gets Twenty's no-permission card, since it can't read deals).
- `market` السوق in the menu after الظهورات: counts of available and unconfirmed listings and of all sightings, the median price per m² by area (bars, وسيط سعر المتر), new sightings per week (line), sightings by source and listings by status (pies).

## How to get to it (user POV)

- العروض, the view picker, لوحة الحالة or عروض محتاجة تأكيد.
- الناس, the view picker, مشترين سخنين.
- العقارات, a property: the tabs along the top.
- السوق in the side menu.
- اليوم in the side menu: the two lists sit beside القرارات; المعاينات الجاية comes first, directly above القرارات. Open a viewing in the side panel and close it to return in place. Check the time and buyer even with an empty queue. الصفقات الشغالة sits above النبض.

## Driving it with verify.mjs

- **Board.** `listings-board`: two probe listings (متاح, محتاج تأكيد) made through the API; on لوحة الحالة after a reload each card sits under its status column (the nearest column header across).
- **Reconfirm.** `listings-to-reconfirm`: the unconfirmed probe is listed, the available one is not.
- **Hot buyers.** `hot-buyers`: three probe people; only the hot QUALIFIED one is listed, not the hot LOST or the warm one.
- **Tabs.** `property-tabs`: the sample flat's tab strip in the order above from الورق on; the pinned العقار panel shows sizeM2, الورق shows licenceStatus, السعر shows marketEstimate and عروضنا, الصور its media table, كمان hasGasMeter.
- **Today lists.** `today-side-widgets`: five probe people with follow-ups; only the overdue QUALIFIED one is in مكالمات النهارده, not the buyer-lost, seller-lost, spam or tomorrow ones. The available probe listing (not Vivia-ready) is in عروض ناقصها حاجة لفيفيا, the unconfirmed one is not.
- **Viewings and deals on Today.** `today-viewings-deals`: five probe viewings; the booked one from a minute ago and the confirmed one in two days are in المعاينات الجاية, the booked one first; the done, cancelled and yesterday's ones are not. The confirmed row shows the named buyer and appointment time. Opening the record and closing the side panel keeps the same decision in place. The الصفقات الشغالة chart draws.
- **Market.** `market-page`: every widget title shows, the عروض متاحة tile equals the API's count of available listings, each of the four charts draws, and the page holds exactly seven widgets.
- `cleanup-views` soft-deletes the probes and their events.
