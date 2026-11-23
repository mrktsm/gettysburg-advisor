import { Fragment } from 'react';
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
/** Not a brand color — a Gettysburg Curriculum-only requirement-status accent (majors/minors
 * keep the plain BLUE/GRAY/ORANGE scheme below): a fully met line stands out green, and a
 * line reflectWeekOnCurriculum upgraded to "to be met" (see planPdf.ts) stands out yellow. */
const GREEN = '#1a7f37';
const GREEN_FILL = '#e9f6ec';
const YELLOW = '#9a7600';
/** Not a brand color — flags a course as satisfying a Gettysburg Curriculum requirement,
 * on its own card, distinct from every other status/accent color already in use. */
const CURRICULUM = '#0f6e6e';

/** US Letter is 612 pt wide; the page margin leaves this much to lay out in. */
const MARGIN = 36;
const CONTENT_WIDTH = 612 - MARGIN * 2;
const GAP = 10;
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
  disclaimer: { marginBottom: 14, padding: 8, borderRadius: 4, borderWidth: 1, borderColor: '#f0c89a', backgroundColor: '#fdeedf' },
  disclaimerText: { fontSize: 7.5, lineHeight: 1.35, color: '#8a4210' },
  sectionHead: { marginTop: 16, marginBottom: 6, flexDirection: 'row', alignItems: 'baseline' },
  sectionTitle: { fontFamily: 'Helvetica-Bold', fontSize: 11, color: BLUE },
  sectionHint: { marginLeft: 8, fontSize: 8, color: GRAY },
  card: { width: '100%', marginBottom: GAP, padding: 9, borderRadius: 5, borderWidth: 1 },
  cardTaking: { borderColor: '#c9d3e3', backgroundColor: '#ffffff' },
  cardAlternative: { borderColor: '#b9bcc2', borderStyle: 'dashed', backgroundColor: '#fafafa' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTopLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, paddingRight: 8 },
  code: { fontFamily: 'Helvetica-Bold', fontSize: 9.5, color: BLUE },
  badge: { paddingHorizontal: 5, paddingVertical: 2, borderRadius: 3 },
  badgeText: { fontFamily: 'Helvetica-Bold', fontSize: 6.5, letterSpacing: 0.6 },
  title: { marginLeft: 7, fontFamily: 'Helvetica-Bold', fontSize: 10.5, lineHeight: 1.25, flexShrink: 1 },
  meta: { marginTop: 4, fontSize: 8, color: GRAY },
  curriculumTag: { fontFamily: 'Helvetica-Bold', color: CURRICULUM },
  row: { flexDirection: 'row', marginTop: 3 },
  label: { width: 64, fontSize: 7.5, color: GRAY },
  value: { flex: 1, fontSize: 8.5, lineHeight: 1.3 },
  note: { marginTop: 6, paddingTop: 5, borderTopWidth: 0.5, borderTopColor: LINE, fontFamily: 'Helvetica-Oblique', fontSize: 8, lineHeight: 1.35, color: '#444444' },
  overlap: { marginTop: 4, fontFamily: 'Helvetica-Bold', fontSize: 8, color: ORANGE },
  progressProgram: { marginTop: 14 },
  progressTitle: { fontFamily: 'Helvetica-Bold', fontSize: 12, color: BLUE },
  progressMuted: { marginTop: 4, fontFamily: 'Helvetica-Oblique', fontSize: 8, color: GRAY },
  progressLine: { flexDirection: 'row', alignItems: 'center', marginTop: 5, paddingVertical: 5, paddingHorizontal: 4, borderBottomWidth: 0.5, borderBottomColor: LINE },
  progressLineMet: { backgroundColor: GREEN_FILL, borderRadius: 3, borderBottomWidth: 0 },
  progressLineName: { flex: 1, fontSize: 8.5, paddingRight: 8 },
  progressLineNameMet: { fontFamily: 'Helvetica-Bold', color: GREEN },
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

/** "When" and "Section" together on one line — two narrower labeled fields side by side
 * instead of each on its own row, since neither needs much width. */
function WhenAndSection({ when, sectionInfo }: { when: string; sectionInfo: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>When</Text>
      <Text style={[styles.value, { flex: 1.6 }]}>{when}</Text>
      <Text style={styles.label}>Section</Text>
      <Text style={styles.value}>{sectionInfo}</Text>
    </View>
  );
}

