import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { playText } from '../audio/coursePlayer';
import ToneExercise from './ToneExercise';

vi.mock('../audio/coursePlayer', () => ({ playText: vi.fn() }));
vi.mock('./useToneRecorder', () => ({ useToneRecorder: () => ({ status: 'idle' }) }));
vi.mock('./ContourChart', () => ({ ContourChart: () => null }));

it('plays the sample with the dialect assigned to the exercise', () => {
  render(<ToneExercise item={{ kind: 'tone', key: 'sample', prompt: '', word: 'mã', tone: 'nga', voice: 'north' }} onDone={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /nghe mẫu|play sample/i }));
  expect(playText).toHaveBeenCalledWith('mã', 'north');
});
