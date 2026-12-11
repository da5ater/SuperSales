# Salesperson screens (B16 slice 1)

The screens a non-technical salesperson works from, built only from Twenty's own blocks (#82, mockups at https://claude.ai/artifact/GBpTepqQHShnmZ1Cm5MULB). Steps live in `views.mjs`.

## Sub-features

- `listings-board` لوحة الحالة on العروض: a kanban with one column per status (متاح, محتاج تأكيد, محجوز, اتباع, اتسحب). The card shows the name, السعر المطلوب, البيع ولا الإيجار, آخر تأكيد and فرق عن السوق.
- `to-reconfirm` عروض محتاجة تأكيد on العروض: the listings in محتاج تأكيد, oldest confirmation first.
- `hot-buyers` مشترين سخنين on الناس: people who are سخن and in a buyer stage other than صفقة and ضاع, next follow-up first.
- `property-tabs` the Property page in call order: العقار (on the full page Twenty pins it as the left panel), الورق, السعر (with the عروضنا card), الصور, سجل الأسعار, كمان, then النشاط, المهام, الملاحظات, الملفات. Each fields tab shows only its own fields.
- `market` السوق in the menu after الظهورات: counts of available and unconfirmed listings and of all sightings, the median price per m² by area (bars, وسيط سعر المتر), new sightings per week (line), sightings by source and listings by status (pies).

## How to get to it (user POV)

- العروض, the view picker, لوحة الحالة or عروض محتاجة تأكيد.
- الناس, the view picker, مشترين سخنين.
- العقارات, a property: the tabs along the top.
- السوق in the side menu.

## Driving it with verify.mjs

- **Board.** `listings-board`: two probe listings (متاح, محتاج تأكيد) made through the API; on لوحة الحالة after a reload each card sits under its status column (the nearest column header across).
- **Reconfirm.** `listings-to-reconfirm`: the unconfirmed probe is listed, the available one is not.
- **Hot buyers.** `hot-buyers`: three probe people; only the hot QUALIFIED one is listed, not the hot LOST or the warm one.
- **Tabs.** `property-tabs`: the sample flat's tab strip in the order above from الورق on; the pinned العقار panel shows sizeM2, الورق shows licenceStatus, السعر shows marketEstimate and عروضنا, الصور its media table, كمان hasGasMeter.
- **Market.** `market-page`: every widget title shows, the عروض متاحة tile equals the API's count of available listings, each of the four charts draws, and the page holds exactly seven widgets.
- `cleanup-views` soft-deletes the probes and their events.
