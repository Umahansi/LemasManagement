import { Link, useOutletContext } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import type { PropertyDetailContext } from '../components/PropertyDetailLayout'
import NestizRateCalendar from '../components/NestizRateCalendar'
import NestizModeStrip from '../components/NestizModeStrip'
import NestizChannelChips from '../components/NestizChannelChips'
import { useNestizStatus } from '../components/useNestizStatus'
import { useAuth } from '../../auth/AuthContext'

// Rates and availability, on their own page.
//
// Split out of the channel manager because the two are not the same job. This
// one gets opened to change a price and gets opened often; the other gets
// opened to connect a platform or repair something and should be rare. Sharing
// a page meant scrolling past the plumbing every time.
//
// The calendar component itself is unchanged - only where it lives moved.

export default function RatesPage() {
    const { property } = useOutletContext<PropertyDetailContext>()
    const { isAdmin } = useAuth()
    const { status, loading, error, reload } = useNestizStatus(property?._id)

    if (!property) return <div className="p-6 text-sm text-muted-foreground">Property not found.</div>
    if (!isAdmin()) {
        return <div className="p-6 text-sm text-muted-foreground">Rates and availability are admin-only.</div>
    }
    if (loading) {
        return (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading rates...
            </div>
        )
    }

    const banner = error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
            {error}
        </div>
    )

    // Nothing here can do anything until the channel manager is on, so send
    // them to the page that can switch it on rather than explaining in place.
    if (!status?.nestizEnabled) {
        return (
            <div className="h-full overflow-y-auto bg-card">
                <div className="mx-auto max-w-2xl space-y-4 p-4 sm:p-6">
                    {banner}
                    <section className="rounded-xl border border-border bg-card p-5">
                        <h2 className="text-sm font-bold uppercase tracking-wide text-foreground">
                            Bulk edit rates and availability
                        </h2>
                        <p className="mt-2 text-sm text-muted-foreground">
                            {property.title} is not on the channel manager, so there are no platform rates to
                            set here. Prices for the platforms start once it is switched on.
                        </p>
                        <Link
                            to="../channel-manager" relative="path"
                            className="mt-4 inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90"
                        >
                            Open the channel manager
                        </Link>
                    </section>
                </div>
            </div>
        )
    }

    const priceable = status.roomTypes.filter((rt) => rt.nestizListingId)

    return (
        <div className="h-full overflow-y-auto bg-card">
            <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
                <NestizModeStrip status={status} />
                {banner}

                {status.outbox.lastError && (
                    <p className="text-xs text-red-600 dark:text-red-400">Last queue error: {status.outbox.lastError}</p>
                )}

                {/* Stored ids came from a different key, so nothing stored can be
                    addressed and saving a price would push into the wrong world. */}
                {status.nestizPropertyId && !status.modeMatches && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                        The saved ids were created in <strong>{status.storedMode}</strong> mode but the key is
                        now <strong>{status.currentMode}</strong>. Run <strong>Send to Nestiz</strong> from
                        the <Link to="../channel-manager" relative="path" className="underline">channel manager</Link> before
                        changing prices.
                    </div>
                )}

                {/* One calendar per room type: a rate belongs to a listing, and a
                    listing is one room type. */}
                {priceable.length === 0 ? (
                    <section className="rounded-xl border border-border bg-card p-5">
                        <p className="text-sm text-muted-foreground">
                            No room type exists in Nestiz yet. Run <strong>Send to Nestiz</strong> from
                            the <Link to="../channel-manager" relative="path" className="underline">channel manager</Link>,
                            then come back to set the prices.
                        </p>
                    </section>
                ) : priceable.map((rt) => (
                    <section key={rt.id} className="rounded-xl border border-border bg-card p-4 sm:p-5">
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h2 className="text-sm font-bold uppercase tracking-wide text-foreground">{rt.label}</h2>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                    {/* Drift matters: a room Nestiz does not know about can
                                        never be sold, and one it still counts can be oversold. */}
                                    {rt.unitsDrifted ? (
                                        <span className="text-amber-600 dark:text-amber-400">
                                            {rt.units} rooms in Nestiz, {rt.liveUnitCount} in Lemas &mdash; re-check the room counts
                                        </span>
                                    ) : (
                                        <>{rt.liveUnitCount} room{rt.liveUnitCount === 1 ? '' : 's'}</>
                                    )}
                                </p>
                            </div>
                            <NestizChannelChips roomType={rt} />
                        </div>
                        <NestizRateCalendar roomTypeId={rt.id} onSaved={() => { void reload() }} />
                    </section>
                ))}
            </div>
        </div>
    )
}
