'use strict';

const { escapeHTML } = require('hexo-util');
const { previewText, orderedPosts } = require('../tools/article-text.cjs');
const { decks } = require('../source/_data/linsist.json');
const editorial = require('../source/_data/editorial.json');
const { projects } = require('../source/_data/works.json');

// Original images can still be served in draft previews. Publishing copies
// selected images to img/posts; the local archive stays out of release builds.
hexo.extend.filter.register('after_generate', function () {
  if (this._showDrafts()) return;
  for (const route of this.route.list()) {
    if (route.startsWith('img/old/')) this.route.remove(route);
  }
});

hexo.extend.generator.register('linsist-discovery', function (locals) {
  const posts = orderedPosts(locals.posts);
  const base = new URL(this.config.root, this.config.url);
  const xml = value => escapeHTML(String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ''));
  const url = path => xml(new URL(path, base).href).replaceAll('&#x2F;', '/');
  const routes = ['', 'archives/', 'work/', ...projects.map(project => 'work/' + project.slug + '/'),
    ...posts.map(post => post.path)];
  const declaration = '<?xml version="1.0" encoding="utf-8"?>\n';
  const sitemap = declaration + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    routes.map(route => '  <url><loc>' + url(route) + '</loc></url>').join('\n') + '\n</urlset>';
  const recent = posts.slice(0, 20);
  const updated = post => Math.max(post.date.valueOf(), post.updated.valueOf());
  const feed = declaration + `<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="zh-CN">
  <title>${xml(this.config.title)}</title>
  <id>${url('')}</id>
  <link href="${url('')}" />
  <link rel="self" href="${url('atom.xml')}" />
  <author><name>${xml(this.config.author)}</name></author>
  <updated>${new Date(Math.max(0, ...recent.map(updated))).toISOString()}</updated>
${recent.map(post => `  <entry>
    <title>${xml(post.title)}</title>
    <id>${url(post.path)}</id>
    <link href="${url(post.path)}" />
    <published>${post.date.toISOString()}</published>
    <updated>${new Date(updated(post)).toISOString()}</updated>
    <summary>${xml(editorial[post.source]?.subtitle || decks[post.source] || post.description || previewText(post) || post.title)}</summary>
  </entry>`).join('\n')}
</feed>`;
  return [
    { path: 'atom.xml', data: feed },
    { path: 'sitemap.xml', data: sitemap }
  ];
});
