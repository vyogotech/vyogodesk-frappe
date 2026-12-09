import React from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useFormController } from '../../hooks/useFormController';
import {
    useDocTypeDefaultView,
    useDocTypeForm,
    useFormButtons,
    useFormSidebarComponent,
    useFormSlot,
} from '../../hooks/useRegistry';
import { ExtensionErrorBoundary } from '../../core/registry/ExtensionErrorBoundary';
import type { FormButton, FormSlotName } from '../../core/registry/FormRegistry';
import { FieldDispatcher } from '../fields/FieldDispatcher';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '../../components/ui/sheet';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../../components/ui/accordion';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { ChevronDown, Info, LayoutDashboard, Paperclip } from 'lucide-react';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from '../../components/ui/alert-dialog';
import { useToast } from '../../hooks/use-toast';
import { evaluateFieldVisibility } from '../../lib/expr/dependsOn';
import type { DocField, DocTypeMeta, Document } from '../../core/types';
import { FormStoreProvider } from '../../store/formStore';
import { EventBus } from '../../core/eventbus/EventBus';
import { getFrappeClient } from '../../lib/api/client';
import { createPromptNameField, requiresPromptName } from '../../lib/frappe/naming';
import type { FormControllerImpl } from '../../controllers/FormController';
import { SingleDocType } from '../single';
import { DocInfoSidebar, type DocInfoSidebarTab } from '../../components/docinfo/DocInfoSidebar';

/**
 * SmartForm - SMVC-based dynamic form component
 * Automatically uses custom DocType forms if registered
 */
export interface SmartFormProps {
    doctype?: string;
    name?: string;
    prefill?: Record<string, unknown>;
    onSave?: (doc: Document) => void;
    onClose?: () => void;
}

