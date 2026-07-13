import fs from "fs";
import path from "path";
import { detectTemplateFields } from "../src/utils/invoiceFieldAutoDetect";

async function run(label: string, pdfPath: string) {
    const bytes = fs.readFileSync(pdfPath);
    const fields = await detectTemplateFields(bytes);
    console.log(`\n=== ${label} (${fields.length} fields detected) ===`);
    for (const f of fields) {
        console.log(`  ${f.key.padEnd(20)} x=${f.x.toFixed(1).padStart(6)} y=${f.y.toFixed(1).padStart(6)} w=${f.width.toFixed(1).padStart(6)} h=${f.height.toFixed(1)}`);
    }
}

(async () => {
    await run(
        "Lemas invoice-lkr.pdf",
        path.join(__dirname, "..", "src", "templates", "6a2520b0a7c43095b82a988e", "invoice-lkr.pdf")
    );
    await run(
        "Lemas proforma-lkr.pdf",
        path.join(__dirname, "..", "src", "templates", "6a2520b0a7c43095b82a988e", "proforma-lkr.pdf")
    );
    await run(
        "Leopard Eye invoice-lkr.pdf",
        path.join(__dirname, "..", "src", "templates", "6a25651d035c5e005f799516", "invoice-lkr.pdf")
    );
})().catch((err) => {
    console.error(err);
    process.exit(1);
});
