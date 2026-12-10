// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClassYearField, CoursesField, MajorsMinorsField } from './ProfileFields';
import { INCOMING_STUDENT_CLASS_YEAR } from '../session/classYears';
import type { Catalogs, CourseSelection, ProgramSelection } from '../session/intake';

afterEach(cleanup);

const catalogs: Catalogs = {
  interests: [],
  majors: ['Computer Science'],
  minors: ['Computer Science'],
  courses: [
    { course_id: '1', code: 'CS 111', title: 'Computer Science I', subject: 'CS' },
    { course_id: '2', code: 'CS 216', title: 'Data Structures', subject: 'CS' },
  ],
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

  it('offers Junior and Senior as selectable pills too', () => {
    const onSelect = vi.fn();
    render(<ClassYearField classYear={null} onSelect={onSelect} />);
    for (const year of ['Junior', 'Senior']) {
      const pill = screen.getByRole('radio', { name: year });
      expect(pill.hasAttribute('disabled')).toBe(false);
      fireEvent.click(pill);
      expect(onSelect).toHaveBeenCalledWith(year);
    }
  });

  it('shows no "required" text — every field is optional', () => {
    render(<ClassYearField classYear={null} onSelect={() => {}} />);
    expect(screen.queryByText(/Required/)).toBeNull();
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

function CoursesHarness({ pillColumns }: { pillColumns: 1 | 2 }) {
  const [courses, setCourses] = useState<CourseSelection[]>([]);
  const [department, setDepartment] = useState('');
  return (
    <CoursesField
      catalogs={catalogs}
      courses={courses}
      setCourses={setCourses}
      department={department}
      setDepartment={setDepartment}
      pillColumns={pillColumns}
    />
  );
}

describe('CoursesField pill layout (equal-width, host-controlled columns)', () => {
  function addBothCourses() {
    const input = screen.getByLabelText('Search courses');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'CS 111' } });
    fireEvent.click(screen.getByText('CS 111 — Computer Science I'));
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'CS 216' } });
    fireEvent.click(screen.getByText('CS 216 — Data Structures'));
  }

  it('lays out 2 equal-width pills per line for the intake board', () => {
    render(<CoursesHarness pillColumns={2} />);
    addBothCourses();
    const pill = screen.getByText('CS 111').closest('span')!;
    expect(pill.className).toContain('w-full');
    expect(pill.parentElement?.className).toContain('grid-cols-2');
  });

  it('lays out 1 pill per line for the My Profile panel', () => {
    render(<CoursesHarness pillColumns={1} />);
    addBothCourses();
    const pill = screen.getByText('CS 111').closest('span')!;
    expect(pill.className).toContain('w-full');
    expect(pill.parentElement?.className).toContain('grid-cols-1');
  });
});
