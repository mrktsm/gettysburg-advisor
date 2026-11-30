import { CalendarPlus, ListPlus, Trash2 } from 'lucide-react';
import { ActionTooltip, type TooltipStyle } from './ActionTooltip';
import './tooltip-preview.css';

const styles: { variant: TooltipStyle; title: string; note: string }[] = [
  { variant: 'pill', title: '1. Status pill', note: 'Closest to the status message. Small and quiet.' },
  { variant: 'pointer', title: '2. Small pointer', note: 'The same dark bubble, with a clear connection to its button.' },
  { variant: 'detail', title: '3. A little context', note: 'Adds one line explaining what happens to the course.' },
];

/** An isolated, backend-free comparison using the planner's real tooltip styles and buttons. */
export function TooltipPreview() {
  return (
    <main className="tooltip-comparison">
      <header>
        <a href="/?preview=plan">← Back to the planner</a>
        <p className="tooltip-comparison-eyebrow">Planner · Interaction study</p>
        <h1>A hint before you click.</h1>
        <p>Three versions of the planner tooltips, using the status message’s dark fill and type. Hover or tab to the buttons to try them.</p>
      </header>
      <div className="tooltip-comparison-grid">
        {styles.map(({ variant, title, note }) => (
          <section key={variant} className="tooltip-comparison-card">
            <h2>{title}{variant === 'pointer' && <span>Suggested</span>}</h2>
            <p>{note}</p>
            <div className="tooltip-comparison-example">
              <div className={`action-tooltip action-tooltip-${variant} tooltip-comparison-bubble`}>
                <span>Move to alternatives</span>
                {variant === 'detail' && <small>Keep this course as a backup, off your week.</small>}
              </div>
              <div className="tooltip-comparison-course">
                <span className="tooltip-comparison-dot" />
                <div><h3>Data Structures and Algorithms</h3><p>CS 216 · Section A</p><p>MW 2:35–3:25, F 2:10–3:00 PM</p></div>
                <ListPlus aria-hidden="true" />
              </div>
            </div>
            <div className="tooltip-comparison-try">
              <span>Try it</span>
              <ActionTooltip variant={variant} label="Move to alternatives" description="Keep this course as a backup, off your week." aria-label={`Move to alternatives, ${variant} example`} className="course-panel-close"><ListPlus aria-hidden="true" /></ActionTooltip>
              <ActionTooltip variant={variant} label="Add to your week" description="Put this course on your weekly schedule." aria-label={`Add to your week, ${variant} example`} className="course-panel-close"><CalendarPlus aria-hidden="true" /></ActionTooltip>
              <ActionTooltip variant={variant} label="Remove from plan" description="Remove this course from your week and alternatives." aria-label={`Remove from plan, ${variant} example`} className="course-panel-close"><Trash2 aria-hidden="true" /></ActionTooltip>
            </div>
            <a className="tooltip-comparison-link" href="/?preview=plan">Open the planner ↗</a>
          </section>
        ))}
      </div>
      <footer><span>Same visual language as the confirmation</span><p className="tooltip-comparison-status">CS 216 added to your plan.</p></footer>
    </main>
  );
}
