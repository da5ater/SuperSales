# Can a scheduled cut survive both laptops going offline?

**Keep private originals in cloud storage at the measured volume.** Both options
served the approved cut while both laptops were offline. Pairing saved only \$0.0000201
per shoot-month before maintenance. No data moved into production.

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

## What happened with both laptops offline

Both storage options passed the same **simulated** delivery test. A local
directory stood in for private cloud storage. In-process sessions, a queued
job and a receipt map stood in for the API and Postiz. No provider received a
file. The following Arabic prompts describe what to do at each step.

1. The editor finished the first cut and disconnected. The second operator
   read its 240-pixel preview and approved export. A login alone, even with
   a guessed editor device ID, could not read the source. A guest, a foreign
   workspace and the offline editor could not read the preview.
   **المعاينة متاحة. راجع الترجمة قبل النشر.**
2. With both sessions offline, we substituted the newer private cut at the
   approved path, then removed the file. Both attempts left the sink empty.
   Restoring the exact bytes and invoking the same job twice produced one
   receipt. A different Page also failed the approval check.
   **التصدير المعتمد ناقص أو مختلف. رجّع نفس النسخة وأعد المحاولة.**
3. Withdrawal blocked the old job and preview. We changed “وسط البلد” to
   “شقة وسط البلد” and selected the new cut. In a separate access test we reloaded
   the selection and preview index from JSON and renewed the session.
   The reviewer could open only the current preview and export. The expired
   session failed on both. A damaged preview also failed. Rolling back selected the first cut with a new approval
   number. Neither old job became valid again. Both edits and the source survived.
   **اتسحبت الموافقة. راجع النسخة ووافق من جديد.**

The mock stored one selection per shoot. Each job carried the workspace,
shoot, Page, approval number and SHA-256 of the export. Publication in a real
system would still need a durable receipt and a cancellation check with Postiz.
Manual review and delivery remain available. A reminder proves no delivery.

## What actually synced

Two Linux Syncthing 1.29.5 processes used separate homes, explicit device IDs
and TCP loopback. Discovery, NAT traversal and relays were disabled. Relay use
was zero by design. Each timing below is one observation.

* On a connected, uncapped pair, writing the source through a matching hash
  on the receiver took 1.069 s. Sender counters rose by 1,004,570 bytes out
  and 1,329 in. Both daemons together used 1.037 CPU seconds including
  startup and shutdown.
* With a 128 KiB/s sender setting, we paused after 525,031 outbound bytes.
  The final file was absent during the one-second pause. The receiver matched
  after 4.689 s total. The setting allows bursts. This is no WAN speed estimate.
  **النقل متوقف. وصّل الجهازين واستنى اكتمال الملف.**
* While disconnected the receiver could still read the source. Conflicting
  subtitle edits survived on both peers as separate files. Different clips
  named 001.mp4 survived under separate camera directories.
  **في نسختين للترجمة. قارن الاتنين واختار نسخة للمراجعة.**
* Deleting the original removed it on both peers. Two snapshots outside the
  share retained the same source and different subtitle versions. We verified
  snapshot one, copied its source back and rescanned. The peer matched the
  original SHA-256 after 0.244 s. This proves recovery from synchronized
  deletion on one host. A separate failure domain still needs testing.
  **الأصل اتمسح من الجهازين. استرجعه من النسخة الاحتياطية وراجع البصمة.**
* We removed the offline peer. Its reconnect stayed pending and a new file
  never arrived. Its old copy remained readable. In the lost-laptop simulation,
  removing the device blocked source reads. Its active session could still
  read the preview and export until we revoked the session separately.
  Cached bytes remained. Revoke sessions and remove the device from every
  peer, rotate exposed credentials, restore on a replacement
  and require disk encryption before pairing. Revocation cannot erase copies.
  **الجهاز مفقود. أوقف وصوله واسترجع الأصل على جهاز موثوق.**

