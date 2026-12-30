import { isClientMode } from "../../../shared/clientAccess";
import apiClient from "../../../shared/services/apiClient";

// Staff only get cancelled bookings when asking for them (the Bookings page does).
const getBookings = async(propertyId?: string, includeCancelled = false)  => {
    // Clients get their own properties' bookings, without private fields.
    const base = isClientMode() ? "/owner/bookings" : "/bookings";
    const response = await apiClient.get(base, {
        params: { ...(propertyId ? { propertyId } : {}), ...(includeCancelled ? { includeCancelled: true } : {}) },
    });
    return response.data;
}

// Rooms already taken on those dates. `exclude`: the bookings being edited.
const getBookedUnitIds = async(propertyId: string, checkIn: string, checkOut: string, exclude: string[] = []): Promise<string[]> => {
    const response = await apiClient.get("/bookings/booked-units", {
        params: { propertyId, checkIn, checkOut, ...(exclude.length ? { exclude: exclude.join(',') } : {}) },
    });
    return response.data.unitIds;
}

const createBooking= async(data: any) =>{
  const response = await apiClient.post("/bookings",data)
  return response.data;

}

const getBooking = async(id: string) => {
  const response = await apiClient.get(`/bookings/${id}`);
  return response.data;
}

// One guest booking multiple units of the same property for the same dates
// - creates one linked booking per unit, atomically, sharing a groupId.
const createGroupBooking = async(data: any) =>{
  const response = await apiClient.post("/bookings/group",data)
  return response.data;
}

const getBookingGroup = async(groupId: string) => {
  const response = await apiClient.get(`/bookings/group/${groupId}`);
  return response.data;
}

const updateGroupBooking = async(groupId: string, data: any) =>{
  const response = await apiClient.put(`/bookings/group/${groupId}`,data)
  return response.data;
}

const updateBooking = async(id: string, data: any) => {
  const response = await apiClient.put(`/bookings/${id}`, data);
  return response.data;
}

// platformCancelled: a hand-entered platform booking that was really cancelled on the platform.
const deleteBooking = async(id: string, platformCancelled = false) => {
  const response = await apiClient.delete(`/bookings/${id}`, platformCancelled ? { params: { platformCancelled: true } } : undefined);
  return response.data;
}

// Several at once, each exactly as deleteBooking would. platformCancelled
// applies to the hand-entered platform bookings among them.
export type BulkCancelResult = { cancelled: string[]; alreadyCancelled: string[]; notFound: string[]; failed: { id: string; message: string }[] }
const bulkCancelBookings = async(ids: string[], platformCancelled = false): Promise<BulkCancelResult> => {
  const response = await apiClient.post('/bookings/bulk-cancel', { ids, platformCancelled });
  return response.data;
}

// Updates only the actual-amount-received fields shown on the property's
// Income tab - independent of the booking's own totalPrice/currency.
const updateBookingIncome = async(id: string, data: { amountLKR?: number | null; amountUSD?: number | null }) => {
  const response = await apiClient.patch(`/bookings/${id}/income`, data);
  return response.data;
}

export {getBookings,getBookedUnitIds,createBooking,getBooking,updateBooking,deleteBooking,createGroupBooking,getBookingGroup,updateGroupBooking,updateBookingIncome,bulkCancelBookings};
