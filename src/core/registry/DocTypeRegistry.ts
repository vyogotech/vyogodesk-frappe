import type { DocTypeComponents, FieldRenderer } from '../types';
import { createSubscribable } from './createSubscribable';

export type DefaultViewMode = 'default' | 'readonly' | 'hidden';

interface DefaultViewEntry {
    mode: DefaultViewMode;
}

/**
 * DocTypeRegistry - Registry for custom DocType components and default view modes.
 * Allows extensions to register custom Form, List, and Print components per DocType,
 * as well as control whether the built-in default view is normal, readonly, or hidden.
 */
class DocTypeRegistryImpl {
    private components: Map<string, DocTypeComponents> = new Map();
    private defaultViews: Map<string, DefaultViewEntry> = new Map();
    private subscribable = createSubscribable();

    subscribe = this.subscribable.subscribe;
    getSnapshot = this.subscribable.getSnapshot;

    /**
     * Register components for a DocType
     */
    register(doctype: string, components: DocTypeComponents): void {
        const existing = this.components.get(doctype) || {};
        this.components.set(doctype, {
            ...existing,
            ...components,
            // Merge field renderers if both exist
            fields: {
                ...existing.fields,
                ...components.fields,
            },
        });
        console.log(`[DocTypeRegistry] Registered components for: ${doctype}`, Object.keys(components));
        this.subscribable.notify();
    }

    /**
     * Set the default view mode ('default' | 'readonly' | 'hidden') for a DocType.
     * Returns an unregister callback that restores the previous state only if this entry is still active.
     */
    setDefaultView(doctype: string, mode: DefaultViewMode): () => void {
        const entry: DefaultViewEntry = { mode };
        this.defaultViews.set(doctype, entry);
        this.subscribable.notify();
        return () => {
            if (this.defaultViews.get(doctype) === entry) {
                this.defaultViews.delete(doctype);
                this.subscribable.notify();
            }
        };
    }

    /**
     * Get the default view mode for a DocType (defaults to 'default').
     */
    getDefaultView(doctype: string): DefaultViewMode {
        return this.defaultViews.get(doctype)?.mode ?? 'default';
    }

    /**
     * Get registered components for a DocType
     */
    get(doctype: string): DocTypeComponents | undefined {
        return this.components.get(doctype);
    }

    /**
     * Get Form component for a DocType
     */
    getForm(doctype: string): DocTypeComponents['Form'] | undefined {
        return this.components.get(doctype)?.Form;
    }

    /**
     * Get List component for a DocType
     */
    getList(doctype: string): DocTypeComponents['List'] | undefined {
        return this.components.get(doctype)?.List;
    }

    /**
     * Get Print component for a DocType
     */
    getPrint(doctype: string): DocTypeComponents['Print'] | undefined {
        return this.components.get(doctype)?.Print;
    }

    /**
     * Get field renderer for a specific field in a DocType
     */
    getFieldRenderer(doctype: string, fieldname: string) {
        return this.components.get(doctype)?.fields?.[fieldname];
    }

    /**
     * Convenience wrapper around register() for the single-field-override case — this is the
     * method referenced by docs/agent-rules/add-field-renderer.md.
     */
    registerFieldRenderer<T = unknown>(doctype: string, fieldname: string, renderer: FieldRenderer<T>): void {
        this.register(doctype, { fields: { [fieldname]: renderer as unknown as FieldRenderer } });
    }

    /**
     * Check if a DocType has custom components
     */
    has(doctype: string): boolean {
        return this.components.has(doctype);
    }

    /**
     * Unregister components for a DocType
     */
    unregister(doctype: string): void {
        if (this.components.delete(doctype)) {
            this.subscribable.notify();
        }
    }

    /**
     * Get all registered DocTypes
     */
    getRegisteredDocTypes(): string[] {
        return Array.from(this.components.keys());
    }

    /**
     * Clear all registrations
     */
    clear(): void {
        this.components.clear();
        this.defaultViews.clear();
        this.subscribable.notify();
    }
}

// Singleton instance
export const DocTypeRegistry = new DocTypeRegistryImpl();
