'use strict';
const questionPairs = require('../tools/question-pairs.cjs');

const published = require('../source/_data/published_dates.json').posts;
const homeConfig = require('../source/_data/linsist.json');
const editorial = require('../source/_data/editorial.json');
const workProjects = require('../source/_data/works.json').projects;
const { articleText, previewText, orderedPosts, readingMinutes } = require('../tools/article-text.cjs');
// Hexo 7 / Warehouse also reconstruct Moment values in the process timezone.
// Align that timezone before source processing, including UTC CI environments.
process.env.TZ = hexo.config.timezone || 'Asia/Shanghai';
let wrapped = false;

// Published dates are stable identifiers because the existing permalinks contain
// them. Restore the deployed timestamps across checkout machines and timezones.
hexo.extend.filter.register('before_generate', async function () {
  const model = this.model('Post');
  await Promise.all(model.find({}).toArray().map(post => {
    const previous = published[post.source];
    if (!previous) return;
    const fields = { date: new Date(previous.date) };
    if (previous.updated) fields.updated = new Date(previous.updated);
    return model.updateById(post._id, fields).then(() => {
      const restored = model.findById(post._id);
      // Warehouse's Moment update path does not reapply the schema timezone.
      // Set it on the live values before generators format dates/permalinks.
      restored.date.tz(this.config.timezone);
      if (restored.updated) restored.updated.tz(this.config.timezone);
    });
  }));
  this.locals.invalidate();
}, 1);

hexo.extend.filter.register('before_generate', function () {
  if (wrapped || homeConfig.enabled === false) return;
  const original = this.extend.generator.get('index');
  if (!original) throw new Error('Linsist home requires the existing index generator');
  this.extend.generator.register('index', async function (locals) {
    const routes = await original.call(this, locals);
    const posts = orderedPosts(locals.posts);
    const featured = new Map(homeConfig.featured_sources.map(item => [item.source, item]));
    for (const source of featured.keys()) {
      if (!posts.some(post => post.source === source)) throw new Error(`Featured post missing: ${source}`);
    }
    // Build independent shortlists. The newest six posts can all belong to one project.
    const counts = { project: 0, engineering: 0 };
    const articles = [];
    for (const [index, post] of posts.entries()) {
      const pick = featured.get(post.source);
      const edit = editorial[post.source];
      const project = workProjects.find(item => item.articles.includes(post.source));
      const group = pick?.group || (project || edit?.kind?.startsWith('项目') ? 'project' : 'engineering');
      const recent = index < 6;
      const listed = (group === 'project' || !edit || /笔记|排错|复盘/.test(edit.kind)) && counts[group] < 6;
      if (listed) counts[group]++;
      if (!recent && !pick && !listed) continue;
      articles.push({
        title: post.title, path: post.path, date: post.date.format('YYYY-MM-DD'),
        summary: edit?.subtitle || homeConfig.decks[post.source] || post.description || pick?.summary || previewText(post),
        group: listed || pick ? group : '', groupLabel: group === 'project' ? (project?.short_name || '项目实践') : '工程笔记',
        recent, featured: Boolean(pick), minutes: readingMinutes(post)
      });
    }
    const root = routes.find(route => route.path === '' || route.path === 'index.html');
    if (!root) throw new Error('Expected root index.html route was not generated');
    root.layout = ['linsist-home'];
    root.data = { ...root.data, linsist: { ...homeConfig, posts: articles, questions: questionPairs(posts),
      projects: workProjects.map(project => ({ ...project, path: `work/${project.slug}/` })) } };
    return routes;
  });
  wrapped = true;
}, 50);

// Search content is regenerated from the same published post models as the blog.
hexo.extend.generator.register('linsist-search', function (locals) {
  const publishedPosts = orderedPosts(locals.posts);
  const posts = publishedPosts.map(post => ({
    title: post.title, path: post.path, date: post.date.format('YYYY-MM-DD'),
    aliases: editorial[post.source]?.aliases || [post.source.replace(/^_posts\//, '').replace(/\.md$/, '')],
    tags: post.tags.map(tag => tag.name), categories: post.categories.map(category => category.name)
  }));
  const bodies = Object.fromEntries(publishedPosts.map(post => [post.path, articleText(post.content)]));
  return [
    { path: 'linsist/search.json', data: JSON.stringify({ posts }) },
    { path: 'linsist/search-body.json', data: JSON.stringify(bodies) }
  ];
});

// The published output is already rendered by Hexo; Pages serves it directly.
hexo.extend.generator.register('linsist-nojekyll', () => ({ path: '.nojekyll', data: '' }));
