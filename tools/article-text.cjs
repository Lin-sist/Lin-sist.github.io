'use strict';
const { parseDocument } = require('htmlparser2');
const { stripHTML, unescapeHTML } = require('hexo-util');

// Preserve inline identifiers and skip Hexo's line numbers and non-reader content.
function articleText(html, preview = false) {
  const chunks = [];
  function visit(node) {
    if (node.type === 'text') { chunks.push(node.data); return; }
    const { name, attribs = {} } = node;
    if (['script', 'style', 'template', 'noscript', 'svg'].includes(name) ||
        'hidden' in attribs || attribs['aria-hidden'] === 'true' ||
        /\b(gutter|headerlink)\b/.test(attribs.class || '')) return;
    if (preview && /^(pre|figure|table|h[1-6])$/.test(name)) return;
    const block = /^(p|div|li|br|h[1-6]|tr|td|th|pre|figure|blockquote)$/.test(name);
    if (block) chunks.push(' ');
    for (const child of node.children || []) visit(child);
    if (block) chunks.push(' ');
  }
  visit(parseDocument(html || ''));
  return chunks.join('').replace(/\s+/g, ' ').trim();
}

function previewText(post) {
  const text = articleText(post.excerpt || post.content, true) || articleText(post.content, true);
  const chars = Array.from(text);
  if (chars.length <= 100) return text;
  const head = chars.slice(0, 100).join('');
  const sentence = head.match(/^.{30,}[。？！]/u);
  return sentence ? sentence[0] : head.trimEnd() + '…';
}

// Identical timestamps are common in migrated notes. Keep feeds and search
// independent of the order in which the filesystem returned the posts.
function orderedPosts(collection) {
  return collection.toArray().sort((a, b) =>
    b.date.valueOf() - a.date.valueOf() || a.source.localeCompare(b.source, 'zh-CN'));
}

function readingMinutes(post) {
  const text = unescapeHTML(stripHTML(post.content || ''));
  const cjk = (text.match(/[\u3400-\u9fff]/g) || []).length;
  const words = (text.replace(/[\u3400-\u9fff]/g, ' ').match(/[\p{L}\p{N}]+/gu) || []).length;
  return Math.max(1, Math.ceil(cjk / 400 + words / 200));
}

module.exports = { articleText, previewText, orderedPosts, readingMinutes };
