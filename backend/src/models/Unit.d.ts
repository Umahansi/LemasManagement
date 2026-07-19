import mongoose from "mongoose";
declare const Unit: mongoose.Model<{
    propertyId: mongoose.Types.ObjectId;
    name: string;
    status: string;
    type?: string | null;
    pricePerNight?: number | null;
    icalUrl?: string | null;
    capacity?: number | null;
}, {}, {}, {
    id: string;
}, mongoose.Document<unknown, {}, {
    propertyId: mongoose.Types.ObjectId;
    name: string;
    status: string;
    type?: string | null;
    pricePerNight?: number | null;
    icalUrl?: string | null;
    capacity?: number | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    propertyId: mongoose.Types.ObjectId;
    name: string;
    status: string;
    type?: string | null;
    pricePerNight?: number | null;
    icalUrl?: string | null;
    capacity?: number | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}, mongoose.Schema<any, mongoose.Model<any, any, any, any, any, any, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, {
    propertyId: mongoose.Types.ObjectId;
    name: string;
    status: string;
    type?: string | null;
    pricePerNight?: number | null;
    icalUrl?: string | null;
    capacity?: number | null;
}, mongoose.Document<unknown, {}, {
    propertyId: mongoose.Types.ObjectId;
    name: string;
    status: string;
    type?: string | null;
    pricePerNight?: number | null;
    icalUrl?: string | null;
    capacity?: number | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    propertyId: mongoose.Types.ObjectId;
    name: string;
    status: string;
    type?: string | null;
    pricePerNight?: number | null;
    icalUrl?: string | null;
    capacity?: number | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}, unknown, {
    propertyId: mongoose.Types.ObjectId;
    name: string;
    status: string;
    type?: string | null;
    pricePerNight?: number | null;
    icalUrl?: string | null;
    capacity?: number | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>, {
    propertyId: mongoose.Types.ObjectId;
    name: string;
    status: string;
    type?: string | null;
    pricePerNight?: number | null;
    icalUrl?: string | null;
    capacity?: number | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>;
export default Unit;
//# sourceMappingURL=Unit.d.ts.map