'use strict';

const questions = require('../source/_data/questions.json');
const { readingMinutes } = require('./article-text.cjs');

// Each question links a pair of published notes in reading order.
module.exports = function questionPairs(posts) {
  const bySource = new Map(posts.map(post => [post.source, post]));
  return questions.map(({ topic, steps }) => {
    const [first, second] = steps.map(([source, question]) => {
      const post = bySource.get(source);
      if (!post) throw new Error(`Missing question article: ${source}`);
      return { source, question, title: post.title, path: post.path, minutes: readingMinutes(post) };
    });
    return { topic, first, second };
  });
};
