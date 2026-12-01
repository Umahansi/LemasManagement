import apiClient from "../../../shared/services/apiClient";

// The portal talks only to /api/owner/*, never to the staff endpoints -
// those reject an owner token outright (requireStaff on the backend). What
// comes back here is already scoped to the properties this owner was granted
// and stripped of guest contact details.

export type OwnerUnit = {
    _id: string;
    name: string;
    status?: string;
};

export type OwnerProperty = {
    _id: string;
    title: string;
    location?: string;
    type?: string;
    coverImage?: string;
    units: OwnerUnit[];
};

export type OwnerBooking = {
    _id: string;
    propertyId: string;
    unitId?: string;
    groupId?: string;
    guestName: string;
    guests?: number;
    guestCountry?: string;
    checkIn: string;
    checkOut: string;
    source?: string;
    status?: string;
    currency?: string;
    totalPrice?: number;
    advancePayment?: number;
    amountLKR?: number | null;
    amountUSD?: number | null;
    fnbSale?: number;
};

// Portal sections this client may open (set by an admin).
export type PortalModule = "calendar" | "overview" | "bookings" | "finance";

export const getOwnerAccess = async (): Promise<PortalModule[]> => {
    const response = await apiClient.get("/owner/access");
    return response.data.modules ?? [];
};

export const getOwnerProperties = async (): Promise<OwnerProperty[]> => {
    const response = await apiClient.get("/owner/properties");
    return response.data;
};

export const getOwnerBookings = async (propertyId?: string): Promise<OwnerBooking[]> => {
    const response = await apiClient.get("/owner/bookings", {
        params: propertyId ? { propertyId } : undefined,
    });
    return response.data;
};
