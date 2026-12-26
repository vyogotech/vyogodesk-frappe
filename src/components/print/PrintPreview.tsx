import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Card, CardContent } from '../ui/card';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Printer } from 'lucide-react';
import { getFrappeClient } from '../../lib/api/client';
import { useDocTypePrint } from '../../hooks/useRegistry';
import { ExtensionErrorBoundary } from '../../core/registry/ExtensionErrorBoundary';

interface PrintPreviewProps {
  doctype: string;
  name: string;
}

export const PrintPreview: React.FC<PrintPreviewProps> = ({ doctype, name }) => {
  const CustomPrint = useDocTypePrint(doctype);
  if (CustomPrint) {
    return (
      <ExtensionErrorBoundary extensionName={doctype}>
        <CustomPrint doctype={doctype} name={name} />
      </ExtensionErrorBoundary>
    );
  }
  return <DefaultPrintPreview doctype={doctype} name={name} />;
};

const DefaultPrintPreview: React.FC<PrintPreviewProps> = ({ doctype, name }) => {
  const [printFormat, setPrintFormat] = useState('Standard');
  const [availableFormats, setAvailableFormats] = useState<string[]>(['Standard']);
  const [withLetterhead, setWithLetterhead] = useState(true);
  const [htmlContent, setHtmlContent] = useState('');
  const [loading, setLoading] = useState(true);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const loadFormats = async () => {
      try {
        const frappe = getFrappeClient();
        const res = await frappe.call<Record<string, unknown>[]>('frappe.client.get_list', {
          doctype: 'Print Format',
          fields: ['name'],
          filters: { doc_type: doctype },
        });
        if (Array.isArray(res) && res.length > 0) {
          const names = res.map((f) => String(f.name));
          if (!names.includes('Standard')) names.unshift('Standard');
          setAvailableFormats(names);
        }
      } catch (err) {
        console.error('Failed to load print formats:', err);
      }
    };
    loadFormats();
  }, [doctype]);

  const fetchPrintHTML = useCallback(async () => {
    setLoading(true);
    try {
      const frappe = getFrappeClient();
      // doc/name must be separate strings, not {doctype, name} — the server only fully loads
      // the document (fields, child tables) via this path; an object routes to frappe.get_doc()
      // instead, which builds a doc from just the given keys and renders every field blank.
      const result = await frappe.call<string | { html?: string }>(
        'frappe.www.printview.get_html_and_style',
        {
          doc: doctype,
          name,
          print_format: printFormat,
          no_letterhead: withLetterhead ? 0 : 1,
        }
      );
      setHtmlContent(typeof result === 'string' ? result : result?.html || '');
    } catch (err) {
      console.error('Failed to load print HTML:', err);
    } finally {
      setLoading(false);
    }
  }, [doctype, name, printFormat, withLetterhead]);

  useEffect(() => {
    fetchPrintHTML();
  }, [fetchPrintHTML]);

  const handlePrint = () => {
    if (iframeRef.current && iframeRef.current.contentWindow) {
      iframeRef.current.contentWindow.focus();
      iframeRef.current.contentWindow.print();
    }
  };

  return (
    <div className="flex w-full flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-52">
            <Select value={printFormat} onValueChange={setPrintFormat}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="Print Format" />
              </SelectTrigger>
              <SelectContent>
                {availableFormats.map((fmt) => (
                  <SelectItem key={fmt} value={fmt}>
                    {fmt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="letterhead"
              checked={withLetterhead}
              onCheckedChange={(checked) => setWithLetterhead(checked === true)}
            />
            <label htmlFor="letterhead" className="cursor-pointer text-xs font-medium">
              With Letterhead
            </label>
          </div>
        </div>

        <div className="flex gap-2">
          <Button type="button" variant="default" size="sm" onClick={handlePrint} className="gap-1.5">
            <Printer className="size-4" /> Print / PDF
          </Button>
        </div>
      </div>

      <Card className="w-full overflow-hidden border bg-white text-black shadow-sm">
        <CardContent className="p-0">
          {loading ? (
            <div className="py-24 text-center text-sm text-muted-foreground">Loading print preview...</div>
          ) : (
            <iframe
              ref={iframeRef}
              title="Print Preview"
              srcDoc={htmlContent}
              sandbox="allow-same-origin allow-scripts allow-modals"
              className="h-[calc(100svh-13rem)] min-h-[700px] w-full border-0"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
};
