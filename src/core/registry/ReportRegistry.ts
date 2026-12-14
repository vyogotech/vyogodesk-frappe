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

interface StoredReportEntry {
  name: string;
  entry: RegisteredReportComponent;
}

const ANONYMOUS = 'unknown extension';

function normalizeKey(name: string): string {
  return name.trim().toLowerCase();
}

class ReportRegistryImpl {
  private byNormalizedName = new Map<string, StoredReportEntry>();
  private defaultComponent: RegisteredReportComponent | null = null;
  private subscribable = createSubscribable();

  subscribe = this.subscribable.subscribe;
  getSnapshot = this.subscribable.getSnapshot;

  /** Register a custom component for a specific Frappe Report name. */
  register(reportName: string, component: ReportComponent, extensionName?: string): () => void {
    const key = reportName.trim();
    if (!key) {
      console.warn('[ReportRegistry] Ignoring empty report name registration.');
      return () => {};
    }
    const normalized = normalizeKey(key);
    const entry: RegisteredReportComponent = {
      component,
      extensionName: extensionName ?? ANONYMOUS,
    };
    this.byNormalizedName.set(normalized, { name: key, entry });
    this.subscribable.notify();

    return () => {
      if (this.byNormalizedName.get(normalized)?.entry === entry) {
        this.byNormalizedName.delete(normalized);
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

  /** Resolve layered override: per-report (case-insensitive) -> global default -> null. */
  get(reportName: string): RegisteredReportComponent | null {
    const key = reportName.trim();
    if (!key) return this.defaultComponent;
    return this.byNormalizedName.get(normalizeKey(key))?.entry ?? this.defaultComponent;
  }

  has(reportName: string): boolean {
    return this.get(reportName) !== null;
  }

  /** True when a specific per-report override (not just `registerDefault`) is registered. */
  hasExplicit(reportName: string): boolean {
    const key = reportName.trim();
    return Boolean(key) && this.byNormalizedName.has(normalizeKey(key));
  }

  getRegisteredReports(): string[] {
    return Array.from(this.byNormalizedName.values(), (stored) => stored.name);
  }

  clear(): void {
    this.byNormalizedName.clear();
    this.defaultComponent = null;
    this.subscribable.notify();
  }
}

export const ReportRegistry = new ReportRegistryImpl();
