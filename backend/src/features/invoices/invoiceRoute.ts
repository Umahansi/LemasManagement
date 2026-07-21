import { Router, Request, Response } from "express"
import InvoiceTemplate from "./InvoiceTemplate"
import Invoice from "./Invoice"
import { resolveInvoiceKind, resolveInvoiceCurrencyVariant } from "./invoiceTemplates"
import { renderInvoicePdf } from "./invoicePdfRenderer"
import { authenticate } from "../auth/auth"

const router = Router();
router.use(authenticate);

const CURRENCY_SYMBOLS: Record<string, string> = {
    LKR: 'Rs',
    USD: '$',
};

function resolveCurrencySymbol(currency: string): string {
    return CURRENCY_SYMBOLS[currency] ?? currency;
}

/**
 * @swagger
 * /api/invoices/generate:
 *  post:
 *    summary: Generate a filled invoice PDF for a booking using the property's uploaded, field-mapped PDF template. If bookingId is given, the generated PDF is also saved as a record against that booking (see GET /api/invoices).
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
        const { propertyId, status, currency, bookingId } = req.body;
        if (!propertyId || !status || !currency) {
            res.status(400).json({ message: 'propertyId, status, and currency are required' });
            return;
        }

        const kind = resolveInvoiceKind(status);
        const currencyVariant = resolveInvoiceCurrencyVariant(currency);

        const template = await InvoiceTemplate.findOne({ propertyId, kind, currency: currencyVariant });
        if (!template) {
            res.status(404).json({ message: 'No invoice template has been uploaded for this property yet' });
            return;
        }
        if (!template.fields || template.fields.length === 0) {
            res.status(404).json({ message: 'This template has been uploaded but its fields have not been mapped yet' });
            return;
        }

        const currencySymbol = resolveCurrencySymbol(currency);

        const pdfBytes = await renderInvoicePdf(template.fileData, template.fields, {
            guestName: req.body.guestName,
            guestEmail: req.body.guestEmail,
            checkIn: req.body.checkIn,
            checkOut: req.body.checkOut,
            nights: req.body.nights,
            pricePerNight: req.body.pricePerNight,
            currencySymbol,
            subtotal: req.body.subtotal,
            advancePayment: req.body.advancePayment,
            advancePaymentDate: req.body.advancePaymentDate,
            balanceDue: req.body.balanceDue,
            notes: req.body.notes,
            unitName: req.body.unitName,
            propertyTitle: req.body.propertyTitle,
            mealType: req.body.mealType,
            guests: req.body.guests,
        });

        // Keeping this record is best-effort - a failure here shouldn't stop
        // the user from getting the PDF they actually asked for.
        if (bookingId) {
            try {
                const fileName = `${kind === 'invoice' ? 'Invoice' : 'Proforma'} - ${req.body.guestName || 'Guest'}.pdf`;
                const generatedBy = req.user?.email;
                await Invoice.create({
                    bookingId,
                    propertyId,
                    kind,
                    currency: currencyVariant,
                    fileName,
                    fileData: Buffer.from(pdfBytes),
                    guestName: req.body.guestName,
                    checkIn: req.body.checkIn,
                    checkOut: req.body.checkOut,
                    subtotal: req.body.subtotal,
                    ...(generatedBy ? { generatedBy } : {}),
                });
            } catch (recordError) {
                console.error('Could not save invoice record:', recordError);
            }
        }

        res.setHeader('Content-Type', 'application/pdf');
        res.send(Buffer.from(pdfBytes));
    } catch (error) {
        res.status(500).json({
            message: error instanceof Error ? error.message : 'Error generating invoice pdf',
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
