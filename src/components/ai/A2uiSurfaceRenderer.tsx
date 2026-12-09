import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import { A2uiSurface, type ReactCatalogComponent } from '@a2ui/react';
import {
  MessageProcessor,
  type ActionPayload,
  type ProcessableMessage,
  type RendererErrorMessage,
  type SurfaceModel,
} from '@a2ui/web_core';
import { AiRegistry, type A2uiActionHandler } from '../../core/registry/AiRegistry';
import { createFrappeA2uiCatalogs } from '../../lib/ai/a2uiCatalog';
import { cn } from '../../lib/utils';

export interface A2uiSurfaceRendererProps {
  /** Declarative A2UI protocol messages (v0.8 / v0.9 / v1.0) to process and render. */
  messages: readonly ProcessableMessage[];
  /** Optional surface ID filter; when omitted, renders all active surfaces created by `messages`. */
  surfaceId?: string;
  /** Optional callback triggered when a user invokes an A2UI action inside the surface. */
  onAction?: A2uiActionHandler;
  /** Optional callback for A2UI validation / processing errors reported by `MessageProcessor`. */
  onError?: (error: RendererErrorMessage) => void;
  /** Optional className applied to the outer surface container. */
  className?: string;
}

type SafeNavigator = (to: string, options?: { state?: unknown }) => void;

const RouterNavigateBridge: React.FC<{ onBind: (nav: SafeNavigator) => void }> = ({ onBind }) => {
  const navigate = useNavigate();
  useEffect(() => {
    onBind((to, options) => {
      navigate(to, options);
    });
  }, [navigate, onBind]);
  return null;
};

interface A2uiErrorBoundaryProps {
  children: React.ReactNode;
}

interface A2uiErrorBoundaryState {
  errorMessage: string | null;
}

class A2uiErrorBoundary extends React.Component<A2uiErrorBoundaryProps, A2uiErrorBoundaryState> {
  state: A2uiErrorBoundaryState = { errorMessage: null };

  static getDerivedStateFromError(error: unknown): A2uiErrorBoundaryState {
    return {
      errorMessage: error instanceof Error ? error.message : 'Unable to render AI surface',
    };
  }

  render(): React.ReactNode {
    if (this.state.errorMessage) {
      return (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          Failed to render AI interface: {this.state.errorMessage}
        </div>
      );
    }
    return this.props.children;
  }
}

function handleBuiltinFrappeAction(action: ActionPayload, navigate: SafeNavigator | null): void {
  if (!navigate) return;
  const ctx = action.context ?? {};

  if (action.name === 'frappe.open_draft') {
    const doctype = typeof ctx.doctype === 'string' ? ctx.doctype.trim() : '';
    if (!doctype) return;
    const prefill =
      ctx.prefill && typeof ctx.prefill === 'object' && !Array.isArray(ctx.prefill)
        ? (ctx.prefill as Record<string, unknown>)
        : undefined;
    navigate(`/doctype/${encodeURIComponent(doctype)}/new`, prefill ? { state: { prefill } } : undefined);
    return;
  }

  if (action.name === 'frappe.open_doc') {
    const doctype = typeof ctx.doctype === 'string' ? ctx.doctype.trim() : '';
    const name = typeof ctx.name === 'string' ? ctx.name.trim() : '';
    if (!doctype || !name) return;
    navigate(`/doctype/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`);
    return;
  }

  if (action.name === 'frappe.open_list') {
    const doctype = typeof ctx.doctype === 'string' ? ctx.doctype.trim() : '';
    if (!doctype) return;
    navigate(`/doctype/${encodeURIComponent(doctype)}`);
    return;
  }

  if (action.name === 'frappe.navigate') {
    const route = typeof ctx.route === 'string' ? ctx.route.trim() : '';
    // Only allow relative in-app routes to prevent open redirects or javascript: URIs
    if (route.startsWith('/') && !route.startsWith('//')) {
      navigate(route);
    }
  }
}

/**
 * Renders Google A2UI (v0.8 / v0.9 / v1.0) declarative JSON surfaces using `vyogodesk-frappe`'s
 * shadcn/design-token component catalog, Frappe domain components, and any extension-registered
 * components from `AiRegistry`.
 */
