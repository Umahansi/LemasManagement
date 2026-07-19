import apiClient from "../../../shared/services/apiClient";

export type Unit = {
  _id: string;
  propertyId: string;
  name: string;
  type?: string;
  status: string;
  capacity?: number;
  pricePerNight?: number;
  icalUrl?: string;
};

export type CreateUnitDetails = {
  type?: string;
  capacity?: number;
  pricePerNight?: number;
  icalUrl?: string;
};

const getUnits = async (propertyId: string): Promise<Unit[]> => {
  const response = await apiClient.get("/units", { params: { propertyId } });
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

const updateUnit = async (id: string, data: Partial<Pick<Unit, "name" | "status">>): Promise<Unit> => {
  const response = await apiClient.put(`/units/${id}`, data);
  return response.data;
};

export { getUnits, createUnit, createUnitsBulk, updateUnit };
