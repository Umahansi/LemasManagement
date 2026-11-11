import { Router, Request, Response } from "express";
import multer from "multer";
import { PDFDocument } from "pdf-lib";
import InvoiceTemplate from "./InvoiceTemplate";
import { INVOICE_FIELD_CATALOG } from "./invoiceFieldCatalog";
import { detectTemplateFields } from "./invoiceFieldAutoDetect";
import { authenticate, requireAdmin, requireStaff } from "../auth/auth";

const router = Router();
router.use(authenticate, requireStaff);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

/**
 * @swagger
 * /api/invoice-templates/field-catalog:
 *  get:
 *    summary: Get the fixed list of invoice fields a template can map (label + type), the single source of truth shared by the field mapper UI
 *    responses:
 *      200:
 *        description: The field catalog
 */
router.get("/field-catalog", (_req: Request, res: Response) => {
    res.json(INVOICE_FIELD_CATALOG.map(({ key, label, type }) => ({ key, label, type })));
});

/**
 * @swagger
 * /api/invoice-templates:
 *  get:
 *    summary: List invoice templates for a property
 *    parameters:
 *      - in: query
 *        name: propertyId
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: A list of templates (without the raw PDF bytes)
 */
router.get("/", async (req: Request, res: Response) => {
    try {
        let { propertyId } = req.query;
        if (Array.isArray(propertyId)) propertyId = propertyId[0];
        if (!propertyId) {
            res.status(400).json({ message: "propertyId is required" });
            return;
        }
        const templates = await InvoiceTemplate.find({ propertyId: propertyId as string }).select("-fileData");
        res.json(templates);
    } catch (error) {
        res.status(500).json({ message: "Error fetching invoice templates" });
    }
});

/**
 * @swagger
 * /api/invoice-templates:
 *  post:
 *    summary: Upload an invoice template PDF for a property (kind + currency slot). Re-uploading for the same slot replaces it and clears any existing field mapping.
 *    requestBody:
 *      required: true
 *      content:
 *        multipart/form-data:
 *          schema:
 *            type: object
 *            properties:
 *              propertyId:
 *                type: string
 *              kind:
 *                type: string
 *              currency:
 *                type: string
 *              file:
 *                type: string
 *                format: binary
 *    responses:
 *      201:
 *        description: Template uploaded successfully
 *      400:
 *        description: Missing required fields or not a valid PDF
 *      500:
 *        description: Error uploading template
 */
router.post("/", requireAdmin, upload.single("file"), async (req: Request, res: Response) => {
    try {
        const { propertyId, kind, currency } = req.body;
        if (!propertyId || !kind || !currency || !req.file) {
            res.status(400).json({ message: "propertyId, kind, currency, and file are required" });
            return;
        }

        let pdfDoc;
        try {
            pdfDoc = await PDFDocument.load(req.file.buffer);
        } catch {
            res.status(400).json({ message: "Uploaded file is not a valid PDF" });
            return;
        }
        const page = pdfDoc.getPages()[0];
        if (!page) {
            res.status(400).json({ message: "PDF has no pages" });
            return;
        }

        // Best-effort auto-mapping: scan the template's own text for
        // fill-in-the-blank markers ("{Guest Name}", a lone "-", etc.) and
        // match each one to a catalog field by its nearby label - see
        // invoiceFieldAutoDetect.ts. Purely content-driven from this PDF, so
        // it works the same for any property/template with no per-property
        // logic. A template with no such markers just yields no fields here,
        // same as before - the admin maps it by hand via the field mapper,
        // which also lets them add to or correct whatever was auto-detected.
        let detectedFields: Awaited<ReturnType<typeof detectTemplateFields>> = [];
        try {
            detectedFields = await detectTemplateFields(req.file.buffer);
        } catch (error) {
            console.error("Invoice template auto-detect failed, falling back to empty mapping:", error);
        }

        const template = await InvoiceTemplate.findOneAndUpdate(
            { propertyId, kind, currency },
            {
                propertyId,
                kind,
                currency,
                fileName: req.file.originalname,
                fileData: req.file.buffer,
                pageWidth: page.getWidth(),
                pageHeight: page.getHeight(),
                fields: detectedFields, // re-uploading replaces any prior mapping - a new PDF's layout may differ
            },
            { upsert: true, new: true }
        ).select("-fileData");

        res.status(201).json(template);
    } catch (error) {
        res.status(500).json({ message: "Error uploading invoice template" });
    }
});

/**
 * @swagger
 * /api/invoice-templates/{id}/file:
 *  get:
 *    summary: Get the raw PDF bytes for a template (used by the field mapper preview)
 *    parameters:
 *      - in: path
 *        name: id
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: The PDF file
 *      404:
 *        description: Template not found
 */
router.get("/:id/file", async (req: Request, res: Response) => {
    try {
        const template = await InvoiceTemplate.findById(req.params.id);
        if (!template) {
            res.status(404).json({ message: "Template not found" });
            return;
        }
        res.setHeader("Content-Type", "application/pdf");
        res.send(Buffer.from(template.fileData));
    } catch (error) {
        res.status(500).json({ message: "Error fetching template file" });
    }
});

/**
 * @swagger
 * /api/invoice-templates/{id}/fields:
 *  put:
 *    summary: Save the field mapping (positions of each field) for a template
 *    parameters:
 *      - in: path
 *        name: id
 *        required: true
 *        schema:
 *          type: string
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              fields:
 *                type: array
 *              rowHeight:
 *                type: number
 *                description: Vertical spacing between repeated rows - only meaningful once at least one field is marked isRepeating.
 *    responses:
 *      200:
 *        description: Fields saved successfully
 *      404:
 *        description: Template not found
 *      500:
 *        description: Error saving fields
 */
router.put("/:id/fields", requireAdmin, async (req: Request, res: Response) => {
    try {
        const { fields, rowHeight } = req.body;
        const template = await InvoiceTemplate.findByIdAndUpdate(
            req.params.id,
            { fields, rowHeight },
            { new: true }
        ).select("-fileData");
        if (!template) {
            res.status(404).json({ message: "Template not found" });
            return;
        }
        res.json(template);
    } catch (error) {
        res.status(500).json({ message: "Error saving field mapping" });
    }
});

/**
 * @swagger
 * /api/invoice-templates/{id}:
 *  delete:
 *    summary: Delete an invoice template
 *    parameters:
 *      - in: path
 *        name: id
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: Template deleted successfully
 *      500:
 *        description: Error deleting template
 */
router.delete("/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
        await InvoiceTemplate.findByIdAndDelete(req.params.id);
        res.json({ message: "Template deleted successfully" });
    } catch (error) {
        res.status(500).json({ message: "Error deleting template" });
    }
});

export default router;
