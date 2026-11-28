import { useState } from 'react'
import { Check, Copy, FileDown, FileText, Loader2, MessageCircle } from 'lucide-react'
import type { InvoiceState } from '../../invoices/types/invoice'
import { generateInvoicePdfBlob, generateInvoiceWordBlob, getWordQuota } from '../../invoices/services/invoiceService'
import { buildGuestMessage, buildInternalMessage, normalizeWhatsAppNumber } from '../utils/whatsappMessages'

const ILOVEPDF_PDF_TO_WORD_URL = 'https://www.ilovepdf.com/pdf_to_word'

const ordinal = (day: number) => {
    if (day > 3 && day < 21) return `${day}th`
    const suffix = ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[day % 10] ?? 'th'
    return `${day}${suffix}`
}

// "Invoice - Jane Doe (5th 7th January).pdf" - same naming as the old invoice page.
function invoiceFileName(data: InvoiceState, ext: 'pdf' | 'docx') {
    const guest = (data.guestName || 'Guest').replace(/[\\/:*?"<>|]/g, '').trim()
    const a = new Date(data.checkIn)
    const z = new Date(data.checkOut)
    const month = (d: Date) => d.toLocaleString('en-GB', { month: 'long' })
    const dates =
        a.getMonth() === z.getMonth()
            ? `${ordinal(a.getDate())} ${ordinal(z.getDate())} ${month(a)}`
            : `${ordinal(a.getDate())} ${month(a)} - ${ordinal(z.getDate())} ${month(z)}`
    return `Invoice - ${guest} (${dates}).${ext}`
}

function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = name
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

type Props = {
    invoice: InvoiceState
    bookingId: string
    // True while the form has unsaved edits - the invoice must match what's saved.
    disabled?: boolean
    onInvoiceCreated?: () => void
}

/**
 * Invoice and WhatsApp steps, inline in the booking form (replaces the old
 * separate Invoice and WhatsApp pages). Generating the PDF also records it in
 * the booking's Invoice History, exactly as before.
 */
function BookingActions({ invoice, bookingId, disabled, onInvoiceCreated }: Props) {
    const [busy, setBusy] = useState<'pdf' | 'word' | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [copied, setCopied] = useState(false)
    const label = invoice.status === 'Confirmed' ? 'Invoice' : 'Proforma invoice'
    const phone = normalizeWhatsAppNumber(invoice.guestPhone ?? '')

    const pdf = async () => {
        setBusy('pdf')
        setError(null)
        try {
            const blob = await generateInvoicePdfBlob(invoice, bookingId, invoice.groupBookingIds)
            download(blob, invoiceFileName(invoice, 'pdf'))
            onInvoiceCreated?.()
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not create the invoice PDF.')
        } finally {
            setBusy(null)
        }
    }

    const word = async () => {
        setError(null)
        let remaining: number | null = null
        try {
            remaining = (await getWordQuota()).remaining
        } catch {
            // Quota check failed - let the request itself decide.
        }
        if (remaining !== null && remaining <= 0) {
            if (window.confirm('Word downloads are used up for today. Download the PDF and open iLovePDF to convert it there instead?')) {
                await pdf()
                window.open(ILOVEPDF_PDF_TO_WORD_URL, '_blank', 'noopener,noreferrer')
            }
            return
        }
        if (remaining !== null && !window.confirm(`You have ${remaining} Word download${remaining === 1 ? '' : 's'} left today. Download this Word file?`)) return
        setBusy('word')
        try {
            download(await generateInvoiceWordBlob(invoice), invoiceFileName(invoice, 'docx'))
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not create the Word file.')
        } finally {
            setBusy(null)
        }
    }

    const whatsapp = () => {
        if (!phone) {
            setError('Add the guest phone number first.')
            return
        }
        window.open(`https://wa.me/${phone}?text=${encodeURIComponent(buildGuestMessage(invoice))}`, '_blank', 'noopener,noreferrer')
    }

    const copyInternal = async () => {
        try {
            await navigator.clipboard.writeText(buildInternalMessage(invoice))
            setCopied(true)
            setTimeout(() => setCopied(false), 2500)
        } catch {
            setError('Could not copy the message.')
        }
    }

    const btn =
        'inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50'

    return (
        <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label} &amp; WhatsApp</p>
            {disabled && <p className="text-xs text-amber-700 dark:text-amber-400">Save your changes first so the {label.toLowerCase()} matches.</p>}
            <div className="grid grid-cols-2 gap-1.5">
                <button type="button" onClick={pdf} disabled={disabled || busy !== null} className={btn}>
                    {busy === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4 text-red-600" />}
                    {label} PDF
                </button>
                <button type="button" onClick={word} disabled={disabled || busy !== null} className={btn}>
                    {busy === 'word' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4 text-blue-600" />}
                    Word
                </button>
                <button type="button" onClick={whatsapp} disabled={disabled} className={`${btn} border-emerald-600/40 text-emerald-700 dark:text-emerald-400`}>
                    <MessageCircle className="h-4 w-4" />
                    WhatsApp guest
                </button>
                <button type="button" onClick={copyInternal} disabled={disabled} className={btn} title="Copy the arrival details message for the team">
                    {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                    {copied ? 'Copied' : 'Team message'}
                </button>
            </div>
            <p className="text-xs text-muted-foreground">Download the {label.toLowerCase()}, then attach it in the WhatsApp chat.</p>
            {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
    )
}

export default BookingActions
