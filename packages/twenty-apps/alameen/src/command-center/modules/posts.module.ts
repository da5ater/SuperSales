import { defineModule, job } from 'src/command-center/contract';
import { POSTS_DECISIONS } from 'src/command-center/posts/decisions';
import { LOGIC_FUNCTION, LOGIC_FUNCTION_B99 } from 'src/ids';

// The post helper (#99): the brother's uploaded files become media and draft posts, the monthly market note
// (#111) becomes a draft text post, and a draft Mohamed publishes goes to the Facebook Page. No events yet; its
// only ask of a person is the ready draft on اليوم.
export const posts = defineModule({
  id: 'posts',
  label: 'البوستات',
  // No events yet; off النبض until someone decides the family feed should show posts.
  pulse: 'private',
  events: {},
  commands: {},
  decisions: POSTS_DECISIONS,
  reactions: {
    postUpload: {
      function: LOGIC_FUNCTION_B99.postUpload,
      trigger: { eventName: 'listing.updated', updatedFields: ['postUpload'] },
      follows: {
        'listing.postUpload': 'post-upload rewrites the field at most once per run, never after a stop, and the run that starts handles only the files left',
        'listing.*': 'the realtor line creates one listing per confirmed draft (one تمام), and a create is not an update',
      },
    },
    postPublish: {
      function: LOGIC_FUNCTION_B99.postPublish,
      trigger: { eventName: 'post.updated', updatedFields: ['status'] },
      follows: {
        'post.status': 'the publish click writes PUBLISHING for one post; post-publish settles it through a status-guarded write, which Twenty sends no event for',
        'post.*': 'post-upload creates a few drafts per upload, and a create is not an update',
      },
    },
  },
  // Monthly: a month and a few days without a finished run means the 1st's run never happened.
  health: { jobs: { marketNote: { quietMinutes: 34 * 24 * 60 } } },
  // The poster: off, a publish click is refused and the post goes back to a draft (post-publish's onPaused).
  // post-upload and market-note only make media and drafts inside Twenty; nothing of them leaves, so no switch.
  switches: {
    autoPosting: { label: 'النشر التلقائي', jobs: ['postPublish'] },
  },
  // One run per listing upload or per published post, each its own card.
  jobs: {
    postUpload: job('رفع ملفات البوست', { function: LOGIC_FUNCTION_B99.postUpload }, { stop: true }),
    postPublish: job('نشر البوست', { function: LOGIC_FUNCTION_B99.postPublish }),
    marketNote: job('نوت السوق', { function: LOGIC_FUNCTION.marketNote }),
  },
  writes: [
    'marketingCampaign.*', // Manual planning on the board.
    'shootDecision.*', // Manual decisions and experiment follow-up.
    'listing.postUpload', // post-upload
    'media.*', // post-upload: one media per uploaded file
    'media.post',
    'media.stage', // post-publish: the post's files to PUBLISHED and PUBLIC
    'media.visibility',
    'post.*', // post-upload and market-note: the drafts; post-publish: the link and the state
    'post.status',
    'pageComment.*',
    'facebookConsent.*',
  ],
});
