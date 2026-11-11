// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClassYearField, INCOMING_STUDENT_CLASS_YEAR, MajorsMinorsField } from './ProfileFields';
import type { Catalogs, ProgramSelection } from '../session/intake';

afterEach(cleanup);

const catalogs: Catalogs = {
  interests: [],
  majors: ['Computer Science'],
  minors: ['Computer Science'],
  courses: [],
};

describe('ClassYearField', () => {
  it('offers Incoming Student as a selectable pill', () => {
    const onSelect = vi.fn();
    render(<ClassYearField classYear={null} onSelect={onSelect} />);
    const pill = screen.getByRole('radio', { name: INCOMING_STUDENT_CLASS_YEAR });
    expect(pill.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(pill);
    expect(onSelect).toHaveBeenCalledWith(INCOMING_STUDENT_CLASS_YEAR);
  });
});

function MajorsMinorsHarness({ classYear }: { classYear: string | null }) {
  const [majors, setMajors] = useState<ProgramSelection[]>([]);
  const [minors, setMinors] = useState<ProgramSelection[]>([]);
  return (
    <MajorsMinorsField
      catalogs={catalogs}
      majors={majors}
      setMajors={setMajors}
      minors={minors}
      setMinors={setMinors}
      classYear={classYear}
    />
  );
}

function addComputerScienceMajor() {
  const input = screen.getByLabelText('Search majors');
  fireEvent.focus(input);
  fireEvent.click(screen.getByText('Computer Science'));
}

describe('MajorsMinorsField status defaulting', () => {
  it('defaults a new pick to "declared" and leaves its dropdown editable for a regular class year', () => {
    render(<MajorsMinorsHarness classYear="Sophomore" />);
    addComputerScienceMajor();
    const dropdown = screen.getByLabelText('Computer Science status') as HTMLSelectElement;
    expect(dropdown.value).toBe('declared');
    expect(dropdown.disabled).toBe(false);
  });

  it('forces a new pick to "intended" and locks its dropdown for an incoming student', () => {
    render(<MajorsMinorsHarness classYear={INCOMING_STUDENT_CLASS_YEAR} />);
    addComputerScienceMajor();
    const dropdown = screen.getByLabelText('Computer Science status') as HTMLSelectElement;
    expect(dropdown.value).toBe('intended');
    expect(dropdown.disabled).toBe(true);
  });
});
