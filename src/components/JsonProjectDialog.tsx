import { type ChangeEvent, useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Check, Copy, Download, FileJson2, Upload, X } from 'lucide-react';
import { useChoreoStore } from '../store/useChoreoStore.ts';

interface JsonProjectDialogProps {
  open: boolean;
  onClose: () => void;
}

type DialogTab = 'export' | 'import';

function sanitizeFileName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${cleaned || 'stagecraft-project'}.json`;
}

export function JsonProjectDialog({ open, onClose }: JsonProjectDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const exportTabId = useId();
  const importTabId = useId();
  const exportPanelId = useId();
  const importPanelId = useId();

  const projectName = useChoreoStore((s) => s.project.name);
  const exportProjectJson = useChoreoStore((s) => s.exportProjectJson);
  const importProjectJson = useChoreoStore((s) => s.importProjectJson);

  const [activeTab, setActiveTab] = useState<DialogTab>('export');
  const [exportText, setExportText] = useState('');
  const [importText, setImportText] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Attach native close reset and Safari outside-click fallback once
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onCloseRef.current();
    };

    dialog.addEventListener('close', handleClose);

    const needsLightDismissFallback = !('closedBy' in HTMLDialogElement.prototype);
    let pressedOutside = false;

    const isOutsideDialog = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutsideDialog(e);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutsideDialog(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };

    if (needsLightDismissFallback) {
      dialog.addEventListener('pointerdown', handlePointerDown);
      dialog.addEventListener('pointerup', handlePointerUp);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      if (needsLightDismissFallback) {
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointerup', handlePointerUp);
      }
    };
  }, []);

  // Sync open prop with showModal() / close() and refresh exported JSON payload
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setExportText(exportProjectJson());
      setImportErrors([]);
      setCopied(false);
      if (!dialog.open) {
        dialog.showModal();
        closeButtonRef.current?.focus();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, exportProjectJson]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback copy path when clipboard permission is unavailable.
      const area = document.createElement('textarea');
      area.value = exportText;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(area);
      }
    }
  };

  const handleDownload = () => {
    const blob = new Blob([exportText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = sanitizeFileName(projectName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      setImportText(content);
      setImportErrors([]);
    } catch {
      setImportErrors(['Unable to read the selected file.']);
    }
  };

  const handleValidateImport = () => {
    const result = importProjectJson(importText);
    if (!result.ok) {
      setImportErrors(result.errors);
      return;
    }
    setImportErrors([]);
    setImportText('');
    dialogRef.current?.close();
  };

  const switchTab = (tab: DialogTab) => {
    setActiveTab(tab);
    setImportErrors([]);
    if (tab === 'export') {
      setExportText(exportProjectJson());
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="m-auto w-[min(42rem,calc(100vw-2rem))] rounded-xl border border-[#243042] bg-[#11161F] p-0 text-[#F1F5F9] shadow-2xl"
    >
      <div className="flex max-h-[min(85vh,46rem)] flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#243042] px-4 py-3">
          <div className="flex items-center gap-2">
            <FileJson2 className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
            <h1 id={titleId} className="text-sm font-semibold text-[#F1F5F9]">
              Project JSON
            </h1>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            autoFocus
            aria-label="Close dialog"
            onClick={() => dialogRef.current?.close()}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[#243042] bg-[#18202C] text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="JSON project actions"
          className="flex gap-1 border-b border-[#243042] bg-[#0D131C]/70 px-4 pt-2"
        >
          <button
            id={exportTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === 'export'}
            aria-controls={exportPanelId}
            onClick={() => switchTab('export')}
            className={`cursor-pointer rounded-t-md border border-b-0 px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] ${
              activeTab === 'export'
                ? 'border-[#243042] bg-[#11161F] text-[#22D3EE]'
                : 'border-transparent text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            Export JSON
          </button>

          <button
            id={importTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === 'import'}
            aria-controls={importPanelId}
            onClick={() => switchTab('import')}
            className={`cursor-pointer rounded-t-md border border-b-0 px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] ${
              activeTab === 'import'
                ? 'border-[#243042] bg-[#11161F] text-[#22D3EE]'
                : 'border-transparent text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            Import JSON
          </button>
        </div>

        {/* Tab Body */}
        <div className="studio-scroll flex-1 overflow-y-auto p-4">
          {activeTab === 'export' ? (
            <div
              id={exportPanelId}
              role="tabpanel"
              aria-labelledby={exportTabId}
              className="space-y-3"
            >
              <p className="text-xs text-[#94A3B8]">
                Copy or download the complete choreography specification including performers,
                formations, timing markers, and curve handles.
              </p>

              <textarea
                data-testid="json-export-textarea"
                readOnly
                aria-label="Exported choreography JSON"
                value={exportText}
                spellCheck={false}
                className="studio-scroll h-72 w-full resize-none rounded-lg border border-[#243042] bg-[#0A0D12] p-3 font-mono text-[11px] leading-relaxed text-[#CBD5E1] focus:border-[#22D3EE] focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#243042] bg-[#18202C] px-3 py-1.5 text-xs font-medium text-[#F1F5F9] transition-colors hover:border-[#334155] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
                      <span className="text-[#6EE7B7]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy JSON</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleDownload}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#22D3EE]/60 bg-[#22D3EE]/15 px-3 py-1.5 text-xs font-medium text-[#67E8F9] transition-colors hover:bg-[#22D3EE]/25 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download .json</span>
                </button>
              </div>
            </div>
          ) : (
            <div
              id={importPanelId}
              role="tabpanel"
              aria-labelledby={importTabId}
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[#94A3B8]">
                  Upload a saved choreography file or paste JSON below to validate before loading.
                </p>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileChange}
                  className="sr-only"
                  aria-label="Upload JSON project file"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#243042] bg-[#18202C] px-2.5 py-1 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Choose .json File</span>
                </button>
              </div>

              <textarea
                data-testid="json-import-textarea"
                aria-label="Import choreography JSON"
                value={importText}
                onChange={(e) => {
                  setImportText(e.target.value);
                  if (importErrors.length > 0) setImportErrors([]);
                }}
                placeholder='{"schemaVersion": 1, "name": "...", ...}'
                spellCheck={false}
                className="studio-scroll h-64 w-full resize-none rounded-lg border border-[#243042] bg-[#0A0D12] p-3 font-mono text-[11px] leading-relaxed text-[#F1F5F9] placeholder-[#64748B] focus:border-[#22D3EE] focus:outline-none"
              />

              {importErrors.length > 0 && (
                <div
                  role="alert"
                  data-testid="json-validation-errors"
                  className="rounded-lg border border-[#EF4444]/50 bg-[#EF4444]/10 p-3 text-xs text-[#FECACA]"
                >
                  <div className="mb-1 flex items-center gap-1.5 font-semibold text-[#FCA5A5]">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Validation failed ({importErrors.length})</span>
                  </div>
                  <ul className="list-inside list-disc space-y-0.5 text-[11px] text-[#FECACA]">
                    {importErrors.map((err, index) => (
                      <li key={index}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => dialogRef.current?.close()}
                  className="cursor-pointer rounded-md border border-[#243042] bg-[#18202C] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  data-testid="json-import-submit"
                  onClick={handleValidateImport}
                  className="cursor-pointer rounded-md border border-[#22D3EE]/60 bg-[#22D3EE]/15 px-3 py-1.5 text-xs font-medium text-[#67E8F9] transition-colors hover:bg-[#22D3EE]/25 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
                >
                  Validate &amp; Import
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
