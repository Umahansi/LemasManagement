import axios from "axios";

const API_URL = axios.create({
  baseURL: import.meta.env.VITE_API_URL
});

export type Unit = {
  _id: string;
  propertyId: string;
  name: string;
  status: string;
  capacity?: number;
  pricePerNight?: number;
  icalUrl?: string;
};

export type CreateUnitDetails = {
  capacity?: number;
  pricePerNight?: number;
  icalUrl?: string;
};

const getUnits = async (propertyId: string): Promise<Unit[]> => {
  const response = await API_URL.get("/units", { params: { propertyId } });
  return response.data;
};

const createUnit = async (propertyId: string, name: string, details?: CreateUnitDetails): Promise<Unit> => {
  const response = await API_URL.post("/units", { propertyId, name, ...details });
  return response.data;
};

const createUnitsBulk = async (propertyId: string, count: number): Promise<Unit[]> => {
  const response = await API_URL.post("/units", { propertyId, count });
  return response.data;
};

const updateUnit = async (id: string, data: Partial<Pick<Unit, "name" | "status">>): Promise<Unit> => {
  const response = await API_URL.put(`/units/${id}`, data);
  return response.data;
};

export { getUnits, createUnit, createUnitsBulk, updateUnit };
