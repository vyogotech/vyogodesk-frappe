import React from 'react';
import { z } from 'zod';
import {
  createComponentImplementation,
  type ReactCatalogComponent,
} from '@a2ui/react';
import { Catalog, type ResolvedChildRef } from '@a2ui/web_core';
import { CommonSchemas } from '@a2ui/web_core/v1_0';
import {
  basicCatalog,
  ButtonApi,
  CardApi,
  CheckBoxApi,
  ColumnApi,
  DividerApi,
  ListApi,
  RowApi,
  TabsApi,
  TextApi,
  TextFieldApi,
} from '@a2ui/web_core/catalogs/basic/v1';
import { basicCatalog as basicCatalogV09 } from '@a2ui/web_core/v0_9/basic_catalog';
import { ArrowUpRight, FileText, Sparkles } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Separator } from '../../components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Textarea } from '../../components/ui/textarea';
import { StatusBadge } from '../../components/StatusBadge';
import type { StatusTone } from '../indicator';
import { cn } from '../utils';
import { FRAPPE_A2UI_CATALOG_ID, type KeyValueDisplayItem } from './a2uiAdapters';

const JUSTIFY_CLASSES: Readonly<Record<string, string>> = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
  spaceBetween: 'justify-between',
  spaceAround: 'justify-around',
  spaceEvenly: 'justify-evenly',
  stretch: 'justify-stretch',
};

const ALIGN_CLASSES: Readonly<Record<string, string>> = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch',
};

function renderChildList(
  children: readonly (ResolvedChildRef | string)[] | undefined,
  buildChild: (id: string, basePath?: string) => React.ReactNode
): React.ReactNode {
  if (!Array.isArray(children)) return null;
  return children.map((child, idx) => {
    if (typeof child === 'string') {
      return <React.Fragment key={`${child}-${idx}`}>{buildChild(child)}</React.Fragment>;
    }
    return (
      <React.Fragment key={`${child.id}:${child.basePath}:${idx}`}>
        {buildChild(child.id, child.basePath)}
      </React.Fragment>
    );
  });
}

function normalizeKeyValueItems(raw: unknown): KeyValueDisplayItem[] {
  if (!Array.isArray(raw)) return [];
  const items: KeyValueDisplayItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const label = rec.label !== undefined && rec.label !== null ? String(rec.label) : '';
    const value = rec.value !== undefined && rec.value !== null ? String(rec.value) : '';
    if (!label && !value) continue;
    items.push({ label, value });
  }
  return items;
}

function weightStyle(weight?: number): React.CSSProperties | undefined {
  return typeof weight === 'number' && weight > 0 ? { flexGrow: weight } : undefined;
}

// ============================================================================
// Shadcn / Design-Token Implementations for Standard A2UI v1.0 Basic Catalog
// ============================================================================

export const ShadcnText = createComponentImplementation(TextApi, ({ props }) => {
  const isCaption = props.variant === 'caption';
  return (
    <span
      style={weightStyle(props.weight)}
      className={cn(
        'block whitespace-pre-wrap break-words',
        isCaption ? 'text-xs leading-snug opacity-80' : 'text-sm leading-relaxed'
      )}
    >
      {props.text ?? ''}
    </span>
  );
});

export const ShadcnColumn = createComponentImplementation(ColumnApi, ({ props, buildChild }) => (
  <div
    style={weightStyle(props.weight)}
    className={cn(
      'flex flex-col gap-2 min-w-0',
      JUSTIFY_CLASSES[props.justify ?? 'start'],
      ALIGN_CLASSES[props.align ?? 'stretch']
    )}
  >
    {renderChildList(props.children as readonly (ResolvedChildRef | string)[] | undefined, buildChild)}
  </div>
));

export const ShadcnRow = createComponentImplementation(RowApi, ({ props, buildChild }) => (
  <div
    style={weightStyle(props.weight)}
    className={cn(
      'flex flex-wrap items-center gap-2 min-w-0',
      JUSTIFY_CLASSES[props.justify ?? 'start'],
      ALIGN_CLASSES[props.align ?? 'center']
    )}
  >
    {renderChildList(props.children as readonly (ResolvedChildRef | string)[] | undefined, buildChild)}
  </div>
));

