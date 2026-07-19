import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { CheckCircle2, Send } from 'lucide-react'
import Timeline, { type TimelineStep } from '../../../shared/components/Timeline'
import type { InvoiceState } from '../../invoices/types/invoice'
import { format } from 'date-fns'

const formatPrettyDate = (value: string) => format(new Date(value), 'do MMMM yyyy')

const normalizeWhatsAppNumber = (value: string) => value.replace(/\D/g, '')

const buildGuestMessage = (invoice: InvoiceState) =>
    `Dear ${invoice.guestName}, please find your invoice attached for your booking on ${formatPrettyDate(invoice.checkIn)}.`

const buildInternalMessage = (invoice: InvoiceState) => {
    const guestPrefix = invoice.guestGender ? `${invoice.guestGender} ` : ''

    return `${invoice.propertyTitle}
Please refer below details for ${formatPrettyDate(invoice.checkIn)} Arrival.

Guest Name: ${guestPrefix}${invoice.guestName}
Arrival Date: ${formatPrettyDate(invoice.checkIn)}
Departure Date: ${formatPrettyDate(invoice.checkOut)}
Number of Nights: ${invoice.nights}
Meal Basis: Villa
Room Type: Whole Bungalow
Pax count: ${invoice.guests ?? 0} Adults
Guest Contact: ${invoice.guestPhone}
Remaining: ${invoice.currencySymbol} ${invoice.balanceDue}`
}

function WhatsAppPage() {
    const { id } = useParams()
    const location = useLocation()
    const navigate = useNavigate()
    const invoice = location.state as InvoiceState | undefined
    const [hasOpenedGuestChat, setHasOpenedGuestChat] = useState(false)
    const [hasCopiedMessage, setHasCopiedMessage] = useState(false)
    const [copiedButton, setCopiedButton] = useState<'send' | 'copy' | null>(null)
    const [messageError, setMessageError] = useState<string | null>(null)
    const copyResetTimeoutRef = useRef<number | null>(null)

    const timelineSteps: TimelineStep[] = useMemo(
        () => [
            { label: 'Create Booking', state: 'completed' },
            { label: 'Create Invoice', state: 'completed' },
            { label: 'Send to WhatsApp', state: hasCopiedMessage ? 'completed' : 'current' },
        ],
        [hasCopiedMessage]
    )

    const guestPhone = useMemo(() => (invoice ? normalizeWhatsAppNumber(invoice.guestPhone) : ''), [invoice])
    const guestMessage = useMemo(() => (invoice ? buildGuestMessage(invoice) : ''), [invoice])
    const internalMessage = useMemo(() => (invoice ? buildInternalMessage(invoice) : ''), [invoice])

    const copyInternalMessage = async (buttonId: 'send' | 'copy') => {
        if (!invoice) return

        try {
            await navigator.clipboard.writeText(internalMessage)
            setHasCopiedMessage(true)
            setCopiedButton(buttonId)
            setMessageError(null)

            if (copyResetTimeoutRef.current) {
                window.clearTimeout(copyResetTimeoutRef.current)
            }

            copyResetTimeoutRef.current = window.setTimeout(() => {
                setCopiedButton(null)
            }, 3000)
        } catch {
            setMessageError('Could not copy the message. Please try again.')
        }
    }

    useEffect(() => {
        if (!invoice) return

        if (!guestPhone) {
            setMessageError('Guest phone number is missing.')
            return
        }

        const storageKey = `whatsapp-opened:${invoice.propertyId}:${invoice.guestPhone}:${invoice.checkIn}`
        if (sessionStorage.getItem(storageKey) === '1') {
            setHasOpenedGuestChat(true)
            return
        }

        sessionStorage.setItem(storageKey, '1')
        const whatsappUrl = `https://wa.me/${guestPhone}?text=${encodeURIComponent(guestMessage)}`
        window.open(whatsappUrl, '_blank', 'noopener,noreferrer')
        setHasOpenedGuestChat(true)
    }, [guestMessage, guestPhone, invoice])

    useEffect(
        () => () => {
            if (copyResetTimeoutRef.current) {
                window.clearTimeout(copyResetTimeoutRef.current)
            }
        },
        []
    )

    if (!invoice) {
        return (
            <div className="bg-card p-4 space-y-6 sm:p-6">
                <Timeline steps={timelineSteps} />
                <div className="rounded-lg border border-border p-4 text-center text-sm text-muted-foreground sm:p-6">
                    No booking data found for WhatsApp handoff.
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
        )
    }

    return (
        <div className="flex h-full flex-col bg-card p-4 space-y-6 w-full sm:p-6">
            <Timeline steps={timelineSteps} />

            <div className="flex min-h-[60vh] items-center justify-center">
                <div className="w-full max-w-xl rounded-2xl border border-border bg-card p-6 text-center shadow-[0_20px_60px_rgba(15,23,42,0.08)] sm:p-8">
                    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-accent text-accent-foreground">
                        <CheckCircle2 className="h-8 w-8" />
                    </div>

                    <h1 className="mt-5 text-2xl font-semibold text-foreground">
                        {hasOpenedGuestChat ? 'Invoice sent to guest via WhatsApp' : 'Opening WhatsApp'}
                    </h1>
                    <p className="mt-3 text-sm leading-6 text-muted-foreground">
                        {hasOpenedGuestChat
                            ? 'Want to inform the internal operations team about this upcoming booking?'
                            : 'Please wait while the guest message opens in a new tab.'}
                    </p>

                    {messageError && (
                        <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                            {messageError}
                        </div>
                    )}

                    {hasCopiedMessage && (
                        <div className="mt-4 rounded-lg border border-accent bg-accent px-4 py-3 text-sm text-accent-foreground">
                            Message copied! Paste it into your WhatsApp group.
                        </div>
                    )}

                    <div className="mt-6 flex flex-col items-center gap-3">


                        <button
                            type="button"
                            onClick={() => void copyInternalMessage('copy')}
                            disabled={!hasOpenedGuestChat}
                            className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-5 py-3 text-sm font-semibold text-foreground shadow-sm hover:border-ring disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            <Send className="h-4 w-4" />
                            {copiedButton === 'copy' ? 'Copied' : 'Copy Message'}
                        </button>

                    </div>
                </div>
            </div>
        </div>
    )
}

export default WhatsAppPage