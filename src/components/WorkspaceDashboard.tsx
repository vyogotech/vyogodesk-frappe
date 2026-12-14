import React from 'react';
import { Card, CardContent } from './ui/card';
import { Button } from './ui/button';
import { Workspace, WorkspaceWidget } from '../hooks/useWorkspaces';
import { WorkspaceQuickList } from './widgets/WorkspaceQuickList';
import { WorkspaceCard } from './widgets/WorkspaceCard';
import { NumberCardWidget } from './widgets/NumberCardWidget';
import { ChartWidget } from './widgets/ChartWidget';
import { OnboardingWidget } from './widgets/OnboardingWidget';
import { resolveLucideIcon } from '../lib/icons';
import { decodeHtmlText } from '../lib/html';
import { useCustomWidget, usePageRegistryVersion } from '../hooks/useRegistry';
import { PageRegistry } from '../core/registry/PageRegistry';
import { ExtensionErrorBoundary } from '../core/registry/ExtensionErrorBoundary';
import {
  FileText,
  Users,
  CreditCard,
  ShoppingCart,
  Package,
  BarChart3,
  Settings,
  FileSpreadsheet,
  Building2,
  Briefcase,
  Layers,
  HelpCircle,
  BookOpen
} from 'lucide-react';

const IconForShortcut = ({ name }: { name: string }) => {
  const lower = name.toLowerCase();

  if (lower.includes('user') || lower.includes('customer') || lower.includes('employee')) return <Users className="w-5 h-5" />;
  if (lower.includes('invoice') || lower.includes('bill')) return <FileSpreadsheet className="w-5 h-5" />;
  if (lower.includes('payment') || lower.includes('journal')) return <CreditCard className="w-5 h-5" />;
  if (lower.includes('order') || lower.includes('quotation')) return <ShoppingCart className="w-5 h-5" />;
  if (lower.includes('item') || lower.includes('product') || lower.includes('inventory')) return <Package className="w-5 h-5" />;
  if (lower.includes('report') || lower.includes('analytics')) return <BarChart3 className="w-5 h-5" />;
  if (lower.includes('setting') || lower.includes('setup')) return <Settings className="w-5 h-5" />;
  if (lower.includes('company') || lower.includes('department')) return <Building2 className="w-5 h-5" />;
  if (lower.includes('project') || lower.includes('task')) return <Briefcase className="w-5 h-5" />;
  if (lower.includes('asset')) return <Layers className="w-5 h-5" />;
  if (lower.includes('help') || lower.includes('support')) return <HelpCircle className="w-5 h-5" />;
  if (lower.includes('learn') || lower.includes('doc')) return <BookOpen className="w-5 h-5" />;

  return <FileText className="w-5 h-5" />;
};

interface WorkspaceDashboardProps {
  workspace: Workspace;
  onShortcutClick: (shortcutName: string) => void;
}

interface CustomWidgetProps {
  widget: WorkspaceWidget;
  workspace: Workspace;
  onShortcutClick: (shortcutName: string) => void;
}

function getColSpanClass(col: number): string {
  // Tailwind needs static classes to work properly
  const cols = Math.min(Math.max(col, 1), 12);
  switch (cols) {
    case 1: return 'col-span-12 md:col-span-1';
    case 2: return 'col-span-12 md:col-span-2';
    case 3: return 'col-span-12 md:col-span-3';
    case 4: return 'col-span-12 md:col-span-4';
    case 5: return 'col-span-12 md:col-span-5';
    case 6: return 'col-span-12 md:col-span-6';
    case 7: return 'col-span-12 md:col-span-7';
    case 8: return 'col-span-12 md:col-span-8';
    case 9: return 'col-span-12 md:col-span-9';
    case 10: return 'col-span-12 md:col-span-10';
    case 11: return 'col-span-12 md:col-span-11';
    case 12: return 'col-span-12';
    default: return 'col-span-12';
  }
}

