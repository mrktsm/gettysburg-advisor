// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoursePanelContext, type CoursePanelState } from '../chat/coursePanel';
import { previewPlan } from '../chat/coursePreview';
import { apiFetch } from '../lib/apiFetch';
import { StreamedText } from './StreamedText';
import { ConversationTurn } from './ConversationTurn';
import { CoursePanelProvider } from './CourseDetailsPanel';

vi.mock('../lib/apiFetch', () => ({ apiFetch: vi.fn() }));
const course = previewPlan[0].course;
const open = vi.fn();
const panel = { open, openId: null } as unknown as CoursePanelState;

beforeEach(() => {
  vi.clearAllMocks();
  window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});
afterEach(cleanup);

function reply(content: string, courses = [course], term?: string) {
  return <CoursePanelContext.Provider value={panel}><StreamedText content={content} courses={courses} term={term} /></CoursePanelContext.Provider>;
}

describe('course references in assistant markdown', () => {
  it('keeps Wikipedia citations and course details links in the same reply', () => {
    render(reply('[Hash table](https://en.wikipedia.org/wiki/Hash_table) is covered in CS 216.'));
    const citation = screen.getByRole('link', { name: 'Wikipedia' });
    expect(citation.getAttribute('href')).toBe('https://en.wikipedia.org/wiki/Hash_table');
    const reference = screen.getByRole('button', { name: 'View details for CS 216' });
    fireEvent.click(reference);
    expect(open).toHaveBeenCalledWith(course, [course], reference);
  });

  it('displays the existing course details dialog when a student clicks a reference', async () => {
    render(<CoursePanelProvider onAttach={() => {}} onFocusComposer={() => {}} closeKey={0}>
      {() => <StreamedText content="- CS 216" courses={[course]} />}
    </CoursePanelProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'View details for CS 216' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText(course.description)).toBeTruthy();
    expect(screen.getByText(course.prerequisites)).toBeTruthy();
  });

  it('opens the existing card from bold list entries and table cells', () => {
    render(reply('- **CS 216** — Data Structures\n\n| Course |\n| --- |\n| CS-216 |'));
    const links = screen.getAllByRole('button', { name: 'View details for CS 216' });
    expect(links).toHaveLength(2);
    fireEvent.click(links[0]);
    expect(open).toHaveBeenCalledWith(course, [course], links[0]);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('preserves normal links and code, and does not match inside longer identifiers', () => {
    render(reply('[CS 216](https://example.com/CS216) `CS 216`\n\n```\nCS 216\n```\n\nxCS216X CS 2160'));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link').getAttribute('href')).toBe('https://example.com/CS216');
  });

  it('looks up text-only references in their semester and keeps the lookup alive as text streams', async () => {
    let resolve!: (response: Response) => void;
    vi.mocked(apiFetch).mockReturnValue(new Promise((done) => { resolve = done; }));
    const view = render(reply('Spring 2027\n\n- CS 216', []));
    const link = screen.getByRole('button', { name: 'View details for CS 216 in Spring 2027' });
    fireEvent.click(link);
    expect(apiFetch).toHaveBeenCalledWith('/courses/cards?code=CS+216&term=Spring+2027', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    view.rerender(reply('Spring 2027\n\n- CS 216 — more text', []));
    await act(async () => resolve(new Response(JSON.stringify({ cards: [course] }))));
    expect(open).toHaveBeenCalledWith(course, [course], link);
  });

  it('uses the semester from the student question for plain text replies', async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(JSON.stringify({ cards: [course] })));
    render(<CoursePanelContext.Provider value={panel}><ConversationTurn
      turn={{ user: { id: 'u', role: 'user', content: 'Courses for Fall 2026?' }, assistant: { id: 'a', role: 'assistant', content: 'CS 216', parts: [{ type: 'text', text: '- CS 216' }] } }}
      isLast onAsk={() => {}} onEdit={() => {}} isStreaming={false} latestCourseCardKey={null} allRecommendedCourses={[]}
    /></CoursePanelContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'View details for CS 216 in Fall 2026' }));
    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(apiFetch).toHaveBeenCalledWith('/courses/cards?code=CS+216&term=Fall+2026', expect.anything());
  });

  it('uses distinct semesters within a reply', async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(JSON.stringify({ cards: [course] })));
    render(reply('Fall 2026\n\nCS 216\n\nSpring 2027\n\nCS 216', []));
    expect(screen.getByRole('button', { name: 'View details for CS 216 in Fall 2026' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View details for CS 216 in Spring 2027' }));
    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(apiFetch).toHaveBeenCalledWith('/courses/cards?code=CS+216&term=Spring+2027', expect.anything());
  });

  it('shows a lookup error and allows retry without changing the conversation', async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ cards: [course] })));
    render(reply('CS 216', []));
    const link = screen.getByRole('button');
    fireEvent.click(link);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(link);
    await waitFor(() => expect(open).toHaveBeenCalledWith(course, [course], link));
  });

  it('links every course in the screenshot, including shorthand and mixed case', async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(JSON.stringify({ cards: [course] })));
    render(reply('- MATH 353, 366, PHY 240, PSYCH 315, 316, 338\n\n- Formal sciences (not including Math 207 or Math 215)\n\n- Math 111 or above', []));
    const codes = ['MATH 353', 'MATH 366', 'PHY 240', 'PSYCH 315', 'PSYCH 316', 'PSYCH 338', 'MATH 207', 'MATH 215', 'MATH 111'];
    expect(screen.getAllByRole('button')).toHaveLength(codes.length);
    for (const code of codes) expect(screen.getByRole('button', { name: `View details for ${code}` })).toBeTruthy();
    const shorthand = screen.getByRole('button', { name: 'View details for MATH 366' });
    expect(shorthand.textContent).toBe('366');
    fireEvent.click(shorthand);
    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(apiFetch).toHaveBeenCalledWith('/courses/cards?code=MATH+366', expect.anything());
  });

  it('carries a subject through emphasis and conjunctions, then switches to the next subject', () => {
    render(reply('**Math 353**, *366*, and **368**; psych 315 or 316. CS 216 — Data Structures', []));
    for (const code of ['MATH 353', 'MATH 366', 'MATH 368', 'PSYCH 315', 'PSYCH 316', 'CS 216']) {
      expect(screen.getByRole('button', { name: `View details for ${code}` })).toBeTruthy();
    }
  });

  it('does not infer courses from ordinary numbers, levels, ranges, or a previous list item', () => {
    render(reply('- MATH 353, 366\n- 338 credits\n\nChapter 200, 300. Score 100. CS electives at the 200- or 300-level. CS 450–475.\n\nMATH 111 requires 100 credits. In 2027, 215 students enrolled.', []));
    expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label')))
      .toEqual(['View details for MATH 353', 'View details for MATH 366', 'View details for MATH 111']);
  });

  it('reports missing courses without opening a card', async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response('{}', { status: 404 }));
    render(reply('CS 999', []));
    fireEvent.click(screen.getByRole('button'));
    expect((await screen.findByRole('alert')).textContent).toContain('No course details found');
    expect(open).not.toHaveBeenCalled();
  });
});

describe('StreamedText links (search_knowledge citations)', () => {
  const url = 'https://www.gettysburg.edu/academics/all-programs/finance';

  it('renders the URL itself as the link text, underlined and in the brand blue', () => {
    render(<StreamedText content={`[${url}](${url})`} />);
    const link = screen.getByRole('link', { name: url }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(url);
    expect(link.className).toContain('underline');
    expect(link.className).toContain('text-gburg-blue');
  });

  // Each word of ordinary body text is wrapped in its own `inline-block` span (for the
  // per-word fade/rise animation) -- CSS text-decoration does not propagate through an
  // atomic inline-level box, so an underline on an ancestor `<a>` would never actually
  // render under text wrapped that way. The link's own text must bypass that wrapping.
  it('does not wrap the link text in the word-fade inline-block spans that would hide its underline', () => {
    render(<StreamedText content={`See [${url}](${url}) for more.`} />);
    const link = screen.getByRole('link', { name: url });
    expect(link.querySelector('.inline-block')).toBeNull();
  });

  it('still wraps ordinary body text word-by-word for the fade animation', () => {
    render(<StreamedText content="Plain reply text." />);
    expect(screen.getByText('Plain').className).toContain('inline-block');
  });
});
