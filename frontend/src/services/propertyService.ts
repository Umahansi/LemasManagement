import axios from "axios";

const API_URL = axios.create({
  baseURL: import.meta.env.VITE_API_URL
});

const getProperties = async () => {
    const response = await API_URL.get("/properties");
    return response.data;
}

const updateProperty= async(id:string, data:any) =>{
  const response = await API_URL.put(`/properties/${id}`,data)
  return response.data;

}

type NewPropertyInput = {
  title: string;
  location: string;
  description: string;
  type: string;
  price: number;
  units: number;
  status: string;
  icalUrl?: string;
  images: string[];
  // Skips the backend's legacy auto-creation of generic "Unit N" records -
  // the caller creates its own named units via POST /api/units right after.
  manageUnitsManually?: boolean;
};

const createProperty = async (data: NewPropertyInput) => {
  const response = await API_URL.post("/properties", data);
  return response.data;
}

export {getProperties,updateProperty,createProperty};
