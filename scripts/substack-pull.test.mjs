// Run: node --test scripts/substack-pull.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, htmlToText, parseChatFeed } from './substack-pull.mjs';

const item = ({ title, link, date, content, description = 'Sub' }) => `<item><title><![CDATA[${title}]]></title>` +
  `<description><![CDATA[${description}]]></description><link>${link}</link><guid isPermaLink="false">${link}</guid>` +
  `<dc:creator><![CDATA[Alfie Kerswell]]></dc:creator><pubDate>${date}</pubDate>` +
  (content == null ? '' : `<content:encoded><![CDATA[${content}]]></content:encoded>`) + `</item>`;

const feed = `<?xml version="1.0"?><rss><channel><title><![CDATA[Market Macro Hub]]></title>` +
  item({ title: 'FREE: The Front End Bid (09/11/26)', link: 'https://www.marketmacrohub.com/p/front-end-bid', date: 'Mon, 09 Nov 2026 06:30:00 GMT',
    content: '<p>Full text &amp; more.</p><div class="paywall-jump"></div><h2>Levels</h2><p>2Y at 4.65.</p>' }) +
  item({ title: 'The Equity Unwind (23/11/26)', link: 'https://www.marketmacrohub.com/p/the-2y-flips', date: 'Mon, 23 Nov 2026 06:55:59 GMT',
    content: '<p>TL;DR</p><p>S&amp;P under every level.</p><p class="button-wrapper"><a href="x/subscribe?"><span>Subscribe now</span></a></p>\n<p>\n<a href="https://www.marketmacrohub.com/p/the-2y-flips">\n Read more\n</a>\n</p>' }) +
  item({ title: 'Notes only', link: 'https://ozkarmeyssen.substack.com/p/notes-only', date: 'Sat, 21 Nov 2026 17:10:33 GMT',
    content: null, description: 'Short teaser' }) +
  `</channel></rss>`;

test('parseFeed reads title, url, ISO date and slug', () => {
  const items = parseFeed(feed);
  assert.equal(items.length, 3);
  assert.equal(items[0].title, 'FREE: The Front End Bid (09/11/26)');
  assert.equal(items[0].url, 'https://www.marketmacrohub.com/p/front-end-bid');
  assert.equal(items[0].date, '2026-11-09');
  assert.equal(items[0].slug, 'front-end-bid');
});

test('parseFeed flags truncated paid posts, not free ones with a paywall-jump marker', () => {
  const [free, paid, bare] = parseFeed(feed);
  assert.equal(free.paywalled, false);
  assert.equal(paid.paywalled, true);
  assert.equal(bare.paywalled, true);
  assert.equal(bare.text, 'Short teaser');
});

test('paid post text drops the subscribe button and read-more link', () => {
  const paid = parseFeed(feed)[1];
  assert.equal(paid.text, 'TL;DR\n\nS&P under every level.');
});

test('htmlToText decodes entities and keeps paragraphs', () => {
  assert.equal(htmlToText('<p>A &amp; B</p><p>C</p>'), 'A & B\n\nC');
  assert.equal(htmlToText('<p>x&#183;y &#8217;s&nbsp;z</p>'), 'x·y ’s z');
  assert.equal(htmlToText('<h2>Head</h2><ul><li><p>one</p></li><li><p>two</p></li></ul>'), '## Head\n\n- one\n\n- two');
});

test('htmlToText drops attachment and subscribe boilerplate', () => {
  const html = '<p>Keep this.</p><div>Tearsheet FX</div><div>11.6MB ∙ PDF file</div><div>Download</div><div>Download</div>' +
    '<p>Thanks for reading! Subscribe for free to receive new posts and support my work.</p><p>And this.</p>';
  assert.equal(htmlToText(html), 'Keep this.\n\nTearsheet FX\n\nAnd this.');
});

const chatFeed = {
  items: [
    { type: 'chat', community_post: { id: 'aaa', created_at: '2026-12-02T15:19:14.067Z', publication_id: 1204819,
      user_id: 131513700, user: { id: 131513700, name: 'Alfie Kerswell' },
      body: 'a couple of things as we move into friday. equities are rallying with hike bets right now and the 2y is leading.' } },
    { type: 'chat', community_post: { id: 'bbb', created_at: '2026-11-26T15:46:29.471Z', publication_id: 1204819,
      user_id: 131513700, user: { id: 131513700, name: 'Alfie Kerswell' }, body: 'Happy thanksgiving to all who celebrate!' } },
    { type: 'chat', community_post: { id: 'ccc', created_at: '2026-12-01T10:00:00.000Z', publication_id: 1204819,
      user_id: 999, user: { id: 999, name: 'Someone Else' }, body: 'x'.repeat(300) } },
    { type: 'note', comment: { id: 1, body: 'a note' } },
  ],
};

test('parseChatFeed keeps the author\'s substantive chat threads only', () => {
  const threads = parseChatFeed(chatFeed, { userId: 131513700, minChars: 80 });
  assert.equal(threads.length, 1);
  assert.deepEqual(
    { id: threads[0].id, date: threads[0].date, url: threads[0].url },
    { id: 'aaa', date: '2026-12-02', url: 'https://substack.com/chat/1204819/post/aaa' },
  );
  assert.match(threads[0].text, /^a couple of things/);
  assert.equal(threads[0].time, '15:19');
});
