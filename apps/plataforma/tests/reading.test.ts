import test from 'node:test';
import assert from 'node:assert/strict';
import { readingTexts } from '../lib/reading';
import type { Question } from '../lib/content';

const question = (values: Partial<Question>) => ({ id: 'q', type: 'choice', prompt: 'Qual?', options: [], answer: '', explanation: '', ...values }) as Question;
test('the recording screen shows the sentences and stories of the activity, each one once', () => {
  assert.deepEqual(readingTexts([
    question({ type: 'order', answer: ['O', 'sapo', 'pula.'] }),
    question({ stimulus: 'Nina plantou uma semente.', answer: 'Nina' }),
    question({ stimulus: 'Nina plantou uma semente.', answer: 'Uma semente' }),
  ]), ['O sapo pula.', 'Nina plantou uma semente.']);
});
test('a sentence with a gap is shown complete', () => {
  assert.deepEqual(readingTexts([question({ stimulus: 'O passarinho ___ até a árvore.', answer: 'voou' }), question({ stimulus: 'Qual é o seu nome__', answer: '?' })]),
    ['O passarinho voou até a árvore.', 'Qual é o seu nome?']);
});
test('loose words and single answers are not presented as a text to read', () => {
  assert.deepEqual(readingTexts([question({ stimulus: 'BOLA', answer: 'B' }), question({ type: 'order', answer: ['BO', 'LA'] }), question({ answer: 'Falso' })]), []);
});
test('a note that ends with a signature is still a text to read', () => {
  const note = 'Papai, deixei seu chapéu na varanda. Um abraço, Leo';
  assert.deepEqual(readingTexts([question({ stimulus: note, answer: 'Leo' })]), [note]);
});
