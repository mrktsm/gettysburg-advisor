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
  const waiting = Boolean(activity) && !turn.assistant?.content;

  return (
    <section ref={ref} className={cn('scroll-mt-20 pb-8', isLast && 'min-h-[calc(100vh-16rem)]')}>
      <div className="flex justify-end">
        <div className="animate-rise-in max-w-[80%] break-words rounded-2xl bg-slate-100 px-4 py-3 text-[14px] leading-6 text-slate-700 [overflow-wrap:anywhere]">
          {turn.user.content}
        </div>
      </div>

      {waiting && (
        <div className="mt-4">
          <ActivityLine label={activity as string} />
        </div>
      )}

      {turn.assistant?.content && (
        <div className="mt-4">
          <StreamedText content={turn.assistant.content} />
        </div>
      )}
      {turn.assistant?.courses && <CourseRecommendations courses={turn.assistant.courses} onAsk={onAsk} />}
    </section>
  );
}
