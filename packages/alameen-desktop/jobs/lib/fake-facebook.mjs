import { createServer } from 'node:http';

// A stand-in for a logged-in Facebook group page, shaped like the real DOM the watcher reads: feed > wrapper >
// article with a header link, a permalink that shows the age, a message cut at 150 characters with "See more",
// and a nested comment article the watcher must ignore. Infinite scroll adds 5 posts near the bottom.
// groups: { '/groups/<slug>': [{ postId, text, author, age }] }.
// Modes: normal, checkpoint and login (every page redirects), unavailable (no feed).

const PAGE_SIZE = 5;
const CUT_AT = 150;

const simplePage = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${body}</h1></body></html>`;

const groupPage = (slug, posts) => `<!doctype html><html><head><meta charset="utf-8"><title>${slug}</title>
<style>.wrapper { min-height: 700px; border-bottom: 1px solid #ccc; }</style></head>
<body><div role="main"><div role="feed" id="feed"></div></div>
<script>
const slug = ${JSON.stringify(slug)};
const posts = ${JSON.stringify(posts).replaceAll('<', '\\u003c')};
const CUT_AT = ${CUT_AT};
const PAGE_SIZE = ${PAGE_SIZE};
const feed = document.getElementById('feed');
const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const authorNumber = (name) => [...name].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 100000, 7);
const render = (post, index) => {
  const wrapper = document.createElement('div');
  wrapper.className = 'wrapper';
  const cut = post.text.length > CUT_AT;
  wrapper.innerHTML =
    '<div role="article" aria-posinset="' + (index + 1) + '" aria-setsize="-1">' +
    '<h2><span><a href="/groups/' + slug + '/user/' + authorNumber(post.author) + '/?__cft__=x">' + escape(post.author) + '</a></span></h2>' +
    '<a href="/groups/' + slug + '/posts/' + post.postId + '/?__cft__=x">' + escape(post.age) + '</a>' +
    '<div data-ad-comet-preview="message"><span class="body">' + escape(cut ? post.text.slice(0, CUT_AT) + '…' : post.text) + '</span>' +
    (cut ? ' <div role="button" tabindex="0">See more</div>' : '') + '</div>' +
    '<div role="article" aria-label="Comment"><a href="/groups/' + slug + '/user/99999/">معلق</a>' +
    '<a href="/groups/' + slug + '/posts/' + post.postId + '/?comment_id=c1">1d</a><div>تعليق على البوست</div></div>' +
    '</div>';
  const button = wrapper.querySelector('div[role="button"]');
  if (button) button.addEventListener('click', () => {
    wrapper.querySelector('.body').textContent = post.text;
    button.remove();
  });
  feed.appendChild(wrapper);
};
let shown = 0;
const showMore = () => {
  for (const post of posts.slice(shown, shown + PAGE_SIZE)) render(post, shown++);
};
showMore();
window.addEventListener('scroll', () => {
  if (shown < posts.length && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 400) showMore();
});
</script></body></html>`;

export const startFakeFacebook = async ({ groups, port = 0 }) => {
  let mode = 'normal';
  const requests = [];
  const server = createServer((request, response) => {
    requests.push({ method: request.method, path: request.url });
    const { pathname } = new URL(request.url, 'http://fake');
    const send = (status, body, headers = {}) => {
      response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...headers });
      response.end(body);
    };
    if (pathname.startsWith('/checkpoint/')) return send(200, simplePage('checkpoint', 'Checkpoint'));
    if (pathname.startsWith('/login')) return send(200, simplePage('login', 'Log in'));
    if (pathname === '/favicon.ico') return send(404, '');
    if (mode === 'checkpoint') return send(302, '', { Location: '/checkpoint/123/' });
    if (mode === 'login') return send(302, '', { Location: `/login/?next=${encodeURIComponent(request.url)}` });
    const slug = /^\/groups\/([^/]+)\/?$/.exec(pathname)?.[1];
    const posts = slug && groups[`/groups/${slug}`];
    if (request.method !== 'GET' || !slug) return send(200, simplePage('home', 'Facebook'));
    if (mode === 'unavailable' || !posts) return send(200, simplePage('unavailable', "This content isn't available right now"));
    return send(200, groupPage(slug, posts));
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    requests,
    setMode: (next) => {
      mode = next;
    },
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    }),
  };
};