export const A2uiSurfaceRenderer: React.FC<A2uiSurfaceRendererProps> = ({
  messages,
  surfaceId,
  onAction,
  onError,
  className,
}) => {
  const inRouter = useInRouterContext();
  const navigateRef = useRef<SafeNavigator | null>(null);
  const onActionRef = useRef<A2uiActionHandler | undefined>(onAction);
  const onErrorRef = useRef<((error: RendererErrorMessage) => void) | undefined>(onError);
  onActionRef.current = onAction;
  onErrorRef.current = onError;

  // Rebuild catalogs whenever extensions register/unregister custom A2UI components.
  const registryVersion = useSyncExternalStore(AiRegistry.subscribe, AiRegistry.getSnapshot);
  const extraComponents = useMemo(() => {
    void registryVersion;
    return AiRegistry.getComponents();
  }, [registryVersion]);

  const processorRef = useRef<MessageProcessor<ReactCatalogComponent> | null>(null);
  const processedCountRef = useRef(0);
  const firstMessageRef = useRef<ProcessableMessage | undefined>(undefined);

  const [surfaces, setSurfaces] = useState<SurfaceModel<ReactCatalogComponent>[]>([]);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Create and subscribe to the MessageProcessor for the current catalog set.
  useEffect(() => {
    const catalogs = createFrappeA2uiCatalogs(extraComponents);
    let activeProcessor: MessageProcessor<ReactCatalogComponent> | null = null;

    const dispatchAction = async (action: ActionPayload) => {
      handleBuiltinFrappeAction(action, navigateRef.current);

      const feedBack = (returned: void | ProcessableMessage[]) => {
        if (Array.isArray(returned) && returned.length > 0 && activeProcessor) {
          activeProcessor.processMessages(returned);
        }
      };

      if (onActionRef.current) {
        const res = await onActionRef.current(action);
        feedBack(res);
      }

      for (const handler of AiRegistry.getActionHandlers()) {
        const res = await handler(action);
        feedBack(res);
      }
    };

    const processor = new MessageProcessor<ReactCatalogComponent>(catalogs, dispatchAction, {
      version: '1.0',
      reportErrorsOnly: true,
      errorHandler: (err) => {
        if (onErrorRef.current) {
          onErrorRef.current(err);
        } else {
          console.warn('[A2uiSurfaceRenderer] A2UI error:', err);
        }
      },
    });
    activeProcessor = processor;
    processorRef.current = processor;
    processedCountRef.current = 0;
    firstMessageRef.current = undefined;

    const syncSurfaces = () => {
      setSurfaces(Array.from(processor.model.surfacesMap.values()));
    };

    const createdSub = processor.onSurfaceCreated(syncSurfaces);
    const deletedSub = processor.onSurfaceDeleted(syncSurfaces);

    if (messages.length > 0) {
      try {
        setRenderError(null);
        processor.processMessages([...messages]);
        processedCountRef.current = messages.length;
        firstMessageRef.current = messages[0];
        syncSurfaces();
      } catch (err) {
        setRenderError(err instanceof Error ? err.message : 'Failed to process A2UI payload');
      }
    } else {
      syncSurfaces();
    }

    return () => {
      createdSub.unsubscribe();
      deletedSub.unsubscribe();
      processor.dispose();
      if (processorRef.current === processor) {
        processorRef.current = null;
      }
    };
    // Intentionally rebuild processor only when catalog components change; message updates
    // are processed incrementally by the effect below to support smooth streaming.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extraComponents]);

  // Incrementally process newly streamed messages without recreating active surfaces.
  useEffect(() => {
    const processor = processorRef.current;
    if (!processor) return;

    const isReset =
      messages.length < processedCountRef.current ||
      (processedCountRef.current > 0 && messages[0] !== firstMessageRef.current);

    if (isReset) {
      // Clear previous surfaces on full message replacement
      for (const existingId of Array.from(processor.model.surfacesMap.keys())) {
        processor.processMessages([
          { version: '1.0', deleteSurface: { surfaceId: existingId } },
        ]);
      }
      processedCountRef.current = 0;
      firstMessageRef.current = undefined;
    }

    if (messages.length > processedCountRef.current) {
      const batch = messages.slice(processedCountRef.current);
      try {
        setRenderError(null);
        processor.processMessages(batch);
        processedCountRef.current = messages.length;
        if (!firstMessageRef.current && messages.length > 0) {
          firstMessageRef.current = messages[0];
        }
        setSurfaces(Array.from(processor.model.surfacesMap.values()));
      } catch (err) {
        setRenderError(err instanceof Error ? err.message : 'Failed to process A2UI update');
      }
    }
  }, [messages]);

  const visibleSurfaces = useMemo(
    () => (surfaceId ? surfaces.filter((s) => s.id === surfaceId) : surfaces),
    [surfaces, surfaceId]
  );

  return (
    <div data-testid="a2ui-surface-renderer" className={cn('space-y-2 text-foreground', className)}>
      {inRouter && (
        <RouterNavigateBridge
          onBind={(nav) => {
            navigateRef.current = nav;
          }}
        />
      )}
      {renderError && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {renderError}
        </div>
      )}
      {visibleSurfaces.map((surface) => (
        <A2uiErrorBoundary key={surface.id}>
          <A2uiSurface surface={surface} />
        </A2uiErrorBoundary>
      ))}
    </div>
  );
};

export default A2uiSurfaceRenderer;