export const ShadcnList = createComponentImplementation(ListApi, ({ props, buildChild }) => (
  <div
    style={weightStyle(props.weight)}
    className={cn(
      'flex gap-2 min-w-0',
      props.direction === 'horizontal' ? 'flex-row flex-wrap' : 'flex-col',
      ALIGN_CLASSES[props.align ?? 'stretch']
    )}
  >
    {renderChildList(props.children as readonly (ResolvedChildRef | string)[] | undefined, buildChild)}
  </div>
));

export const ShadcnCard = createComponentImplementation(CardApi, ({ props, buildChild }) => (
  <Card style={weightStyle(props.weight)} className="p-3 shadow-sm bg-card text-card-foreground">
    {props.child ? buildChild(props.child) : null}
  </Card>
));

export const ShadcnDivider = createComponentImplementation(DividerApi, ({ props }) => (
  <Separator
    orientation={props.axis === 'vertical' ? 'vertical' : 'horizontal'}
    className={props.axis === 'vertical' ? 'h-4' : 'my-1'}
  />
));

export const ShadcnButton = createComponentImplementation(ButtonApi, ({ props, buildChild }) => {
  const variant =
    props.variant === 'primary'
      ? 'default'
      : props.variant === 'borderless'
        ? 'ghost'
        : 'outline';

  return (
    <Button
      type="button"
      size="sm"
      variant={variant}
      style={weightStyle(props.weight)}
      disabled={props.isValid === false}
      onClick={() => {
        void props.action?.();
      }}
      className="h-8 gap-1.5 text-xs"
    >
      {props.child ? buildChild(props.child) : null}
    </Button>
  );
});

export const ShadcnTextField = createComponentImplementation(
  TextFieldApi,
  ({ props, accessibilityRef, validationErrorsRef }) => {
    const fieldId = React.useId();
    const value = props.value ?? '';
    const errors = props.validationErrors ?? [];

    const handleChange = (next: string) => {
      props.setValue?.(next);
    };

    const inputType =
      props.variant === 'number'
        ? 'number'
        : props.variant === 'obscured'
          ? 'password'
          : 'text';

    return (
      <div style={weightStyle(props.weight)} className="flex flex-col gap-1.5">
        {props.label && (
          <Label htmlFor={fieldId} className="text-xs font-medium text-foreground">
            {props.label}
          </Label>
        )}
        {props.variant === 'longText' ? (
          <Textarea
            id={fieldId}
            ref={accessibilityRef}
            value={value}
            placeholder={props.placeholder}
            rows={3}
            onChange={(e) => handleChange(e.target.value)}
            className="text-xs"
          />
        ) : (
          <Input
            id={fieldId}
            ref={accessibilityRef}
            type={inputType}
            value={value}
            placeholder={props.placeholder}
            onChange={(e) => handleChange(e.target.value)}
            className="h-8 text-xs"
          />
        )}
        {errors.length > 0 && (
          <p ref={validationErrorsRef} className="text-[11px] text-destructive">
            {errors.join(' ')}
          </p>
        )}
      </div>
    );
  }
);

export const ShadcnCheckBox = createComponentImplementation(
  CheckBoxApi,
  ({ props, accessibilityRef, validationErrorsRef }) => {
    const fieldId = React.useId();
    const errors = props.validationErrors ?? [];

    return (
      <div style={weightStyle(props.weight)} className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Checkbox
            id={fieldId}
            ref={accessibilityRef}
            checked={Boolean(props.value)}
            onCheckedChange={(checked) => {
              props.setValue?.(checked === true);
            }}
          />
          {props.label && (
            <Label htmlFor={fieldId} className="text-xs font-normal text-foreground cursor-pointer">
              {props.label}
            </Label>
          )}
        </div>
        {errors.length > 0 && (
          <p ref={validationErrorsRef} className="text-[11px] text-destructive">
            {errors.join(' ')}
          </p>
        )}
      </div>
    );
  }
);

