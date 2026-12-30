import assert from 'node:assert/strict';
import { test } from 'node:test';
import { labelOf } from '../dist/services/content/workflow.js';

test('nhãn câu và tình huống là tiếng Việt, không phải bản dịch hay mã', () => {
  const sentence = { tokens: [{ text: 'cô' }, { text: 'chào' }], accepted: [[1, 0]], translation: 'Hello teacher' };
  assert.equal(labelOf('cs1', sentence), 'chào cô');
  assert.equal(labelOf('hs1', { scene: 'Gặp cô giáo ở cổng', sceneEn: 'At the gate' }), 'Gặp cô giáo ở cổng');
  assert.equal(labelOf('w1', { vi: 'dứa', en: 'pineapple' }), 'dứa');
  assert.equal(labelOf('x1', {}), 'x1');
});