/** One course, full-width: what it is, when it meets, and whether the student is taking it.
 * One per line, not a two-column grid, now that courses have their own page away from the
 * calendar — where it meets is dropped (`Where`) since the calendar already shows location
 * for anything on the weekly schedule, and an alternative has no fixed one yet anyway.
 * Instructor is dropped too (not load-bearing for a plan review); When and Section share
 * one line instead of each getting their own, since neither needs much width. Any
 * Gettysburg Curriculum requirement a course satisfies is colored distinctly in the meta
 * line, so it stands out from the plain credits/tag text next to it. */
function Card({ course, taking }: { course: PdfCourse; taking: boolean }) {
  const metaBase = [`${course.credits} ${course.credits === 1 ? 'credit' : 'credits'}`, course.tag].filter(Boolean).join(' · ');
  const { section } = course;
  return (
    <View wrap={false} style={[styles.card, taking ? styles.cardTaking : styles.cardAlternative]}>
      <View style={styles.cardTop}>
        <View style={styles.cardTopLeft}>
          {course.color && <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: course.color.bar }} />}
          <Text style={styles.code}>{course.code}</Text>
          <Text style={styles.title}>{course.title}</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: taking ? BLUE : '#e9eaed' }]}>
          <Text style={[styles.badgeText, { color: taking ? '#ffffff' : '#555555' }]}>{taking ? 'TAKING' : 'ALTERNATIVE'}</Text>
        </View>
      </View>
      <Text style={styles.meta}>
        {metaBase}
        {course.curriculum.length > 0 && (
          <>
            {metaBase ? '  ·  ' : ''}
            {course.curriculum.map((code, index) => (
              <Text key={code} style={styles.curriculumTag}>
                {code}{index < course.curriculum.length - 1 ? ', ' : ''}
              </Text>
            ))}
          </>
        )}
      </Text>

      <View style={{ marginTop: 5 }}>
        {section ? (
          <WhenAndSection
            when={section.meetings.length > 0 ? section.meetings.join('; ') : 'Meeting time not listed'}
            sectionInfo={[`Section ${section.name}`, section.seats].filter(Boolean).join(' · ')}
          />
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
      <View>
        {courses.map((course) => <Card key={course.id} course={course} taking={taking} />)}
      </View>
    </View>
  );
}

/** Only a fully `met` line gets a color/highlight — `in_progress` ("To be met") and
 * `not_met` print in plain ink, same as any other text. Majors/minors (`program.title` isn't
 * `CURRICULUM_TITLE`) keep the plain original scheme instead — "To be met"/yellow is a
 * Gettysburg-Curriculum-only distinction (see `reflectWeekOnCurriculum` in `planPdf.ts`,
 * which is also the only place that status ever gets assigned to a curriculum line). */
const STATUS_LABEL: Record<PdfRequirementLine['status'], string> = {
  met: 'Met', in_progress: 'In progress', not_met: 'Not met',
};
const STATUS_COLOR: Record<PdfRequirementLine['status'], string> = {
  met: BLUE, in_progress: GRAY, not_met: ORANGE,
};
const CURRICULUM_STATUS_LABEL: Record<PdfRequirementLine['status'], string> = {
  met: 'Met', in_progress: 'To be met', not_met: 'Not met',
};
const CURRICULUM_STATUS_COLOR: Record<PdfRequirementLine['status'], string> = {
  met: GREEN, in_progress: YELLOW, not_met: ORANGE,
};

/** One program's requirement lines as a compact count ("2 of 3") and a status — a
 * summary page, not a full requirements browser (that's what the in-app panel is for). Only
 * the Gettysburg Curriculum gets the green "Met" highlight and yellow "To be met" accent;
 * every major/minor prints the plain original scheme. */
function ProgressProgram({ program }: { program: PdfProgramProgress }) {
  const isCurriculum = program.title === 'Gettysburg Curriculum';
  const labels = isCurriculum ? CURRICULUM_STATUS_LABEL : STATUS_LABEL;
  const colors = isCurriculum ? CURRICULUM_STATUS_COLOR : STATUS_COLOR;
  return (
    <View style={styles.progressProgram} wrap={false} minPresenceAhead={60}>
      <Text style={styles.progressTitle}>{program.title}</Text>
      {!program.available ? (
        <Text style={styles.progressMuted}>Detailed progress isn't available for this program yet.</Text>
      ) : program.lines.length === 0 ? (
        <Text style={styles.progressMuted}>No requirements on file.</Text>
      ) : (
        program.lines.map((line, index) => {
          const met = isCurriculum && line.status === 'met';
          return (
            <View key={index} style={[styles.progressLine, met && styles.progressLineMet]} wrap={false}>
              <Text style={[styles.progressLineName, met && styles.progressLineNameMet]}>{line.name}</Text>
              <Text style={styles.progressLineCount}>{line.satisfyingCount} of {line.minCount}</Text>
              <Text style={[styles.progressLineStatus, { color: colors[line.status] }]}>
                {labels[line.status]}
              </Text>
            </View>
          );
        })
      )}
    </View>
  );
}

