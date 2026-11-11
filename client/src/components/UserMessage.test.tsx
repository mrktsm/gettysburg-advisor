// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { UserMessage } from './UserMessage';

afterEach(cleanup);

it('opens the original text, cancels without submitting, and restores focus', () => {
  const onEdit = vi.fn();
  render(<UserMessage content="Original question" disabled={false} onEdit={onEdit} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit message' }));
  const input = screen.getByRole('textbox', { name: 'Edit message text' });
  expect(document.activeElement).toBe(input);
  expect((input as HTMLTextAreaElement).value).toBe('Original question');
  fireEvent.change(input, { target: { value: 'Unsaved' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onEdit).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit message' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit message' }));
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Original question');
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
  expect(screen.queryByRole('textbox')).toBeNull();
});

it('rejects blank text and saves trimmed text with Enter while Shift+Enter keeps editing', () => {
  const onEdit = vi.fn();
  render(<UserMessage content="Original" disabled={false} onEdit={onEdit} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit message' }));
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: '  ' } });
  expect((screen.getByRole('button', { name: 'Save & send' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onEdit).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '  Revised\nquestion  ' } });
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
  expect(onEdit).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  expect(onEdit).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onEdit).toHaveBeenCalledWith('Revised\nquestion');
  expect(screen.queryByRole('textbox')).toBeNull();
});

it('disables editing during a reply', () => {
  render(<UserMessage content="Original" disabled onEdit={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit message' }));
  expect(screen.queryByRole('textbox')).toBeNull();
});
