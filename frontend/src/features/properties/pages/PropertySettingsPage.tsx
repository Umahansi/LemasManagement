import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import axios from 'axios'
import { BedDouble, Building2, Camera, Check, ChevronDown, ChevronRight, FileText, Loader2, Minus, Pencil, Plus, Trash2, Upload, X } from 'lucide-react'
import type { PropertyDetailContext } from '../components/PropertyDetailLayout'
import RateEditor from '../components/RateEditor'
import { createRooms, deleteRoomType, deleteUnit, getUnits, updateUnit, type Unit } from '../services/unitService'
import {
    getTemplates,
    uploadTemplate,
    type InvoiceTemplate,
    type InvoiceTemplateCurrency,
    type InvoiceTemplateKind,
} from '../../invoices/services/invoiceTemplateService'
import { uploadCoverImage, updateCoverImagePosition } from '../services/propertyService'
import { useAuth } from '../../auth/AuthContext'
import { generateRoomNames } from '../utils/roomNames'
import { useSelectedProperty } from '../../../shared/SelectedPropertyContext'

const TEMPLATE_SLOTS: { kind: InvoiceTemplateKind; currency: InvoiceTemplateCurrency; label: string }[] = [
    { kind: 'invoice', currency: 'LKR', label: 'Invoice - LKR' },
    { kind: 'invoice', currency: 'USD', label: 'Invoice - USD' },
    { kind: 'proforma', currency: 'LKR', label: 'Proforma - LKR' },
    { kind: 'proforma', currency: 'USD', label: 'Proforma - USD' },
]

const ROOM_TYPE_SUGGESTIONS = ['Standard Room', 'Deluxe Room', 'Superior Room', 'Family Room', 'Suite', 'Cabana', 'Villa', 'Whole Bungalow', 'Dormitory']

const errorText = (err: unknown, fallback: string) =>
    axios.isAxiosError(err) && err.response?.data?.message ? String(err.response.data.message) : fallback

const naturalCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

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

/** Text that turns into an input on the pencil; Enter saves, Esc cancels. */
function InlineEdit({
    value,
    onSave,
    disabled,
    className,
    label,
}: {
    value: string
    onSave: (next: string) => Promise<boolean>
    disabled?: boolean
    className?: string
    label: string
}) {
    const [editing, setEditing] = useState(false)
    const [draft, setDraft] = useState(value)
    const [saving, setSaving] = useState(false)

    const save = async () => {
        const next = draft.trim()
        if (!next || next === value) {
            setEditing(false)
            setDraft(value)
            return
        }
        setSaving(true)
        const ok = await onSave(next)
        setSaving(false)
        if (ok) setEditing(false)
    }

    if (!editing) {
        return (
            <span className="inline-flex min-w-0 items-center gap-1.5">
                <span className={`truncate ${className ?? ''}`}>{value}</span>
                {!disabled && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation()
                            setDraft(value)
                            setEditing(true)
                        }}
                        aria-label={`Rename ${label}`}
                        title={`Rename ${label}`}
                        className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                        <Pencil className="h-3.5 w-3.5" />
                    </button>
                )}
            </span>
        )
    }
    return (
        <span className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            <input
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault()
                        save()
                    } else if (e.key === 'Escape') {
                        setEditing(false)
                        setDraft(value)
                    }
                }}
                aria-label={`New name for ${label}`}
                className="h-7 w-40 rounded-md border border-input bg-card px-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/20"
            />
            <button type="button" onClick={save} disabled={saving} aria-label="Save" className="rounded p-1 text-emerald-600 hover:bg-muted">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            </button>
            <button
                type="button"
                onClick={() => {
                    setEditing(false)
                    setDraft(value)
                }}
                aria-label="Cancel"
                className="rounded p-1 text-muted-foreground hover:bg-muted"
            >
                <X className="h-3.5 w-3.5" />
            </button>
        </span>
    )
}

