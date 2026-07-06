import axios from "axios";
import type { InvoiceState } from "../types/invoice";

const API_URL = axios.create({
  baseURL: import.meta.env.VITE_API_URL
});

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
    const response = await API_URL.post("/invoices/generate", invoice, { responseType: 'blob' });
    return response.data as Blob;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      throw new Error(await parseErrorBlob(error.response?.data));
    }
    throw error;
  }
}

export { generateInvoicePdfBlob };
