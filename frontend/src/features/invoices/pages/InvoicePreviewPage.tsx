import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Send, FileDown, Loader2 } from 'lucide-react';
import Timeline, { type TimelineStep } from '../../../shared/components/Timeline';
import type { InvoiceState } from '../types/invoice';
import { generateInvoicePdfBlob } from '../services/invoiceService';

function InvoicePreviewPage() {
    const { id, bookingId } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const [previewError, setPreviewError] = useState<string | null>(null);
    const [isLoadingPreview, setIsLoadingPreview] = useState(true);
    const [isDownloading, setIsDownloading] = useState(false);
    const [hasDownloadedPdf, setHasDownloadedPdf] = useState(false);
    const [pdfUrl, setPdfUrl] = useState<string | null>(null);
    const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
    const invoice = location.state as InvoiceState | undefined;
    const isConfirmed = invoice?.status === 'Confirmed';
    const invoiceLabel = isConfirmed ? 'Invoice' : 'Proforma Invoice';

    const timelineSteps: TimelineStep[] = [
        { label: 'Create Booking', state: 'completed' },
        { label: invoiceLabel === 'Invoice' ? 'Create Invoice' : 'Create Proforma Invoice', subLabel: 'In Progress', state: 'current' },
        { label: 'Send to WhatsApp', state: 'upcoming' },
    ];

    useEffect(() => {
        if (!invoice) return;
        let cancelled = false;
        let objectUrl: string | null = null;

        const loadPreview = async () => {
            setIsLoadingPreview(true);
            setPreviewError(null);
            try {
                const blob = await generateInvoicePdfBlob(invoice);
                if (cancelled) return;
                objectUrl = URL.createObjectURL(blob);
                setPdfBlob(blob);
                setPdfUrl(objectUrl);
            } catch (error) {
                if (!cancelled) {
                    setPreviewError(error instanceof Error ? error.message : 'Could not generate the invoice preview.');
                }
            } finally {
                if (!cancelled) setIsLoadingPreview(false);
            }
        };

        loadPreview();
        return () => {
            cancelled = true;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [invoice]);

    const getOrdinal = (day: number) => {
        if (day > 3 && day < 21) return `${day}th`;
        switch (day % 10) {
            case 1: return `${day}st`;
            case 2: return `${day}nd`;
            case 3: return `${day}rd`;
            default: return `${day}th`;
        }
    };

    const buildInvoiceFileName = (data: InvoiceState) => {
        const guestName = (data.guestName || 'Guest').replace(/[\\/:*?"<>|]/g, '').trim();
        const checkIn = new Date(data.checkIn);
        const checkOut = new Date(data.checkOut);
        const monthFormatter = (date: Date) => date.toLocaleString('en-GB', { month: 'long' });
        const bookingDates =
            checkIn.getMonth() === checkOut.getMonth()
                ? `${getOrdinal(checkIn.getDate())} ${getOrdinal(checkOut.getDate())} ${monthFormatter(checkIn)}`
                : `${getOrdinal(checkIn.getDate())} ${monthFormatter(checkIn)} - ${getOrdinal(checkOut.getDate())} ${monthFormatter(checkOut)}`;
        return `Invoice - ${guestName} (${bookingDates}).pdf`;
    };

    const handleDownloadPdf = async () => {
        if (!invoice || !bookingId) return;
        setPreviewError(null);
        setIsDownloading(true);
        try {
            const blob = pdfBlob ?? (await generateInvoicePdfBlob(invoice));
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = buildInvoiceFileName(invoice);
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
            setHasDownloadedPdf(true);
        } catch (error) {
            setPreviewError(error instanceof Error ? error.message : 'Could not generate the invoice PDF.');
        } finally {
            setIsDownloading(false);
        }
    };

    const handleSendWhatsapp = () => {
        if (!invoice) return;

        const whatsappPath = invoice.propertyId ? `/properties/${invoice.propertyId}/whatsapp` : '/whatsapp';
        navigate(whatsappPath, { state: location.state });
    };

    if (!invoice) {
        return (
            <div className="bg-card p-4 space-y-6 sm:p-6">
                <Timeline steps={timelineSteps} />
                <div className="rounded-lg border border-border p-4 text-center text-sm text-muted-foreground sm:p-6">
                    No invoice data found for this booking. Please create the booking again.
                    <div className="mt-4">
                        <button
                            type="button"
                            onClick={() => navigate(id ? `/properties/${id}/bookings` : '/bookings')}
                            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
                        >
                            Back to Bookings
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="flex h-full flex-col bg-card p-4 space-y-6 w-full sm:p-6">
            <Timeline steps={timelineSteps} />

            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-lg font-semibold text-foreground">{invoiceLabel}</h1>
                    <p className="text-sm text-muted-foreground mt-1">Booking #{bookingId}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={handleDownloadPdf}
                        disabled={isDownloading}
                        className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground shadow-sm hover:border-ring disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {isDownloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                        Download PDF
                    </button>
                    {hasDownloadedPdf && (
                        <button
                            type="button"
                            onClick={handleSendWhatsapp}
                            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
                        >
                            <Send className="h-4 w-4" />
                            Send to WhatsApp
                        </button>
                    )}
                </div>
            </div>

            <div className="flex-1 min-h-[400px] overflow-hidden rounded-lg border border-border sm:min-h-[600px]">
                {isLoadingPreview ? (
                    <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="h-5 w-5 animate-spin" />
                        Generating invoice preview...
                    </div>
                ) : previewError ? (
                    <div className="flex h-full items-center justify-center p-6 text-center text-sm text-destructive">
                        {previewError}
                    </div>
                ) : pdfUrl ? (
                    <iframe src={pdfUrl} title="Invoice PDF preview" className="h-full w-full" />
                ) : null}
            </div>
        </div>
    );
}

export default InvoicePreviewPage;
