import React, { useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useFormController } from '../../hooks/useFormController';
import { FormStoreProvider } from '../../store/formStore';
import { FieldDispatcher } from '../fields/FieldDispatcher';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '../../components/ui/sheet';
import { useToast } from '../../hooks/use-toast';
import { evaluateFieldVisibility } from '../../lib/expr/dependsOn';
import type { DocField, DocTypeMeta, Document } from '../../core/types';
import type { FormControllerImpl } from '../../controllers/FormController';
import { Save, RotateCcw, ArrowLeft, Settings, AlertCircle, RefreshCw, Paperclip } from 'lucide-react';
import { useDocTypeForm, useFormAttachmentsComponent } from '../../hooks/useRegistry';
import { ExtensionErrorBoundary } from '../../core/registry/ExtensionErrorBoundary';
import { DocumentAttachments } from '../../components/docinfo/DocumentAttachments';

export interface SingleDocTypeProps {
    doctype?: string;
    onClose?: () => void;
}

/**
 * SingleDocType - Dedicated SMVC-based renderer for Frappe Single DocTypes
 * Handles singleton configuration and settings documents (e.g. System Settings, Website Settings)
 */
export const SingleDocType: React.FC<SingleDocTypeProps> = ({
    doctype: propDoctype,
    onClose,
}) => {
    const params = useParams<{ doctype: string }>();
    const doctype = propDoctype || params.doctype || '';
    const CustomForm = useDocTypeForm(doctype);

    if (CustomForm) {
        return (
            <ExtensionErrorBoundary extensionName={doctype}>
                <CustomForm doctype={doctype} name={doctype} onClose={onClose} />
            </ExtensionErrorBoundary>
        );
    }

    return <DefaultSingleDocType doctype={doctype} onClose={onClose} />;
};

