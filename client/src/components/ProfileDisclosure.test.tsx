// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfileDisclosure } from './ProfileDisclosure';

afterEach(cleanup);

describe('ProfileDisclosure message prop', () => {
  it('shows the default "this answer is general" text when message is omitted', () => {
    render(<ProfileDisclosure onComplete={() => {}} onProfileSaved={() => {}} />);
    expect(screen.getByText(/This answer is general/)).toBeTruthy();
  });

  it('shows a custom message in its place when given one', () => {
    render(<ProfileDisclosure onComplete={() => {}} onProfileSaved={() => {}} message="How can I help you with planning your courses?" />);
    expect(screen.getByText('How can I help you with planning your courses?')).toBeTruthy();
    expect(screen.queryByText(/This answer is general/)).toBeNull();
  });

  it('omits any leading text at all when message is explicitly null, keeping just the actions', () => {
    render(<ProfileDisclosure onComplete={() => {}} onProfileSaved={() => {}} message={null} />);
    expect(screen.queryByText(/This answer is general/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Complete your profile' })).toBeTruthy();
  });

  it('still calls onComplete when its button is clicked, whatever the message', () => {
    const onComplete = vi.fn();
    render(<ProfileDisclosure onComplete={onComplete} onProfileSaved={() => {}} message="Custom" />);
    screen.getByRole('button', { name: 'Complete your profile' }).click();
    expect(onComplete).toHaveBeenCalledOnce();
  });
});