/** Degree progress (FR-37): the Gettysburg Curriculum, plus every declared major/minor,
 * already filtered and flattened by `buildPdfProgress` before this ever sees it. Its own
 * page(s), after the term-by-term plan — the plan itself is what the student asked to print,
 * this is supporting context. Omitted entirely when there's nothing to show (a profile-less
 * session, or every fetch failing) rather than an empty page. */
function ProgressPage({ plan }: { plan: PdfPlan }) {
  if (plan.progress.length === 0) return null;
  return (
    <Page size="LETTER" style={styles.page}>
      <RunningParts plan={plan} />
      <View style={styles.termHead}>
        <Text style={styles.termTitle}>Degree Progress</Text>
      </View>
      <Text style={{ marginTop: 8, fontSize: 8, color: GRAY }}>
        Based on the completed and in-progress courses in your saved profile.
      </Text>
      {plan.progress.map((program, index) => <ProgressProgram key={index} program={program} />)}
    </Page>
  );
}

/** Shown once, at the very top of the first page — before anything else the student asked
 * to print — since this whole document comes from an AI advisor, not a registrar or a
 * human advisor's own review. */
function Disclaimer() {
  return (
    <View style={styles.disclaimer} wrap={false}>
      <Text style={styles.disclaimerText}>
        This plan was generated by an AI advising assistant and may contain mistakes — course
        availability, prerequisites, and requirements can change. Please review it with your
        academic advisor before registering.
      </Text>
    </View>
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

/** "3 courses · 15 credits · 1 alternative" — shown on both of a term's pages (calendar and
 * courses) so either one reads fine without needing the other. */
function TermStats({ term }: { term: PdfTerm }) {
  return (
    <Text style={styles.termStats}>
      {term.taking.length} {term.taking.length === 1 ? 'course' : 'courses'} · {term.credits} {term.credits === 1 ? 'credit' : 'credits'}
      {term.alternatives.length > 0 ? ` · ${term.alternatives.length} ${term.alternatives.length === 1 ? 'alternative' : 'alternatives'}` : ''}
    </Text>
  );
}

/** The student's plan as a PDF: each semester gets its own calendar page, then its own
 * "Taking" courses page (one per line, not a grid), then its own "Alternatives" page (when
 * there are any) — kept apart so no page is cramped, and so the calendar is never
 * interrupted mid-page by a long course list. */
export function PlanDocument({ plan }: { plan: PdfPlan }) {
  return (
    <Document title="Course plan" author="Gettysburg College course advisor" subject="Planned courses by semester">
      {plan.terms.length === 0 && (
        <Page size="LETTER" style={styles.page}>
          <RunningParts plan={plan} />
          <Disclaimer />
          <Text>Your plan is empty.</Text>
        </Page>
      )}
      {plan.terms.map((term, index) => (
        <Fragment key={term.term}>
          <Page size="LETTER" style={styles.page}>
            <RunningParts plan={plan} />
            {index === 0 && <Disclaimer />}
            <View style={styles.termHead}>
              <Text style={styles.termTitle}>{term.term}</Text>
              <TermStats term={term} />
            </View>

            {term.overlapNotes.length > 0 && (
              <Text style={styles.warning}>Overlap: {term.overlapNotes.join(' ')}</Text>
            )}

            {term.taking.length > 0 ? <Calendar term={term} /> : <Text style={{ marginTop: 12, color: GRAY }}>No courses are on the weekly schedule for this semester yet.</Text>}
          </Page>
          <Page size="LETTER" style={styles.page}>
            <RunningParts plan={plan} />
            <View style={styles.termHead}>
              <Text style={styles.termTitle}>{term.term}</Text>
              <TermStats term={term} />
            </View>

            <CardGroup title="Taking" hint="See this term's calendar on the previous page" courses={term.taking} taking />
          </Page>
          {term.alternatives.length > 0 && (
            <Page size="LETTER" style={styles.page}>
              <RunningParts plan={plan} />
              <View style={styles.termHead}>
                <Text style={styles.termTitle}>{term.term}</Text>
                <TermStats term={term} />
              </View>

              <CardGroup title="Alternatives" hint="Backups, not on the weekly schedule" courses={term.alternatives} taking={false} />
            </Page>
          )}
        </Fragment>
      ))}
      <ProgressPage plan={plan} />
    </Document>
  );
}
