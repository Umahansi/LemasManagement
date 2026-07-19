import { Router, Request, Response } from "express"
import InvoiceTemplate from "../models/InvoiceTemplate"
import { resolveInvoiceKind, resolveInvoiceCurrencyVariant } from "../utils/invoiceTemplates"
import { renderInvoicePdf } from "../utils/invoicePdfRenderer"
import { authenticate } from "../middleware/auth"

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
 *    summary: Generate a filled invoice PDF for a booking using the property's uploaded, field-mapped PDF template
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
        const { propertyId, status, currency } = req.body;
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

        res.setHeader('Content-Type', 'application/pdf');
        res.send(Buffer.from(pdfBytes));
    } catch (error) {
        res.status(500).json({
            message: error instanceof Error ? error.message : 'Error generating invoice pdf',
        });
    }
});

export default router