A separate [Windows 2025 run](https://github.com/da5ater/SuperSales/actions/runs/52322908174)
paired native Windows and WSL1 Linux binaries of the same version on one host.
The regenerated MP4 reached Windows in 1.829 s including launch. A Windows
Arabic subtitle correction reached Linux without changing the original.
Deleting from Windows removed the Linux file. Restoring from memory brought
the same bytes back to Windows and retained the revised subtitles. The
[temporary check](https://github.com/da5ater/SuperSales/blob/2c6dc1584dc8f3c602fda971d1561442535308de/.github/workflows/media-trial.yml)
used separate folders on the same volume. This tests interoperability,
not two physical laptops, WAN reliability or Windows delivery permissions.

## One shoot in numbers

Generate 12 s of FFmpeg testsrc2 at 640×360 and 25 fps. Encode silent H.264
with libx264, one thread, veryfast and a PRIVATE title. For each subtitle cut
use drawtext, CRF 30 and strip input metadata. Scale the first cut to width
240 for its preview. FFprobe tags and byte searches confirmed the private
marker disappeared from both exports and the preview. Container and encoder
tags remained. Check real footage separately for location, faces and speech.

| Linux fixture | Bytes | Decimal GB | SHA-256 prefix |
| --- | ---: | ---: | --- |
| Source | 1,003,768 | 0.001003768 | c9d5b5e375b4 |
| First export | 431,331 | 0.000431331 | 9474935ae225 |
| Preview | 89,842 | 0.000089842 | 9f101e880539 |
| Revised export | 438,385 | 0.000438385 | 32779dda5866 |

The independently encoded Windows fixture had the same size but a different
digest (69141dd34f61). Each restore checked its own full source digest.

| Per first cut | Private cloud | Paired originals |
| --- | ---: | ---: |
| Online bytes stored and uploaded, excluding backup | 1,524,941 | 521,173 |
| Separate source backup bytes, one unique blob | 1,003,768 | 1,003,768 |
| Service bytes out, preview + review download + fake delivery | 952,504 | 952,504 |
| First preview, median seconds (range) | 1.775 (1.435–1.853) | 2.043 (1.561–2.297) |
| CPU through preview, median seconds (range) | 2.064 (1.970–2.247) | 2.118 (1.961–2.648) |
| Local backup read, copy and check, median ms | 1.714 | 2.198 |

Five paired runs on a shared Linux VM passed. The clock started before
backup and included two encodes and the first preview read. CPU includes
FFmpeg. Peer sync ran separately and was never required for preview. Local
source storage plus backup took under 12 ms in every run. The ranges overlap.
These timings cannot rank network services. Counts cover payload only.
Including export recovery, the revised cut, its preview and rollback reads,
the fault replay before the extra session checks counted 2,485,298 vs 1,481,530 bytes in and
2,002,703 bytes out each, excluding injected corruption and backup.

## When would pairing pay?

Assume one measured shoot held for one month, one unique backed-up source,
free ingress, \$0.02 per GB-month for storage including backup and \$0.09 per
GB out. These are illustrative USD rates. Exclude common hosting, requests,
tax and existing device capacity. Multiply stored GB by \$0.02 and outgoing
GB by \$0.09. The first cut costs **\$0.0001363 cloud or \$0.0001162 paired**
before labor. Local restore incurred no bill. One full backup download would
add \$0.0000903 to either option.

Budget an illustrative 15 minutes/month for access checks and restore drills
on either design. Allow another 30 minutes for pairing, patching and conflict
review at \$10/hour. Including that time gives about \$2.50 vs \$7.50 a month.
Pairing saves \$0.02 per retained raw GB-month, so \$5 extra labor breaks even
at **250 GB**. If each raw GB also avoids one cloud download per month, the
threshold falls to about 45.5 GB. Metered peer traffic or new disks raise it.

Keep the private cloud baseline for this volume. It costs less with even
modest pairing effort and offers direct access when both peers are offline.
Revisit pairing using actual retained GB, editor downloads, relay conditions
and maintenance time. Leave retention, budget and deployment undecided.
