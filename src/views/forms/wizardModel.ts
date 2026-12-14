import type { DocField, Document } from '../../core/types';
import type { FormWizardConfig, FormWizardStep } from '../../core/registry/FormRegistry';
import type { ShellFormWizardConfig } from '../../core/registry/ShellRegistry';
import { evaluateFieldVisibility } from '../../lib/expr/dependsOn';
import { resolveFieldPermission, type PermissionContext } from '../../lib/perm/evaluate';

export interface WizardSection {
  label: string;
  key: string;
  hidden: boolean;
  columns: DocField[][];
}

export interface WizardTab {
  label: string;
  key: string;
  hidden: boolean;
  sections: WizardSection[];
}

export interface ResolvedWizardStep {
  id: string;
  title: string;
  description?: string;
  sections: WizardSection[];
  fieldnames: string[];
  nextLabel?: string;
}

export interface EffectiveWizardConfig {
  steps?: readonly FormWizardStep[];
  autoSplitBy: 'tabs' | 'sections';
  minSteps: number;
  allowSwitchToFullForm: boolean;
  validateOnNext: boolean;
  allowFreeJump: boolean;
  unassignedMandatory: 'last-step' | 'extra-step';
}

const NON_DATA_FIELDTYPES = new Set<DocField['fieldtype']>([
  'Section Break',
  'Column Break',
  'Tab Break',
  'HTML',
]);

/**
 * Determines whether a field passes the client-configured `visibleFields` allowlist.
 * Fields outside the allowlist are skipped UNLESS they are effectively mandatory
 * (`reqd` or `mandatory_depends_on` evaluating truthy), so saves are never blocked.
 */
export function isFieldAllowedByList(
  field: DocField,
  doc: Document,
  visibleFields: ReadonlySet<string> | null | undefined
): boolean {
  if (!visibleFields) return true;
  if (visibleFields.has(field.fieldname)) return true;
  return evaluateFieldVisibility(field, doc).reqd;
}

/**
 * Resolves whether wizard mode should activate and returns normalized config, or `null`.
 * Precedence: component prop > per-DocType FormRegistry config > base app ShellConfig.
 */
export function resolveEffectiveWizardConfig(options: {
  propWizard?: FormWizardConfig | boolean;
  registryWizard?: FormWizardConfig | null;
  shellWizard?: ShellFormWizardConfig;
  isNew: boolean;
}): EffectiveWizardConfig | null {
  const { propWizard, registryWizard, shellWizard, isNew } = options;

  let chosen: FormWizardConfig | null = null;
  let fromShell = false;

  if (propWizard === false) {
    return null;
  } else if (propWizard === true) {
    chosen = { mode: 'always' };
  } else if (propWizard && typeof propWizard === 'object') {
    chosen = propWizard;
  } else if (registryWizard) {
    chosen = registryWizard;
  } else if (shellWizard?.enabled) {
    fromShell = true;
    chosen = {
      mode: shellWizard.mode ?? 'new-only',
      minSteps: shellWizard.minSteps ?? 3,
      autoSplitBy: shellWizard.autoSplitBy ?? 'tabs',
      allowSwitchToFullForm: shellWizard.allowSwitchToFullForm ?? true,
      validateOnNext: shellWizard.validateOnNext ?? true,
    };
  }

  if (!chosen) return null;

  const mode = chosen.mode ?? 'new-only';
  if (mode === 'never') return null;
  if (mode === 'new-only' && !isNew) return null;

  return {
    steps: chosen.steps,
    autoSplitBy: chosen.autoSplitBy ?? 'tabs',
    minSteps: chosen.minSteps ?? (fromShell ? 3 : 2),
    allowSwitchToFullForm: chosen.allowSwitchToFullForm ?? true,
    validateOnNext: chosen.validateOnNext ?? true,
    allowFreeJump: chosen.allowFreeJump ?? !isNew,
    unassignedMandatory: chosen.unassignedMandatory ?? 'last-step',
  };
}

function collectSectionFieldnames(sections: readonly WizardSection[]): string[] {
  const names: string[] = [];
  for (const section of sections) {
    for (const column of section.columns) {
      for (const field of column) {
        names.push(field.fieldname);
      }
    }
  }
  return names;
}

function splitIntoColumns(fields: DocField[]): DocField[][] {
  if (fields.length <= 1) return [fields];
  const midpoint = Math.ceil(fields.length / 2);
  return [fields.slice(0, midpoint), fields.slice(midpoint)];
}

/**
 * Builds resolved multi-step wizard definitions from either explicit `config.steps`
 * or Frappe's existing Tab Break / Section Break metadata.
 */
export function buildWizardSteps(options: {
  tabs: readonly WizardTab[];
  sections: readonly WizardSection[];
  allFields: readonly DocField[];
  doc: Document;
  config: EffectiveWizardConfig;
  overrides?: ReadonlyMap<string, Partial<DocField>>;
  permCtx?: PermissionContext;
  visibleFields?: ReadonlySet<string> | null;
}): ResolvedWizardStep[] {
  const { tabs, sections, allFields, doc, config, overrides, permCtx, visibleFields } = options;

  if (config.steps && config.steps.length > 0) {
    return buildExplicitSteps({
      stepDefs: config.steps,
      tabs,
      allFields,
      doc,
      overrides,
      permCtx,
      visibleFields,
      unassignedMandatory: config.unassignedMandatory,
    });
  }

  const autoSteps = buildAutoSteps(tabs, sections, config.autoSplitBy);
  if (autoSteps.length < config.minSteps) {
    return [];
  }
  return autoSteps;
}

