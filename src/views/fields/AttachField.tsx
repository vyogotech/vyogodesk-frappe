import React, { useRef, useState } from 'react';
import { Loader2, Paperclip, Upload, X } from 'lucide-react';
import type { FieldRendererProps } from '../../core/types';
import { getFrappeClient } from '../../lib/api/client';
import { cn } from '../../lib/utils';
import { Button } from '../../components/ui/button';

interface BaseAttachFieldProps extends FieldRendererProps<string> {
    imageOnly: boolean;
}

function getFileDisplayName(fileUrl: string): string {
    const clean = fileUrl.split('?')[0];
    const segments = clean.split('/').filter(Boolean);
    return segments[segments.length - 1] || fileUrl;
}

const BaseAttachField: React.FC<BaseAttachFieldProps> = ({
    field,
    value,
    onChange,
    disabled,
    error,
    doc,
    imageOnly,
}) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState(false);
    const [uploadError, setUploadError] = useState<string | null>(null);

    const isDisabled = Boolean(disabled || field.read_only);
    const fileUrl = typeof value === 'string' ? value.trim() : '';

    const handleTriggerUpload = () => {
        if (isDisabled || uploading) return;
        fileInputRef.current?.click();
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setUploading(true);
        setUploadError(null);
        try {
            const doctype = typeof doc?.doctype === 'string' && doc.doctype ? doc.doctype : undefined;
            const isLocal = Boolean(doc && '__islocal' in doc && doc.__islocal);
            const docname =
                typeof doc?.name === 'string' && doc.name && !isLocal ? doc.name : undefined;

            const uploaded = await getFrappeClient().uploadFile({
                file,
                doctype,
                docname,
                fieldname: field.fieldname,
            });
            onChange(uploaded.file_url);
        } catch (err) {
            const message = err instanceof Error ? err.message : 'File upload failed';
            setUploadError(message);
        } finally {
            setUploading(false);
            if (fileInputRef.current) {
                fileInputRef.current.value = '';
            }
        }
    };

    const handleClear = () => {
        if (isDisabled || uploading) return;
        setUploadError(null);
        onChange('');
    };

    return (
        <div className="space-y-1.5">
            <input
                ref={fileInputRef}
                type="file"
                accept={imageOnly ? 'image/*' : undefined}
                aria-label={`Upload ${field.label || field.fieldname}`}
                onChange={handleFileChange}
                disabled={isDisabled || uploading}
                className="hidden"
            />
            <div
                className={cn(
                    'flex min-h-[var(--control-height)] items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1.5 text-sm',
                    (error || uploadError) && 'border-destructive',
                    isDisabled && 'opacity-70'
                )}
            >
                {fileUrl ? (
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        {imageOnly ? (
                            <img
                                src={fileUrl}
                                alt={field.label || field.fieldname}
                                className="h-10 w-10 shrink-0 rounded border border-border bg-muted object-cover"
                            />
                        ) : (
                            <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
                        )}
                        <a
                            href={fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="truncate text-primary underline-offset-4 hover:underline"
                            title={fileUrl}
                        >
                            {getFileDisplayName(fileUrl)}
                        </a>
                    </div>
                ) : (
                    <span className="truncate text-muted-foreground">
                        {uploading ? 'Uploading...' : imageOnly ? 'No image attached' : 'No file attached'}
                    </span>
                )}

                {!isDisabled && (
                    <div className="flex shrink-0 items-center gap-1">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1.5 px-2.5 text-xs"
                            disabled={uploading}
                            onClick={handleTriggerUpload}
                        >
                            {uploading ? (
                                <>
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    Uploading
                                </>
                            ) : (
                                <>
                                    <Upload className="h-3.5 w-3.5" />
                                    {fileUrl ? 'Replace' : imageOnly ? 'Upload Image' : 'Attach'}
                                </>
                            )}
                        </Button>
                        {fileUrl && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                aria-label="Clear attachment"
                                disabled={uploading}
                                onClick={handleClear}
                            >
                                <X className="h-3.5 w-3.5" />
                            </Button>
                        )}
                    </div>
                )}
            </div>
            {uploadError && (
                <p role="alert" className="text-xs text-destructive">
                    {uploadError}
                </p>
            )}
        </div>
    );
};

/** Frappe `Attach` field renderer using `FrappeClient.uploadFile`. */
export const AttachField: React.FC<FieldRendererProps<string>> = (props) => (
    <BaseAttachField {...props} imageOnly={false} />
);

/** Frappe `Attach Image` field renderer with `accept="image/*"` and thumbnail preview. */
export const AttachImageField: React.FC<FieldRendererProps<string>> = (props) => (
    <BaseAttachField {...props} imageOnly={true} />
);