const WorkspaceWidgetItem: React.FC<CustomWidgetProps> = ({ widget, workspace, onShortcutClick }) => {
  const customWidget = useCustomWidget(widget.type);
  usePageRegistryVersion();
  const colClass = getColSpanClass(widget.data.col || 12);

  if (customWidget) {
    const CustomWidget = customWidget as unknown as React.ComponentType<CustomWidgetProps>;
    return (
      <div className={colClass}>
        <ExtensionErrorBoundary extensionName={widget.type}>
          <CustomWidget widget={widget} workspace={workspace} onShortcutClick={onShortcutClick} />
        </ExtensionErrorBoundary>
      </div>
    );
  }

  switch (widget.type) {
    case 'header':
      return (
        <div className={`${colClass} mb-2 mt-4 first:mt-0`}>
          <div className="text-lg font-semibold tracking-tight text-foreground">
            {widget.data.text ? decodeHtmlText(widget.data.text) : ''}
          </div>
        </div>
      );

    case 'shortcut': {
      const shortcutName = widget.data.shortcut_name || '';
      const matchedShortcut = workspace.shortcuts.find(
        (sc) => sc.label === shortcutName || sc.link_to === shortcutName
      );
      const shortcutTarget = matchedShortcut?.link_to || shortcutName;
      const isInertPageShortcut =
        matchedShortcut?.type === 'Page' &&
        (!shortcutTarget || !PageRegistry.has(shortcutTarget));
      return (
        <div className={colClass}>
          <Button
            variant="outline"
            disabled={isInertPageShortcut}
            className="w-full h-auto py-6 flex flex-col items-center justify-center gap-3 bg-card hover:bg-accent/50 hover:border-primary/50 transition-all duration-200 border-border group shadow-sm"
            onClick={() => onShortcutClick(shortcutName)}
          >
            <div className="p-3 rounded-full bg-primary/5 text-primary group-hover:bg-primary/10 transition-colors">
              <IconForShortcut name={shortcutName || widget.data.label || ''} />
            </div>
            <span className="text-sm font-medium text-foreground whitespace-normal text-center leading-snug">
              {widget.data.label || shortcutName}
            </span>
          </Button>
        </div>
      );
    }

    case 'card':
      return (
        <div className={colClass}>
          <WorkspaceCard workspace={workspace} widget={widget} />
        </div>
      );

    case 'number_card':
      return (
        <div className={colClass}>
          <NumberCardWidget
            cardName={widget.data.number_card_name || ''}
            label={widget.data.label}
            col={widget.data.col || 4}
          />
        </div>
      );

    case 'chart':
      return (
        <div className={colClass}>
          <ChartWidget
            chartName={widget.data.chart_name || ''}
            col={widget.data.col || 12}
          />
        </div>
      );

    case 'quick_list':
      return (
        <div className={colClass}>
          <WorkspaceQuickList workspace={workspace} widget={widget} />
        </div>
      );

    case 'onboarding':
      return (
        <div className={colClass}>
          <OnboardingWidget
            onboardingName={widget.data.onboarding_name || ''}
            col={widget.data.col || 12}
          />
        </div>
      );

    case 'spacer':
      return <div className={`${colClass} h-6`} />;

    default:
      return null;
  }
};

export function WorkspaceDashboard({ workspace, onShortcutClick }: WorkspaceDashboardProps) {
  return (
    <div className="flex w-full flex-col gap-6 p-4 md:p-6">
      <div className="border-b pb-4">
        <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            {(() => {
              const WorkspaceIcon = resolveLucideIcon(workspace.icon, FileText);
              return <WorkspaceIcon className="size-5" />;
            })()}
          </span>
          <span>{workspace.label}</span>
        </h1>
      </div>

      <div className="grid w-full grid-cols-12 gap-4 md:gap-6">
        {workspace.widgets.map((widget) => (
          <WorkspaceWidgetItem
            key={widget.id}
            widget={widget}
            workspace={workspace}
            onShortcutClick={onShortcutClick}
          />
        ))}
      </div>
    </div>
  );
}