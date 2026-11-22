// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isProfileComplete } from './App';
import type { Profile } from './session/intake';

function profile(overrides: Partial<Profile> = {}): Profile {
  return {
    profile_id: 1, name: null, class_year: 'Sophomore', captured_at: '2026-11-22T00:00:00Z',
    interests: [], majors: [], minors: [], courses: [],
    ...overrides,
  };
}

describe('isProfileComplete', () => {
  it('is false when there is no profile at all', () => {
    expect(isProfileComplete(null)).toBe(false);
  });

  it('is false for a saved profile with no major and not an Incoming Student', () => {
    expect(isProfileComplete(profile({ class_year: 'Sophomore', majors: [] }))).toBe(false);
  });

  it('is false for a profile with no class year and no major', () => {
    expect(isProfileComplete(profile({ class_year: null, majors: [] }))).toBe(false);
  });

  it('is true once a major is declared or intended, regardless of status', () => {
    expect(isProfileComplete(profile({ majors: [{ program: 'Computer Science - BS', status: 'declared' }] }))).toBe(true);
    expect(isProfileComplete(profile({ majors: [{ program: 'Computer Science - BS', status: 'intended' }] }))).toBe(true);
  });

  it('is true for an Incoming Student even with no major at all', () => {
    expect(isProfileComplete(profile({ class_year: 'Incoming Student', majors: [] }))).toBe(true);
  });
});
