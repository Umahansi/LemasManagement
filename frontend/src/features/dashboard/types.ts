export type DashboardBooking = {
    _id: string;
    propertyId: string;
    guestName: string;
    checkIn: string;
    checkOut: string;
    source: string;
    status: string;
    totalPrice?: number;
    fnbSale?: number | null;
    pricePerNight?: number;
    currency?: string;
    guestPhone?: string;
    guests?: number;
    groupId?: string;
};

export type DashboardGuest = {
    _id: string;
    guestName: string;
    checkIn: string;
    checkOut: string;
};

export type TeamMember = {
    _id: string;
    name: string;
    email: string;
    role: 'admin' | 'staff';
    createdAt: string;
};
