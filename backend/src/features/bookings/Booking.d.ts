import mongoose from "mongoose";
declare const Booking: mongoose.Model<{
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    currency?: string | null;
    source?: string | null;
    guestEmail?: string | null;
    pricePerNight?: number | null;
    notes?: string | null;
    status?: string | null;
    unitId?: mongoose.Types.ObjectId | null;
    guestCountry?: string | null;
    guestPhone?: string | null;
    guests?: number | null;
    totalPrice?: number | null;
    advancePayment?: number | null;
    advancePaymentDate?: NativeDate | null;
    icalUid?: string | null;
}, {}, {}, {
    id: string;
}, mongoose.Document<unknown, {}, {
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    currency?: string | null;
    source?: string | null;
    guestEmail?: string | null;
    pricePerNight?: number | null;
    notes?: string | null;
    status?: string | null;
    unitId?: mongoose.Types.ObjectId | null;
    guestCountry?: string | null;
    guestPhone?: string | null;
    guests?: number | null;
    totalPrice?: number | null;
    advancePayment?: number | null;
    advancePaymentDate?: NativeDate | null;
    icalUid?: string | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    currency?: string | null;
    source?: string | null;
    guestEmail?: string | null;
    pricePerNight?: number | null;
    notes?: string | null;
    status?: string | null;
    unitId?: mongoose.Types.ObjectId | null;
    guestCountry?: string | null;
    guestPhone?: string | null;
    guests?: number | null;
    totalPrice?: number | null;
    advancePayment?: number | null;
    advancePaymentDate?: NativeDate | null;
    icalUid?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}, mongoose.Schema<any, mongoose.Model<any, any, any, any, any, any, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, {
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    currency?: string | null;
    source?: string | null;
    guestEmail?: string | null;
    pricePerNight?: number | null;
    notes?: string | null;
    status?: string | null;
    unitId?: mongoose.Types.ObjectId | null;
    guestCountry?: string | null;
    guestPhone?: string | null;
    guests?: number | null;
    totalPrice?: number | null;
    advancePayment?: number | null;
    advancePaymentDate?: NativeDate | null;
    icalUid?: string | null;
}, mongoose.Document<unknown, {}, {
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    currency?: string | null;
    source?: string | null;
    guestEmail?: string | null;
    pricePerNight?: number | null;
    notes?: string | null;
    status?: string | null;
    unitId?: mongoose.Types.ObjectId | null;
    guestCountry?: string | null;
    guestPhone?: string | null;
    guests?: number | null;
    totalPrice?: number | null;
    advancePayment?: number | null;
    advancePaymentDate?: NativeDate | null;
    icalUid?: string | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    currency?: string | null;
    source?: string | null;
    guestEmail?: string | null;
    pricePerNight?: number | null;
    notes?: string | null;
    status?: string | null;
    unitId?: mongoose.Types.ObjectId | null;
    guestCountry?: string | null;
    guestPhone?: string | null;
    guests?: number | null;
    totalPrice?: number | null;
    advancePayment?: number | null;
    advancePaymentDate?: NativeDate | null;
    icalUid?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}, unknown, {
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    currency?: string | null;
    source?: string | null;
    guestEmail?: string | null;
    pricePerNight?: number | null;
    notes?: string | null;
    status?: string | null;
    unitId?: mongoose.Types.ObjectId | null;
    guestCountry?: string | null;
    guestPhone?: string | null;
    guests?: number | null;
    totalPrice?: number | null;
    advancePayment?: number | null;
    advancePaymentDate?: NativeDate | null;
    icalUid?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>, {
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    currency?: string | null;
    source?: string | null;
    guestEmail?: string | null;
    pricePerNight?: number | null;
    notes?: string | null;
    status?: string | null;
    unitId?: mongoose.Types.ObjectId | null;
    guestCountry?: string | null;
    guestPhone?: string | null;
    guests?: number | null;
    totalPrice?: number | null;
    advancePayment?: number | null;
    advancePaymentDate?: NativeDate | null;
    icalUid?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>;
export default Booking;
//# sourceMappingURL=Booking.d.ts.map