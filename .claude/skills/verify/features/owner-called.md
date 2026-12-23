# Owner called (مالك كلمنا)

B16's quick-add (#82): when an owner phones about a flat, one form on the command menu makes the owner (Person), the
property and our listing on it, linked, and opens the new listing. Steps live in `owner-called.mjs`.

## Sub-features

- `form` Ctrl K, مالك كلمنا (pinned, every page) opens a side-panel form: اسم المالك, التليفون, النوع, المنطقة, الشارع,
  المساحة (م²), الدور, البيع ولا الإيجار, السعر المطلوب, then سجّل. The areas come from `POST /s/owner-called`
  `{ action: 'form' }`, only when the caller may read areas.
- `save` `POST /s/owner-called` `{ action: 'save', ... }` writes person (or reuses one), property, listing with the
  caller's role and answers `{ ok, listingId, propertyId, personId, reusedPerson }` or `{ ok: false, reason }`.
  Arabic-Indic digits are read as digits. A price is EGP (sale: the total, rent: per month).
- `same-owner` a phone that already belongs to a person (typed any way: 010…, +20 10 …) reuses that person, never a
  second owner; their seller stage moves to اتكلمنا only from empty, اتواصل or مؤهل.
- `refused` no name, a phone with no key (src/jobs/phone.ts), an unknown type or a price not above 0 answers
  `ok: false` with a reason and writes nothing.

## How to get to it (user POV)

- Sign in, press Ctrl K anywhere, pick مالك كلمنا, fill the form, press سجّل. The new listing opens.

## Steps

`owner-called-form` (the UI path, then the server's records), `owner-called-same-owner` (as the salesperson seat,
the phone typed another way), `owner-called-refused`, `cleanup-owner-called`.

## An existing caller

With the sample buyer هالة (عينة), `caller-lookup` checks the name, local number and +20 number
against the same record. Use Ctrl K → مين بيتصل؟ and enter ٠١٠٩٩٩٩٠٠١٤. Select هالة.
Only her name and the last four digits should appear. Confirm to open her person record.
This path creates no contact, listing or call.
