// ReportRegistry — extension overrides for Frappe report views (`/reports/:reportName`).
//
// Resolution follows most-specific-first precedence:
//   per-report override -> global default override -> built-in ReportRunner
//
// Because resolution happens in ReportView (not inside ReportRunner), an override component can
// safely compose `<ReportRunner reportName={reportName} />` without recursion.

import type { ComponentType } from 'react';
import { createSubscribable } from './createSubscribable';

export interface ReportOverrideProps {
  /** Decoded Frappe Report name from `/reports/:reportName`. */
  reportName: string;
}

export type ReportComponent = ComponentType<ReportOverrideProps>;

export interface RegisteredReportComponent {
  component: ReportComponent;
  extensionName: string;
}

const ANONYMOUS = 'unknown extension';

function normalizeKey(name: string): string {
  return name.trim().toLowerCase();
}

class ReportRegistryImpl {
  private byName = new Map<string, RegisteredReportComponent>();
  private byNormalizedName = new Map<string, RegisteredReportComponent>();
  private defaultComponent: RegisteredReportComponent | null = null;
  private subscribable = createSubscribable();

  subscribe = this.subscribable.subscribe;
  getSnapshot = this.subscribable.getSnapshot;

  /** Register a custom component for a specific Frappe Report name. */
  register(reportName: string, component: ReportComponent, extensionName?: string): () => void {
    const key = reportName.trim();
    const normalized = normalizeKey(key);
    const entry: RegisteredReportComponent = {
      component,
      extensionName: extensionName ?? ANONYMOUS,
    };
    this.byName.set(key, entry);
    this.byNormalizedName.set(normalized, entry);
    this.subscribable.notify();

    return () => {
      if (this.byName.get(key) === entry) {
        this.byName.delete(key);
        if (this.byNormalizedName.get(normalized) === entry) {
          this.byNormalizedName.delete(normalized);
        }
        this.subscribable.notify();
      }
    };
  }

  /** Register a fallback component used for every report without a per-report override. */
  registerDefault(component: ReportComponent, extensionName?: string): () => void {
    const entry: RegisteredReportComponent = {
      component,
      extensionName: extensionName ?? ANONYMOUS,
    };
    this.defaultComponent = entry;
    this.subscribable.notify();

    return () => {
      if (this.defaultComponent === entry) {
        this.defaultComponent = null;
        this.subscribable.notify();
      }
    };
  }

  /** Resolve layered override: exact report name -> case-insensitive match -> global default -> null. */
  get(reportName: string): RegisteredReportComponent | null {
    const key = reportName.trim();
    if (!key) return this.defaultComponent;
    return this.byName.get(key) ?? this.byNormalizedName.get(normalizeKey(key)) ?? this.defaultComponent;
  }

  has(reportName: string): boolean {
    return this.get(reportName) !== null;
  }

  getRegisteredReports(): string[] {
    return Array.from(this.byName.keys());
  }

  clear(): void {
    this.byName.clear();
    this.byNormalizedName.clear();
    this.defaultComponent = null;
    this.subscribable.notify();
  }
}

export const ReportRegistry = new ReportRegistryImpl();
