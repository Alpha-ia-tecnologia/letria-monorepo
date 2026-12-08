import type { Question } from './content';

/** Sentences and stories of an activity, shown to the child while recording the reading aloud. */
export function readingTexts(questions: Question[]): string[] {
  const texts = questions.map(question => {
    if (question.type === 'order' && Array.isArray(question.answer)) return question.answer.join(' ');
    const answer = typeof question.answer === 'string' ? question.answer : '';
    return question.stimulus?.replace(/_{2,}/, answer || '$&') ?? answer;
  });
  return [...new Set(texts)].filter(text => /\S\s+\S[\s\S]*[.!?]["”]?$/.test(text.trim()) || text.trim().split(/\s+/).length >= 6);
}
