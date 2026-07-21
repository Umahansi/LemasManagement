import { useEffect, useState } from 'react';
import { FileText, Download, Loader2 } from 'lucide-react';
import { downloadInvoiceRecordBlob, getInvoiceRecords, type InvoiceRecord } from '../services/invoiceService';

const formatDate = (value: string) =>
    new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));

function InvoiceHistoryCard({ bookingId }: { bookingId: string }) {
    const [records, setRecords] = useState<InvoiceRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [downloadingId, setDownloadingId] = useState<string | null>(null);

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            const data = await getInvoiceRecords(bookingId);
            setRecords(data);
            setLoading(false);
        };
        load();
    }, [bookingId]);

    const handleDownload = async (record: InvoiceRecord) => {
        setDownloadingId(record._id);
        try {
            const blob = await downloadInvoiceRecordBlob(record._id);
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = record.fileName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
        } finally {
            setDownloadingId(null);
        }
    };

    return (
        <div className="border border-border p-4 space-y-3">
            <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <FileText className="h-4 w-4 text-muted-foreground" />
                Invoice History
            </p>

            {loading ? (
                <p className="text-xs text-muted-foreground">Loading...</p>
            ) : records.length === 0 ? (
                <p className="text-xs text-muted-foreground">No invoices generated for this booking yet.</p>
            ) : (
                <ul className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {records.map((record) => (
                        <li key={record._id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-xs">
                            <div className="min-w-0">
                                <p className="truncate font-medium capitalize text-foreground">
                                    {record.kind}
                                    {typeof record.subtotal === 'number' ? ` · ${record.currency} ${record.subtotal.toLocaleString()}` : ''}
                                </p>
                                <p className="text-muted-foreground">
                                    {formatDate(record.createdAt)}
                                    {record.generatedBy ? ` · ${record.generatedBy}` : ''}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => handleDownload(record)}
                                disabled={downloadingId === record._id}
                                className="flex shrink-0 items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 font-semibold text-foreground shadow-sm hover:border-ring disabled:opacity-50"
                            >
                                {downloadingId === record._id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export default InvoiceHistoryCard;