const SmartForm: React.FC<SmartFormProps> = ({
    doctype: propDoctype,
    name: propName,
    prefill,
    onSave,
    onClose,
}) => {
    const params = useParams<{ doctype: string; name?: string }>();
    const doctype = propDoctype || params.doctype;
    const name = propName || params.name;
    const navigate = useNavigate();

    const CustomForm = useDocTypeForm(doctype);
    const defaultView = useDocTypeDefaultView(doctype);

    if (CustomForm) {
        return (
            <ExtensionErrorBoundary extensionName={doctype!}>
                <CustomForm doctype={doctype!} name={name} onClose={onClose} />
            </ExtensionErrorBoundary>
        );
    }

    if (defaultView === 'hidden') {
        return (
            <div className="p-6">
                <Card>
                    <CardHeader>
                        <CardTitle>{doctype}</CardTitle>
                        <CardDescription>Not available in default view</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <p className="text-sm text-muted-foreground mb-4">
                            The default form view for {doctype} has been disabled.
                        </p>
                        <Button variant="outline" size="sm" onClick={() => (onClose ? onClose() : navigate(-1))}>
                            {onClose ? 'Close' : 'Go Back'}
                        </Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    // Use default dynamic form
    return (
        <DefaultForm
            doctype={doctype!}
            name={name}
            prefill={prefill}
            onSave={onSave}
            onClose={onClose}
            readOnly={defaultView === 'readonly'}
        />
    );
};

interface DefaultFormProps {
    doctype: string;
    name?: string;
    prefill?: Record<string, unknown>;
    onSave?: (doc: Document) => void;
    onClose?: () => void;
    readOnly?: boolean;
}

const DefaultForm: React.FC<DefaultFormProps> = ({
    doctype,
    name,
    prefill: propPrefill,
    onSave: onSavedProp,
    onClose,
    readOnly = false,
}) => {
    const navigate = useNavigate();
    const location = useLocation();
    const { toast } = useToast();
    const isNew = !name || name === 'new' || name.startsWith('new-');
    const [loadError, setLoadError] = React.useState<string | null>(null);
    const [detailsPanelOpen, setDetailsPanelOpen] = React.useState<boolean>(() => !onClose);
    const [detailsSheetOpen, setDetailsSheetOpen] = React.useState<boolean>(false);
    const [detailsTab, setDetailsTab] = React.useState<DocInfoSidebarTab>('attachments');
    const customButtons = useFormButtons(doctype);
    const beforeFieldsSlots = useFormSlot(doctype, 'before-fields');
    const afterFieldsSlots = useFormSlot(doctype, 'after-fields');
    const sidebarSlots = useFormSlot(doctype, 'sidebar');
    const registeredSidebar = useFormSidebarComponent(doctype);
    const SidebarComponent = registeredSidebar?.component ?? DocInfoSidebar;
    const sidebarExtensionName = registeredSidebar?.extensionName ?? 'form-sidebar';

    const prefill = propPrefill ?? location.state?.prefill;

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
        intro,
        saveDisabled,
        save,
        refreshDocInfo,
        setValue,
    } = useFormController({
        doctype,
        name,
        prefill,
        onSave: (savedDoc) => {
            toast({
                title: 'Success',
                description: `${doctype} ${isNew ? 'created' : 'updated'} successfully`,
            });
            onSavedProp?.(savedDoc);
            if (onClose) onClose();
            else if (!onSavedProp) navigate(`/doctype/${doctype}`);
        },
        onError: (error) => {
            const msg = error.message || `Failed to ${isNew ? 'create' : 'update'} ${doctype}`;
            setLoadError(msg);
            toast({
                title: 'Error',
                description: msg,
                variant: 'destructive',
            });
        },
    });

    if (isLoading) {
        return <FormSkeleton />;
    }

    if (meta && meta.issingle) {
        return <SingleDocType doctype={doctype} onClose={onClose} />;
    }

    if (!meta || !doc) {
        return (
            <div className="p-6">
                <Card>
                    <CardContent className="pt-6">
                        <div className="text-center text-destructive">
                            <p className="font-semibold text-lg mb-2">Failed to load form</p>
                            {loadError && <p className="text-muted-foreground mb-4">{loadError}</p>}
                            <Button onClick={() => navigate(-1)} className="mt-4">
                                Go Back
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            </div>
        );
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        e.stopPropagation();
        try {
            await save('Save');
        } catch {
            // useFormController's onError already surfaced this as a toast; rethrowing here just
            // produced an "Uncaught (in promise)" console error on every failed/invalid save.
        }
    };

    const docstatus = doc.docstatus ?? 0;
    const isSubmittable = !!meta.is_submittable;
    const canSubmit = !readOnly && isSubmittable && docstatus === 0 && !isNew;
    const canCancelDoc = !readOnly && isSubmittable && docstatus === 1;
    const canAmend = !readOnly && isSubmittable && docstatus === 2;
    const isEditable = !readOnly && docstatus === 0;
    const attachmentCount = docinfo?.attachments?.length ?? 0;
    const showInlineDocInfo = !isNew && !onClose && detailsPanelOpen;
    const hasSidebar = sidebarSlots.length > 0 || showInlineDocInfo;

    const handleToggleAttachments = () => {
        if (onClose) {
            setDetailsTab('attachments');
            setDetailsSheetOpen(true);
            return;
        }
        if (detailsPanelOpen && detailsTab === 'attachments') {
            setDetailsPanelOpen(false);
        } else {
            setDetailsTab('attachments');
            setDetailsPanelOpen(true);
        }
    };

    const visibleCustomButtons = frm
        ? customButtons.filter((button) => (button.condition ? button.condition(frm) : true))
        : [];
    const ungroupedButtons = visibleCustomButtons.filter((button) => !button.group);
    const groupedButtons = new Map<string, FormButton[]>();
    for (const button of visibleCustomButtons) {
        if (!button.group) continue;
        const list = groupedButtons.get(button.group) ?? [];
        list.push(button);
        groupedButtons.set(button.group, list);
    }

    const handleSubmitDoc = async () => {
        try {
            await save('Submit');
        } catch {
            // onError already toasted — nothing further to do here
        }
    };

    const handleCancelDoc = async () => {
        try {
            await frm?.cancel();
            toast({ title: 'Cancelled', description: `${doctype} ${name} has been cancelled.` });
        } catch (error) {
            const msg = error instanceof Error ? error.message : 'Failed to cancel';
            toast({ title: 'Error', description: msg, variant: 'destructive' });
        }
    };

    const handleDelete = async () => {
        try {
            await getFrappeClient().deleteDoc(doctype, name!);
            EventBus.emit('doc:deleted', { doctype, name: name! });
            toast({ title: 'Deleted', description: `${doctype} ${name} has been deleted.` });
            navigate(`/doctype/${doctype}`);
        } catch (error) {
            const msg = error instanceof Error ? error.message : 'Failed to delete';
            toast({ title: 'Error', description: msg, variant: 'destructive' });
        }
    };

    const handleAmend = async () => {
        try {
            const amended = { ...doc, name: '', docstatus: 0 as const, amended_from: doc.name, __islocal: 1 as const };
            const { doc: newDoc } = await getFrappeClient().saveDoc(amended, 'Save');
            toast({ title: 'Amended', description: `Created ${newDoc.name} from ${doc.name}.` });
            navigate(`/doctype/${doctype}/${newDoc.name}`);
        } catch (error) {
            const msg = error instanceof Error ? error.message : 'Failed to amend';
            toast({ title: 'Error', description: msg, variant: 'destructive' });
        }
    };

    return (
        <FormStoreProvider value={store!}>
            <div className="min-h-screen bg-background">
                <div className="container max-w-7xl mx-auto p-6 space-y-6">
                    {/* Header */}
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                        <div className="space-y-1">
                            <h1 className="text-2xl font-semibold tracking-tight">
                                {isNew ? `New ${doctype}` : `Edit ${doctype}`}
                            </h1>
                            <p className="text-sm text-muted-foreground">
                                {isNew ? `Create a new ${doctype.toLowerCase()} record` : `Modify ${doctype.toLowerCase()} details`}
                                {isDirty && <span className="text-warning ml-2">(unsaved changes)</span>}
                                {isSubmittable && !isNew && (
                                    <span className="ml-2 font-medium">
                                        {docstatus === 0 ? '· Draft' : docstatus === 1 ? '· Submitted' : '· Cancelled'}
                                    </span>
                                )}
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button variant="outline" size="sm" onClick={() => onClose ? onClose() : navigate(`/doctype/${doctype}`)}>
                                {onClose ? 'Close' : '← Back to List'}
                            </Button>
                            {onClose && !isNew && (
                                <Button variant="outline" size="sm" onClick={() => window.open(`/doctype/${doctype}/${name}`, '_blank')}>
                                    Open Full View
                                </Button>
                            )}
                            {!isNew && (
                                <Button variant="outline" size="sm" onClick={() => window.open(`/doctype/${doctype}/print/${name}`, '_blank')}>
                                    Print
                                </Button>
                            )}
                            {!isNew && name && (
                                <Button
                                    type="button"
                                    variant={(!onClose && detailsPanelOpen) || detailsSheetOpen ? 'secondary' : 'outline'}
                                    size="sm"
                                    onClick={handleToggleAttachments}
                                    className="gap-1.5"
                                >
                                    <Paperclip className="size-3.5" />
                                    <span>Attachments</span>
                                    {attachmentCount > 0 && (
                                        <Badge
                                            variant="secondary"
                                            className="ml-0.5 h-5 px-1.5 text-[11px] tabular-nums"
                                        >
                                            {attachmentCount}
                                        </Badge>
                                    )}
                                </Button>
                            )}
                            {frm && ungroupedButtons.map((button, index) => (
                                <Button
                                    key={`ext-btn-${button.label}-${index}`}
                                    variant="outline"
                                    size="sm"
                                    onClick={() => button.onClick(frm)}
                                >
                                    {button.label}
                                </Button>
                            ))}
                            {frm && Array.from(groupedButtons.entries()).map(([groupName, buttons]) => (
                                <DropdownMenu key={`ext-group-${groupName}`}>
                                    <DropdownMenuTrigger asChild>
                                        <Button variant="outline" size="sm">
                                            {groupName}
                                            <ChevronDown className="ml-1.5 h-3.5 w-3.5" />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                        {buttons.map((button, index) => (
                                            <DropdownMenuItem
                                                key={`${groupName}-${button.label}-${index}`}
                                                onClick={() => button.onClick(frm)}
                                            >
                                                {button.label}
                                            </DropdownMenuItem>
                                        ))}
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            ))}
                            {doctype === 'Dashboard' && !isNew && name && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => navigate(`/dashboard/${encodeURIComponent(name)}`)}
                                    className="gap-1.5"
                                >
                                    <LayoutDashboard className="size-3.5" />
                                    Show Dashboard
                                </Button>
                            )}
                            {!readOnly && !isNew && !canAmend && (
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="outline" size="sm" disabled={isSaving}>
                                            Delete
                                        </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Delete {doctype} {name}?</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                This cannot be undone. This will permanently delete this {doctype.toLowerCase()} record.
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                                            <AlertDialogAction onClick={handleDelete}>Delete</AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            )}
                            {canAmend && (
                                <Button size="sm" onClick={handleAmend} disabled={isSaving}>
                                    Amend
                                </Button>
                            )}
                            {canCancelDoc && (
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="outline" size="sm" disabled={isSaving}>
                                            Cancel Document
                                        </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Cancel {doctype} {name}?</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                This will cancel the submitted document. You can amend it afterward to create a new draft.
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Back</AlertDialogCancel>
                                            <AlertDialogAction onClick={handleCancelDoc}>Cancel Document</AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            )}
                            {isEditable && (
                                <Button size="sm" onClick={handleSubmit} disabled={isSaving || saveDisabled}>
                                    {isSaving ? 'Saving...' : isNew ? 'Create' : 'Update'}
                                </Button>
                            )}
                            {canSubmit && (
                                <Button onClick={handleSubmitDoc} variant="default" size="sm">
                                    Submit
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* Optional Desk frm.set_intro() / dashboard.set_headline() banner */}
                    {intro?.message && (
                        <Alert
                            variant={intro.color === 'red' || intro.color === 'error' ? 'destructive' : 'default'}
                            className="bg-muted/40"
                        >
                            <Info className="size-4" />
                            <AlertDescription>{intro.message}</AlertDescription>
                        </Alert>
                    )}

                    {/* Form */}
                    <div className={hasSidebar ? 'grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_310px] gap-6 items-start' : undefined}>
                        <div className="min-w-0">
                            <Card className="border-0 shadow-sm">
                                <CardHeader className="space-y-1 pb-4">
                                    <CardTitle className="text-lg font-medium">
                                        {isNew ? `New ${doctype}` : name}
                                    </CardTitle>
                                    <CardDescription className="text-sm">
                                        {isNew ? 'Fill in the details below' : 'Update the fields you want to modify'}
                                    </CardDescription>
                                </CardHeader>
                                <CardContent className="pt-0">
                                    <form onSubmit={handleSubmit} className="space-y-6">
                                        {beforeFieldsSlots.length > 0 && (
                                            <div className="space-y-4">
                                                {beforeFieldsSlots.map((node, i) => (
                                                    <ExtensionErrorBoundary key={`before-fields-${i}`} extensionName={doctype}>
                                                        {node}
                                                    </ExtensionErrorBoundary>
                                                ))}
                                            </div>
                                        )}

                                        {isNew && requiresPromptName(meta) && (
                                            <div className="max-w-md">
                                                <FieldDispatcher
                                                    field={createPromptNameField(meta)}
                                                    value={doc.__newname}
                                                    onChange={(value) => setValue('__newname', value)}
                                                    doctype={doctype}
                                                    error={errors.__newname}
                                                    frm={frm}
                                                    doc={doc}
                                                    disabled={readOnly}
                                                />
                                            </div>
                                        )}

                                        <FormContent
                                            meta={meta}
                                            doc={doc}
                                            errors={errors}
                                            setValue={setValue}
                                            doctype={doctype}
                                            frm={frm}
                                            readOnly={readOnly || docstatus !== 0}
                                        />

                                        {afterFieldsSlots.length > 0 && (
                                            <div className="space-y-4">
                                                {afterFieldsSlots.map((node, i) => (
                                                    <ExtensionErrorBoundary key={`after-fields-${i}`} extensionName={doctype}>
                                                        {node}
                                                    </ExtensionErrorBoundary>
                                                ))}
                                            </div>
                                        )}

                                        {/* Actions */}
                                        <div className="flex flex-col sm:flex-row gap-3 pt-4 border-t border-border">
                                            {isEditable && (
                                                <Button type="submit" disabled={isSaving} size="sm">
                                                    {isSaving ? 'Saving...' : isNew ? 'Create' : 'Update'}
                                                </Button>
                                            )}
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => onClose ? onClose() : navigate(`/doctype/${doctype}`)}
                                            >
                                                Cancel
                                            </Button>
                                        </div>
                                    </form>
                                </CardContent>
                            </Card>
                        </div>
                        {hasSidebar && (
                            <aside className="min-w-0 space-y-4">
                                {sidebarSlots.map((node, i) => (
                                    <ExtensionErrorBoundary key={`sidebar-${i}`} extensionName={doctype}>
                                        {node}
                                    </ExtensionErrorBoundary>
                                ))}
                                {showInlineDocInfo && name && (
                                    <ExtensionErrorBoundary extensionName={sidebarExtensionName}>
                                        <SidebarComponent
                                            doctype={doctype}
                                            name={doc.name || name}
                                            docinfo={docinfo}
                                            meta={meta}
                                            docstatus={docstatus}
                                            readOnly={readOnly}
                                            activeTab={detailsTab}
                                            onTabChange={setDetailsTab}
                                            onRefresh={refreshDocInfo}
                                        />
                                    </ExtensionErrorBoundary>
                                )}
                            </aside>
                        )}
                    </div>

                    {/* Slide-over Activity & Attachments sheet for compact / split-view modal forms */}
                    {onClose && !isNew && name && (
                        <Sheet open={detailsSheetOpen} onOpenChange={setDetailsSheetOpen}>
                            <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto p-0">
                                <SheetHeader className="sr-only">
                                    <SheetTitle>Activity &amp; Attachments</SheetTitle>
                                    <SheetDescription>
                                        Manage attachments, comments, and tags for {doctype} {doc.name || name}.
                                    </SheetDescription>
                                </SheetHeader>
                                <ExtensionErrorBoundary extensionName={sidebarExtensionName}>
                                    <SidebarComponent
                                        doctype={doctype}
                                        name={doc.name || name}
                                        docinfo={docinfo}
                                        meta={meta}
                                        docstatus={docstatus}
                                        readOnly={readOnly}
                                        activeTab={detailsTab}
                                        onTabChange={setDetailsTab}
                                        onRefresh={refreshDocInfo}
                                        className="w-full h-full border-0 rounded-none shadow-none"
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
// Form Content Renderer
// ============================================================================

/** One Section Break's worth of layout, `key`ed by the break's own (doctype-unique) fieldname. */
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

/** Everything a section/tab renderer needs to hand down to FieldDispatcher. */
interface FieldContext {
    doc: Document;
    errors: Record<string, string>;
    setValue: (fieldname: string, value: unknown) => void;
    doctype: string;
    frm: FormControllerImpl | null;
    readOnly?: boolean;
}

interface FormContentProps extends FieldContext {
    meta: DocTypeMeta;
}

const FormTabSlot: React.FC<{ doctype: string; tabLabel: string }> = ({ doctype, tabLabel }) => {
    const slotName: FormSlotName = `tab:${tabLabel}`;
    const slots = useFormSlot(doctype, slotName);
    if (slots.length === 0) return null;
    return (
        <div className="space-y-4">
            {slots.map((node, i) => (
                <ExtensionErrorBoundary key={`${slotName}-${i}`} extensionName={doctype}>
                    {node}
                </ExtensionErrorBoundary>
            ))}
        </div>
    );
};

const TabbedSections: React.FC<FieldContext & { tabs: FormTab[] }> = ({ tabs, ...ctx }) => {
    const [selected, setSelected] = React.useState(() => tabs[0].key);

    // Tab visibility is doc-dependent (ticking "Is Child Table" on a DocType drops five tabs at
    // once), so the open tab can vanish under the user. Radix renders NOTHING when its value
    // matches no trigger, so fall back to the first surviving tab rather than a blank body.
    const active = tabs.some((tab) => tab.key === selected) ? selected : tabs[0].key;

    return (
        <Tabs value={active} onValueChange={setSelected} className="w-full">
            {/* Triggers are `whitespace-nowrap`, so a doctype with many tabs (DocType itself has
                nine) overflowed the card instead of shrinking — clipping the last tabs out of
                reach entirely inside a Sheet. Scroll the strip; never squash the labels. */}
            <TabsList className="w-full justify-start border-b rounded-none h-auto p-0 bg-transparent flex-nowrap overflow-x-auto">
                {tabs.map((tab) => (
                    <TabsTrigger
                        key={tab.key}
                        value={tab.key}
                        className="shrink-0 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-4 py-2.5"
                    >
                        {tab.label}
                    </TabsTrigger>
                ))}
            </TabsList>
            {tabs.map((tab) => (
                <TabsContent key={tab.key} value={tab.key} className="space-y-6 mt-6">
                    {tab.sections.map((section) => (
                        <SectionRenderer key={section.key} section={section} {...ctx} />
                    ))}
                    <FormTabSlot doctype={ctx.doctype} tabLabel={tab.label} />
                </TabsContent>
            ))}
        </Tabs>
    );
};

const FormContent: React.FC<FormContentProps> = ({ meta, ...ctx }) => {
    const { doc } = ctx;
    // Grouping now depends on `doc`, not just the meta — Tab/Section Break depends_on has to be
    // re-evaluated whenever a value it reads changes.
    const { tabs, sections } = React.useMemo(
        () => groupFieldsByStructure(meta.fields, doc),
        [meta.fields, doc]
    );

    // Sections declared before the first Tab Break (including implicit opening sections matching
    // Desk's `layout.js:175`) render cleanly above any tab strip without cramming Tables or Code
    // fields into an arbitrary 3-column grid.
    const renderedSections = sections.map((section) => (
        <SectionRenderer key={section.key} section={section} {...ctx} />
    ));

    // Render tabs if present
    if (tabs.length > 0) {
        return (
            <div className="space-y-6">
                {renderedSections}
                <TabbedSections tabs={tabs} {...ctx} />
            </div>
        );
    }

    // Render sections
    return <div className="space-y-6">{renderedSections}</div>;
};

// ============================================================================
// Section Renderer
// ============================================================================

interface SectionProps extends FieldContext {
    section: FormSection;
}

const SectionRenderer: React.FC<SectionProps> = ({ section, doc, errors, setValue, doctype, frm, readOnly }) => {
    // Determine grid columns based on actual column breaks
    const gridCols = section.columns.length === 1 ? 'grid-cols-1' :
        section.columns.length === 2 ? 'grid-cols-1 md:grid-cols-2' :
            section.columns.length === 3 ? 'grid-cols-1 md:grid-cols-3' :
                'grid-cols-1 md:grid-cols-2 lg:grid-cols-4';

    const content = (
        <div className={`grid gap-4 ${gridCols}`}>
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
                            disabled={readOnly && !field.allow_on_submit}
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
        <div className="space-y-4">
            <h3 className="text-base font-semibold text-foreground border-b pb-2">
                {section.label}
            </h3>
            <div className="pt-2">
                {content}
            </div>
        </div>
    );
};

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * A section survives only if it is visible AND still holds at least one renderable field, and a
 * tab only if it is visible AND has at least one surviving section. Desk renders neither a hidden
 * break nor an empty one — and without the emptiness half, DocType's own first tab ("Form", whose
 * sole content is the Desk-only `form_builder` HTML control) opened as a completely blank body.
 * Empty columns are pruned too, or a trailing Column Break leaves a dead grid cell.
 */
function pruneSections(sections: FormSection[]): FormSection[] {
    return sections
        .filter((section) => !section.hidden)
        .map((section) => ({ ...section, columns: section.columns.filter((column) => column.length > 0) }))
        .filter((section) => section.columns.length > 0);
}

function groupFieldsByStructure(fields: DocField[], doc: Document) {
    const tabs: FormTab[] = [];
    const sections: FormSection[] = [];

    let currentTab: FormTab | null = null;
    let currentSection: FormSection | null = null;
    let currentColumnIndex = 0;
    let breakCount = 0;

    // A Section Break can appear before the FIRST Tab Break (e.g. Journal Entry's leading
    // "Company"/"Posting Date" section) — route it to whichever bucket is active. This used to
    // flush only when `currentTab` already existed, so that leading section (and every field in
    // it) was silently dropped at the first Tab Break, never rendered anywhere.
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
                label: field.label || 'Unnamed Tab',
                // `fieldname` is unique per doctype and stable as the doc changes, so it makes a
                // better tab value than a slug of the label (which can collide, and which shifts
                // identity when tabs appear/disappear). Positional fallback for the odd custom
                // break that carries no fieldname — two of those would otherwise share a key.
                key: field.fieldname || `tab-${breakCount++}`,
                // Tab and Section Breaks carry depends_on like any other field — DocType's "Form"
                // tab is `eval:!doc.__islocal`, its "Web View" tab
                // `eval:doc.custom===0 && !doc.istable`. These were never evaluated, so tabs Desk
                // hides were shown here regardless of doc state. The bucket is still created (and
                // dropped at the end) so a hidden tab's fields don't leak into the previous tab.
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
                // Start an implicit section owned by currentSection so subsequent Column Breaks
                // inside this tab (e.g. Item's Details tab) actually split into columns.
                currentSection = {
                    label: '',
                    key: `${currentTab.key}-implicit`,
                    hidden: false,
                    columns: [[field]],
                };
                currentColumnIndex = 0;
            } else {
                // Mirror Frappe Desk (`layout.js:175`): fields before the first Section/Tab Break
                // belong to an implicit opening section so Column Breaks work and single-column
                // DocTypes (e.g. Dashboard) give Tables and Code editors full width.
                currentSection = {
                    label: '',
                    key: 'opening-section',
                    hidden: false,
                    columns: [[field]],
                };
                currentColumnIndex = 0;
            }
        }
    }

    // Clean up
    flushSection();
    if (currentTab) tabs.push(currentTab);

    return {
        tabs: tabs
            .filter((tab) => !tab.hidden)
            .map((tab) => ({ ...tab, sections: pruneSections(tab.sections) }))
            .filter((tab) => tab.sections.length > 0),
        sections: pruneSections(sections),
    };
}

// ============================================================================
// Loading Skeleton
// ============================================================================

const FormSkeleton: React.FC = () => (
    <div className="min-h-screen bg-background">
        <div className="container w-full max-w-4xl mx-auto p-6">
            <div className="animate-pulse space-y-6">
                <div className="space-y-2">
                    <div className="h-8 bg-muted rounded w-1/4" />
                    <div className="h-4 bg-muted rounded w-1/2" />
                </div>
                <Card className="border-0 shadow-sm">
                    <CardHeader>
                        <div className="h-6 bg-muted rounded w-1/3" />
                        <div className="h-4 bg-muted rounded w-1/2" />
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                            {[...Array(6)].map((_, i) => (
                                <div key={i} className="space-y-2">
                                    <div className="h-4 bg-muted rounded w-1/3" />
                                    <div className="h-10 bg-muted rounded" />
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    </div>
);

export default SmartForm;
