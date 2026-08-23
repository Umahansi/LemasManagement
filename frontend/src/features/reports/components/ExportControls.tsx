import { useState } from 'react';
import { FileDown, Loader2 } from 'lucide-react';

type ExportControlsProps = {
    onExportExcel: () => Promise<void>;
    onExportPdf: () => Promise<void>;
};

function ExportControls({ onExportExcel, onExportPdf }: ExportControlsProps) {
    const [isExportingExcel, setIsExportingExcel] = useState(false);
    const [isExportingPdf, setIsExportingPdf] = useState(false);

    const handleExportExcel = async () => {
        setIsExportingExcel(true);
        try {
            await onExportExcel();
        } finally {
            setIsExportingExcel(false);
        }
    };

    const handleExportPdf = async () => {
        setIsExportingPdf(true);
        try {
            await onExportPdf();
        } finally {
            setIsExportingPdf(false);
        }
    };

    return (
        <div className="flex flex-wrap items-center gap-2">
            <button
                type="button"
                onClick={handleExportExcel}
                disabled={isExportingExcel}
                className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground shadow-sm hover:border-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
                {isExportingExcel ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                Export Excel
            </button>
            <button
                type="button"
                onClick={handleExportPdf}
                disabled={isExportingPdf}
                className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground shadow-sm hover:border-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
                {isExportingPdf ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                Export PDF
            </button>
        </div>
    );
}

export default ExportControls;
