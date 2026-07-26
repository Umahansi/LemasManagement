import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
    getTemplates,
    getFieldCatalog,
    getTemplateFile,
    saveFields,
    type InvoiceTemplate,
    type FieldCatalogEntry,
    type TemplateField,
} from '../services/invoiceTemplateService'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

// Rendered at a fixed scale for legibility while mapping - click coordinates
// are converted back to real PDF points (and the canvas's top-down Y flipped
// to the PDF's bottom-up Y) before being saved.
const RENDER_SCALE = 1.5

type Rect = { x: number; y: number; width: number; height: number }

function InvoiceTemplateMapperPage() {
    const { id: propertyId, templateId } = useParams<{ id: string; templateId: string }>()
    const navigate = useNavigate()
    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const dragStart = useRef<{ x: number; y: number } | null>(null)

    const [template, setTemplate] = useState<InvoiceTemplate | null>(null)
    const [catalog, setCatalog] = useState<FieldCatalogEntry[]>([])
    const [fields, setFields] = useState<TemplateField[]>([])
    const [rowHeight, setRowHeight] = useState<number>(20)
    const [selectedKey, setSelectedKey] = useState<string | null>(null)
    const [dragRect, setDragRect] = useState<Rect | null>(null)
    const [loading, setLoading] = useState(true)
    const [pdfRendering, setPdfRendering] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    // Fetches template + catalog metadata and unmounts the loading screen -
    // the canvas element below only exists in the DOM once loading is false,
    // so PDF rendering has to happen in a separate effect that runs after
    // this one (see below), once canvasRef is actually attached.
    useEffect(() => {
        if (!propertyId || !templateId) return
        let cancelled = false

        const load = async () => {
            setLoading(true)
            setError(null)
            try {
                const [templates, fieldCatalog] = await Promise.all([
                    getTemplates(propertyId),
                    getFieldCatalog(),
                ])
                const found = templates.find((t) => t._id === templateId)
                if (!found) {
                    if (!cancelled) setError('Template not found.')
                    return
                }
                if (cancelled) return
                setTemplate(found)
                setFields(found.fields)
                if (found.rowHeight) setRowHeight(found.rowHeight)
                setCatalog(fieldCatalog)
            } catch (err) {
                console.error('Invoice template mapper metadata load failed:', err)
                if (!cancelled) setError('Could not load the template.')
            } finally {
                if (!cancelled) setLoading(false)
            }
        }

        load()
        return () => {
            cancelled = true
        }
    }, [propertyId, templateId])

    // Runs once the metadata above has loaded and the canvas element is
    // actually in the DOM (loading === false makes the <canvas> mount).
    useEffect(() => {
        if (loading || !template || !templateId) return
        let cancelled = false

        const renderPdf = async () => {
            setPdfRendering(true)
            try {
                const fileBytes = await getTemplateFile(templateId)
                const doc = await pdfjsLib.getDocument({ data: new Uint8Array(fileBytes) }).promise
                const page = await doc.getPage(1)
                const viewport = page.getViewport({ scale: RENDER_SCALE })
                const canvas = canvasRef.current
                if (!canvas || cancelled) return
                canvas.width = viewport.width
                canvas.height = viewport.height
                const context = canvas.getContext('2d')
                if (!context) return
                await page.render({ canvasContext: context, viewport, canvas }).promise
            } catch (err) {
                console.error('Invoice template PDF render failed:', err)
                if (!cancelled) setError('Could not render the template preview.')
            } finally {
                if (!cancelled) setPdfRendering(false)
            }
        }

        renderPdf()
        return () => {
            cancelled = true
        }
    }, [loading, template, templateId])

    const getCanvasPoint = (e: MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current
        if (!canvas) return { x: 0, y: 0 }
        const rect = canvas.getBoundingClientRect()
        const scaleX = canvas.width / rect.width
        const scaleY = canvas.height / rect.height
        return {
            x: (e.clientX - rect.left) * scaleX,
            y: (e.clientY - rect.top) * scaleY,
        }
    }

    const handleMouseDown = (e: MouseEvent<HTMLCanvasElement>) => {
        if (!selectedKey) return
        dragStart.current = getCanvasPoint(e)
        setDragRect(null)
    }

    const handleMouseMove = (e: MouseEvent<HTMLCanvasElement>) => {
        if (!dragStart.current || !selectedKey) return
        const point = getCanvasPoint(e)
        setDragRect({
            x: Math.min(dragStart.current.x, point.x),
            y: Math.min(dragStart.current.y, point.y),
            width: Math.abs(point.x - dragStart.current.x),
            height: Math.abs(point.y - dragStart.current.y),
        })
    }

    const handleMouseUp = () => {
        const rect = dragRect
        dragStart.current = null
        if (!rect || !selectedKey || !template || rect.width < 4 || rect.height < 4) {
            setDragRect(null)
            return
        }

        const pdfX = rect.x / RENDER_SCALE
        const pdfWidth = rect.width / RENDER_SCALE
        const pdfHeight = rect.height / RENDER_SCALE
        const pdfY = template.pageHeight - (rect.y + rect.height) / RENDER_SCALE

        setFields((prev) => {
            // Redrawing a field's box shouldn't reset whether it's part of
            // the repeating row - that's a property of the field slot, not
            // of one particular drawn box.
            const previousIsRepeating = prev.find((f) => f.key === selectedKey)?.isRepeating
            return [
                ...prev.filter((f) => f.key !== selectedKey),
                { key: selectedKey, x: pdfX, y: pdfY, width: pdfWidth, height: pdfHeight, isRepeating: previousIsRepeating },
            ]
        })
        setDragRect(null)
    }

    const handleRemoveField = (key: string) => {
        setFields((prev) => prev.filter((f) => f.key !== key))
    }

    const handleToggleRepeating = (key: string) => {
        setFields((prev) => prev.map((f) => (f.key === key ? { ...f, isRepeating: !f.isRepeating } : f)))
    }

    const handleSave = async () => {
        if (!templateId) return
        setSaving(true)
        setError(null)
        try {
            await saveFields(templateId, fields, rowHeight)
            navigate(`/properties/${propertyId}`)
        } catch {
            setError('Could not save the field mapping.')
        } finally {
            setSaving(false)
        }
    }

    const toCanvasRect = (field: TemplateField) => {
        if (!template) return { left: 0, top: 0, width: 0, height: 0 }
        return {
            left: field.x * RENDER_SCALE,
            top: (template.pageHeight - field.y - field.height) * RENDER_SCALE,
            width: field.width * RENDER_SCALE,
            height: field.height * RENDER_SCALE,
        }
    }

    if (loading) return <div className="p-6 text-sm text-muted-foreground">Loading template...</div>
    if (error && !template) return <div className="p-6 text-sm text-destructive">{error}</div>
    if (!template) return null

    const mappedKeys = new Set(fields.map((f) => f.key))

    return (
        <div className="flex h-full min-h-screen flex-col bg-muted text-foreground">
            <div className="flex items-center justify-between border-b border-border bg-card px-6 py-4">
                <div>
                    <h1 className="text-lg font-semibold">Map invoice fields</h1>
                    <p className="text-sm text-muted-foreground">
                        {template.fileName} &middot; {template.kind} &middot; {template.currency}
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    {error && <span className="text-sm text-destructive">{error}</span>}
                    <button
                        type="button"
                        onClick={() => navigate(`/properties/${propertyId}`)}
                        className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:border-ring"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving}
                        className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    >
                        {saving ? 'Saving...' : 'Save mapping'}
                    </button>
                </div>
            </div>

            <div className="flex flex-1 min-h-0">
                <div className="w-72 shrink-0 overflow-y-auto border-r border-border bg-card p-4">
                    <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Fields ({mappedKeys.size}/{catalog.length} mapped)
                    </p>
                    <ul className="space-y-1">
                        {catalog.map((entry) => {
                            const isMapped = mappedKeys.has(entry.key)
                            const isSelected = selectedKey === entry.key
                            const field = fields.find((f) => f.key === entry.key)
                            return (
                                <li key={entry.key}>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedKey(entry.key)}
                                        className={[
                                            'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm',
                                            isSelected
                                                ? 'bg-accent text-accent-foreground'
                                                : isMapped
                                                ? 'bg-muted text-foreground hover:bg-border'
                                                : 'text-muted-foreground hover:bg-muted',
                                        ].join(' ')}
                                    >
                                        <span>{entry.label}</span>
                                        {isMapped && (
                                            <span
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    handleRemoveField(entry.key)
                                                }}
                                                className="text-xs font-medium text-muted-foreground hover:text-destructive"
                                            >
                                                clear
                                            </span>
                                        )}
                                    </button>
                                    {isMapped && (
                                        <label className="mt-1 flex items-center gap-1.5 px-3 text-xs text-muted-foreground">
                                            <input
                                                type="checkbox"
                                                checked={Boolean(field?.isRepeating)}
                                                onChange={() => handleToggleRepeating(entry.key)}
                                                className="h-3.5 w-3.5 rounded border-input"
                                            />
                                            Repeats per unit row (combined invoices)
                                        </label>
                                    )}
                                </li>
                            )
                        })}
                    </ul>

                    {fields.some((f) => f.isRepeating) && (
                        <div className="mt-4 space-y-1 border-t border-border pt-4">
                            <label className="text-xs font-medium text-foreground">Row height (pt)</label>
                            <input
                                type="number"
                                min={1}
                                value={rowHeight}
                                onChange={(e) => setRowHeight(Number(e.target.value) || 0)}
                                className="w-full rounded-lg border border-input px-2 py-1.5 text-sm text-foreground outline-none focus:border-ring"
                            />
                            <p className="text-xs leading-4 text-muted-foreground">
                                Vertical gap between each unit's row on a combined multi-unit invoice.
                            </p>
                        </div>
                    )}
                    <p className="mt-4 text-xs leading-5 text-muted-foreground">
                        Pick a field, then click-and-drag on the PDF to draw its box. Drawing again replaces it.
                    </p>
                </div>

                <div className="flex-1 overflow-auto p-6">
                    <div className="relative inline-block shadow-sm">
                        {pdfRendering && (
                            <p className="mb-2 text-sm text-muted-foreground">Rendering preview...</p>
                        )}
                        <canvas
                            ref={canvasRef}
                            onMouseDown={handleMouseDown}
                            onMouseMove={handleMouseMove}
                            onMouseUp={handleMouseUp}
                            className={selectedKey ? 'cursor-crosshair' : 'cursor-default'}
                        />
                        {fields.map((field) => {
                            const rect = toCanvasRect(field)
                            const label = catalog.find((c) => c.key === field.key)?.label ?? field.key
                            return (
                                <div
                                    key={field.key}
                                    style={{ position: 'absolute', left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
                                    className="pointer-events-none border-2 border-emerald-500 bg-emerald-400/20"
                                >
                                    <span className="absolute -top-4 left-0 whitespace-nowrap text-[10px] font-medium text-emerald-700">
                                        {label}
                                    </span>
                                </div>
                            )
                        })}
                        {dragRect && (
                            <div
                                style={{ position: 'absolute', left: dragRect.x, top: dragRect.y, width: dragRect.width, height: dragRect.height }}
                                className="pointer-events-none border-2 border-dashed border-blue-500 bg-blue-400/20"
                            />
                        )}
                    </div>
                </div>
            </div>
        </div>
    )
}

export default InvoiceTemplateMapperPage
