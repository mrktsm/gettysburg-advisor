/**
 * Campus photos for the welcome card. The card rotates through them, and switches to
 * the one that matches what the student hovers or types. Edit freely; images live in
 * `public/campus/`.
 */
export type Scene = {
  id: string;
  src: string;
  alt: string;
  caption: string;
  /** Shown when the photo is not the college's own and its license asks for credit. */
  credit?: string;
  /** CSS object-position, so the subject stays in frame as the card changes shape. */
  position?: string;
  /** Placeholder for the composer while this photo is showing. */
  example: string;
  /** What a question has to mention to bring this photo up. */
  topics?: RegExp;
};

export const SCENES: Scene[] = [
  {
    id: 'glatfelter',
    src: '/campus/glatfelter.webp',
    alt: 'Glatfelter Hall in late-afternoon sun',
    caption: 'Glatfelter Hall',
    credit: 'Photo: RococoLouise, CC BY 4.0, via Wikimedia Commons',
    position: 'center 35%',
    example: 'What do I need before I can take CS 216?',
    // Departments housed in Glatfelter (gettysburg.edu department pages).
    topics:
      /\b(cs|comp(uter)?\s*sci(ence)?|math(ematics)?|quantitative|stat(istic)?s|econ(omics)?|political science|poli\s?sci|management|sociology|globalization|international affairs)\b/i,
  },
  {
    id: 'advising',
    src: '/campus/advising.webp',
    alt: 'A faculty member and a student talking in an office',
    caption: 'Faculty advising',
    example: 'Which degree requirements do I still need?',
    topics: /\b(advis\w*|requirements?|degree|major|minor|graduat\w*|progress|audit|on track)\b/i,
  },
  {
    id: 'pennsylvania-hall',
    src: '/campus/pennsylvania-hall.webp',
    alt: 'Two Adirondack chairs on the lawn facing Pennsylvania Hall',
    caption: 'Pennsylvania Hall',
    position: 'center 30%',
    example: 'Help me plan a balanced schedule for spring.',
    topics: /\b(semester|schedule|registration|register|registrar|enroll\w*|plan\w*|open (seats|sections))\b/i,
  },
  {
    id: 'masters-hall',
    src: '/campus/masters-hall.webp',
    alt: 'The fountain in front of Masters Hall in autumn',
    caption: 'Masters Hall',
    position: 'center 40%',
    example: 'Which physics courses are offered next term?',
    topics: /\b(physics|astronomy|planetarium)\b/i,
  },
  {
    id: 'library',
    src: '/campus/library.webp',
    alt: 'A student studying between rows of library shelves',
    caption: 'Musselman Library',
    example: 'Which history courses still have open seats?',
    topics: /\b(library|research|thesis|writing|english|history|literature)\b/i,
  },
  {
    id: 'science-lab',
    src: '/campus/science-lab.webp',
    alt: 'A student in safety glasses working at a lab bench',
    caption: 'In the lab',
    position: 'center 30%',
    example: 'Which biology courses have a lab this term?',
    topics: /\b(bio(logy|chem\w*)?|chem(istry)?|neuro\w*|health sciences?|pre-?med|pre-?health|labs?)\b/i,
  },
  {
    id: 'computer-science',
    src: '/campus/computer-science.webp',
    alt: 'Two computer science students testing a virtual reality headset',
    caption: 'Computer science',
    position: 'center 30%',
    example: 'Which CS electives could I take next?',
    topics: /\b(programming|coding|software|machine learning|artificial intelligence|ai|vr|robotics?)\b/i,
  },
];

/** The photos the card cycles through on its own, in order. */
export const ROTATION = SCENES.slice(0, 6);

/** How long each photo stays up before the next, when nothing is hovered or typed. */
export const ROTATE_EVERY_MS = 7000;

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
