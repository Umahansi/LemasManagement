import { Router, Request, Response } from "express"
import InvoiceTemplate from "./InvoiceTemplate"
import Invoice from "./Invoice"
import { resolveInvoiceKind, resolveInvoiceCurrencyVariant } from "./invoiceTemplates"
import { renderInvoicePdf } from "./invoicePdfRenderer"
import { placeFnb } from './invoiceFnb';
import { convertPdfToDocx } from "./cloudConvert"
import { getWordDownloadQuota, claimWordDownload } from "./wordDownloadQuota"
import { authenticate, requireStaff } from "../auth/auth"
import { actorFrom, recordAudit } from '../audit/audit';

const router = Router();
router.use(authenticate, requireStaff);

const CURRENCY_SYMBOLS: Record<string, string> = {
    LKR: 'Rs',
    USD: '$',
};

function resolveCurrencySymbol(currency: string): string {
    return CURRENCY_SYMBOLS[currency] ?? currency;
}

class RouteError extends Error {
    constructor(public status: number, message: string) {
        super(message);
    }
}

// Rooms plus F&B: what the invoice comes to before any advance.
const invoiceTotal = (body: { subtotal?: number; fnbSale?: number }) =>
    body.subtotal == null ? undefined : Math.round((body.subtotal + (Number(body.fnbSale) || 0)) * 100) / 100;

// Shared by /generate and /generate-word - both need the exact same branded
// PDF (the Word download converts it rather than re-laying it out), so the
// property/template lookup and field-stamping only lives in one place.
async function buildInvoicePdf(body: Record<string, unknown>): Promise<{ pdfBytes: Uint8Array; kind: 'invoice' | 'proforma'; currencyVariant: string }> {
    const { propertyId, status, currency, lineItems } = body;
    if (!propertyId || !status || !currency) {
        throw new RouteError(400, 'propertyId, status, and currency are required');
    }

    const kind = resolveInvoiceKind(status as string);
    const currencyVariant = resolveInvoiceCurrencyVariant(currency as string);

    // A USD booking uses the USD template when the property has one, else
    // the LKR one: amounts and currency labels come from the booking, so the
    // same layout serves both.
    const template = await InvoiceTemplate.findOne({ propertyId, kind, currency: currencyVariant })
        ?? (currencyVariant === 'USD' ? await InvoiceTemplate.findOne({ propertyId, kind, currency: 'LKR' }) : null);
    if (!template) {
        throw new RouteError(404, 'No invoice template has been uploaded for this property yet');
    }
    if (!template.fields || template.fields.length === 0) {
        throw new RouteError(404, 'This template has been uploaded but its fields have not been mapped yet');
    }

    const currencySymbol = resolveCurrencySymbol(currency as string);

    const printed = placeFnb(
        {
            guestName: body.guestName as string,
            guestEmail: body.guestEmail as string,
            checkIn: body.checkIn as string,
            checkOut: body.checkOut as string,
            nights: body.nights as number,
            pricePerNight: body.pricePerNight as number,
            currencySymbol,
            currencyCode: currencyVariant,
            subtotal: body.subtotal as number,
            advancePayment: body.advancePayment as number,
            advancePaymentDate: body.advancePaymentDate as string,
            balanceDue: body.balanceDue as number,
            ...(body.notes !== undefined ? { notes: body.notes as string } : {}),
            ...(body.unitName !== undefined ? { unitName: body.unitName as string } : {}),
            ...(body.propertyTitle !== undefined ? { propertyTitle: body.propertyTitle as string } : {}),
            ...(body.mealType !== undefined ? { mealType: body.mealType as string } : {}),
            ...(body.guests !== undefined ? { guests: body.guests as number } : {}),
        },
        Number(body.fnbSale) || 0,
        template.fields,
        Array.isArray(lineItems) ? lineItems : undefined,
        template.rowHeight ?? undefined
    );
    const pdfBytes = await renderInvoicePdf(
        template.fileData, template.fields, printed.data, printed.lineItems, template.rowHeight ?? undefined
    );

    return { pdfBytes, kind, currencyVariant };
}

/**
 * @swagger
 * /api/invoices/generate:
 *  post:
 *    summary: Generate a filled invoice PDF for a booking using the property's uploaded, field-mapped PDF template. If bookingId (or bookingIds, for a combined multi-unit invoice) is given, the generated PDF is also saved as a record against each booking (see GET /api/invoices).
 *    responses:
 *      200:
 *        description: The generated PDF file
 *      400:
 *        description: Missing propertyId, status, or currency
 *      404:
 *        description: No uploaded/mapped template found for this property, status, and currency
 *      500:
 *        description: Error generating the invoice
 */