function buildAutoSteps(
  tabs: readonly WizardTab[],
  sections: readonly WizardSection[],
  autoSplitBy: 'tabs' | 'sections'
): ResolvedWizardStep[] {
  if (autoSplitBy !== 'sections' && tabs.length > 0) {
    const steps: ResolvedWizardStep[] = [];
    if (sections.length > 0) {
      steps.push({
        id: 'wizard-overview',
        title: sections[0]?.label || 'Details',
        sections: [...sections],
        fieldnames: collectSectionFieldnames(sections),
      });
    }
    for (const tab of tabs) {
      steps.push({
        id: `wizard-tab-${tab.key}`,
        title: tab.label,
        sections: tab.sections,
        fieldnames: collectSectionFieldnames(tab.sections),
      });
    }
    return steps;
  }

  const allSections: WizardSection[] = [
    ...sections,
    ...tabs.flatMap((t) => t.sections),
  ];

  return allSections.map((section, idx) => ({
    id: `wizard-section-${section.key}`,
    title: section.label || `Step ${idx + 1}`,
    sections: [section],
    fieldnames: collectSectionFieldnames([section]),
  }));
}

function buildExplicitSteps(options: {
  stepDefs: readonly FormWizardStep[];
  tabs: readonly WizardTab[];
  allFields: readonly DocField[];
  doc: Document;
  overrides?: ReadonlyMap<string, Partial<DocField>>;
  permCtx?: PermissionContext;
  visibleFields?: ReadonlySet<string> | null;
  unassignedMandatory: 'last-step' | 'extra-step';
}): ResolvedWizardStep[] {
  const { stepDefs, tabs, allFields, doc, overrides, permCtx, visibleFields, unassignedMandatory } =
    options;

  const fieldByName = new Map(allFields.map((f) => [f.fieldname, f]));
  const isRenderableField = (df: DocField): boolean => {
    if (NON_DATA_FIELDTYPES.has(df.fieldtype)) return false;
    const effective = { ...df, ...(overrides?.get(df.fieldname) ?? {}) };
    if (permCtx && !resolveFieldPermission(effective, permCtx).visible) return false;
    if (evaluateFieldVisibility(effective, doc).hidden) return false;
    return isFieldAllowedByList(effective, doc, visibleFields);
  };

  const assignedFieldnames = new Set<string>();
  const resolved: ResolvedWizardStep[] = [];

  for (const def of stepDefs) {
    if (def.condition && !def.condition(doc)) continue;

    const stepSections: WizardSection[] = [];

    if (def.tabs && def.tabs.length > 0) {
      const wanted = new Set(def.tabs.map((t) => t.toLowerCase()));
      for (const tab of tabs) {
        if (wanted.has(tab.label.toLowerCase()) || wanted.has(tab.key.toLowerCase())) {
          stepSections.push(...tab.sections);
          for (const fn of collectSectionFieldnames(tab.sections)) {
            assignedFieldnames.add(fn);
          }
        }
      }
    }

    if (def.fields && def.fields.length > 0) {
      const stepFields: DocField[] = [];
      for (const fieldname of def.fields) {
        const df = fieldByName.get(fieldname);
        if (!df || assignedFieldnames.has(fieldname) || !isRenderableField(df)) continue;
        assignedFieldnames.add(fieldname);
        stepFields.push(df);
      }
      if (stepFields.length > 0) {
        stepSections.push({
          label: '',
          key: `wizard-fields-${def.id}`,
          hidden: false,
          columns: splitIntoColumns(stepFields),
        });
      }
    }

    const fieldnames = collectSectionFieldnames(stepSections);
    if (fieldnames.length === 0) continue;

    resolved.push({
      id: def.id,
      title: def.title,
      description: def.description,
      sections: stepSections,
      fieldnames,
      nextLabel: def.nextLabel,
    });
  }

  // Safety net: ensure any effectively mandatory field not assigned to an explicit step
  // still renders so the user can always complete and save the document.
  const unassignedReqd: DocField[] = [];
  for (const df of allFields) {
    if (NON_DATA_FIELDTYPES.has(df.fieldtype) || assignedFieldnames.has(df.fieldname)) continue;
    const effective = { ...df, ...(overrides?.get(df.fieldname) ?? {}) };
    if (permCtx) {
      const perm = resolveFieldPermission(effective, permCtx);
      if (!perm.visible || !perm.editable) continue;
    }
    const vis = evaluateFieldVisibility(effective, doc);
    if (vis.hidden || !vis.reqd) continue;
    unassignedReqd.push(df);
  }

  if (unassignedReqd.length > 0) {
    const reqSection: WizardSection = {
      label: unassignedMandatory === 'extra-step' ? '' : 'Required Details',
      key: 'wizard-unassigned-required',
      hidden: false,
      columns: splitIntoColumns(unassignedReqd),
    };
    const reqNames = unassignedReqd.map((f) => f.fieldname);
    if (unassignedMandatory === 'extra-step' || resolved.length === 0) {
      resolved.push({
        id: 'wizard-required-details',
        title: 'Required Details',
        description: 'Complete these remaining mandatory fields before saving.',
        sections: [reqSection],
        fieldnames: reqNames,
      });
    } else {
      const last = resolved[resolved.length - 1];
      last.sections = [...last.sections, reqSection];
      last.fieldnames = [...last.fieldnames, ...reqNames];
    }
  }

  return resolved;
}
