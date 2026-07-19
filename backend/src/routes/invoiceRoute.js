"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const InvoiceTemplate_1 = __importDefault(require("../models/InvoiceTemplate"));
const invoiceTemplates_1 = require("../utils/invoiceTemplates");
const invoicePdfRenderer_1 = require("../utils/invoicePdfRenderer");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate);
const CURRENCY_SYMBOLS = {
    LKR: 'Rs',
    USD: '$',
};
function resolveCurrencySymbol(currency) {
    var _a;
    return (_a = CURRENCY_SYMBOLS[currency]) !== null && _a !== void 0 ? _a : currency;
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
router.post('/generate', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { propertyId, status, currency } = req.body;
        if (!propertyId || !status || !currency) {
            res.status(400).json({ message: 'propertyId, status, and currency are required' });
            return;
        }
        const kind = (0, invoiceTemplates_1.resolveInvoiceKind)(status);
        const currencyVariant = (0, invoiceTemplates_1.resolveInvoiceCurrencyVariant)(currency);
        const template = yield InvoiceTemplate_1.default.findOne({ propertyId, kind, currency: currencyVariant });
        if (!template) {
            res.status(404).json({ message: 'No invoice template has been uploaded for this property yet' });
            return;
        }
        if (!template.fields || template.fields.length === 0) {
            res.status(404).json({ message: 'This template has been uploaded but its fields have not been mapped yet' });
            return;
        }
        const currencySymbol = resolveCurrencySymbol(currency);
        const pdfBytes = yield (0, invoicePdfRenderer_1.renderInvoicePdf)(template.fileData, template.fields, {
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
    }
    catch (error) {
        res.status(500).json({
            message: error instanceof Error ? error.message : 'Error generating invoice pdf',
        });
    }
}));
exports.default = router;
//# sourceMappingURL=invoiceRoute.js.map