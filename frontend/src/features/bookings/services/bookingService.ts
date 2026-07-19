import apiClient from "../../../shared/services/apiClient";

const getBookings = async(propertyId?: string)  => {
    const response = await apiClient.get(propertyId ? `/bookings?propertyId=${propertyId}` : "/bookings");
    return response.data;
}

const createBooking= async(data: any) =>{
  const response = await apiClient.post("/bookings",data)
  return response.data;

}

const deleteBooking = async(id: string) => {
  const response = await apiClient.delete(`/bookings/${id}`);
  return response.data;
}

export {getBookings,createBooking,deleteBooking};
