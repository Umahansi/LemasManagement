import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Send, FileDown, Loader2 } from 'lucide-react';
import Timeline, { type TimelineStep } from '../../../shared/components/Timeline';
import type { InvoiceState } from '../types/invoice';
import { generateInvoicePdfBlob, generateInvoiceWordBlob, getWordQuota, WordQuotaExceededError } from '../services/invoiceService';

const ILOVEPDF_PDF_TO_WORD_URL = 'https://www.ilovepdf.com/pdf_to_word';

function InvoicePreviewPage() {
    const { id, bookingId } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const [previewError, setPreviewError] = useState<string | null>(null);
    const [isLoadingPreview, setIsLoadingPreview] = useState(true);
    const [isDownloading, setIsDownloading] = useState(false);
    const [isDownloadingWord, setIsDownloadingWord] = useState(false);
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

    // /invoices/generate also saves a permanent Invoice History record, so
    // the underlying POST must only ever actually go out once per booking.
    // StrictMode double-invokes this effect in dev (mount -> cleanup -> mount
    // again); rather than trying to skip the second run outright (its own
    // cleanup would then suppress the first run's result before it ever
    // renders), both runs share one in-flight request via this ref, so only
    // one real network call happens no matter which run's promise resolves.
    const inFlightRef = useRef<{ bookingId: string | undefined; promise: Promise<Blob> } | null>(null);

    useEffect(() => {
        if (!invoice) return;
        let cancelled = false;

        const loadPreview = async () => {
            setIsLoadingPreview(true);
            setPreviewError(null);
            try {
                if (!inFlightRef.current || inFlightRef.current.bookingId !== bookingId) {
                    inFlightRef.current = { bookingId, promise: generateInvoicePdfBlob(invoice, bookingId, invoice.groupBookingIds) };
                }
                const blob = await inFlightRef.current.promise;
                if (cancelled) return;
                setPdfBlob(blob);
                setPdfUrl(URL.createObjectURL(blob));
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
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [invoice, bookingId]);

    // Decoupled from the generate effect above so it revokes exactly when
    // pdfUrl itself changes or the page unmounts, regardless of how many
    // times the effect above ran.
    useEffect(() => {
        return () => {
            if (pdfUrl) URL.revokeObjectURL(pdfUrl);
        };
    }, [pdfUrl]);

    const getOrdinal = (day: number) => {
        if (day > 3 && day < 21) return `${day}th`;
        switch (day % 10) {
            case 1: return `${day}st`;
            case 2: return `${day}nd`;
            case 3: return `${day}rd`;
            default: return `${day}th`;
        }
    };

    const buildInvoiceFileName = (data: InvoiceState, extension: 'pdf' | 'docx' = 'pdf') => {
        const guestName = (data.guestName || 'Guest').replace(/[\\/:*?"<>|]/g, '').trim();
        const checkIn = new Date(data.checkIn);
        const checkOut = new Date(data.checkOut);
        const monthFormatter = (date: Date) => date.toLocaleString('en-GB', { month: 'long' });
        const bookingDates =
            checkIn.getMonth() === checkOut.getMonth()
                ? `${getOrdinal(checkIn.getDate())} ${getOrdinal(checkOut.getDate())} ${monthFormatter(checkIn)}`
                : `${getOrdinal(checkIn.getDate())} ${monthFormatter(checkIn)} - ${getOrdinal(checkOut.getDate())} ${monthFormatter(checkOut)}`;
        return `Invoice - ${guestName} (${bookingDates}).${extension}`;
    };

    const handleDownloadPdf = async () => {
        if (!invoice || !bookingId) return;
        setPreviewError(null);
        setIsDownloading(true);
        try {
            const blob = pdfBlob ?? (await generateInvoicePdfBlob(invoice, bookingId, invoice.groupBookingIds));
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

    // The free Word conversion quota resets daily and is small - offering to
    // fall back to iLovePDF's own (manual, unlimited) PDF-to-Word tool means
    // a staff member can still get a Word file today even once it's used up.
    const offerIlovePdfFallback = async () => {
        const proceed = window.confirm(
            "Word file downloads are currently unavailable for today (daily conversion limit reached). Do you want to download the PDF and open iLovePDF in a new tab to convert it there instead?"
        );
        if (!proceed) return;
        await handleDownloadPdf();
        window.open(ILOVEPDF_PDF_TO_WORD_URL, '_blank', 'noopener,noreferrer');
    };

    const handleDownloadWord = async () => {
        if (!invoice) return;
        setPreviewError(null);

        let remaining: number | null = null;
        try {
            remaining = (await getWordQuota()).remaining;
        } catch {
            // Quota check itself failed (network hiccup) - skip straight to
            // the real request and let its own 429 (if any) drive the fallback.
        }

        if (remaining !== null) {
            if (remaining <= 0) {
                await offerIlovePdfFallback();
                return;
            }
            const proceed = window.confirm(
                `You have ${remaining} Word download${remaining === 1 ? '' : 's'} left today. Do you want to proceed and download this Word file?`
            );
            if (!proceed) return;
        }

        setIsDownloadingWord(true);
        try {
            const blob = await generateInvoiceWordBlob(invoice);
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = buildInvoiceFileName(invoice, 'docx');
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
        } catch (error) {
            if (error instanceof WordQuotaExceededError) {
                setIsDownloadingWord(false);
                await offerIlovePdfFallback();
                return;
            }
            setPreviewError(error instanceof Error ? error.message : 'Could not generate the invoice Word document.');
        } finally {
            setIsDownloadingWord(false);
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
                    {invoice.lineItems && invoice.lineItems.length > 1 && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                            Combined invoice - {invoice.lineItems.map((li) => li.unitName).join(', ')}
                        </p>
                    )}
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
                    <button
                        type="button"
                        onClick={handleDownloadWord}
                        disabled={isDownloadingWord}
                        className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground shadow-sm hover:border-ring disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {isDownloadingWord ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                        Download Word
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
