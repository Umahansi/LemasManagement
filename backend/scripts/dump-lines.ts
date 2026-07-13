import fs from "fs";
import path from "path";
import { extractLines } from "../src/utils/invoiceFieldAutoDetect";

(async () => {
    const pdfPath = path.join(__dirname, "..", "src", "templates", "6a2520b0a7c43095b82a988e", "invoice-lkr.pdf");
    const bytes = fs.readFileSync(pdfPath);
    const lines = await extractLines(bytes);
    for (const line of lines) {
        console.log(line.map((c) => `[${c.text}](x=${c.x.toFixed(1)},w=${c.width.toFixed(1)})`).join("  "));
    }
})().catch((err) => {
    console.error(err);
    process.exit(1);
});
