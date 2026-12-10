import { defineModule } from 'src/command-center/contract';
import { LOGIC_FUNCTION_B9 } from 'src/ids';

// Vivia's inputs (#45): each listing's readiness checklist. It reports no events yet; its triggers only keep
// that state current.
export const vivia = defineModule({
  id: 'vivia',
  label: 'فيفيا',
  events: {},
  commands: {},
  decisions: {},
  reactions: {
    listingReadiness: {
      function: LOGIC_FUNCTION_B9.listingReadiness,
      trigger: { eventName: 'listing.*', updatedFields: ['property', 'askingPrice', 'lastConfirmedAt'] },
    },
    propertyReadiness: {
      function: LOGIC_FUNCTION_B9.propertyReadiness,
      trigger: { eventName: 'property.*', updatedFields: ['area', 'sizeM2', 'rooms', 'floor', 'finishing', 'licenceStatus'] },
    },
    // checksum is listened to because a media counts only once it is hashed (B9c's media-file).
    mediaReadiness: {
      function: LOGIC_FUNCTION_B9.mediaReadiness,
      trigger: { eventName: 'media.*', updatedFields: ['listing', 'kind', 'stage', 'shot', 'visibility', 'file', 'checksum'] },
    },
  },
  // Its nightly run, which marks listings unconfirmed after 30 days and repairs missed events.
  health: { functions: [LOGIC_FUNCTION_B9.listingReadiness] },
  writes: [
    'listing.viviaReady', // listing-readiness, property-readiness, media-readiness
    'listing.viviaMissing',
  ],
});
