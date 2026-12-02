import type { ActivityTrace, ToolCall } from '../types';

/** Tools that read or edit the student's planner. A reply that uses one gets the activity accordion. */
export const PLANNER_TOOLS = new Set(['get_plan', 'add_to_plan', 'move_in_plan', 'remove_from_plan', 'choose_plan_section']);

/** The trace worth showing as an accordion: every step of the reply, once any of them touches the planner. */
export function plannerTrace(trace: ActivityTrace | undefined): ActivityTrace | undefined {
  return trace?.steps.some((step) => PLANNER_TOOLS.has(step.name)) ? trace : undefined;
}

/** Longest argument we'll put in a label, so a stray long string can't run off the line. */
const MAX_ARGUMENT_LENGTH = 40;

const THINKING = 'Planning next moves';

function argument(tool: ToolCall, key: string) {
  const value = tool.arguments[key];
  if (typeof value !== 'string') return null;

  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed ? trimmed.slice(0, MAX_ARGUMENT_LENGTH) : null;
}

export function courseSearchSubject(tool: ToolCall): string | null {
  const subject = argument(tool, 'subject');
  return subject && /^[A-Z]{2,8}$/i.test(subject) ? subject.toUpperCase() : null;
}

export function checkedSections(tool: ToolCall): string | null {
  const sections = tool.arguments.sections;
  if (!Array.isArray(sections) || sections.length !== 2) return null;
  const labels: string[] = [];
  for (const entry of sections) {
    if (!entry || typeof entry !== 'object') return null;
    const code = typeof entry.code === 'string' ? entry.code.trim().toUpperCase() : '';
    const section = typeof entry.section === 'string' ? entry.section.trim().toUpperCase() : '';
    if (!/^[A-Z]{2,5} \d{3}[A-Z]?$/.test(code) || !/^[A-Z0-9]{1,4}$/.test(section)) return null;
    labels.push(`${code} ${section}`);
  }
  return labels.join(' + ');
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

  // Only a subject code is short enough to show; the model's search words can run to a phrase.
  if (tool.name === 'search_courses') {
    const subject = courseSearchSubject(tool);
    return subject ? `Searching ${subject} courses` : 'Searching courses';
  }

  // The model's query is a sentence, too long and too repetitive for the line, so it isn't shown.
  if (tool.name === 'search_knowledge') return 'Reading the catalog';

  if (tool.name === 'show_courses') return 'Making your list';
  // Displaying the card isn't another search, so it keeps the lookup's wording.
  if (tool.name === 'show_course_card') {
    const code = argument(tool, 'code');
    return code ? `Looking up ${code}` : 'Looking up the course';
  }
  if (tool.name === 'check_schedule') {
    const sections = checkedSections(tool);
    return sections ? `Checking ${sections}` : 'Checking for time conflicts';
  }
  if (tool.name === 'get_plan') return 'Checking your plan';
  if (tool.name === 'add_to_plan') {
    const code = argument(tool, 'code');
    return code ? `Adding ${code} to your plan` : 'Adding to your plan';
  }
  if (tool.name === 'move_in_plan') return tool.arguments.slot === 'alternative' ? 'Moving to alternatives' : 'Adding to your week';
  if (tool.name === 'remove_from_plan') return 'Removing from your plan';
  if (tool.name === 'choose_plan_section') return 'Changing your section';
  if (tool.name === 'show_plan' || tool.name === 'show_plan_course') return 'Opening your planner';
  if (tool.name === 'hide_plan') return 'Closing your planner';

  return THINKING;
}
