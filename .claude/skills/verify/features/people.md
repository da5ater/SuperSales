# People

People are the person records of the workspace (later: leads and clients of the brokerage). A user signs in, opens People, creates a person, and opens the record page.

## Sub-features

- `sign-in` email plus password into the workspace عقارات الأمين.
- `people-table` list of people with an "All People" view.
- `create-person` first and last name through the side panel.
- `record-page` the full page at `/object/person/<uuid>`.
- `delete-person` soft delete from the command menu.

## How to get to it (user POV)

- Open the front, sign in as `mohamed@alameen.dev` (`alameen/dev/accounts.json`), choose الناس in the left menu.
- Choose "Create new Person" (top right of the table), type first name, Tab, last name, Enter.
- Click a name, then "Open" in the side panel for the record page.
- Press Ctrl K on the record page and choose "Delete Person".

## Driving it with verify.mjs

Preconditions: `up.sh` finished, `verify.mjs --doctor` exits 0.

- **Sign in.** `sign-in`: type the email; Continue, enter the password, Sign in. The left menu shows الناس.
- **Open People.** `open-people`: URL matches `/objects/people`, button "Create new Person" visible.
- **Create.** `create-person`: panel header shows the full name.
- **Table.** `person-in-table`: close the side panel, name is in the table, still there after a reload.
- **Record.** `open-record`: URL matches `/object/person/<uuid>`, page shows the name.
- **Delete.** `delete-person`: banner "This record has been deleted", name gone from the table, which shows the sample person أحمد (عينة) after a reload.
- **Proof.** Screenshots in `alameen/dev/.run/verify/<timestamp>/`, one per step.

## Gotchas

- Creating a person writes an empty row immediately, so a step that fails between "Create new Person" and typing a name leaves an unnamed person behind.
- The name is one composite field: Tab moves from first to last name, it does not leave the field.
- First/last name placeholders contain zero-width characters; match with `zw()`.
