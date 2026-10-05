/**
 * Campus photos for the welcome carousel, in the order it plays them. Each one carries
 * the example question shown in the composer while it's up, and the carousel jumps to
 * the photo whose topics match what the student types. Edit freely; images live in
 * `public/campus/`.
 */
export type Scene = {
  id: string;
  src: string;
  alt: string;
  /** CSS object-position, so the subject stays in frame as the card changes shape. */
  position?: string;
  /**
   * For photos of people: start the photo just below the composer, so the pill never sits
   * on a face, and fill the strip behind the pill with a blurred copy of the same photo.
   */
  belowComposer?: boolean;
  /**
   * Placeholder for the composer while this photo is showing, sent as-is if the student
   * presses send without typing. Keep it near 30 characters so it fits on a phone.
   */
  example: string;
  /** What a question has to mention to bring this photo up. */
  topics?: RegExp;
};

export const SCENES: Scene[] = [
  {
    id: 'glatfelter',
    src: '/campus/glatfelter.webp',
    alt: 'Glatfelter Hall in late-afternoon sun',
    position: 'center 35%',
    example: 'What do I need before CS 216?',
    // Departments housed in Glatfelter (gettysburg.edu department pages).
    topics:
      /\b(cs|comp(uter)?\s*sci(ence)?|math(ematics)?|quantitative|stat(istic)?s|econ(omics)?|political science|poli\s?sci|management|sociology|globalization|international affairs)\b/i,
  },
  {
    id: 'advising',
    src: '/campus/advising.webp',
    alt: 'A faculty member and a student talking in an office',
    position: 'center top',
    belowComposer: true,
    example: 'What requirements do I have left?',
    topics: /\b(advis\w*|requirements?|degree|major|minor|graduat\w*|progress|audit|on track)\b/i,
  },
  {
    id: 'pennsylvania-hall',
    src: '/campus/pennsylvania-hall.webp',
    alt: 'Two Adirondack chairs on the lawn facing Pennsylvania Hall',
    position: 'center 30%',
    example: 'Help me plan my spring schedule.',
    topics: /\b(semester|schedule|registration|register|registrar|enroll\w*|plan\w*|open (seats|sections))\b/i,
  },
  {
    id: 'masters-hall',
    src: '/campus/masters-hall.webp',
    alt: 'The fountain in front of Masters Hall in autumn',
    position: 'center 40%',
    example: 'Which physics courses are open?',
    topics: /\b(physics|astronomy|planetarium)\b/i,
  },
  {
    id: 'library',
    src: '/campus/library.webp',
    alt: 'A student studying between rows of library shelves',
    position: '70% center',
    example: 'Which history classes have seats?',
    topics: /\b(library|research|thesis|writing|english|history|literature)\b/i,
  },
  {
    id: 'science-lab',
    src: '/campus/science-lab.webp',
    alt: 'A student in safety glasses working at a lab bench',
    position: '25% top',
    belowComposer: true,
    example: 'Which biology courses have labs?',
    topics: /\b(bio(logy|chem\w*)?|chem(istry)?|neuro\w*|health sciences?|pre-?med|pre-?health|labs?)\b/i,
  },
  {
    id: 'computer-science',
    src: '/campus/computer-science.webp',
    alt: 'Two computer science students testing a virtual reality headset',
    position: '55% top',
    belowComposer: true,
    example: 'Which CS electives can I take?',
    topics: /\b(programming|coding|software|machine learning|artificial intelligence|ai|vr|robotics?)\b/i,
  },
];

/** How long each photo stays up before the carousel moves on. */
export const ADVANCE_EVERY_MS = 8000;

/**
 * The photo for a question, or undefined if nothing matches. More specific topics
 * (programming, physics) win over broad ones (CS, planning).
 */
export function sceneFor(text: string): Scene | undefined {
  const order = ['computer-science', 'masters-hall', 'science-lab', 'library', 'glatfelter', 'pennsylvania-hall', 'advising'];
  return order
    .map((id) => SCENES.find((scene) => scene.id === id)!)
    .find((scene) => scene.topics?.test(text));
}
