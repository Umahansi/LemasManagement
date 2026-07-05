import { Router, Request, Response } from "express"
import fs from "fs"
import { getInvoiceTemplatePath, templateExists } from "../utils/invoiceTemplates"
import { renderInvoicePdf } from "../utils/invoicePdfRenderer"

const router = Router();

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
 *    summary: Generate a filled invoice PDF for a booking from the property's real PDF template
 *    responses:
 *      200:
 *        description: The generated PDF file
 *      400:
 *        description: Missing propertyId, status, or currency
 *      404:
 *        description: Template not found for this property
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

        const templatePath = getInvoiceTemplatePath(propertyId, status, currency);
        if (!templateExists(templatePath)) {
            res.status(404).json({ message: 'Template not found for this property' });
            return;
        }

        const templateBytes = fs.readFileSync(templatePath);
        const currencySymbol = resolveCurrencySymbol(currency);

        const pdfBytes = await renderInvoicePdf(templateBytes, {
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
