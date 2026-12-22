import { ArrowLeft, ArrowRight, Save } from 'lucide-react';
import { Button, ButtonLink } from '@solara/ui';
import { useWizard } from './context';

export interface StepFooterProps {
  /** Saves the step; `next` moves on to the following step after a successful save. */
  onSave: (next: boolean) => void;
  pending?: boolean;
  /** Label of the primary action (default "Save and continue"). */
  continueLabel?: string;
  /** Hide "Save draft" (steps that save each change immediately). */
  hideSave?: boolean;
  disabled?: boolean;
}

/** Bottom bar of a wizard step: Back, Save draft and Save and continue. */
export function StepFooter({ onSave, pending, continueLabel = 'Save and continue', hideSave, disabled }: StepFooterProps) {
  const { previousPath, nextPath, readOnly } = useWizard();
  if (readOnly) {
    // View-only users move between steps without saving (the frame disables the form).
    return (
      <div className="between mt-4 flex-wrap gap-2">
        <div>
          {previousPath ? (
            <ButtonLink to={previousPath} icon={ArrowLeft}>
              Back
            </ButtonLink>
          ) : null}
        </div>
        {nextPath ? (
          <ButtonLink to={nextPath} variant="primary" iconAfter={ArrowRight}>
            Next step
          </ButtonLink>
        ) : null}
      </div>
    );
  }
  return (
    <div className="between mt-4 flex-wrap gap-2">
      <div>
        {previousPath ? (
          <ButtonLink to={previousPath} icon={ArrowLeft}>
            Back
          </ButtonLink>
        ) : null}
      </div>
      <div className="row gap-2">
        {hideSave ? null : (
          <Button icon={Save} onClick={() => onSave(false)} pending={pending} disabled={disabled}>
            Save draft
          </Button>
        )}
        {nextPath || continueLabel !== 'Save and continue' ? (
          <Button variant="primary" iconAfter={ArrowRight} onClick={() => onSave(true)} pending={pending} pendingLabel="Saving…" disabled={disabled}>
            {continueLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
