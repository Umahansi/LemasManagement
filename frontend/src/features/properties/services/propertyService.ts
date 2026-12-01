import { isClientMode } from "../../../shared/clientAccess";
import apiClient from "../../../shared/services/apiClient";
import type { UnitsSummary } from "../utils/propertyDisplay";

export type Property = {
  _id: string;
  title: string;
  location: string;
  description?: string;
  rating?: number;
  type?: string;
  price?: number;
  units: number;
  status?: string;
  icalUrl?: string;
  images?: string[];
  coverImage?: string;
  coverImagePosition?: string;
  unitsSummary?: UnitsSummary;
  mealPlanEnabled?: boolean;
};

const getProperties = async (): Promise<Property[]> => {
    const response = await apiClient.get(isClientMode() ? "/owner/properties" : "/properties");
    return response.data;
}

const updateProperty= async(id:string, data:any) =>{
  const response = await apiClient.put(`/properties/${id}`,data)
  return response.data;

}

const deleteProperty = async (id: string) => {
  const response = await apiClient.delete(`/properties/${id}`);
  return response.data;
}

type NewPropertyUnitInput = {
  name: string;
  type?: string;
  pricePerNight?: number;
  icalUrl?: string;
};

type NewPropertyInput = {
  title: string;
  location: string;
  description?: string;
  type: string;
  price?: number;
  status?: string;
  icalUrl?: string;
  images?: string[];
  // Skips the backend's legacy auto-creation of generic "Unit N" records -
  // the caller creates its own named units via POST /api/units right after.
  // Superseded by unitsList when present (atomic creation).
  manageUnitsManually?: boolean;
  // Create the property and exactly these units together, atomically - if
  // any unit fails, nothing is created.
  unitsList?: NewPropertyUnitInput[];
  mealPlanEnabled?: boolean;
};

const createProperty = async (data: NewPropertyInput): Promise<Property> => {
  const response = await apiClient.post("/properties", data);
  return response.data;
}

const uploadCoverImage = async (propertyId: string, file: File): Promise<Property> => {
  const formData = new FormData();
  formData.append("file", file);
  const response = await apiClient.post(`/properties/${propertyId}/cover-image`, formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
};

const updateCoverImagePosition = async (propertyId: string, position: string): Promise<Property> => {
  const response = await apiClient.put(`/properties/${propertyId}/cover-image-position`, { position });
  return response.data;
};

export type UnitAvailability = { unitId: string; available: boolean };

const checkAvailability = async (propertyId: string, checkIn: string, checkOut: string): Promise<UnitAvailability[]> => {
  const response = await apiClient.get(`/properties/${propertyId}/availability`, { params: { checkIn, checkOut } });
  return response.data;
};

export {getProperties,updateProperty,deleteProperty,createProperty,uploadCoverImage,updateCoverImagePosition,checkAvailability};
