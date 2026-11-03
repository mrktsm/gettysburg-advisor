import type { ToolCall } from '../types';

/** Longest argument we'll put in a label, so a stray long string can't run off the line. */
const MAX_ARGUMENT_LENGTH = 40;

const THINKING = 'Planning next moves';

function argument(tool: ToolCall, key: string) {
  const value = tool.arguments[key];
  if (typeof value !== 'string') return null;

  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed ? trimmed.slice(0, MAX_ARGUMENT_LENGTH) : null;
}

/**
 * What to show while the assistant works. Falls back to the thinking label
 * whenever a tool's arguments aren't what we expect, so a new tool on the
 * server can never render something broken here.
 *
 * The arguments come from the model, so they can name a course the student
 * didn't ask about. That's the point of showing them: a wrong code is visible.
 */
export function activityLabel(tool: ToolCall | null): string {
  if (!tool) return THINKING;

  if (tool.name === 'lookup_course') {
    const code = argument(tool, 'code');
    return code ? `Looking up ${code}` : 'Looking up the course';
  }

  if (tool.name === 'lookup_term') {
    const query = argument(tool, 'query');
    return query ? `Checking ${query}` : 'Checking the semester';
  }

  if (tool.name === 'search_courses') {
    const topic = argument(tool, 'subject') ?? argument(tool, 'query') ?? argument(tool, 'curriculum');
    return topic ? `Searching ${topic} courses` : 'Searching courses';
  }

  if (tool.name === 'search_knowledge') {
    const query = argument(tool, 'query');
    return query ? `Searching requirements: ${query}` : 'Searching requirements';
  }

  if (tool.name === 'show_courses') return 'Putting your course list together';

  return THINKING;
}
