import type { FieldRenderer, FrappeFieldType } from '../types';
import { createSubscribable } from './createSubscribable';

/**
 * FieldRegistry - Registry for custom field renderers
 * Allows extensions to register custom field types or override defaults
 */
class FieldRegistryImpl {
    private renderers: Map<FrappeFieldType | string, FieldRenderer> = new Map();
    private overrides: Map<string, Map<string, FieldRenderer>> = new Map();
    private subscribable = createSubscribable();

    subscribe = this.subscribable.subscribe;
    getSnapshot = this.subscribable.getSnapshot;

    /**
     * Register a field renderer for a field type
     */
    register<T = unknown>(fieldType: FrappeFieldType | string, renderer: FieldRenderer<T>): void {
        this.renderers.set(fieldType, renderer as unknown as FieldRenderer);
        console.log(`[FieldRegistry] Registered renderer for: ${fieldType}`);
        this.subscribable.notify();
    }

    /**
     * Register a field renderer override for a specific doctype + fieldname
     */
    registerOverride<T = unknown>(
        doctype: string,
        fieldname: string,
        renderer: FieldRenderer<T>
    ): void {
        if (!this.overrides.has(doctype)) {
            this.overrides.set(doctype, new Map());
        }
        this.overrides.get(doctype)!.set(fieldname, renderer as unknown as FieldRenderer);
        console.log(`[FieldRegistry] Registered override for: ${doctype}.${fieldname}`);
        this.subscribable.notify();
    }

    /**
     * Get the explicit per-DocType field renderer override without falling back to fieldtype.
     */
    getOverride(doctype: string, fieldname: string): FieldRenderer | undefined {
        return this.overrides.get(doctype)?.get(fieldname);
    }

    /**
     * Get renderer for a field type
     * First checks for doctype-specific override, then falls back to type renderer
     */
    get(fieldType: FrappeFieldType | string, doctype?: string, fieldname?: string): FieldRenderer | undefined {
        // Check for specific override first
        if (doctype && fieldname) {
            const doctypeOverrides = this.overrides.get(doctype);
            if (doctypeOverrides?.has(fieldname)) {
                return doctypeOverrides.get(fieldname);
            }
        }

        // Fall back to type-based renderer
        return this.renderers.get(fieldType);
    }

    /**
     * Check if a renderer exists for a field type
     */
    has(fieldType: FrappeFieldType | string): boolean {
        return this.renderers.has(fieldType);
    }

    /**
     * Unregister a field renderer
     */
    unregister(fieldType: FrappeFieldType | string): void {
        if (this.renderers.delete(fieldType)) {
            this.subscribable.notify();
        }
    }

    /**
     * Clear an override
     */
    clearOverride(doctype: string, fieldname?: string): void {
        const changed = fieldname
            ? Boolean(this.overrides.get(doctype)?.delete(fieldname))
            : this.overrides.delete(doctype);
        if (changed) {
            this.subscribable.notify();
        }
    }

    /**
     * Get all registered field types
     */
    getRegisteredTypes(): string[] {
        return Array.from(this.renderers.keys());
    }

    /**
     * Clear all registrations
     */
    clear(): void {
        this.renderers.clear();
        this.overrides.clear();
        this.subscribable.notify();
    }
}

// Singleton instance
export const FieldRegistry = new FieldRegistryImpl();
