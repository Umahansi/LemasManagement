import apiClient from "../../../shared/services/apiClient";

export type InvoiceTemplateKind = "invoice" | "proforma";
export type InvoiceTemplateCurrency = "LKR" | "USD";

export type TemplateField = {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  // Part of a combined multi-unit invoice's per-unit row (room/rate/nights/
  // row total) - drawn once per booked unit instead of once for the whole
  // document. See rowHeight below.
  isRepeating?: boolean;
};

export type InvoiceTemplate = {
  _id: string;
  propertyId: string;
  kind: InvoiceTemplateKind;
  currency: InvoiceTemplateCurrency;
  fileName: string;
  pageWidth: number;
  pageHeight: number;
  fields: TemplateField[];
  // Vertical spacing between repeated rows - only meaningful once at least
  // one field above is isRepeating.
  rowHeight?: number;
};

export type FieldCatalogEntry = {
  key: string;
  label: string;
  type: "text" | "date" | "currency" | "number";
};

const getTemplates = async (propertyId: string): Promise<InvoiceTemplate[]> => {
  const response = await apiClient.get("/invoice-templates", { params: { propertyId } });
  return response.data;
};

const getFieldCatalog = async (): Promise<FieldCatalogEntry[]> => {
  const response = await apiClient.get("/invoice-templates/field-catalog");
  return response.data;
};

const uploadTemplate = async (
  propertyId: string,
  kind: InvoiceTemplateKind,
  currency: InvoiceTemplateCurrency,
  file: File
): Promise<InvoiceTemplate> => {
  const formData = new FormData();
  formData.append("propertyId", propertyId);
  formData.append("kind", kind);
  formData.append("currency", currency);
  formData.append("file", file);
  const response = await apiClient.post("/invoice-templates", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
};

const saveFields = async (templateId: string, fields: TemplateField[], rowHeight?: number): Promise<InvoiceTemplate> => {
  const response = await apiClient.put(`/invoice-templates/${templateId}/fields`, { fields, rowHeight });
  return response.data;
};

const deleteTemplate = async (templateId: string): Promise<void> => {
  await apiClient.delete(`/invoice-templates/${templateId}`);
};

// Fetched via apiClient (not a bare URL passed to pdf.js) so the
// Authorization header actually gets attached - pdf.js's own internal
// fetch/XHR against a raw URL never goes through our interceptors.
const getTemplateFile = async (templateId: string): Promise<ArrayBuffer> => {
  const response = await apiClient.get(`/invoice-templates/${templateId}/file`, { responseType: "arraybuffer" });
  return response.data;
};

export { getTemplates, getFieldCatalog, uploadTemplate, saveFields, deleteTemplate, getTemplateFile };
