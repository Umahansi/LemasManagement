import axios from "axios";

const API_URL = axios.create({
  baseURL: import.meta.env.VITE_API_URL
});

const getBookings = async(propertyId?: string)  => {
    const response = await API_URL.get(propertyId ? `/bookings?propertyId=${propertyId}` : "/bookings");
    return response.data;
}

const createBooking= async(data: any) =>{
  const response = await API_URL.post("/bookings",data)
  return response.data;

}

const deleteBooking = async(id: string) => {
  const response = await API_URL.delete(`/bookings/${id}`);
  return response.data;
}

export {getBookings,createBooking,deleteBooking};
