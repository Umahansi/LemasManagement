import type { InvoiceLineItem, InvoiceRenderData } from "./invoiceFieldCatalog";
import type { TemplateField } from "./invoicePdfRenderer";

/**
 * Puts the food and beverage amount where this template can show it:
 *  - an "Other Charges" field, if it has one;
 *  - else a row of its own, if the template repeats rows;
 *  - else only in the Total, or in the Sub Total when that is the only total.
 */
export function placeFnb(
    data: InvoiceRenderData,
    fnb: number,
    fields: Pick<TemplateField, "key" | "isRepeating">[],
    lineItems?: InvoiceLineItem[],
    rowHeight?: number
): { data: InvoiceRenderData; lineItems?: InvoiceLineItem[] } {
    const rows = lineItems?.length ? { lineItems } : {};
    if (!(fnb > 0)) return { data, ...rows };
    const has = (key: string) => fields.some((f) => f.key === key);
    if (has("other")) return { data: { ...data, otherCharges: fnb }, ...rows };

    const included = { ...data, subtotal: Math.round((data.subtotal + fnb) * 100) / 100 };
    if (rowHeight && fields.some((f) => f.key === "tableTotal" && f.isRepeating)) {
        const rooms = lineItems?.length
            ? lineItems
            : [{ unitName: data.unitName?.trim() || data.propertyTitle?.trim() || "Room", pricePerNight: data.pricePerNight, nights: data.nights, rowTotal: data.subtotal }];
        return { data: included, lineItems: [...rooms, { unitName: "Food & beverage", pricePerNight: fnb, nights: 1, rowTotal: fnb }] };
    }
    return has("summaryTotal") ? { data: { ...data, otherCharges: fnb }, ...rows } : { data: included, ...rows };
}
