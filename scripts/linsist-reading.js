'use strict';
const questionPairs = require('../tools/question-pairs.cjs');
const { orderedPosts, readingMinutes } = require('../tools/article-text.cjs');

const { stripHTML, unescapeHTML, escapeHTML } = require('hexo-util');
const editorial = require('../source/_data/editorial.json');
const settings = require('../source/_data/reading.json');
const home = require('../source/_data/linsist.json');
const { projects } = require('../source/_data/works.json');
const legacyLinks = require('../tools/legacy-link-exceptions.json').links;
const published = require('../source/_data/published_dates.json').posts;
let wrapped = false;
const plain = html => unescapeHTML(stripHTML(String(html || ''))).replace(/\s+/g, ' ').trim();

hexo.extend.filter.register('before_generate', function () {
  if (wrapped || !settings.enabled) return;
  const original = this.extend.generator.get('post');
  if (!original) throw new Error('Linsist reading requires the Hexo post generator');
  this.extend.generator.register('post', async function (locals) {
    const routes = await original.call(this, locals);
    const posts = orderedPosts(locals.posts);
    const companions = new Map();
    for (const { topic, first, second } of questionPairs(posts)) {
      companions.set(first.source, { topic, next: true, article: second });
      companions.set(second.source, { topic, next: false, article: first });
    }
    for (const route of routes) {
      const post = route.data;
      if (!post || !route.layout || (settings.scope !== 'all' && !(settings.sources || []).includes(post.source))) continue;
      // Adjust the rendered outline only. Source Markdown and heading IDs stay intact.
      const shift = /<h1\b/i.test(post.content) ? 1 : 0;
      const edit = editorial[post.source];
      let content = post.content.replace(/<(\/?)h([1-6])\b/gi,
        (_, slash, level) => `<${slash}h${Math.min(6, Number(level) + shift)}`);
      if (edit) content = content.replace(/<h([2-6])\b([^>]*)>([\s\S]*?)<\/h\1>/gi, (full, level, attributes, inner) => {
        const label = plain(inner);
        const rule = edit.headings.find(item => label.startsWith(item.prefix));
        const title = rule?.title || label.replace(/^[\s\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D]+/u, '');
        if (title === label) return full;
        const anchor = inner.match(/<a\b[^>]*class="[^"]*headerlink[^>]*>[\s\S]*?<\/a>/i)?.[0] || '';
        return `<h${level}${attributes}>${anchor}${escapeHTML(title)}</h${level}>`;
      });
      // Repair only the six known relative references, preserving the source Markdown.
      for (const [routePath, href, target] of legacyLinks) {
        if (published[post.source]?.path !== routePath) continue;
        const article = target && posts.find(item => item.source === target);
        if (target && !article) throw Error('Missing legacy article: ' + target);
        content = content.replace(/<a href="([^"]+)">([\s\S]*?)<\/a>/g, (link, url, label) => {
          if (url !== href) return link;
          if (article) return `<a href="${escapeHTML(this.config.root + encodeURI(article.path))}">${label}</a>`;
          return `<span title="${escapeHTML(href)}">${label}</span>`;
        });
      }
      const headings = [];
      const pattern = /<h([2-4])\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/gi;
      for (const match of content.matchAll(pattern)) {
        headings.push({ level: Number(match[1]), id: unescapeHTML(match[2]), title: plain(match[3]) });
      }
      const jumps = (edit?.jumps || []).map(jump => {
        const target = headings.find(item => item.title.startsWith(jump.prefix));
        if (!target) throw new Error(`Editorial reading target missing: ${post.source} ${jump.prefix}`);
        return { label: jump.label, id: target.id };
      });
      const featured = home.featured_sources.find(item => item.source === post.source);
      const tags = post.tags.map(tag => tag.name);
      const project = projects.find(item => item.articles.includes(post.source)) ||
        projects.find(item => tags.some(tag => tag.toLowerCase() === item.slug));
      const candidates = edit ? edit.related.map(source => posts.find(item => item.source === source)).filter(Boolean) : posts.filter(item => item.source !== post.source);
      if (!edit) {
      candidates.sort((a, b) => {
          const score = item => (project?.articles.includes(item.source) ? 10 : 0) +
            item.tags.filter(tag => tags.includes(tag.name)).length;
        return score(b) - score(a) || b.date.valueOf() - a.date.valueOf();
      });
      }
      const companion = companions.get(post.source);
      post.linsistReading = {
        companion,
        content, headings, minutes: readingMinutes(post),
        summary: edit?.subtitle || home.decks[post.source] || Array.from(plain(post.description || featured?.summary || post.excerpt)).slice(0, 180).join(''),
        editorial: edit ? { intro: edit.intro, kind: edit.kind, jumps } : null,
        category: featured?.group_label || post.categories.toArray()[0]?.name || '工程笔记',
        related: candidates.filter(item => item.source !== companion?.article.source).slice(0, 3).map(item => ({
          title: item.title, path: item.path, date: item.date.format('YYYY.MM.DD'),
          summary: editorial[item.source]?.subtitle || home.decks[item.source] || home.featured_sources.find(record => record.source === item.source)?.summary || ''
        })),
        project: project ? {
          name: project.name, url: `work/${project.slug}/`,
          description: project.description
        } : null
      };
      route.layout = ['linsist-reading'];
    }
    return routes;
  });
  wrapped = true;
}, 60);
