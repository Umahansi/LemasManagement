import { isClientMode } from "../../../shared/clientAccess";
import apiClient from "../../../shared/services/apiClient";
import type { RateCard, RateCurrency, RateSet } from "../rateCard";

export type Unit = {
  _id: string;
  propertyId: string;
  name: string;
  type?: string;
  status: string;
  capacity?: number;
  pricePerNight?: number;
  // Standard rates per currency - see backend Unit.ts.
  rateCard?: RateCard;
  icalUrl?: string;
};

export type CreateUnitDetails = {
  type?: string;
  capacity?: number;
  pricePerNight?: number;
  icalUrl?: string;
};

const getUnits = async (propertyId: string): Promise<Unit[]> => {
  const response = await apiClient.get(isClientMode() ? "/owner/units" : "/units", { params: { propertyId } });
  return response.data;
};

const createUnit = async (propertyId: string, name: string, details?: CreateUnitDetails): Promise<Unit> => {
  const response = await apiClient.post("/units", { propertyId, name, ...details });
  return response.data;
};

const createUnitsBulk = async (propertyId: string, count: number): Promise<Unit[]> => {
  const response = await apiClient.post("/units", { propertyId, count });
  return response.data;
};

const updateUnit = async (id: string, data: Partial<Pick<Unit, "name" | "status" | "type" | "pricePerNight">>): Promise<Unit> => {
  const response = await apiClient.put(`/units/${id}`, data);
  return response.data;
};

// Standard rates of these rooms in one currency; blank ones are cleared.
const saveRates = async (propertyId: string, unitIds: string[], currency: RateCurrency, rates: RateSet): Promise<Unit[]> => {
  const response = await apiClient.put("/units/rates", { propertyId, unitIds, currency, rates });
  return response.data;
};

// Add `count` rooms of a room type, e.g. { type: "Deluxe Room", count: 4 }
// -> "Deluxe Room 1".."Deluxe Room 4" (numbering continues after existing ones).
const createRooms = async (
  propertyId: string,
  // `names` - exact room names (e.g. ["100", "101"]); otherwise `count` auto-named rooms.
  details: { type: string; count?: number; names?: string[]; pricePerNight?: number; capacity?: number }
): Promise<Unit[]> => {
  const response = await apiClient.post("/units", { propertyId, ...details });
  return response.data;
};

const deleteUnit = async (id: string): Promise<void> => {
  await apiClient.delete(`/units/${id}`);
};

// Deletes every room of that type in the property.
const deleteRoomType = async (propertyId: string, type: string): Promise<void> => {
  await apiClient.delete("/units", { params: { propertyId, type } });
};

export { saveRates, getUnits, createUnit, createUnitsBulk, updateUnit, createRooms, deleteUnit, deleteRoomType };
