import mongoose from "mongoose";
declare const Guest: mongoose.Model<{
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    bookingId: mongoose.Types.ObjectId;
    country?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
}, {}, {}, {
    id: string;
}, mongoose.Document<unknown, {}, {
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    bookingId: mongoose.Types.ObjectId;
    country?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    bookingId: mongoose.Types.ObjectId;
    country?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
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
    bookingId: mongoose.Types.ObjectId;
    country?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
}, mongoose.Document<unknown, {}, {
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    bookingId: mongoose.Types.ObjectId;
    country?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    bookingId: mongoose.Types.ObjectId;
    country?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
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
    bookingId: mongoose.Types.ObjectId;
    country?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>, {
    propertyId: mongoose.Types.ObjectId;
    guestName: string;
    checkIn: NativeDate;
    checkOut: NativeDate;
    bookingId: mongoose.Types.ObjectId;
    country?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>;
export default Guest;
//# sourceMappingURL=Guest.d.ts.map