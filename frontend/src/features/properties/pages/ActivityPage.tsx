import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import axios from 'axios'
import {
    BedDouble, BriefcaseBusiness, ChevronDown, ChevronRight, DollarSign, Loader2, Plug, Search, Bot, User,
    type LucideIcon,
} from 'lucide-react'
import {
    getAuditActors, getAuditLog, type AuditCategory, type AuditEntry, type AuditFilters,
} from '../services/auditService'

// The property's audit log: every change, who made it, and what it was before.
// Admin-only - the route and the API both refuse anyone else.

const CATEGORIES: { key: AuditCategory; label: string; icon: LucideIcon; tone: string }[] = [
    { key: 'booking', label: 'Bookings', icon: BriefcaseBusiness, tone: 'bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300' },
    { key: 'rates', label: 'Rates', icon: DollarSign, tone: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300' },
    { key: 'channel', label: 'Channel manager', icon: Plug, tone: 'bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-300' },
    { key: 'property', label: 'Property & rooms', icon: BedDouble, tone: 'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300' },
]
const CATEGORY = Object.fromEntries(CATEGORIES.map((c) => [c.key, c])) as Record<AuditCategory, (typeof CATEGORIES)[number]>

const dayHeading = (iso: string) => {
    const d = new Date(iso)
    const today = new Date()
    const yesterday = new Date(Date.now() - 86_400_000)
    if (d.toDateString() === today.toDateString()) return 'Today'
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
    return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

const messageOf = (err: unknown) => (axios.isAxiosError(err)
    ? err.response?.data?.message ?? 'Could not load the activity log'
    : 'Could not load the activity log')

const who = (e: AuditEntry) => (e.actor.kind === 'system'
    ? e.actor.source ?? 'System'
    : e.actor.name || e.actor.email || 'Someone')

function EntryRow({ entry }: { entry: AuditEntry }) {
    const [open, setOpen] = useState(false)
    const cat = CATEGORY[entry.category]
    const Icon = cat?.icon ?? BriefcaseBusiness
    const changes = entry.changes ?? []
    const ActorIcon = entry.actor.kind === 'system' ? Bot : User

    return (
        <li className="border-b border-border last:border-b-0">
            <div className="flex items-start gap-3 px-4 py-3 sm:px-5">
                <span className="w-12 shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">{timeOf(entry.createdAt)}</span>
                <span
                    title={cat?.label}
                    className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md ring-1 ring-inset ${cat?.tone ?? ''}`}
                >
                    <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                    <p className="text-sm text-foreground">{entry.summary}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                        <ActorIcon className="h-3 w-3" />
                        <span title={entry.actor.email}>{who(entry)}</span>
                        {entry.actor.kind === 'user' && entry.actor.role && <span>· {entry.actor.role}</span>}
                    </p>
                    {changes.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setOpen((v) => !v)}
                            aria-expanded={open}
                            className="mt-1 inline-flex items-center gap-0.5 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
                        >
                            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                            {changes.length} {changes.length === 1 ? 'change' : 'changes'}
                        </button>
                    )}
                    {open && changes.length > 0 && (
                        <div className="mt-2 overflow-x-auto rounded-md border border-border">
                            <table className="w-full text-xs">
                                <thead className="bg-muted/50 text-left text-muted-foreground">
                                    <tr>
                                        <th className="px-3 py-1.5 font-medium">What</th>
                                        <th className="px-3 py-1.5 font-medium">Before</th>
                                        <th className="px-3 py-1.5 font-medium">After</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {changes.map((c, i) => (
                                        <tr key={i} className="border-t border-border align-top">
                                            <td className="px-3 py-1.5 font-medium text-foreground">{c.field}</td>
                                            <td className="px-3 py-1.5 text-muted-foreground">
                                                {c.from == null ? <span className="italic">empty</span> : <span className="line-through decoration-muted-foreground/40">{c.from}</span>}
                                            </td>
                                            <td className="px-3 py-1.5 text-foreground">
                                                {c.to == null ? <span className="italic text-muted-foreground">empty</span> : c.to}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </li>
    )
}

const selectClass = 'h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground'

function ActivityPage() {
    const { id } = useParams()
    const [filters, setFilters] = useState<AuditFilters>({ category: '', actor: '', from: '', to: '', q: '' })
    const [search, setSearch] = useState('')
    // What was loaded, and for which filters. While the filters move on, the
    // old result is not shown: loading is "the result is for another key".
    const [result, setResult] = useState<{
        key: string; entries: AuditEntry[]; nextBefore: string | null; error: string | null
    } | null>(null)
    const [loadingMore, setLoadingMore] = useState(false)
    const [people, setPeople] = useState<{ id: string; name?: string; email?: string }[]>([])
    const key = `${id}|${JSON.stringify(filters)}`
    const current = result?.key === key ? result : null
    const entries = current ? current.entries : null
    const nextBefore = current?.nextBefore ?? null
    const error = current?.error ?? null

    useEffect(() => {
        if (!id) return
        getAuditActors(id).then(setPeople).catch(() => setPeople([]))
    }, [id])

    // Typing searches after a pause rather than on every key.
    useEffect(() => {
        const t = setTimeout(() => setFilters((f) => (f.q === search ? f : { ...f, q: search })), 350)
        return () => clearTimeout(t)
    }, [search])

    // The first page, whenever the filters change. An answer for filters that
    // have since moved on is dropped by the cancel flag.
    useEffect(() => {
        if (!id) return
        let cancelled = false
        getAuditLog(id, filters, null)
            .then((page) => {
                if (!cancelled) setResult({ key, entries: page.entries, nextBefore: page.nextBefore, error: null })
            })
            .catch((err) => {
                if (!cancelled) setResult({ key, entries: [], nextBefore: null, error: messageOf(err) })
            })
        return () => { cancelled = true }
    }, [id, filters, key])

    const loadMore = () => {
        if (!id || !nextBefore) return
        const forKey = key
        setLoadingMore(true)
        getAuditLog(id, filters, nextBefore)
            .then((page) => setResult((prev) => (prev?.key === forKey
                ? { ...prev, entries: [...prev.entries, ...page.entries], nextBefore: page.nextBefore }
                : prev)))
            .catch((err) => setResult((prev) => (prev?.key === forKey ? { ...prev, error: messageOf(err) } : prev)))
            .finally(() => setLoadingMore(false))
    }

    const days = useMemo(() => {
        const groups: { day: string; items: AuditEntry[] }[] = []
        for (const e of entries ?? []) {
            const day = dayHeading(e.createdAt)
            const last = groups[groups.length - 1]
            if (last && last.day === day) last.items.push(e)
            else groups.push({ day, items: [e] })
        }
        return groups
    }, [entries])

    const set = (patch: Partial<AuditFilters>) => setFilters((f) => ({ ...f, ...patch }))
    const filtered = Boolean(filters.category || filters.actor || filters.from || filters.to || filters.q)

    return (
        <div className="flex h-full flex-col bg-card text-foreground">
            <div className="flex shrink-0 flex-wrap items-end gap-2 border-b border-border px-4 py-3 sm:px-6">
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    Type
                    <select className={selectClass} value={filters.category} onChange={(e) => set({ category: e.target.value as AuditCategory | '' })}>
                        <option value="">Everything</option>
                        {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                    </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    Who
                    <select className={selectClass} value={filters.actor} onChange={(e) => set({ actor: e.target.value })}>
                        <option value="">Anyone</option>
                        <option value="system">Platforms & automatic syncs</option>
                        {people.map((p) => <option key={p.id} value={p.id}>{p.name || p.email}</option>)}
                    </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    From
                    <input type="date" className={selectClass} value={filters.from} onChange={(e) => set({ from: e.target.value })} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    To
                    <input type="date" className={selectClass} value={filters.to} onChange={(e) => set({ to: e.target.value })} />
                </label>
                <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs text-muted-foreground">
                    Search
                    <span className="relative">
                        <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <input
                            type="search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Guest name, room, platform…"
                            className={`${selectClass} w-full pl-8`}
                        />
                    </span>
                </label>
                {filtered && (
                    <button
                        type="button"
                        onClick={() => { setSearch(''); setFilters({ category: '', actor: '', from: '', to: '', q: '' }) }}
                        className="h-9 rounded-md px-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                        Clear
                    </button>
                )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
                {error && <p className="mb-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

                {entries === null && (
                    <div className="space-y-3" aria-busy="true">
                        {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-muted" />)}
                    </div>
                )}

                {entries && entries.length === 0 && !error && (
                    <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
                        <p className="text-sm font-medium">{filtered ? 'Nothing matches these filters' : 'No activity recorded yet'}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {filtered
                                ? 'Try a wider date range or clear the filters.'
                                : 'Changes to bookings, rates, the channel manager and property settings will appear here from now on.'}
                        </p>
                    </div>
                )}

                <div className="space-y-5">
                    {days.map((g) => (
                        <section key={g.day}>
                            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.day}</h2>
                            <ul className="overflow-hidden rounded-xl border border-border">
                                {g.items.map((e) => <EntryRow key={e._id} entry={e} />)}
                            </ul>
                        </section>
                    ))}
                </div>

                {nextBefore && (
                    <div className="mt-5 flex justify-center">
                        <button
                            type="button"
                            onClick={loadMore}
                            disabled={loadingMore}
                            className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-card px-4 text-sm font-medium hover:bg-muted disabled:opacity-60"
                        >
                            {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                            Show older
                        </button>
                    </div>
                )}
            </div>
        </div>
    )
}

export default ActivityPage
