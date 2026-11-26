import { useRef, useState, type ChangeEvent } from 'react';
import { Upload } from 'lucide-react';
import { parseIntakeExport, rememberEmailUsername, submitProfile } from '../session/intake';
import type { Profile } from '../session/intake';

/** Same cap as `WelcomeScreen.tsx`'s/`ProfilePanel.tsx`'s own upload
 * pickers — an exported intake file is tiny text, so anything past this
 * is clearly not one. */
const MAX_UPLOAD_BYTES = 256 * 1024;

/**
 * A client-authored note (never server/LLM-generated, per AD-2) shown under
 * an answer given with no profile set. Static text plus two ways to fix
 * that: a direct action back to the My Profile panel, or uploading a
 * previously-emailed export file right here — entirely client-side (AD-18,
 * same parser `WelcomeScreen.tsx`'s own upload picker uses), saved directly
 * via `submitProfile` with no intermediate review screen (same as
 * `ProfilePanel.tsx`'s own upload button), so a student mid-conversation
 * doesn't have to open the panel at all just to resume from a file.
 */
export function ProfileDisclosure({
  onComplete, onProfileSaved, message,
}: {
  onComplete: () => void;
  onProfileSaved: (profile: Profile) => void;
  /** Overrides the default "this answer is general" leading text — e.g. the
   * empty-state card shown before any reply exists has nothing to call
   * "general," so it supplies its own lead-in instead. `null` omits the
   * leading text entirely, leaving just the action buttons. */
  message?: string | null;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFileChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Always clear the input's own value — otherwise picking the same
    // (still-bad) file twice in a row wouldn't fire `onChange` again.
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError("That file is too large to be an exported intake file — pick the one you were emailed.");
      return;
    }
    setUploading(true);
    try {
      const seed = parseIntakeExport(await file.text());
      setUploadError(null);
      const saved = await submitProfile({
        classYear: seed.class_year,
        name: seed.name ?? null,
        interests: seed.interests,
        majors: seed.majors,
        minors: seed.minors,
        courses: seed.courses,
      });
      if (seed.email) rememberEmailUsername(seed.email.replace(/@gettysburg\.edu$/i, ''));
      onProfileSaved(saved);
    } catch (cause) {
      setUploadError(cause instanceof Error ? cause.message : 'That file could not be read.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-black/[0.06] bg-gburg-sand/50 px-4 py-3 font-ui text-[14px] leading-snug text-gburg-gray">
      <div className="flex flex-wrap items-center gap-3">
        {message !== null && (
          <span>{message ?? "This answer is general — you haven’t set up a profile yet, so it isn’t tailored to you."}</span>
        )}
        <div className="flex shrink-0 flex-wrap gap-2">
          <button
            type="button"
            onClick={onComplete}
            className="rounded-full border border-gburg-blue px-3 py-1 font-ui text-[13px] font-medium text-gburg-blue transition-colors hover:bg-gburg-blue/5"
          >
            Complete your profile
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={handleFileChosen}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="flex items-center gap-1.5 rounded-full border border-gburg-blue px-3 py-1 font-ui text-[13px] font-medium text-gburg-blue transition-colors hover:bg-gburg-blue/5 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Upload aria-hidden="true" className="h-3.5 w-3.5" />
            {uploading ? 'Reading file…' : 'Upload profile'}
          </button>
        </div>
      </div>
      {uploadError && (
        <p role="alert" className="font-ui text-[13px] text-red-700">{uploadError}</p>
      )}
    </div>
  );
}