/** Per-property settings: room types (with counts) and invoice templates. */
function PropertySettingsPage() {
    const { property } = useOutletContext<PropertyDetailContext>()
    const navigate = useNavigate()
    const { isAdmin } = useAuth()
    const { refreshProperties } = useSelectedProperty()
    const admin = isAdmin()

    const [units, setUnits] = useState<Unit[]>([])
    const [unitsLoading, setUnitsLoading] = useState(true)
    const [roomsError, setRoomsError] = useState<string | null>(null)
    const [busy, setBusy] = useState<string | null>(null)
    const [expanded, setExpanded] = useState<Set<string>>(new Set())
    const [addCounts, setAddCounts] = useState<Record<string, string>>({})
    // Optional first name/number for "Add rooms" on each type, e.g. "104".
    const [addFrom, setAddFrom] = useState<Record<string, string>>({})
    const [newType, setNewType] = useState({ type: '', count: '1', price: '', first: '' })

    const [templates, setTemplates] = useState<InvoiceTemplate[]>([])
    const [templatesLoading, setTemplatesLoading] = useState(true)
    const [uploadingSlot, setUploadingSlot] = useState<string | null>(null)
    const [templatesError, setTemplatesError] = useState<string | null>(null)
    const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({})

    // Cover photo (moved here from the old property page).
    const location = useLocation()
    const [notice, setNotice] = useState<string | null>((location.state as { coverImageWarning?: string } | null)?.coverImageWarning ?? null)
    const [coverOverride, setCoverOverride] = useState<string | null>(null)
    const [positionOverride, setPositionOverride] = useState<string | null>(null)
    const [coverUploading, setCoverUploading] = useState(false)
    const [coverError, setCoverError] = useState<string | null>(null)

    useEffect(() => {
        if (!property) return
        let cancelled = false
        getUnits(property._id)
            .then((data) => !cancelled && setUnits(data))
            .finally(() => !cancelled && setUnitsLoading(false))
        getTemplates(property._id)
            .then((data) => !cancelled && setTemplates(data))
            .finally(() => !cancelled && setTemplatesLoading(false))
        return () => {
            cancelled = true
        }
    }, [property])

    // Rooms grouped by room type.
    const roomTypes = useMemo(() => {
        const map = new Map<string, Unit[]>()
        units.forEach((u) => {
            const key = u.type?.trim() || 'Rooms'
            map.set(key, [...(map.get(key) ?? []), u])
        })
        return [...map.entries()]
            .sort(([a], [b]) => naturalCompare(a, b))
            .map(([type, rooms]) => ({ type, rooms: [...rooms].sort((a, b) => naturalCompare(a.name, b.name)) }))
    }, [units])

    if (!property) return <div className="p-6 text-sm text-muted-foreground">Property not found.</div>

    const afterRoomChange = () => refreshProperties()

    const addRooms = async (type: string, count: number, pricePerNight?: number, firstName?: string) => {
        setRoomsError(null)
        setBusy(`add:${type}`)
        try {
            // A starting number names them exactly (100, 101…); otherwise the server numbers them.
            const names = firstName?.trim() ? generateRoomNames(count, type, firstName) : undefined
            const created = await createRooms(property._id, names ? { type, names, pricePerNight } : { type, count, pricePerNight })
            setUnits((prev) => [...prev, ...created])
            setExpanded((prev) => new Set(prev).add(type))
            afterRoomChange()
            return true
        } catch (err) {
            setRoomsError(errorText(err, 'Could not add rooms.'))
            return false
        } finally {
            setBusy(null)
        }
    }

    const removeRoomType = async (type: string, rooms: Unit[]) => {
        if (!window.confirm(`Delete the room type "${type}" and all ${rooms.length} of its rooms? This cannot be undone.`)) return
        setRoomsError(null)
        setBusy(`deltype:${type}`)
        try {
            if (rooms.every((r) => r.type?.trim())) {
                await deleteRoomType(property._id, type)
            } else {
                // Older rooms saved without a type - remove them one by one.
                for (const room of rooms) await deleteUnit(room._id)
            }
            setUnits((prev) => prev.filter((u) => !rooms.some((r) => r._id === u._id)))
            afterRoomChange()
        } catch (err) {
            setRoomsError(errorText(err, 'Could not delete this room type.'))
        } finally {
            setBusy(null)
        }
    }

    const removeRoom = async (room: Unit) => {
        if (!window.confirm(`Delete room "${room.name}"? This cannot be undone.`)) return
        setRoomsError(null)
        setBusy(`del:${room._id}`)
        try {
            await deleteUnit(room._id)
            setUnits((prev) => prev.filter((u) => u._id !== room._id))
            afterRoomChange()
        } catch (err) {
            setRoomsError(errorText(err, 'Could not delete this room.'))
        } finally {
            setBusy(null)
        }
    }

    const renameRoom = async (room: Unit, name: string) => {
        setRoomsError(null)
        try {
            const updated = await updateUnit(room._id, { name })
            setUnits((prev) => prev.map((u) => (u._id === updated._id ? updated : u)))
            afterRoomChange()
            return true
        } catch (err) {
            setRoomsError(errorText(err, 'Could not rename the room.'))
            return false
        }
    }

    // Renames the category on every room of this type.
    const renameRoomType = async (from: string, rooms: Unit[], to: string) => {
        setRoomsError(null)
        if (roomTypes.some((t) => t.type.toLowerCase() === to.toLowerCase() && t.type !== from)) {
            if (!window.confirm(`"${to}" already exists. Move these ${rooms.length} rooms into it?`)) return false
        }
        try {
            const updated = await Promise.all(rooms.map((r) => updateUnit(r._id, { type: to })))
            setUnits((prev) => prev.map((u) => updated.find((x) => x._id === u._id) ?? u))
            setExpanded((prev) => {
                const next = new Set(prev)
                if (next.delete(from)) next.add(to)
                return next
            })
            afterRoomChange()
            return true
        } catch (err) {
            setRoomsError(errorText(err, 'Could not rename the room type.'))
            return false
        }
    }

    const toggleStatus = async (room: Unit) => {
        setBusy(`status:${room._id}`)
        try {
            const updated = await updateUnit(room._id, { status: room.status === 'Active' ? 'Inactive' : 'Active' })
            setUnits((prev) => prev.map((u) => (u._id === updated._id ? updated : u)))
        } catch (err) {
            setRoomsError(errorText(err, 'Could not update the room.'))
        } finally {
            setBusy(null)
        }
    }

    const submitNewType = async (e: React.FormEvent) => {
        e.preventDefault()
        const type = newType.type.trim()
        const count = Math.floor(Number(newType.count))
        if (!type) return setRoomsError('Name the room type.')
        if (!(count >= 1)) return setRoomsError('Add at least 1 room.')
        if (roomTypes.some((t) => t.type.toLowerCase() === type.toLowerCase())) return setRoomsError(`"${type}" already exists - use Add rooms on it instead.`)
        if (await addRooms(type, count, newType.price ? Number(newType.price) : undefined, newType.first)) setNewType({ type: '', count: '1', price: '', first: '' })
    }

    const slotKey = (kind: InvoiceTemplateKind, currency: InvoiceTemplateCurrency) => `${kind}-${currency}`
    const handleUploadTemplate = async (kind: InvoiceTemplateKind, currency: InvoiceTemplateCurrency, file: File) => {
        const key = slotKey(kind, currency)
        setUploadingSlot(key)
        setTemplatesError(null)
        try {
            const uploaded = await uploadTemplate(property._id, kind, currency, file)
            setTemplates((prev) => [...prev.filter((t) => !(t.kind === kind && t.currency === currency)), uploaded])
            navigate(`/properties/${property._id}/invoice-templates/${uploaded._id}/map`)
        } catch {
            setTemplatesError('Could not upload the template. Make sure it is a valid PDF.')
        } finally {
            setUploadingSlot(null)
        }
    }

    const coverImage = coverOverride ?? property.coverImage
    const coverPosition = positionOverride ?? property.coverImagePosition ?? 'center'

    // Click the photo to choose which part stays visible when it's cropped.
    const repositionCover = async (e: React.MouseEvent<HTMLImageElement>) => {
        const rect = e.currentTarget.getBoundingClientRect()
        const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100))
        const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100))
        const position = `${x.toFixed(1)}% ${y.toFixed(1)}%`
        setPositionOverride(position)
        try {
            await updateCoverImagePosition(property._id, position)
            refreshProperties()
        } catch {
            setCoverError('Could not save the new position.')
        }
    }

    const changeCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        setCoverUploading(true)
        setCoverError(null)
        try {
            const updated = await uploadCoverImage(property._id, file)
            setCoverOverride(updated.coverImage ?? null)
            refreshProperties()
        } catch {
            setCoverError('Could not upload the photo. Use a JPG, PNG or WEBP under 5MB.')
        } finally {
            setCoverUploading(false)
        }
    }

    const field = 'h-9 rounded-md border border-input bg-card px-2.5 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/20'
    const totalRooms = units.length
    const activeRooms = units.filter((u) => u.status === 'Active').length

    return (
        <div className="h-full overflow-y-auto bg-card">
            <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
                {notice && (
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                        <span>{notice}</span>
                        <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                )}

                {admin && (
                    <Card title="Cover photo" description="Shown at the top of the Overview. Click the photo to choose which part stays visible.">
                        <div className="relative h-56 overflow-hidden rounded-lg bg-muted sm:h-72">
                            {coverImage ? (
                                <img src={coverImage} alt="" onClick={repositionCover} style={{ objectPosition: coverPosition }} className="h-full w-full cursor-crosshair object-cover" />
                            ) : (
                                <div className="flex h-full items-center justify-center text-muted-foreground">
                                    <Building2 className="h-10 w-10" />
                                </div>
                            )}
                            <label className="absolute right-3 top-3 inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-card/90 px-3 py-1.5 text-xs font-semibold text-foreground shadow-sm hover:bg-card">
                                {coverUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                                {coverUploading ? 'Uploading…' : coverImage ? 'Change photo' : 'Upload photo'}
                                <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={coverUploading} onChange={changeCover} />
                            </label>
                        </div>
                        {coverError && <p className="mt-2 text-sm text-destructive">{coverError}</p>}
                    </Card>
                )}

                <Card
                    title="Room types"
                    description={`${roomTypes.length} ${roomTypes.length === 1 ? 'type' : 'types'} · ${totalRooms} ${totalRooms === 1 ? 'room' : 'rooms'}${activeRooms !== totalRooms ? ` (${activeRooms} active)` : ''}. Each room appears on the calendar and can be booked on its own.`}
                >
                    {roomsError && <p className="mb-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{roomsError}</p>}

                    {unitsLoading ? (
                        <p className="text-sm text-muted-foreground">Loading rooms…</p>
                    ) : roomTypes.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No rooms yet{admin ? ' - add a room type below.' : '.'}</p>
                    ) : (
                        <ul className="space-y-2">
                            {roomTypes.map(({ type, rooms }) => {
                                const open = expanded.has(type)
                                const prices = [...new Set(rooms.map((r) => r.pricePerNight).filter((p): p is number => p != null))]
                                const active = rooms.filter((r) => r.status === 'Active').length
                                const addCount = addCounts[type] ?? '1'
                                return (
                                    <li key={type} className="overflow-hidden rounded-lg border border-border">
                                        <div className="flex flex-wrap items-center gap-3 bg-muted/50 px-3 py-2.5">
                                            <div
                                                role="button"
                                                tabIndex={0}
                                                onKeyDown={(e) => {
                                                    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
                                                    e.preventDefault()
                                                    setExpanded((prev) => {
                                                        const next = new Set(prev)
                                                        if (next.has(type)) next.delete(type)
                                                        else next.add(type)
                                                        return next
                                                    })
                                                }}
                                                onClick={() =>
                                                    setExpanded((prev) => {
                                                        const next = new Set(prev)
                                                        if (next.has(type)) next.delete(type)
                                                        else next.add(type)
                                                        return next
                                                    })
                                                }
                                                aria-expanded={open}
                                                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                                            >
                                                {open ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
                                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary text-secondary-foreground">
                                                    <BedDouble className="h-4 w-4" />
                                                </span>
                                                <span className="min-w-0">
                                                    <span className="block text-sm font-semibold text-foreground">
                                                        <InlineEdit
                                                            value={type}
                                                            label={`room type ${type}`}
                                                            disabled={!admin}
                                                            onSave={(to) => renameRoomType(type, rooms, to)}
                                                        />
                                                    </span>
                                                    <span className="block text-xs text-muted-foreground">
                                                        {rooms.length} {rooms.length === 1 ? 'room' : 'rooms'}
                                                        {active !== rooms.length && ` · ${active} active`}
                                                        {prices.length > 0 && ` · Rs ${prices.map((p) => p.toLocaleString()).join(' / ')} per night`}
                                                    </span>
                                                </span>
                                            </div>
                                            <span className="rounded-full bg-card px-2.5 py-0.5 text-sm font-bold tabular-nums text-foreground ring-1 ring-border">× {rooms.length}</span>
                                            {admin && (
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {!open && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setExpanded((prev) => new Set(prev).add(type))}
                                                            className="h-8 rounded-md border border-border bg-card px-2.5 text-xs font-semibold text-foreground hover:bg-muted"
                                                        >
                                                            Set rates
                                                        </button>
                                                    )}
                                                    <div className="flex h-8 items-center rounded-md border border-input bg-card">
                                                        <button
                                                            type="button"
                                                            onClick={() => setAddCounts((p) => ({ ...p, [type]: String(Math.max(1, (Number(addCount) || 1) - 1)) }))}
                                                            aria-label="Fewer"
                                                            className="flex h-full w-7 items-center justify-center text-muted-foreground hover:text-foreground"
                                                        >
                                                            <Minus className="h-3 w-3" />
                                                        </button>
                                                        <span className="w-6 text-center text-sm font-semibold tabular-nums">{addCount}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setAddCounts((p) => ({ ...p, [type]: String((Number(addCount) || 1) + 1) }))}
                                                            aria-label="More"
                                                            className="flex h-full w-7 items-center justify-center text-muted-foreground hover:text-foreground"
                                                        >
                                                            <Plus className="h-3 w-3" />
                                                        </button>
                                                    </div>
                                                    <input
                                                        value={addFrom[type] ?? ''}
                                                        onChange={(e) => setAddFrom((p) => ({ ...p, [type]: e.target.value }))}
                                                        placeholder="from no."
                                                        aria-label={`First new room number for ${type}`}
                                                        title="Optional - e.g. 104 adds 104, 105…"
                                                        className="h-8 w-20 rounded-md border border-input bg-card px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring/20"
                                                    />
                                                    <button
                                                        type="button"
                                                        disabled={busy !== null}
                                                        onClick={async () => {
                                                            const ok = await addRooms(type === 'Rooms' && !rooms[0]?.type ? 'Room' : type, Number(addCount) || 1, prices[0], addFrom[type])
                                                            if (ok) setAddFrom((p) => ({ ...p, [type]: '' }))
                                                        }}
                                                        className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                                                    >
                                                        {busy === `add:${type}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                                                        Add rooms
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={busy !== null}
                                                        onClick={() => removeRoomType(type, rooms)}
                                                        title="Delete room type"
                                                        aria-label={`Delete room type ${type}`}
                                                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                                                    >
                                                        {busy === `deltype:${type}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                        {open && admin && (
                                            <RateEditor
                                                propertyId={property._id}
                                                type={type}
                                                rooms={rooms}
                                                onSaved={(updated) => {
                                                    setUnits((prev) => prev.map((u) => updated.find((x) => x._id === u._id) ?? u))
                                                    afterRoomChange()
                                                }}
                                            />
                                        )}
                                        {open && (
                                            <ul className="divide-y divide-border">
                                                {rooms.map((room) => (
                                                    <li key={room._id} className="flex items-center gap-3 px-4 py-2 text-sm">
                                                        <span className="min-w-0 flex-1 font-medium text-foreground">
                                                            <InlineEdit value={room.name} label={`room ${room.name}`} disabled={!admin} onSave={(name) => renameRoom(room, name)} />
                                                        </span>
                                                        {room.pricePerNight != null && <span className="text-xs text-muted-foreground">Rs {room.pricePerNight.toLocaleString()}</span>}
                                                        <button
                                                            type="button"
                                                            disabled={!admin || busy !== null}
                                                            onClick={() => toggleStatus(room)}
                                                            title={admin ? 'Click to switch Active / Inactive' : undefined}
                                                            className={`rounded-full px-2.5 py-0.5 text-xs font-medium disabled:cursor-default ${
                                                                room.status === 'Active'
                                                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                                                                    : 'bg-muted text-muted-foreground'
                                                            }`}
                                                        >
                                                            {room.status}
                                                        </button>
                                                        {admin && (
                                                            <button
                                                                type="button"
                                                                disabled={busy !== null}
                                                                onClick={() => removeRoom(room)}
                                                                aria-label={`Delete ${room.name}`}
                                                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                                                            >
                                                                {busy === `del:${room._id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                                                            </button>
                                                        )}
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </li>
                                )
                            })}
                        </ul>
                    )}

                    {admin && (
                        <form onSubmit={submitNewType} className="mt-4 flex flex-wrap items-end gap-2 rounded-lg border border-dashed border-border p-3">
                            <datalist id="settings-room-types">
                                {ROOM_TYPE_SUGGESTIONS.map((s) => (
                                    <option key={s} value={s} />
                                ))}
                            </datalist>
                            <div className="min-w-[180px] flex-1">
                                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">New room category</label>
                                <input value={newType.type} onChange={(e) => setNewType((p) => ({ ...p, type: e.target.value }))} list="settings-room-types" placeholder="e.g. Deluxe Room" className={`${field} w-full`} />
                            </div>
                            <div>
                                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Rooms</label>
                                <input type="number" min={1} value={newType.count} onChange={(e) => setNewType((p) => ({ ...p, count: e.target.value }))} className={`${field} w-20 text-center`} />
                            </div>
                            <div>
                                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">First room no.</label>
                                <input value={newType.first} onChange={(e) => setNewType((p) => ({ ...p, first: e.target.value }))} placeholder="e.g. 100" className={`${field} w-24`} />
                            </div>
                            <div>
                                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Price / night (optional)</label>
                                <input type="number" min={0} value={newType.price} onChange={(e) => setNewType((p) => ({ ...p, price: e.target.value }))} placeholder="0" className={`${field} w-32 text-right`} />
                            </div>
                            <button type="submit" disabled={busy !== null} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
                                <Plus className="h-4 w-4" /> Add room type
                            </button>
                        </form>
                    )}
                </Card>

                {admin && (
                    <Card
                        title="Invoice templates"
                        description="Upload this property's own invoice / proforma PDF for each currency, then click on the preview to mark where each field (guest name, dates, totals…) goes."
                    >
                        {templatesError && <p className="mb-3 text-sm text-destructive">{templatesError}</p>}
                        {templatesLoading ? (
                            <p className="text-sm text-muted-foreground">Loading templates…</p>
                        ) : (
                            <ul className="space-y-2">
                                {TEMPLATE_SLOTS.map((slot) => {
                                    const key = slotKey(slot.kind, slot.currency)
                                    const existing = templates.find((t) => t.kind === slot.kind && t.currency === slot.currency)
                                    const isUploading = uploadingSlot === key
                                    const isMapped = Boolean(existing && existing.fields.length > 0)
                                    return (
                                        <li key={key} className="flex flex-col gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                                            <div className="flex min-w-0 items-center gap-2">
                                                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                                                <span className="font-medium text-foreground">{slot.label}</span>
                                                {existing && (
                                                    <span className="truncate text-xs text-muted-foreground">
                                                        {existing.fileName} · {isMapped ? `${existing.fields.length} fields mapped` : 'not mapped yet'}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex shrink-0 items-center gap-2">
                                                {existing && (
                                                    <button
                                                        type="button"
                                                        onClick={() => navigate(`/properties/${property._id}/invoice-templates/${existing._id}/map`)}
                                                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                                            isMapped ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                                                        }`}
                                                    >
                                                        {isMapped ? 'Edit mapping' : 'Map fields'}
                                                    </button>
                                                )}
                                                <input
                                                    ref={(el) => {
                                                        fileInputRefs.current[key] = el
                                                    }}
                                                    type="file"
                                                    accept="application/pdf"
                                                    className="hidden"
                                                    onChange={(e) => {
                                                        const file = e.target.files?.[0]
                                                        e.target.value = ''
                                                        if (file) handleUploadTemplate(slot.kind, slot.currency, file)
                                                    }}
                                                />
                                                <button
                                                    type="button"
                                                    disabled={isUploading}
                                                    onClick={() => fileInputRefs.current[key]?.click()}
                                                    className="flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                                                >
                                                    <Upload className="h-3.5 w-3.5" />
                                                    {isUploading ? 'Uploading…' : existing ? 'Replace' : 'Upload'}
                                                </button>
                                            </div>
                                        </li>
                                    )
                                })}
                            </ul>
                        )}
                    </Card>
                )}
            </div>
        </div>
    )
}

export default PropertySettingsPage