export const ShadcnTabs = createComponentImplementation(TabsApi, ({ props, buildChild }) => {
  const tabs = props.tabs ?? [];
  if (tabs.length === 0) return null;

  return (
    <Tabs defaultValue="tab-0" style={weightStyle(props.weight)} className="w-full">
      <TabsList className="h-8 w-full justify-start">
        {tabs.map((tab, idx) => (
          <TabsTrigger key={idx} value={`tab-${idx}`} className="text-xs">
            {tab.title ?? `Tab ${idx + 1}`}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map((tab, idx) => (
        <TabsContent key={idx} value={`tab-${idx}`} className="mt-2">
          {tab.child ? buildChild(tab.child) : null}
        </TabsContent>
      ))}
    </Tabs>
  );
});

const SHADCN_BASIC_OVERRIDES: ReadonlyArray<ReactCatalogComponent> = [
  ShadcnText,
  ShadcnColumn,
  ShadcnRow,
  ShadcnList,
  ShadcnCard,
  ShadcnDivider,
  ShadcnButton,
  ShadcnTextField,
  ShadcnCheckBox,
  ShadcnTabs,
];

// ============================================================================
// Frappe Domain A2UI v1.0 Custom Components
// ============================================================================

export const FrappeStatusBadgeApi = {
  name: 'FrappeStatusBadge',
  schema: z.object({
    label: CommonSchemas.DynamicString,
    indicator: CommonSchemas.DynamicString.optional(),
    tone: z.enum(['success', 'warning', 'info', 'danger', 'neutral']).optional(),
  }),
};

export const FrappeStatusBadgeComponent = createComponentImplementation(
  FrappeStatusBadgeApi,
  ({ props }) => (
    <StatusBadge
      indicator={props.indicator}
      tone={(props.tone as StatusTone | undefined) ?? 'neutral'}
      className="shrink-0"
    >
      {props.label ?? ''}
    </StatusBadge>
  )
);

export const FrappeKeyValueListApi = {
  name: 'FrappeKeyValueList',
  schema: z.object({
    items: CommonSchemas.DynamicValue,
  }),
};

export const FrappeKeyValueListComponent = createComponentImplementation(
  FrappeKeyValueListApi,
  ({ props }) => {
    const items = normalizeKeyValueItems(props.items);
    if (items.length === 0) return null;

    return (
      <dl className="grid grid-cols-1 gap-1.5 rounded-md border bg-muted/30 p-2.5 text-xs">
        {items.map((item, idx) => (
          <div key={`${item.label}-${idx}`} className="flex items-baseline justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">{item.label}</dt>
            <dd className="min-w-0 truncate font-medium text-foreground text-right">
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
);

export const FrappeDocCardApi = {
  name: 'FrappeDocCard',
  schema: z.object({
    doctype: CommonSchemas.DynamicString,
    docname: CommonSchemas.DynamicString,
    title: CommonSchemas.DynamicString.optional(),
    subtitle: CommonSchemas.DynamicString.optional(),
    status: CommonSchemas.DynamicString.optional(),
    indicator: CommonSchemas.DynamicString.optional(),
    onOpen: CommonSchemas.Action.optional(),
  }),
};

export const FrappeDocCardComponent = createComponentImplementation(
  FrappeDocCardApi,
  ({ props }) => {
    const heading = props.title?.trim() || props.docname || props.doctype || 'Document';
    return (
      <Card className="p-3 shadow-sm bg-card text-card-foreground space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <FileText className="mt-0.5 size-4 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {props.doctype}
              </p>
              <p className="truncate text-sm font-semibold text-foreground">{heading}</p>
              {props.docname && heading !== props.docname && (
                <p className="truncate text-xs text-muted-foreground">{props.docname}</p>
              )}
              {props.subtitle && (
                <p className="mt-0.5 text-xs text-muted-foreground">{props.subtitle}</p>
              )}
            </div>
          </div>
          {props.status && (
            <StatusBadge indicator={props.indicator} className="shrink-0">
              {props.status}
            </StatusBadge>
          )}
        </div>
        {props.onOpen && (
          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void props.onOpen?.()}
              className="h-7 gap-1 text-xs"
            >
              Open {props.doctype}
              <ArrowUpRight className="size-3.5" />
            </Button>
          </div>
        )}
      </Card>
    );
  }
);

export const FrappeDraftPreviewApi = {
  name: 'FrappeDraftPreview',
  schema: z.object({
    doctype: CommonSchemas.DynamicString,
    summary: CommonSchemas.DynamicString.optional(),
    fields: CommonSchemas.DynamicValue.optional(),
    actionLabel: CommonSchemas.DynamicString.optional(),
    onOpenForm: CommonSchemas.Action.optional(),
  }),
};

export const FrappeDraftPreviewComponent = createComponentImplementation(
  FrappeDraftPreviewApi,
  ({ props }) => {
    const fields = normalizeKeyValueItems(props.fields);

    return (
      <Card className="p-3 shadow-sm bg-card text-card-foreground space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="size-3.5 shrink-0 text-primary" />
            <span className="truncate text-xs font-semibold text-foreground">
              New {props.doctype}
            </span>
          </div>
          <StatusBadge tone="info" className="shrink-0">
            Draft
          </StatusBadge>
        </div>

        {props.summary && (
          <p className="text-xs text-muted-foreground leading-relaxed">{props.summary}</p>
        )}

        {fields.length > 0 && (
          <dl className="grid grid-cols-1 gap-1.5 rounded-md border bg-muted/30 p-2 text-xs">
            {fields.map((field, idx) => (
              <div key={`${field.label}-${idx}`} className="flex items-baseline justify-between gap-2">
                <dt className="shrink-0 text-muted-foreground">{field.label}</dt>
                <dd className="min-w-0 truncate font-medium text-foreground text-right">
                  {field.value}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {props.onOpenForm && (
          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              onClick={() => void props.onOpenForm?.()}
              className="h-7 gap-1 text-xs"
            >
              {props.actionLabel || `Open ${props.doctype} Form`}
              <ArrowUpRight className="size-3.5" />
            </Button>
          </div>
        )}
      </Card>
    );
  }
);

export const FRAPPE_A2UI_COMPONENTS: ReadonlyArray<ReactCatalogComponent> = [
  FrappeStatusBadgeComponent,
  FrappeKeyValueListComponent,
  FrappeDocCardComponent,
  FrappeDraftPreviewComponent,
];

/**
 * Builds the ordered list of A2UI catalogs for `MessageProcessor`:
 * 1. Standard A2UI v1.0 basic catalog with shadcn/design-token React overrides.
 * 2. Frappe-extended A2UI v1.0 catalog (`FRAPPE_A2UI_CATALOG_ID`) including Frappe domain
 *    components and any extension-registered components from `AiRegistry`.
 * 3. Standard A2UI v0.9 basic catalog for backward compatibility with pre-1.0 agents.
 */
export function createFrappeA2uiCatalogs(
  extraComponents: readonly ReactCatalogComponent[] = []
): Catalog<ReactCatalogComponent>[] {
  const overrideMap = new Map<string, ReactCatalogComponent>(
    SHADCN_BASIC_OVERRIDES.map((comp) => [comp.name, comp])
  );

  const mergedBasicV1Components: ReactCatalogComponent[] = Array.from(
    basicCatalog.components.values()
  ).map((comp) => overrideMap.get(comp.name) ?? comp);

  const themedBasicCatalogV1 = basicCatalog.copyWith<ReactCatalogComponent>({
    components: mergedBasicV1Components,
  });

  const frappeComponentsMap = new Map<string, ReactCatalogComponent>();
  for (const comp of mergedBasicV1Components) {
    frappeComponentsMap.set(comp.name, comp);
  }
  for (const comp of FRAPPE_A2UI_COMPONENTS) {
    frappeComponentsMap.set(comp.name, comp);
  }
  for (const comp of extraComponents) {
    frappeComponentsMap.set(comp.name, comp);
  }

  const frappeCatalogV1 = themedBasicCatalogV1.derive<ReactCatalogComponent>({
    catalogId: FRAPPE_A2UI_CATALOG_ID,
    components: Array.from(frappeComponentsMap.values()),
  });

  // Also allow v0.9 surfaces seamlessly
  const compatBasicV09: Catalog<ReactCatalogComponent> = basicCatalogV09;

  return [themedBasicCatalogV1, frappeCatalogV1, compatBasicV09];
}
