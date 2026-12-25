'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseDocument, DomUtils } = require('htmlparser2');
const { projects } = require('../source/_data/works.json');

module.exports = function checkDiscovery(output, posts, home) {
  const read = name => fs.readFileSync(path.join(output, name), 'utf8');
  const bodies = JSON.parse(read('linsist/search-body.json'));
  assert.deepEqual(Object.keys(bodies).sort(), posts.map(post => post.path).sort(), 'Body and title indexes differ');
  assert(posts.every(post => typeof bodies[post.path] === 'string'));
  for (const local of ['WRITING.html', 'img/old']) {
    assert(!fs.existsSync(path.join(output, local)), 'Local writing material in build: ' + local);
  }
  const base = new URL(home.match(/<link rel="canonical" href="([^"]+)"/)[1]);
  const urls = posts.map(post => new URL(post.path, base).href);
  function values(file, tag) {
    const doc = parseDocument(read(file), { xmlMode: true });
    return DomUtils.getElementsByTagName(tag, doc).map(node => DomUtils.textContent(node));
  }
  const locations = values('sitemap.xml', 'loc');
  const expected = ['', 'archives/', 'work/', ...projects.map(item => 'work/' + item.slug + '/')]
    .map(route => new URL(route, base).href).concat(urls);
  assert.deepEqual(locations.sort(), expected.sort(), 'Sitemap does not match public routes');
  assert.deepEqual(values('atom.xml', 'id'), [base.href, ...urls.slice(0, 20)], 'Feed order or URLs changed');
  for (const project of projects) {
    const route = 'work/' + project.slug + '/';
    const page = parseDocument(read(route + 'index.html'));
    const section = DomUtils.findOne(node => node.attribs.class === 'case-writing', page.children);
    const links = section ? DomUtils.getElementsByTagName('a', section) : [];
    assert.equal(links.length, project.articles.length, 'Missing project article: ' + project.slug);
    for (const link of links) {
      const index = urls.indexOf(new URL(link.attribs.href, base).href);
      assert(index >= 0, 'Project points outside article index');
      const article = read(decodeURI(posts[index].path) + 'index.html');
      assert(article.includes('class="reading-project"') && article.includes('href="' + base.pathname + route + '"'),
        'Missing project backlink: ' + posts[index].title);
    }
  }
  console.log(`Discovery: ${locations.length} sitemap entries, Atom, full-text index, project backlinks and local exclusions — PASS`);
};
