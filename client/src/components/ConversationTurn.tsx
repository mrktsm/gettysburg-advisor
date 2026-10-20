import type { Ref } from 'react';
import { cn } from '../lib/utils';
import type { Turn } from '../types';
import { ActivityLine } from './ActivityLine';
import { StreamedText } from './StreamedText';
import { CourseRecommendations } from './CourseRecommendations';

type ConversationTurnProps = {
  turn: Turn;
  /** Shown in place of the reply until its first words arrive. */
  activity?: string | null;
  /**
   * The newest turn is tall enough that its question can sit at the top of the view
   * while the reply streams in below. The number is what's left of the viewport once
   * the composer (pb-44) and the scroll margin (scroll-mt-20, which clears the title
   * bar and its fade) are taken out, so there is never more room than that: you can't
   * scroll past the last message.
   */
  isLast: boolean;
  /** Sends a follow-up question on the student's behalf, e.g. from a course row. */
  onAsk: (text: string) => void;
  ref?: Ref<HTMLElement>;
};

/** One exchange: the question as a bubble on the right, the reply in full width below it. */
export function ConversationTurn({ turn, activity, isLast, onAsk, ref }: ConversationTurnProps) {
  const streaming = Boolean(activity);
  const waiting = streaming && !turn.assistant?.content;

  return (
    <section ref={ref} className={cn('scroll-mt-20 pb-8', isLast && 'min-h-[calc(100vh-16rem)]')}>
      <div className="flex justify-end">
        {/* DM Sans keeps student messages distinct from the serif advisor reply. */}
        <div className="animate-rise-in max-w-[80%] break-words rounded-[32px] bg-gburg-blue/[0.05] px-5 py-3.5 font-ui text-[17px] leading-[1.45] tracking-[-0.01em] text-gburg-ink [overflow-wrap:anywhere] md:text-[18px]">
          {turn.user.content}
        </div>
      </div>

      {waiting && (
        <div className="mt-5">
          <ActivityLine label={activity as string} />
        </div>
      )}

      {turn.assistant?.content && (
        <div className="mt-5">
          <StreamedText content={turn.assistant.content} />
        </div>
      )}
      {/* The cards arrive before the words, but the list always closes the reply: it waits
          for the reply to finish so the text never streams in above it and pushes it down. */}
      {turn.assistant?.courses && !streaming && <CourseRecommendations courses={turn.assistant.courses} onAsk={onAsk} />}
    </section>
  );
}
