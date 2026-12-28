# Can a scheduled cut survive both laptops going offline?

The test uses a disposable 12-second video for بيع شقة وسط البلد (عينة).
The decision concerns where to keep private originals. SuperSales remains
authoritative for workspace access, asset identities, revisions and approvals.
A login grants no device pairing. Neither option requires changing the manual
export process or connecting a publisher.

## Two storage options

* **Cloud only.** Keep the original in private object storage. An authorized
  editor can fetch it without waiting for the camera laptop.
* **Paired devices.** Explicitly pair two trusted editors with
  [Syncthing](https://docs.syncthing.net/users/faq.html). Sync only a dedicated
  source folder. A reviewer who needs only the approved cut gets no folder key
  or share. A new machine needs an online replica or a backup restore.

Both options need a separately protected, versioned backup outside the sync
tree. Both keep a small private preview and the exact approved export online.
Keep originals off the post attachment list. The existing
[publisher](../packages/twenty-apps/alameen/src/posts/publish-run.ts) orders
attached media by creation time and ID and marks sent media public.

At delivery, resolve the queued approval again against the workspace, asset,
revision, destination account and export digest. Invalidate the approval on a
material change. If the approved bytes are missing, stop and offer recovery.
Never choose by filename, modification time or proximity to the original.
