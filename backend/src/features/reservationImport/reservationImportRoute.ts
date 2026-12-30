import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import { authenticate, requireAdmin } from '../auth/auth';
import { actorFrom } from '../audit/audit';
import { parseBookingComPdf, type BookingComRow } from './bookingComPdf';
import { commitImport, previewImport, type ImportSource } from './reservationImport';

// Bringing a platform's existing reservations into Lemas from its own list
// (see reservationImport.ts). Admin only: it creates bookings in bulk.
//
//   POST /api/reservation-import/preview   multipart: file, propertyId, source, overrides?
//   POST /api/reservation-import/commit    json: propertyId, source, rows, overrides, selected
//
// The file is read in memory and never stored. Only the reservations taken
// from it are kept, as bookings, when someone confirms.

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const SOURCES: ImportSource[] = ['booking.com'];

router.use(authenticate, requireAdmin);

const sourceOf = (value: unknown): ImportSource | null =>
    SOURCES.includes(String(value) as ImportSource) ? (String(value) as ImportSource) : null;

const overridesOf = (value: unknown): Record<string, string> => {
    try {
        const parsed = typeof value === 'string' ? JSON.parse(value) : value;
        if (!parsed || typeof parsed !== 'object') return {};
        return Object.fromEntries(Object.entries(parsed).filter(([k, v]) => typeof k === 'string' && typeof v === 'string')) as Record<string, string>;
    } catch {
        return {};
    }
};

router.post('/preview', upload.single('file'), async (req: Request, res: Response) => {
    try {
        const propertyId = String(req.body?.propertyId ?? '');
        const source = sourceOf(req.body?.source);
        if (!mongoose.Types.ObjectId.isValid(propertyId)) { res.status(400).json({ message: 'Choose a property' }); return; }
        if (!source) { res.status(400).json({ message: 'That platform is not supported yet' }); return; }
        if (!req.file) { res.status(400).json({ message: 'Attach the reservation list (PDF)' }); return; }
        if (!/pdf/i.test(req.file.mimetype) && !/\.pdf$/i.test(req.file.originalname)) {
            res.status(400).json({ message: 'That is not a PDF. Save the Booking.com Reservations page as a PDF and upload that.' });
            return;
        }
        let parsed;
        try {
            parsed = await parseBookingComPdf(req.file.buffer);
        } catch {
            res.status(400).json({ message: 'That PDF could not be read. Is it the Booking.com Reservations page?' });
            return;
        }
        const preview = await previewImport(propertyId, source, parsed.rows, overridesOf(req.body?.overrides));
        res.json({ ...preview, parsed: parsed.rows, pages: parsed.pages, problems: parsed.problems });
    } catch (error) {
        res.status(500).json({ message: (error as Error).message });
    }
});

/** Rows come back from the client exactly as the preview returned them; checked again here. */
function rowsOf(value: unknown): BookingComRow[] | null {
    if (!Array.isArray(value) || value.length > 500) return null;
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    const rows: BookingComRow[] = [];
    for (const r of value as Record<string, unknown>[]) {
        if (!r || typeof r !== 'object') return null;
        if (!/^\d{6,14}$/.test(String(r.bookingNumber ?? ''))) return null;
        if (r.checkIn && !iso.test(String(r.checkIn))) return null;
        if (r.checkOut && !iso.test(String(r.checkOut))) return null;
        const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
        rows.push({
            guestName: String(r.guestName ?? '').slice(0, 200) || 'Booking.com Guest',
            adults: num(r.adults), children: num(r.children),
            checkIn: String(r.checkIn ?? ''), checkOut: String(r.checkOut ?? ''),
            rooms: Math.max(1, Math.min(20, Number(r.rooms) || 1)),
            roomName: String(r.roomName ?? '').slice(0, 200),
            bookedOn: r.bookedOn && iso.test(String(r.bookedOn)) ? String(r.bookedOn) : null,
            status: (['ok', 'cancelled', 'no-show', 'other'].includes(String(r.status)) ? r.status : 'other') as BookingComRow['status'],
            statusText: String(r.statusText ?? '').slice(0, 50),
            price: num(r.price), commission: num(r.commission),
            currency: r.currency ? String(r.currency).slice(0, 3) : null,
            bookingNumber: String(r.bookingNumber),
        });
    }
    return rows;
}

router.post('/commit', async (req: Request, res: Response) => {
    try {
        const propertyId = String(req.body?.propertyId ?? '');
        const source = sourceOf(req.body?.source);
        const rows = rowsOf(req.body?.rows);
        const selected = Array.isArray(req.body?.selected) ? req.body.selected.map(String) : [];
        if (!mongoose.Types.ObjectId.isValid(propertyId) || !source || !rows) { res.status(400).json({ message: 'Nothing valid to import' }); return; }
        if (selected.length === 0) { res.status(400).json({ message: 'Tick at least one reservation to add' }); return; }
        const result = await commitImport(propertyId, source, rows, overridesOf(req.body?.overrides), selected, actorFrom(req), req.user?.email);
        res.json(result);
    } catch (error) {
        res.status(500).json({ message: (error as Error).message });
    }
});

export default router;
