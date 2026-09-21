/** Copy shown on the welcome screen. Edit freely. */
export type SuggestedPrompt = {
  title: string;
  description: string;
};

export const SUGGESTED_PROMPTS: SuggestedPrompt[] = [
  {
    title: 'Review my progress',
    description: 'Which degree requirements do I still need to complete?',
  },
  {
    title: 'Plan next semester',
    description: 'Help me build a balanced schedule for next semester.',
  },
  {
    title: 'Explore courses',
    description: 'What courses can I take next based on my completed prerequisites?',
  },
  {
    title: 'Check a prerequisite',
    description: 'What do I need before I can take CS 216?',
  },
  {
    title: 'Find open sections',
    description: 'Which CS classes still have open seats this term?',
  },
  {
    title: 'Fit a requirement',
    description: 'Which courses count toward the Quantitative Reasoning requirement?',
  },
];

/** How many of the prompts above to show at once. */
export const VISIBLE_PROMPT_COUNT = 3;
