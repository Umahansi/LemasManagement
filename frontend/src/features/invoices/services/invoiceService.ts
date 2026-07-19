import axios from "axios";
import apiClient from "../../../shared/services/apiClient";
import type { InvoiceState } from "../types/invoice";

async function parseErrorBlob(data: unknown): Promise<string> {
  if (data instanceof Blob) {
    try {
      const text = await data.text();
      const json = JSON.parse(text);
      return json.message || 'Request failed';
    } catch {
      return 'Request failed';
    }
  }
  return 'Request failed';
}

const generateInvoicePdfBlob = async (invoice: InvoiceState): Promise<Blob> => {
  try {
    const response = await apiClient.post("/invoices/generate", invoice, { responseType: 'blob' });
    return response.data as Blob;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      throw new Error(await parseErrorBlob(error.response?.data));
    }
    throw error;
  }
}

export { generateInvoicePdfBlob };
