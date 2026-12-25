import { defineModule, job } from 'src/command-center/contract';
import { VIVIA_DECISIONS } from 'src/command-center/vivia/decisions';
import { LOGIC_FUNCTION_B9 } from 'src/ids';

// Vivia's inputs (#45): each listing's readiness checklist, and one fingerprinted file per media. It reports no
// events yet; its triggers only keep that state current, and the queue reads that state as decisions (never
// Vivia's events, which stay private to her).
export const vivia = defineModule({
  id: 'vivia',
  pulse: 'private',
  label: 'فيفيا',
  events: {},
  commands: {},
  decisions: VIVIA_DECISIONS,
  reactions: {
    listingReadiness: {
      function: LOGIC_FUNCTION_B9.listingReadiness,
      trigger: { eventName: 'listing.*', updatedFields: ['property', 'askingPrice', 'lastConfirmedAt'] },
      follows: {
        'listing.lastConfirmedAt': 'the القرارات approve المالك أكد writes it for one listing per click, which is the CONFIRMED item turning true',
        'listing.*': 'the realtor line creates one listing per confirmed draft (one تمام), whose checklist is then worked out once',
      },
    },
    propertyReadiness: {
      function: LOGIC_FUNCTION_B9.propertyReadiness,
      trigger: { eventName: 'property.*', updatedFields: ['area', 'sizeM2', 'rooms', 'floor', 'finishing', 'licenceStatus', 'propertyType', 'frontage', 'permittedUse', 'irrigation', 'roadAccess'] },
      follows: {
        'property.*': 'the realtor line creates one property per confirmed draft (one تمام), whose listing checklist is then worked out once',
      },
    },
    // checksum is listened to because a media counts only once media-file has hashed it.
    mediaReadiness: {
      function: LOGIC_FUNCTION_B9.mediaReadiness,
      trigger: { eventName: 'media.*', updatedFields: ['listing', 'kind', 'stage', 'shot', 'visibility', 'file', 'checksum'] },
      follows: {
        'media.checksum': 'media-file writes it once per changed file, and its nightly run handles at most 50 media',
        'media.*': 'media-file destroys one duplicate and restores at most its one twin per uploaded file',
        'media.stage': 'post-publish flips the files of one post, at most ten, once per publish',
        'media.visibility': 'post-publish flips the files of one post, at most ten, once per publish',
      },
    },
    mediaFile: {
      function: LOGIC_FUNCTION_B9.mediaFile,
      trigger: { eventName: 'media.*', updatedFields: ['file'] },
      follows: {
        'media.*': 'its own destroy of a duplicate (a deleted media is skipped) and restore of a twin (same hash, unchanged)',
      },
    },
  },
  // Their nightly runs, which mark listings unconfirmed after 30 days and repair missed events.
  health: { jobs: { listingReadiness: { quietMinutes: 1560 }, mediaFile: { quietMinutes: 1560 } } },
  // Every Vivia job: what an edit missed while off, the nightly runs repair once it is back on.
  switches: {
    vivia: { label: 'فيفيا', jobs: ['listingReadiness', 'propertyReadiness', 'mediaReadiness', 'mediaFile'] },
  },
  // listing-readiness and media-file are shown for their nightly run only; their per-edit runs are not tracked.
  jobs: {
    listingReadiness: job('جاهزية العروض لفيفيا', { function: LOGIC_FUNCTION_B9.listingReadiness }),
    propertyReadiness: job('جاهزية العقار', { function: LOGIC_FUNCTION_B9.propertyReadiness }, { lane: 'hidden' }),
    mediaReadiness: job('جاهزية الصور', { function: LOGIC_FUNCTION_B9.mediaReadiness }, { lane: 'hidden' }),
    mediaFile: job('بصمة الصور والفيديوهات', { function: LOGIC_FUNCTION_B9.mediaFile }),
  },
  writes: [
    'listing.viviaReady', // listing-readiness, property-readiness, media-readiness
    'listing.viviaMissing',
    'listing.viviaProgress',
    'listing.viviaCheckedAt',
    'listingQuestion.*',
    'typeQuestion.*',
    'media.checksum', // media-file
    'media.thumbnail',
    'media.widthPx',
    'media.heightPx',
    'media.*', // media-file: destroys a duplicate, restores its twin
    'task.*', // media-file: the duplicate task
    'taskTarget.*',
  ],
});
