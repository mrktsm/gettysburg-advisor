import { Document, Font, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { sectionOf } from '../chat/plan';
import { weekdays } from '../chat/schedule';
import type { PdfCourse, PdfPlan, PdfProgramProgress, PdfRequirementLine, PdfTerm } from '../chat/planPdf';

// Keeps words whole: "requirements" should not wrap as "re-quirements".
Font.registerHyphenationCallback((word) => [word]);

/** Gettysburg brand colors, as in tailwind.config.js. */
const BLUE = '#043371';
const ORANGE = '#CC4E00';
const INK = '#222222';
const GRAY = '#747474';
const LINE = '#e2e4e8';

/** US Letter is 612 pt wide; the page margin leaves this much to lay out in. */
const MARGIN = 36;
const CONTENT_WIDTH = 612 - MARGIN * 2;
const GAP = 10;
const CARD_WIDTH = (CONTENT_WIDTH - GAP) / 2;
const TIME_WIDTH = 30;
/** The calendar grows with its hours up to this tall, then its hours shrink. */
const MAX_HOUR_HEIGHT = 46;
const MAX_GRID_HEIGHT = 270;

const styles = StyleSheet.create({
  page: { paddingTop: 56, paddingBottom: 50, paddingHorizontal: MARGIN, fontFamily: 'Helvetica', fontSize: 9, color: INK },
  runningHeader: { position: 'absolute', top: 24, left: MARGIN, right: MARGIN, flexDirection: 'row', justifyContent: 'space-between', fontSize: 8, color: GRAY },
  footer: { position: 'absolute', bottom: 22, left: MARGIN, right: MARGIN, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7, color: GRAY, borderTopWidth: 0.5, borderTopColor: LINE, paddingTop: 6 },
  termHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', borderBottomWidth: 1.5, borderBottomColor: BLUE, paddingBottom: 6 },
  termTitle: { fontFamily: 'Times-Bold', fontSize: 24, color: BLUE },
  termStats: { fontSize: 9, color: GRAY },
  warning: { marginTop: 8, padding: 6, borderRadius: 3, backgroundColor: '#fdeedf', color: '#8a4210', fontSize: 8 },
  sectionHead: { marginTop: 16, marginBottom: 6, flexDirection: 'row', alignItems: 'baseline' },
  sectionTitle: { fontFamily: 'Helvetica-Bold', fontSize: 11, color: BLUE },
  sectionHint: { marginLeft: 8, fontSize: 8, color: GRAY },
  cards: { flexDirection: 'row', flexWrap: 'wrap' },
  card: { width: CARD_WIDTH, marginBottom: GAP, padding: 9, borderRadius: 5, borderWidth: 1 },
  cardTaking: { borderColor: '#c9d3e3', backgroundColor: '#ffffff' },
  cardAlternative: { borderColor: '#b9bcc2', borderStyle: 'dashed', backgroundColor: '#fafafa' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  code: { fontFamily: 'Helvetica-Bold', fontSize: 9, color: BLUE },
  badge: { paddingHorizontal: 5, paddingVertical: 2, borderRadius: 3 },
  badgeText: { fontFamily: 'Helvetica-Bold', fontSize: 6.5, letterSpacing: 0.6 },
  title: { marginTop: 4, fontFamily: 'Helvetica-Bold', fontSize: 10.5, lineHeight: 1.25 },
  meta: { marginTop: 2, fontSize: 8, color: GRAY },
  row: { flexDirection: 'row', marginTop: 3 },
  label: { width: 54, fontSize: 7.5, color: GRAY },
  value: { flex: 1, fontSize: 8.5, lineHeight: 1.3 },
  note: { marginTop: 6, paddingTop: 5, borderTopWidth: 0.5, borderTopColor: LINE, fontFamily: 'Helvetica-Oblique', fontSize: 8, lineHeight: 1.35, color: '#444444' },
  overlap: { marginTop: 4, fontFamily: 'Helvetica-Bold', fontSize: 8, color: ORANGE },
  progressProgram: { marginTop: 14 },
  progressTitle: { fontFamily: 'Helvetica-Bold', fontSize: 12, color: BLUE },
  progressMuted: { marginTop: 4, fontFamily: 'Helvetica-Oblique', fontSize: 8, color: GRAY },
  progressLine: { flexDirection: 'row', alignItems: 'center', marginTop: 5, paddingBottom: 5, borderBottomWidth: 0.5, borderBottomColor: LINE },
  progressLineName: { flex: 1, fontSize: 8.5, paddingRight: 8 },
  progressLineCount: { width: 56, textAlign: 'right', fontSize: 8, color: GRAY },
  progressLineStatus: { width: 64, textAlign: 'right', fontFamily: 'Helvetica-Bold', fontSize: 8 },
});

/** "9am", "12pm", "1pm": hours on the calendar's left edge. */
function hourLabel(hour: number) {
  return `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
}

/** Monday to Friday with hours down the side, the planner's week with the same colors. */
function Calendar({ term }: { term: PdfTerm }) {
  const hours = term.lastHour - term.firstHour;
  const hourHeight = Math.min(MAX_HOUR_HEIGHT, Math.floor(MAX_GRID_HEIGHT / hours));
  const gridHeight = hours * hourHeight;
  const dayWidth = (CONTENT_WIDTH - TIME_WIDTH) / weekdays.length;
  const top = (minutes: number) => (minutes / 60 - term.firstHour) * hourHeight;

  return (
    <View style={{ marginTop: 12 }} wrap={false}>
      <View style={{ flexDirection: 'row', marginLeft: TIME_WIDTH, height: 16 }}>
        {weekdays.map((day) => (
          <Text key={day.key} style={{ width: dayWidth, textAlign: 'center', fontFamily: 'Helvetica-Bold', fontSize: 8, color: GRAY }}>{day.key}</Text>
        ))}
      </View>
      <View style={{ height: gridHeight }}>
        {Array.from({ length: hours + 1 }, (_, index) => (
          <View key={index} style={{ position: 'absolute', top: index * hourHeight, left: 0, right: 0, height: 0 }}>
            <Text style={{ position: 'absolute', top: -4, left: 0, width: TIME_WIDTH - 5, textAlign: 'right', fontSize: 6.5, color: GRAY }}>
              {hourLabel(term.firstHour + index)}
            </Text>
            <View style={{ position: 'absolute', left: TIME_WIDTH, right: 0, top: 0, height: 0.5, backgroundColor: LINE }} />
          </View>
        ))}
        {term.days.map((blocks, day) => (
          <View
            key={weekdays[day].key}
            style={{ position: 'absolute', top: 0, left: TIME_WIDTH + day * dayWidth, width: dayWidth, height: gridHeight, borderLeftWidth: 0.5, borderLeftColor: LINE }}
          >
            {blocks.map((block) => {
              const columnWidth = dayWidth / block.columns;
              const height = top(block.end) - top(block.start);
              return (
                <View
                  key={`${block.entry.course.id}-${block.start}`}
                  style={{
                    position: 'absolute',
                    left: block.column * columnWidth + 1,
                    width: columnWidth - 2,
                    top: top(block.start) + 0.5,
                    height: height - 1,
                    padding: 3,
                    overflow: 'hidden',
                    borderRadius: 2,
                    borderLeftWidth: 2.5,
                    borderLeftColor: block.color.bar,
                    backgroundColor: block.color.fill,
                  }}
                >
                  <Text style={{ flexShrink: 0, fontFamily: 'Helvetica-Bold', fontSize: 7, color: block.color.text }}>{block.entry.course.code}</Text>
                  {/* Overlapping classes share the day, so their blocks are narrow: code and time only. */}
                  {block.columns === 1 && height >= 30 && (
                    <Text style={{ flexShrink: 0, maxLines: 2, fontSize: 6.5, color: block.color.text }}>{block.entry.course.title}</Text>
                  )}
                  {height >= 24 && <Text style={{ flexShrink: 0, fontSize: block.columns > 1 ? 6 : 6.5, color: block.color.text }}>{block.time}</Text>}
                  {block.columns === 1 && height >= 44 && sectionOf(block.entry)?.location ? (
                    <Text style={{ flexShrink: 0, fontSize: 6.5, color: block.color.text }}>{sectionOf(block.entry)?.location}</Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

function Row({ label, children }: { label: string; children: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{children}</Text>
    </View>
  );
}

/** One course: what it is, when and where it meets, and whether the student is taking it. */
function Card({ course, taking }: { course: PdfCourse; taking: boolean }) {
  const meta = [`${course.credits} ${course.credits === 1 ? 'credit' : 'credits'}`, course.tag, ...course.curriculum].filter(Boolean).join(' · ');
  const { section } = course;
  return (
    <View wrap={false} style={[styles.card, taking ? styles.cardTaking : styles.cardAlternative]}>
      <View style={styles.cardTop}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {course.color && <View style={{ width: 7, height: 7, borderRadius: 4, marginRight: 5, backgroundColor: course.color.bar }} />}
          <Text style={styles.code}>{course.code}</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: taking ? BLUE : '#e9eaed' }]}>
          <Text style={[styles.badgeText, { color: taking ? '#ffffff' : '#555555' }]}>{taking ? 'TAKING' : 'ALTERNATIVE'}</Text>
        </View>
      </View>
      <Text style={styles.title}>{course.title}</Text>
      <Text style={styles.meta}>{meta}</Text>

      <View style={{ marginTop: 5 }}>
        {section ? (
          <>
            <Row label="When">{section.meetings.length > 0 ? section.meetings.join('\n') : 'Meeting time not listed'}</Row>
            {section.location ? <Row label="Where">{section.location}</Row> : null}
            {section.instructor ? <Row label="Instructor">{section.instructor}</Row> : null}
            <Row label="Section">{[`Section ${section.name}`, section.seats].filter(Boolean).join(' · ')}</Row>
          </>
        ) : (
          <Row label="When">Sections not yet listed</Row>
        )}
        {course.prerequisites ? <Row label="Prerequisites">{course.prerequisites}</Row> : null}
        {course.restrictions ? <Row label="Restrictions">{course.restrictions}</Row> : null}
      </View>

      {course.overlaps.length > 0 && (
        <Text style={styles.overlap}>{taking ? 'Overlaps' : 'Would overlap'} {course.overlaps.join(', ')}</Text>
      )}
      {course.note ? <Text style={styles.note}>{course.note}</Text> : null}
    </View>
  );
}

function CardGroup({ title, hint, courses, taking }: { title: string; hint?: string; courses: PdfCourse[]; taking: boolean }) {
  if (courses.length === 0) return null;
  return (
    <View>
      <View style={styles.sectionHead} wrap={false} minPresenceAhead={120}>
        <Text style={styles.sectionTitle}>{title} ({courses.length})</Text>
        {hint ? <Text style={styles.sectionHint}>{hint}</Text> : null}
      </View>
      <View style={styles.cards}>
        {courses.map((course, index) => (
          <View key={course.id} style={{ marginRight: index % 2 === 0 ? GAP : 0 }}>
            <Card course={course} taking={taking} />
          </View>
        ))}
      </View>
    </View>
  );
}

const PROGRESS_STATUS_LABEL: Record<PdfRequirementLine['status'], string> = {
  met: 'Met', in_progress: 'In progress', not_met: 'Not met',
};
const PROGRESS_STATUS_COLOR: Record<PdfRequirementLine['status'], string> = {
  met: BLUE, in_progress: GRAY, not_met: ORANGE,
};

/** One program's requirement lines as a compact count ("2 of 3") and a status — a
 * summary page, not a full requirements browser (that's what the in-app panel is for). */
function ProgressProgram({ program }: { program: PdfProgramProgress }) {
  return (
    <View style={styles.progressProgram} wrap={false} minPresenceAhead={60}>
      <Text style={styles.progressTitle}>{program.title}</Text>
      {!program.available ? (
        <Text style={styles.progressMuted}>Detailed progress isn't available for this program yet.</Text>
      ) : program.lines.length === 0 ? (
        <Text style={styles.progressMuted}>No requirements on file.</Text>
      ) : (
        program.lines.map((line, index) => (
          <View key={index} style={styles.progressLine} wrap={false}>
            <Text style={styles.progressLineName}>{line.name}</Text>
            <Text style={styles.progressLineCount}>{line.satisfyingCount} of {line.minCount}</Text>
            <Text style={[styles.progressLineStatus, { color: PROGRESS_STATUS_COLOR[line.status] }]}>
              {PROGRESS_STATUS_LABEL[line.status]}
            </Text>
          </View>
        ))
      )}
    </View>
  );
}

/** Graduation progress (FR-37): the Gettysburg Curriculum, plus every declared major/minor,
 * already filtered and flattened by `buildPdfProgress` before this ever sees it. Its own
 * page(s), ahead of the term-by-term plan, since it's evaluated against the saved profile
 * rather than anything in the plan itself. Omitted entirely when there's nothing to show
 * (a profile-less session, or every fetch failing) rather than an empty page. */
function ProgressPage({ plan }: { plan: PdfPlan }) {
  if (plan.progress.length === 0) return null;
  return (
    <Page size="LETTER" style={styles.page}>
      <RunningParts plan={plan} />
      <View style={styles.termHead}>
        <Text style={styles.termTitle}>Graduation Progress</Text>
      </View>
      <Text style={{ marginTop: 8, fontSize: 8, color: GRAY }}>
        Based on the completed and in-progress courses in your saved profile.
      </Text>
      {plan.progress.map((program, index) => <ProgressProgram key={index} program={program} />)}
    </Page>
  );
}

function RunningParts({ plan }: { plan: PdfPlan }) {
  return (
    <>
      <View fixed style={styles.runningHeader}>
        <Text>Gettysburg College · Course plan{plan.studentName ? ` · Prepared for ${plan.studentName}` : ''}</Text>
        <Text>Generated {plan.generatedOn}</Text>
      </View>
      <View fixed style={styles.footer}>
        <Text style={{ flex: 1, paddingRight: 12 }}>
          Seat counts come from scraped data and may be out of date. Prerequisites listed here do not establish that you are eligible for a course.
        </Text>
        <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
      </View>
    </>
  );
}

/** The student's plan as a PDF: a page per semester, with its weekly schedule and a card for each course. */
export function PlanDocument({ plan }: { plan: PdfPlan }) {
  return (
    <Document title="Course plan" author="Gettysburg College course advisor" subject="Planned courses by semester">
      <ProgressPage plan={plan} />
      {plan.terms.length === 0 && (
        <Page size="LETTER" style={styles.page}>
          <RunningParts plan={plan} />
          <Text>Your plan is empty.</Text>
        </Page>
      )}
      {plan.terms.map((term) => (
        <Page key={term.term} size="LETTER" style={styles.page}>
          <RunningParts plan={plan} />
          <View style={styles.termHead}>
            <Text style={styles.termTitle}>{term.term}</Text>
            <Text style={styles.termStats}>
              {term.taking.length} {term.taking.length === 1 ? 'course' : 'courses'} · {term.credits} {term.credits === 1 ? 'credit' : 'credits'}
              {term.alternatives.length > 0 ? ` · ${term.alternatives.length} ${term.alternatives.length === 1 ? 'alternative' : 'alternatives'}` : ''}
            </Text>
          </View>

          {term.overlapNotes.length > 0 && (
            <Text style={styles.warning}>Overlap: {term.overlapNotes.join(' ')}</Text>
          )}

          {term.taking.length > 0 ? <Calendar term={term} /> : <Text style={{ marginTop: 12, color: GRAY }}>No courses are on the weekly schedule for this semester yet.</Text>}

          <CardGroup title="Taking" hint="On the weekly schedule above" courses={term.taking} taking />
          <CardGroup title="Alternatives" hint="Backups, not on the weekly schedule" courses={term.alternatives} taking={false} />
        </Page>
      ))}
    </Document>
  );
}
