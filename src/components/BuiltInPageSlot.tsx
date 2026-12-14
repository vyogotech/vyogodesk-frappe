import React, { type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { ExtensionErrorBoundary } from '../core/registry/ExtensionErrorBoundary';
import type { BuiltInPageId } from '../core/registry/PageRegistry';
import { useBuiltInPageOverride } from '../hooks/useRegistry';

export interface BuiltInPageSlotProps {
  pageId: BuiltInPageId;
  /** Optional route param key forwarded as `pageName` (for example `dashboardName`, `workspaceName`). */
  pageNameParam?: string;
  fallback: ReactNode;
}

/**
 * Renders an extension's `host.pages.registerBuiltIn(pageId, Component)` override when present,
 * otherwise falls back to the built-in Desk page component untouched.
 */
export const BuiltInPageSlot: React.FC<BuiltInPageSlotProps> = ({
  pageId,
  pageNameParam,
  fallback,
}) => {
  const params = useParams<Record<string, string | undefined>>();
  const override = useBuiltInPageOverride(pageId);

  if (override) {
    const CustomPage = override.component;
    const pageName = pageNameParam ? params[pageNameParam] : pageId;
    return (
      <ExtensionErrorBoundary
        key={`${override.extensionName}:${pageId}:${pageName ?? ''}`}
        extensionName={override.extensionName}
      >
        <CustomPage pageName={pageName} params={params} />
      </ExtensionErrorBoundary>
    );
  }

  return <>{fallback}</>;
};

export default BuiltInPageSlot;