router.post('/generate', async (req: Request, res: Response) => {
    try {
        const { propertyId, bookingId, bookingIds } = req.body;
        const { pdfBytes, kind, currencyVariant } = await buildInvoicePdf(req.body);

        // Keeping this record is best-effort - a failure here shouldn't stop
        // the user from getting the PDF they actually asked for. A combined
        // multi-unit invoice saves the same PDF once per booking in the
        // group, so its history shows up regardless of which unit-booking
        // you're viewing it from.
        const idsToRecord: string[] = Array.isArray(bookingIds) && bookingIds.length > 0
            ? bookingIds
            : bookingId ? [bookingId] : [];
        if (idsToRecord.length > 0) {
            try {
                const fileName = `${kind === 'invoice' ? 'Invoice' : 'Proforma'} - ${req.body.guestName || 'Guest'}.pdf`;
                const generatedBy = req.user?.email;
                await Invoice.insertMany(
                    idsToRecord.map((id) => ({
                        bookingId: id,
                        propertyId,
                        kind,
                        currency: currencyVariant,
                        fileName,
                        fileData: Buffer.from(pdfBytes),
                        guestName: req.body.guestName,
                        checkIn: req.body.checkIn,
                        checkOut: req.body.checkOut,
                        subtotal: invoiceTotal(req.body),
                        ...(generatedBy ? { generatedBy } : {}),
                    }))
                );
            } catch (recordError) {
                console.error('Could not save invoice record:', recordError);
            }
        }
        recordAudit({
            propertyId,
            category: 'property',
            action: `invoice.${kind}`,
            summary: `Generated ${kind === 'invoice' ? 'an invoice' : 'a proforma invoice'} (${currencyVariant}) for ${req.body.guestName || 'a guest'}`
                + (req.body.subtotal != null ? `, total ${invoiceTotal(req.body)}` : ''),
            actor: actorFrom(req),
            target: { type: 'invoice', ...(idsToRecord[0] ? { id: idsToRecord[0] } : {}), label: String(req.body.guestName ?? '') },
        });

        res.setHeader('Content-Type', 'application/pdf');
        res.send(Buffer.from(pdfBytes));
    } catch (error) {
        if (error instanceof RouteError) {
            res.status(error.status).json({ message: error.message });
            return;
        }
        res.status(500).json({
            message: error instanceof Error ? error.message : 'Error generating invoice pdf',
        });
    }
});

/**
 * @swagger
 * /api/invoices/word-quota:
 *  get:
 *    summary: How many PDF->Word conversions are left today, out of the CloudConvert free tier's daily allowance.
 *    responses:
 *      200:
 *        description: '{ used, limit, remaining }'
 *      500:
 *        description: Error fetching the quota
 */
router.get('/word-quota', async (_req: Request, res: Response) => {
    try {
        const quota = await getWordDownloadQuota();
        res.json(quota);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching Word download quota' });
    }
});

/**
 * @swagger
 * /api/invoices/generate-word:
 *  post:
 *    summary: Generate the same branded invoice PDF used by /generate, then convert it to a real, editable Word (.docx) document via CloudConvert - so the download looks exactly like the PDF (logo, terms & conditions, styling). Not saved to invoice history (that's the PDF's job). Limited by the daily CloudConvert quota - see GET /word-quota.
 *    responses:
 *      200:
 *        description: The converted .docx file
 *      400:
 *        description: Missing propertyId, status, or currency
 *      404:
 *        description: No uploaded/mapped template found for this property, status, and currency
 *      429:
 *        description: Today's Word conversion quota is used up
 *      500:
 *        description: Error generating or converting the invoice
 */
router.post('/generate-word', async (req: Request, res: Response) => {
    try {
        const { pdfBytes } = await buildInvoicePdf(req.body);

        const claimed = await claimWordDownload();
        if (!claimed) {
            const quota = await getWordDownloadQuota();
            res.status(429).json({ message: 'Today\'s Word conversion limit has been reached', quotaExceeded: true, ...quota });
            return;
        }

        const fileName = `${req.body.guestName || 'Guest'} Invoice.pdf`;
        const docxBuffer = await convertPdfToDocx(pdfBytes, fileName);

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        res.send(docxBuffer);
    } catch (error) {
        if (error instanceof RouteError) {
            res.status(error.status).json({ message: error.message });
            return;
        }
        res.status(500).json({
            message: error instanceof Error ? error.message : 'Error generating invoice Word document',
        });
    }
});

/**
 * @swagger
 * /api/invoices:
 *  get:
 *    summary: List invoice records for a booking (metadata only, no PDF bytes), newest first
 *    parameters:
 *      - in: query
 *        name: bookingId
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: The booking's invoice history
 *      400:
 *        description: Missing bookingId
 *      500:
 *        description: Error fetching invoice records
 */
router.get('/', async (req: Request, res: Response) => {
    try {
        const bookingId = req.query.bookingId as string | undefined;
        if (!bookingId) {
            res.status(400).json({ message: 'bookingId is required' });
            return;
        }
        const records = await Invoice.find({ bookingId }).select('-fileData').sort({ createdAt: -1 });
        res.json(records);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching invoice records' });
    }
});

/**
 * @swagger
 * /api/invoices/{id}/file:
 *  get:
 *    summary: Download a previously generated invoice PDF exactly as it was created
 *    parameters:
 *      - in: path
 *        name: id
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: The stored PDF file
 *      404:
 *        description: Invoice record not found
 *      500:
 *        description: Error fetching the invoice file
 */
router.get('/:id/file', async (req: Request, res: Response) => {
    try {
        const record = await Invoice.findById(req.params.id);
        if (!record) {
            res.status(404).json({ message: 'Invoice record not found' });
            return;
        }
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${record.fileName}"`);
        res.send(record.fileData);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching the invoice file' });
    }
});

export default router
