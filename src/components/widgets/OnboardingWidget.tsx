import React from 'react';
import { Rocket } from 'lucide-react';
import { Card, CardContent } from '../ui/card';
import { Badge } from '../ui/badge';

interface OnboardingProps {
  onboardingName: string;
  col?: number;
}

const colClassMap: Record<number, string> = {
  1: 'col-span-1',
  2: 'col-span-2',
  3: 'col-span-3',
  4: 'col-span-4',
  6: 'col-span-6',
  8: 'col-span-8',
  12: 'col-span-12',
};

export function OnboardingWidget({ onboardingName, col = 12 }: OnboardingProps) {
  const colClass = colClassMap[col] || 'col-span-full';
  const trimmed = onboardingName.trim();
  const title = trimmed.toLowerCase().endsWith('onboarding')
    ? trimmed
    : `${trimmed} Onboarding`;

  return (
    <div className={colClass}>
      <Card className="border-border bg-muted/20">
        <CardContent className="p-4">
          <div className="flex items-start gap-3">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Rocket className="size-4" />
            </div>
            <div className="flex flex-1 flex-col gap-2">
              <div>
                <h3 className="font-semibold text-foreground">{title}</h3>
                <p className="text-sm text-muted-foreground">Module setup guide</p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <Badge
                  variant="outline"
                  className="flex size-6 items-center justify-center rounded-full p-0 text-xs"
                >
                  1
                </Badge>
                <span className="text-muted-foreground">
                  Configure module settings and initial master data
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
