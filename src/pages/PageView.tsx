import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { FileQuestion } from 'lucide-react';
import { Button } from '../components/ui/button';
import { ExtensionErrorBoundary } from '../core/registry/ExtensionErrorBoundary';
import { usePageOverride } from '../hooks/useRegistry';

export const PageView: React.FC = () => {
  const params = useParams<Record<string, string | undefined>>();
  const pageName = params.pageName;
  const override = usePageOverride(pageName);

  if (!pageName) {
    return <div className="p-8 text-destructive">Page name not specified</div>;
  }

  if (override) {
    const CustomPage = override.component;
    return (
      <ExtensionErrorBoundary
        key={`${override.extensionName}:${pageName}`}
        extensionName={override.extensionName}
      >
        <CustomPage pageName={pageName} params={params} />
      </ExtensionErrorBoundary>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <FileQuestion className="h-10 w-10 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-xl font-semibold text-foreground">Page Not Available</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        No view is registered for page &ldquo;{pageName}&rdquo;. Register an extension override via{' '}
        <code className="rounded bg-muted px-1.5 py-0.5 text-xs">host.pages.register</code>.
      </p>
      <Button asChild variant="outline" size="sm" className="mt-2">
        <Link to="/">Return Home</Link>
      </Button>
    </div>
  );
};

export default PageView;