const DefaultSingleDocType: React.FC<{ doctype: string; onClose?: () => void }> = ({
    doctype,
    onClose,
}) => {
    const navigate = useNavigate();
    const { toast } = useToast();
    const [loadError, setLoadError] = React.useState<string | null>(null);
    const [attachmentsOpen, setAttachmentsOpen] = React.useState(false);
    const registeredAttachments = useFormAttachmentsComponent(doctype);
    const AttachmentsComponent = registeredAttachments?.component ?? DocumentAttachments;
    const attachmentsExtensionName = registeredAttachments?.extensionName ?? 'attachments';

    const {
        frm,
        store,
        doc,
        docinfo,
        meta,
        isLoading,
        isSaving,
        isDirty,
        errors,
        save,
        reload,
        refreshDocInfo,
        setValue,
    } = useFormController({
        doctype,
        name: doctype,
        onSave: () => {
            toast({
                title: 'Saved',
                description: `${doctype} updated successfully`,
            });
        },
        onError: (error) => {
            const msg = error.message || `Failed to save ${doctype}`;
            setLoadError(msg);
            toast({
                title: 'Error',
                description: msg,
                variant: 'destructive',
            });
        },
    });

    const handleSave = useCallback(async () => {
        try {
            await save('Save');
        } catch {
            // Error already toasted by useFormController onError
        }
    }, [save]);

    const handleReload = useCallback(async () => {
        try {
            await reload();
            toast({
                title: 'Reloaded',
                description: `${doctype} reloaded to latest saved values`,
            });
        } catch {
            toast({
                title: 'Error',
                description: `Failed to reload ${doctype}`,
                variant: 'destructive',
            });
        }
    }, [reload, doctype, toast]);

    const isReadOnlySingle = Boolean(
        meta &&
            (meta.is_virtual ||
                meta.hide_toolbar ||
                (Array.isArray(meta.permissions) &&
                    meta.permissions.length > 0 &&
                    !meta.permissions.some((p) => Boolean(p.write))))
    );

    // Keyboard shortcut: Cmd+S / Ctrl+S to save (disabled on read-only/virtual singles)
    useEffect(() => {
        if (isReadOnlySingle) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                if (!isSaving) {
                    handleSave();
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [handleSave, isSaving, isReadOnlySingle]);

    if (isLoading) {
        return <SingleDocTypeSkeleton doctype={doctype} />;
    }

    if (!meta || !doc) {
        return (
            <div className="w-full p-6 max-w-4xl mx-auto">
                <Card className="border-destructive/30 shadow-sm">
                    <CardHeader className="text-center pb-2">
                        <AlertCircle className="w-10 h-10 text-destructive mx-auto mb-2" />
                        <CardTitle className="text-xl">Failed to load {doctype}</CardTitle>
                        <CardDescription>
                            {loadError || 'The Single DocType could not be retrieved from the server.'}
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="flex justify-center gap-3 pt-4">
                        <Button variant="outline" onClick={() => navigate(-1)}>
                            <ArrowLeft className="w-4 h-4 mr-2" /> Go Back
                        </Button>
                        <Button onClick={handleReload}>
                            <RotateCcw className="w-4 h-4 mr-2" /> Retry
                        </Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    const hasErrors = Object.keys(errors).length > 0;

    return (
        <FormStoreProvider value={store!}>
            <div className="min-h-screen bg-background">
                <div className="w-full p-4 md:p-6 space-y-6">
                    {/* Header */}
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b pb-4">
                        <div className="space-y-1">
                            <div className="flex items-center gap-2.5 flex-wrap">
                                <div className="p-2 rounded-lg bg-primary/10 text-primary">
                                    <Settings className="w-5 h-5" />
                                </div>
                                <h1 className="text-2xl font-bold tracking-tight text-foreground">
                                    {meta.name}
                                </h1>
                                <Badge variant="secondary" className="font-medium text-xs">
                                    {isReadOnlySingle ? 'Read-Only Single' : 'Single DocType'}
                                </Badge>
                                {meta.module && (
                                    <Badge variant="outline" className="text-muted-foreground text-xs">
                                        {meta.module}
                                    </Badge>
                                )}
                            </div>
                            <p className="text-sm text-muted-foreground">
                                {isReadOnlySingle
                                    ? `Read-only live view for ${meta.name}`
                                    : `Configure system-wide singleton settings for ${meta.name}`}
                                {!isReadOnlySingle && isDirty && (
                                    <span className="inline-flex items-center gap-1 text-warning font-medium ml-2 text-xs">
                                        ● Unsaved changes
                                    </span>
                                )}
                            </p>
                        </div>

                        <div className="flex items-center gap-2.5 flex-wrap">
                            {onClose ? (
                                <Button variant="outline" size="sm" onClick={onClose}>
                                    Close
                                </Button>
                            ) : (
                                <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
                                    <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
                                </Button>
                            )}

                            {!meta.is_virtual && (
                                <Button
                                    type="button"
                                    variant={attachmentsOpen ? 'secondary' : 'outline'}
                                    size="sm"
                                    onClick={() => setAttachmentsOpen(true)}
                                    className="gap-1.5"
                                >
                                    <Paperclip className="w-4 h-4" />
                                    <span>Attachments</span>
                                    {(docinfo?.attachments?.length ?? 0) > 0 && (
                                        <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
                                            {docinfo?.attachments?.length}
                                        </Badge>
                                    )}
                                </Button>
                            )}

                            {isReadOnlySingle ? (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={handleReload}
                                    disabled={isSaving}
                                    title="Refresh from server"
                                >
                                    <RefreshCw className="w-4 h-4 mr-1.5" /> Refresh
                                </Button>
                            ) : (
                                <>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={handleReload}
                                        disabled={isSaving}
                                        title="Discard unsaved changes and reload from server"
                                    >
                                        <RotateCcw className="w-4 h-4 mr-1.5" /> Discard
                                    </Button>

                                    <Button
                                        size="sm"
                                        onClick={handleSave}
                                        disabled={isSaving}
                                        className={isDirty ? 'bg-primary shadow-sm' : ''}
                                    >
                                        <Save className="w-4 h-4 mr-1.5" />
                                        {isSaving ? 'Saving...' : isDirty ? 'Save Changes' : 'Saved'}
                                    </Button>
                                </>
                            )}
                        </div>
                    </div>

                    {/* Validation Error Banner */}
                    {hasErrors && (
                        <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm flex items-start gap-3 animate-in fade-in">
                            <AlertCircle className="w-5 h-5 mt-0.5 shrink-0" />
                            <div>
                                <p className="font-medium">Please correct the following errors before saving:</p>
                                <ul className="list-disc list-inside mt-1 space-y-0.5 text-xs">
                                    {Object.entries(errors).map(([field, err]) => (
                                        <li key={field}>{err}</li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                    )}

                    {/* Settings Form Body */}
                    <Card className="border shadow-sm">
                        <CardContent className="p-6">
                            <form
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    handleSave();
                                }}
                                className="space-y-6"
                            >
                                <SingleFormContent
                                    meta={meta}
                                    doc={doc}
                                    errors={errors}
                                    setValue={setValue}
                                    doctype={doctype}
                                    frm={frm}
                                    readOnly={isReadOnlySingle}
                                />

                                {/* Bottom Action Row (hidden on read-only/virtual singles) */}
                                {!isReadOnlySingle && (
                                    <div className="flex justify-between items-center pt-6 border-t border-border mt-8">
                                        <div className="text-xs text-muted-foreground">
                                            Press <kbd className="px-1.5 py-0.5 rounded bg-muted border font-mono">⌘S</kbd> / <kbd className="px-1.5 py-0.5 rounded bg-muted border font-mono">Ctrl+S</kbd> to save
                                        </div>
                                        <div className="flex gap-2">
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={handleReload}
                                                disabled={isSaving || !isDirty}
                                            >
                                                Reset
                                            </Button>
                                            <Button
                                                type="submit"
                                                size="sm"
                                                disabled={isSaving}
                                            >
                                                <Save className="w-4 h-4 mr-1.5" />
                                                {isSaving ? 'Saving...' : 'Save Settings'}
                                            </Button>
                                        </div>
                                    </div>
                                )}
                            </form>
                        </CardContent>
                    </Card>

                    {!meta.is_virtual && (
                        <Sheet open={attachmentsOpen} onOpenChange={setAttachmentsOpen}>
                            <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
                                <SheetHeader className="pb-4">
                                    <SheetTitle>{meta.name} Attachments</SheetTitle>
                                    <SheetDescription>
                                        Upload, preview, and manage files attached to {meta.name}.
                                    </SheetDescription>
                                </SheetHeader>
                                <ExtensionErrorBoundary extensionName={attachmentsExtensionName}>
                                    <AttachmentsComponent
                                        doctype={doctype}
                                        name={doctype}
                                        attachments={docinfo?.attachments}
                                        meta={meta}
                                        readOnly={isReadOnlySingle}
                                        onRefresh={refreshDocInfo}
                                    />
                                </ExtensionErrorBoundary>
                            </SheetContent>
                        </Sheet>
                    )}
                </div>
            </div>
        </FormStoreProvider>
    );
};

// ============================================================================
// Layout Structure & Content
// ============================================================================

interface FormSection {
    label: string;
    key: string;
    hidden: boolean;
    columns: DocField[][];
}

interface FormTab {
    label: string;
    key: string;
    hidden: boolean;
    sections: FormSection[];
}

interface FieldContext {
    doc: Document;
    errors: Record<string, string>;
    setValue: (fieldname: string, value: unknown) => void;
    doctype: string;
    frm: FormControllerImpl | null;
    readOnly?: boolean;
}

interface SingleFormContentProps extends FieldContext {
    meta: DocTypeMeta;
}

const SinglePlainFields: React.FC<FieldContext & { fields: DocField[] }> = ({
    fields,
    doc,
    errors,
    setValue,
    doctype,
    frm,
    readOnly,
}) => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {fields.map((field) => (
            <FieldDispatcher
                key={field.fieldname}
                field={field}
                value={doc[field.fieldname]}
                onChange={(value) => setValue(field.fieldname, value)}
                doctype={doctype}
                error={errors[field.fieldname]}
                frm={frm}
                doc={doc}
                disabled={readOnly}
            />
        ))}
    </div>
);

const SingleTabbedSections: React.FC<FieldContext & { tabs: FormTab[] }> = ({ tabs, ...ctx }) => {
    const [selected, setSelected] = React.useState(() => tabs[0]?.key || '');

    const active = tabs.some((tab) => tab.key === selected) ? selected : tabs[0]?.key;

    return (
        <div className="w-full space-y-6">
            <div className="w-full flex border-b gap-1 overflow-x-auto" role="tablist">
                {tabs.map((tab) => {
                    const isActive = active === tab.key;
                    return (
                        <button
                            key={tab.key}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            onClick={() => setSelected(tab.key)}
                            className={`shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium transition-all cursor-pointer ${
                                isActive
                                    ? 'border-primary text-primary font-semibold'
                                    : 'border-transparent text-muted-foreground hover:text-foreground hover:border-muted'
                            }`}
                        >
                            {tab.label}
                        </button>
                    );
                })}
            </div>
            {tabs.map((tab) =>
                active === tab.key ? (
                    <div
                        key={tab.key}
                        role="tabpanel"
                        className="space-y-6 mt-6 focus-visible:outline-none animate-in fade-in duration-150"
                    >
                        {tab.sections.map((section) => (
                            <SingleSectionRenderer key={section.key} section={section} {...ctx} />
                        ))}
                    </div>
                ) : null
            )}
        </div>
    );
};

const SingleSectionRenderer: React.FC<FieldContext & { section: FormSection }> = ({
    section,
    doc,
    errors,
    setValue,
    doctype,
    frm,
    readOnly,
}) => {
    const gridCols =
        section.columns.length === 1
            ? 'grid-cols-1'
            : section.columns.length === 2
            ? 'grid-cols-1 md:grid-cols-2'
            : section.columns.length === 3
            ? 'grid-cols-1 md:grid-cols-3'
            : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-4';

    const content = (
        <div className={`grid gap-5 ${gridCols}`}>
            {section.columns.map((column, colIndex) => (
                <div key={colIndex} className="space-y-4">
                    {column.map((field) => (
                        <FieldDispatcher
                            key={field.fieldname}
                            field={field}
                            value={doc[field.fieldname]}
                            onChange={(value) => setValue(field.fieldname, value)}
                            doctype={doctype}
                            error={errors[field.fieldname]}
                            frm={frm}
                            doc={doc}
                            disabled={readOnly}
                        />
                    ))}
                </div>
            ))}
        </div>
    );

    if (!section.label) {
        return <div className="space-y-4">{content}</div>;
    }

    return (
        <div className="space-y-4 pt-2">
            <h3 className="text-base font-semibold tracking-tight text-foreground border-b pb-2">
                {section.label}
            </h3>
            <div className="pt-1">{content}</div>
        </div>
    );
};

const SingleFormContent: React.FC<SingleFormContentProps> = ({ meta, ...ctx }) => {
    const { doc } = ctx;
    const { tabs, sections, fields } = React.useMemo(
        () => groupFieldsByStructure(meta.fields, doc),
        [meta.fields, doc]
    );

    const leadingFields = fields.length > 0 && <SinglePlainFields fields={fields} {...ctx} />;

    const renderedSections = sections.map((section) => (
        <SingleSectionRenderer key={section.key} section={section} {...ctx} />
    ));

    if (tabs.length > 0) {
        return (
            <div className="space-y-6">
                {leadingFields}
                {renderedSections}
                <SingleTabbedSections tabs={tabs} {...ctx} />
            </div>
        );
    }

    if (sections.length > 0) {
        return (
            <div className="space-y-6">
                {leadingFields}
                {renderedSections}
            </div>
        );
    }

    return <SinglePlainFields fields={fields} {...ctx} />;
};

// ============================================================================
// Layout Helpers
// ============================================================================

function pruneSections(sections: FormSection[]): FormSection[] {
    return sections
        .filter((section) => !section.hidden)
        .map((section) => ({ ...section, columns: section.columns.filter((column) => column.length > 0) }))
        .filter((section) => section.columns.length > 0);
}

function groupFieldsByStructure(fields: DocField[], doc: Document) {
    const tabs: FormTab[] = [];
    const sections: FormSection[] = [];
    const leadingFields: DocField[] = [];

    let currentTab: FormTab | null = null;
    let currentSection: FormSection | null = null;
    let currentColumnIndex = 0;
    let breakCount = 0;

    const flushSection = () => {
        if (!currentSection) return;
        if (currentTab) currentTab.sections.push(currentSection);
        else sections.push(currentSection);
        currentSection = null;
    };

    for (const field of fields) {
        if (field.fieldtype === 'Tab Break') {
            flushSection();
            if (currentTab) tabs.push(currentTab);
            currentTab = {
                label: field.label || 'General',
                key: field.fieldname || `tab-${breakCount++}`,
                hidden: evaluateFieldVisibility(field, doc).hidden,
                sections: [],
            };
            currentColumnIndex = 0;
        } else if (field.fieldtype === 'Section Break') {
            flushSection();
            currentSection = {
                label: field.label || '',
                key: field.fieldname || `section-${breakCount++}`,
                hidden: evaluateFieldVisibility(field, doc).hidden,
                columns: [[]],
            };
            currentColumnIndex = 0;
        } else if (field.fieldtype === 'Column Break') {
            if (currentSection) {
                currentColumnIndex++;
                if (!currentSection.columns[currentColumnIndex]) {
                    currentSection.columns[currentColumnIndex] = [];
                }
            }
        } else if (!field.hidden && field.fieldtype !== 'HTML') {
            if (currentSection) {
                if (!currentSection.columns[currentColumnIndex]) {
                    currentSection.columns[currentColumnIndex] = [];
                }
                currentSection.columns[currentColumnIndex].push(field);
            } else if (currentTab) {
                if (currentTab.sections.length === 0) {
                    currentTab.sections.push({ label: '', key: `${currentTab.key}-implicit`, hidden: false, columns: [[]] });
                }
                const lastSection = currentTab.sections[currentTab.sections.length - 1];
                lastSection.columns[0].push(field);
            } else {
                leadingFields.push(field);
            }
        }
    }

    flushSection();
    if (currentTab) tabs.push(currentTab);

    return {
        tabs: tabs
            .filter((tab) => !tab.hidden)
            .map((tab) => ({ ...tab, sections: pruneSections(tab.sections) }))
            .filter((tab) => tab.sections.length > 0),
        sections: pruneSections(sections),
        fields: leadingFields,
    };
}

// ============================================================================
// Loading Skeleton
// ============================================================================

const SingleDocTypeSkeleton: React.FC<{ doctype: string }> = ({ doctype }) => (
    <div className="min-h-screen bg-background">
        <div className="container max-w-6xl mx-auto p-6 space-y-6">
            <div className="animate-pulse space-y-4 border-b pb-4">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-muted rounded-lg" />
                    <div className="space-y-2">
                        <div className="h-6 bg-muted rounded w-48" />
                        <div className="h-4 bg-muted rounded w-64" />
                    </div>
                </div>
            </div>
            <Card className="border shadow-sm">
                <CardContent className="p-6 space-y-6">
                    <div className="flex gap-4 border-b pb-2">
                        <div className="h-8 bg-muted rounded w-24" />
                        <div className="h-8 bg-muted rounded w-24" />
                        <div className="h-8 bg-muted rounded w-24" />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {[...Array(6)].map((_, i) => (
                            <div key={i} className="space-y-2">
                                <div className="h-4 bg-muted rounded w-1/3" />
                                <div className="h-10 bg-muted rounded w-full" />
                            </div>
                        ))}
                    </div>
                </CardContent>
            </Card>
        </div>
    </div>
);

export default SingleDocType;
