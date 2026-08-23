import { useRef, useState } from 'react';
import { ChevronDown, ChevronUp, FileSpreadsheet, Loader2, Trash2, Upload } from 'lucide-react';
import { parseImportedWorkbook, type ImportError, type ImportedProperty } from '../utils/excelImport';
import { downloadImportTemplate } from '../utils/excelTemplate';
import type { NormalizedRow } from '../utils/metricsTypes';

type ImportedDataPanelProps = {
    properties: ImportedProperty[];
    importedCount: number;
    errors: ImportError[];
    includeImported: boolean;
    onIncludeImportedChange: (value: boolean) => void;
    onImportComplete: (rows: NormalizedRow[], errors: ImportError[]) => void;
    onClear: () => void;
};

// Session-only Excel import for one-off analysis: parsed entirely in the
// browser via parseImportedWorkbook, held only in this page's own state
// (never persisted to the backend, never visible on any other page) - Clear
// just resets that local state.
function ImportedDataPanel({
    properties,
    importedCount,
    errors,
    includeImported,
    onIncludeImportedChange,
    onImportComplete,
    onClear,
}: ImportedDataPanelProps) {
    const [isParsing, setIsParsing] = useState(false);
    const [parseError, setParseError] = useState<string | null>(null);
    const [errorsExpanded, setErrorsExpanded] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setParseError(null);
        setIsParsing(true);
        try {
            const { rows, errors: parseErrors } = await parseImportedWorkbook(file, properties);
            onImportComplete(rows, parseErrors);
        } catch (error) {
            setParseError(error instanceof Error ? error.message : 'Could not read this spreadsheet.');
        } finally {
            setIsParsing(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    return (
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <p className="text-sm font-semibold text-foreground">Import Data</p>
                    <p className="text-xs text-muted-foreground">
                        Add historical or external bookings for this session only - never saved, never shown elsewhere.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => downloadImportTemplate()}
                        className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground shadow-sm hover:border-ring"
                    >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        Download template
                    </button>

                    <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary/90">
                        {isParsing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                        {isParsing ? 'Importing...' : 'Import Excel'}
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".xlsx,.xls"
                            className="hidden"
                            onChange={handleFileChange}
                            disabled={isParsing}
                        />
                    </label>
                </div>
            </div>

            {parseError && (
                <p className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {parseError}
                </p>
            )}

            {importedCount > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2">
                    <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                        {importedCount} imported row{importedCount === 1 ? '' : 's'}
                    </span>
                    <label className="flex items-center gap-1.5 text-xs text-foreground">
                        <input
                            type="checkbox"
                            checked={includeImported}
                            onChange={(e) => onIncludeImportedChange(e.target.checked)}
                            className="h-4 w-4 rounded border-input"
                        />
                        Include in report
                    </label>
                    <button
                        type="button"
                        onClick={onClear}
                        className="ml-auto flex items-center gap-1 text-xs font-medium text-destructive hover:text-destructive/80"
                    >
                        <Trash2 className="h-3.5 w-3.5" />
                        Clear
                    </button>
                </div>
            )}

            {errors.length > 0 && (
                <div className="mt-3">
                    <button
                        type="button"
                        onClick={() => setErrorsExpanded((v) => !v)}
                        className="flex items-center gap-1 text-xs font-medium text-amber-700 hover:text-amber-600"
                    >
                        {errorsExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        {errors.length} row{errors.length === 1 ? '' : 's'} skipped
                    </button>
                    {errorsExpanded && (
                        <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-border bg-muted/30 p-2 text-xs text-muted-foreground">
                            {errors.map((err) => (
                                <li key={err.rowNumber}>Row {err.rowNumber}: {err.reason}</li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    );
}

export default ImportedDataPanel;
