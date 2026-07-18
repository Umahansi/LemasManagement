import mongoose from 'mongoose';
declare const Property: mongoose.Model<{
    description: string;
    status: string;
    title: string;
    location: string;
    rating: number;
    price: number;
    units: number;
    images: string[];
    type?: string | null;
    icalUrl?: string | null;
}, {}, {}, {
    id: string;
}, mongoose.Document<unknown, {}, {
    description: string;
    status: string;
    title: string;
    location: string;
    rating: number;
    price: number;
    units: number;
    images: string[];
    type?: string | null;
    icalUrl?: string | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    description: string;
    status: string;
    title: string;
    location: string;
    rating: number;
    price: number;
    units: number;
    images: string[];
    type?: string | null;
    icalUrl?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}, mongoose.Schema<any, mongoose.Model<any, any, any, any, any, any, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, {
    description: string;
    status: string;
    title: string;
    location: string;
    rating: number;
    price: number;
    units: number;
    images: string[];
    type?: string | null;
    icalUrl?: string | null;
}, mongoose.Document<unknown, {}, {
    description: string;
    status: string;
    title: string;
    location: string;
    rating: number;
    price: number;
    units: number;
    images: string[];
    type?: string | null;
    icalUrl?: string | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    description: string;
    status: string;
    title: string;
    location: string;
    rating: number;
    price: number;
    units: number;
    images: string[];
    type?: string | null;
    icalUrl?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}, unknown, {
    description: string;
    status: string;
    title: string;
    location: string;
    rating: number;
    price: number;
    units: number;
    images: string[];
    type?: string | null;
    icalUrl?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>, {
    description: string;
    status: string;
    title: string;
    location: string;
    rating: number;
    price: number;
    units: number;
    images: string[];
    type?: string | null;
    icalUrl?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>;
export default Property;
//# sourceMappingURL=property.d.ts.map