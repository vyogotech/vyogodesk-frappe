import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, LayoutList } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import type { ResolvedWizardStep, WizardSection } from './wizardModel';

export interface FormWizardProps {
  steps: readonly ResolvedWizardStep[];
  errors: Record<string, string>;
  isEditable: boolean;
  isSaving: boolean;
  saveDisabled?: boolean;
  isNew: boolean;
  validateOnNext: boolean;
  allowFreeJump: boolean;
  allowSwitchToFullForm: boolean;
  onValidateStep: (fieldnames: readonly string[]) => Record<string, string>;
  onSwitchToFullForm: () => void;
  onCancel: () => void;
  renderSections: (sections: readonly WizardSection[]) => React.ReactNode;
}

/**
 * Multi-step guided wizard renderer for large `SmartForm` DocTypes.
 * Supports per-step mandatory validation, dynamic conditional steps, and toggling to Full Form.
 */
export const FormWizard: React.FC<FormWizardProps> = ({
  steps,
  errors,
  isEditable,
  isSaving,
  saveDisabled = false,
  isNew,
  validateOnNext,
  allowFreeJump,
  allowSwitchToFullForm,
  onValidateStep,
  onSwitchToFullForm,
  onCancel,
  renderSections,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const [maxReachedIndex, setMaxReachedIndex] = useState(0);
  const [stepAlert, setStepAlert] = useState<string | null>(null);

  const safeIndex = Math.min(stepIndex, Math.max(0, steps.length - 1));
  const currentStep = steps[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === steps.length - 1;

  useEffect(() => {
    if (stepIndex > steps.length - 1 && steps.length > 0) {
      setStepIndex(steps.length - 1);
    }
  }, [stepIndex, steps.length]);

  if (!currentStep) return null;

  const stepHasErrors = (step: ResolvedWizardStep): boolean =>
    step.fieldnames.some((fn) => Boolean(errors[fn]));

  const handleNext = () => {
    setStepAlert(null);
    if (validateOnNext && isEditable) {
      const stepErrors = onValidateStep(currentStep.fieldnames);
      const missing = Object.values(stepErrors);
      if (missing.length > 0) {
        setStepAlert(missing.join(', '));
        return;
      }
    }
    const nextIdx = Math.min(steps.length - 1, safeIndex + 1);
    setStepIndex(nextIdx);
    setMaxReachedIndex((prev) => Math.max(prev, nextIdx));
  };

  const handleBack = () => {
    setStepAlert(null);
    setStepIndex((prev) => Math.max(0, prev - 1));
  };

  const handleJump = (targetIdx: number) => {
    if (targetIdx === safeIndex) return;
    if (!allowFreeJump && targetIdx > maxReachedIndex) {
      if (targetIdx === safeIndex + 1) {
        handleNext();
      }
      return;
    }
    setStepAlert(null);
    setStepIndex(targetIdx);
  };

  const progressPct = Math.round(((safeIndex + 1) / steps.length) * 100);

  return (
    <div className="space-y-6" data-testid="smart-form-wizard">
      {/* Stepper Header */}
      <div className="space-y-3 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Step {safeIndex + 1} of {steps.length}
          </p>
          {allowSwitchToFullForm && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={onSwitchToFullForm}
            >
              <LayoutList className="size-3.5" />
              Switch to Full Form
            </Button>
          )}
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <nav aria-label="Form wizard steps" className="flex flex-wrap gap-2 pt-1">
          {steps.map((step, idx) => {
            const isCurrent = idx === safeIndex;
            const isCompleted = idx < safeIndex;
            const hasErr = stepHasErrors(step);
            const clickable = allowFreeJump || idx <= maxReachedIndex || idx === safeIndex + 1;

            return (
              <button
                key={step.id}
                type="button"
                aria-current={isCurrent ? 'step' : undefined}
                disabled={!clickable}
                onClick={() => handleJump(idx)}
                className={cn(
                  'inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors',
                  isCurrent && 'border-primary bg-primary/10 text-primary',
                  !isCurrent && isCompleted && 'border-border bg-muted/40 text-foreground hover:bg-muted',
                  !isCurrent && !isCompleted && 'border-border bg-background text-muted-foreground',
                  clickable && !isCurrent && 'cursor-pointer hover:text-foreground',
                  !clickable && 'cursor-not-allowed opacity-60',
                  hasErr && 'border-destructive text-destructive'
                )}
              >
                <span
                  className={cn(
                    'flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
                    isCurrent && 'bg-primary text-primary-foreground',
                    !isCurrent && isCompleted && 'bg-primary/20 text-primary',
                    !isCurrent && !isCompleted && 'bg-muted text-muted-foreground',
                    hasErr && 'bg-destructive text-destructive-foreground'
                  )}
                >
                  {isCompleted && !hasErr ? <Check className="size-3" /> : idx + 1}
                </span>
                <span className="truncate">{step.title}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Active Step Body */}
      <div className="space-y-4">
        <div>
          <h3 className="text-base font-semibold text-foreground">{currentStep.title}</h3>
          {currentStep.description && (
            <p className="mt-0.5 text-sm text-muted-foreground">{currentStep.description}</p>
          )}
        </div>

        {stepAlert && (
          <div
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {stepAlert}
          </div>
        )}

        <div className="space-y-6">{renderSections(currentStep.sections)}</div>
      </div>

      {/* Wizard Footer Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleBack}
            disabled={isFirst}
          >
            <ArrowLeft className="mr-1.5 size-3.5" />
            Back
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        </div>

        <div className="flex items-center gap-2">
          {!isLast ? (
            <Button type="button" size="sm" onClick={handleNext}>
              {currentStep.nextLabel || 'Next'}
              <ArrowRight className="ml-1.5 size-3.5" />
            </Button>
          ) : (
            isEditable && (
              <Button type="submit" size="sm" disabled={isSaving || saveDisabled}>
                {isSaving ? 'Saving...' : isNew ? 'Create' : 'Update'}
              </Button>
            )
          )}
        </div>
      </div>
    </div>
  );
};

export default FormWizard;
