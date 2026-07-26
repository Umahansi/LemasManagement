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

const generateInvoicePdfBlob = async (invoice: InvoiceState, bookingId?: string, bookingIds?: string[]): Promise<Blob> => {
  try {
    const response = await apiClient.post(
      "/invoices/generate",
      {
        ...invoice,
        ...(bookingId ? { bookingId } : {}),
        ...(bookingIds && bookingIds.length > 0 ? { bookingIds } : {}),
      },
      { responseType: 'blob' }
    );
    return response.data as Blob;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      throw new Error(await parseErrorBlob(error.response?.data));
    }
    throw error;
  }
}

export class WordQuotaExceededError extends Error {}

export type WordQuota = { used: number; limit: number; remaining: number };

const getWordQuota = async (): Promise<WordQuota> => {
  const response = await apiClient.get("/invoices/word-quota");
  return response.data;
}

const generateInvoiceWordBlob = async (invoice: InvoiceState): Promise<Blob> => {
  try {
    const response = await apiClient.post(
      "/invoices/generate-word",
      invoice,
      { responseType: 'blob' }
    );
    return response.data as Blob;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      const message = await parseErrorBlob(error.response?.data);
      if (error.response?.status === 429) {
        throw new WordQuotaExceededError(message);
      }
      throw new Error(message);
    }
    throw error;
  }
}

export type InvoiceRecord = {
  _id: string;
  bookingId: string;
  propertyId: string;
  kind: 'invoice' | 'proforma';
  currency: string;
  fileName: string;
  guestName: string;
  checkIn?: string;
  checkOut?: string;
  subtotal?: number;
  generatedBy?: string;
  createdAt: string;
};

const getInvoiceRecords = async (bookingId: string): Promise<InvoiceRecord[]> => {
  const response = await apiClient.get("/invoices", { params: { bookingId } });
  return response.data;
}

const downloadInvoiceRecordBlob = async (id: string): Promise<Blob> => {
  const response = await apiClient.get(`/invoices/${id}/file`, { responseType: 'blob' });
  return response.data as Blob;
}

export { generateInvoicePdfBlob, generateInvoiceWordBlob, getWordQuota, getInvoiceRecords, downloadInvoiceRecordBlob };
