import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import type { PropertyDetailContext } from '../components/PropertyDetailLayout'
import NestizPanel from '../components/NestizPanel'
import NestizRates from '../components/NestizRates'
import { getNestizStatus, type NestizStatus } from '../services/nestizService'
import { useAuth } from '../../auth/AuthContext'

// The channel manager, on its own page.
//
// It used to sit at the bottom of Property settings, under the cover photo and
// the invoice templates. Connecting a platform, pricing it and watching the
// queue is not a setting you change once - it is the screen you are on while
// going live and the one you come back to when a platform misbehaves.

function Card({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
    return (
        <section className="rounded-xl border border-border bg-card p-5">
            <div className="flex items-baseline gap-2">
                <span className="h-3.5 w-1 self-center rounded-full bg-gold" aria-hidden />
                <h2 className="text-sm font-bold uppercase tracking-wide text-foreground">{title}</h2>
            </div>
            {description && <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>}
            <div className="mt-4">{children}</div>
        </section>
    )
}

export default function ChannelManagerPage() {
    const { property } = useOutletContext<PropertyDetailContext>()
    const { isAdmin } = useAuth()
    const [status, setStatus] = useState<NestizStatus | null>(null)
    const [loading, setLoading] = useState(true)

    useEffect(() => {
        if (!property?._id) return
        let cancelled = false
        getNestizStatus(property._id)
            .then((s) => { if (!cancelled) setStatus(s) })
            .catch(() => { if (!cancelled) setStatus(null) })
            .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
    }, [property?._id])

    if (!property) return <div className="p-6 text-sm text-muted-foreground">Property not found.</div>
    if (!isAdmin()) {
        return (
            <div className="p-6 text-sm text-muted-foreground">
                The channel manager is admin-only.
            </div>
        )
    }

    // Only room types that exist in Nestiz can be priced - there is nothing to
    // send a rate to otherwise.
    const priceable = (status?.roomTypes ?? []).filter((rt) => rt.nestizListingId)

    return (
        <div className="h-full overflow-y-auto bg-card">
            <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
                <Card
                    title="Nestiz channel manager"
                    description="Pushes room types and USD rates to Booking.com, Airbnb, Expedia and Agoda. OTA rates are set here in USD and are separate from the LKR rates used inside Lemas."
                >
                    <NestizPanel propertyId={property._id} />
                </Card>

                {loading && (
                    <div className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" /> Loading room types...
                    </div>
                )}

                {/* One card per room type: rates belong to a listing, and a
                    listing is one room type. */}
                {status?.nestizEnabled && priceable.map((rt) => (
                    <Card
                        key={rt.id}
                        title={`Rates — ${rt.label}`}
                        description="Dated exceptions to the base rate, and what a platform priced per guest will quote."
                    >
                        <NestizRates roomTypeId={rt.id} />
                    </Card>
                ))}

                {status?.nestizEnabled && !loading && priceable.length === 0 && (
                    <Card title="Rates">
                        <p className="text-sm text-muted-foreground">
                            No room type exists in Nestiz yet. Use <strong>Send to Nestiz</strong> above first.
                        </p>
                    </Card>
                )}
            </div>
        </div>
    )
}
