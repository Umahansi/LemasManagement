import mongoose from 'mongoose';
declare const Property: mongoose.Model<{
    title: string;
    location: string;
    rating: number;
    units: number;
    status: string;
    images: string[];
    coverImagePosition: string;
    type?: string | null;
    description?: string | null;
    price?: number | null;
    icalUrl?: string | null;
    coverImage?: string | null;
}, {}, {}, {
    id: string;
}, mongoose.Document<unknown, {}, {
    title: string;
    location: string;
    rating: number;
    units: number;
    status: string;
    images: string[];
    coverImagePosition: string;
    type?: string | null;
    description?: string | null;
    price?: number | null;
    icalUrl?: string | null;
    coverImage?: string | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    title: string;
    location: string;
    rating: number;
    units: number;
    status: string;
    images: string[];
    coverImagePosition: string;
    type?: string | null;
    description?: string | null;
    price?: number | null;
    icalUrl?: string | null;
    coverImage?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}, mongoose.Schema<any, mongoose.Model<any, any, any, any, any, any, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, {
    title: string;
    location: string;
    rating: number;
    units: number;
    status: string;
    images: string[];
    coverImagePosition: string;
    type?: string | null;
    description?: string | null;
    price?: number | null;
    icalUrl?: string | null;
    coverImage?: string | null;
}, mongoose.Document<unknown, {}, {
    title: string;
    location: string;
    rating: number;
    units: number;
    status: string;
    images: string[];
    coverImagePosition: string;
    type?: string | null;
    description?: string | null;
    price?: number | null;
    icalUrl?: string | null;
    coverImage?: string | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    title: string;
    location: string;
    rating: number;
    units: number;
    status: string;
    images: string[];
    coverImagePosition: string;
    type?: string | null;
    description?: string | null;
    price?: number | null;
    icalUrl?: string | null;
    coverImage?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}, unknown, {
    title: string;
    location: string;
    rating: number;
    units: number;
    status: string;
    images: string[];
    coverImagePosition: string;
    type?: string | null;
    description?: string | null;
    price?: number | null;
    icalUrl?: string | null;
    coverImage?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>, {
    title: string;
    location: string;
    rating: number;
    units: number;
    status: string;
    images: string[];
    coverImagePosition: string;
    type?: string | null;
    description?: string | null;
    price?: number | null;
    icalUrl?: string | null;
    coverImage?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>;
export default Property;
//# sourceMappingURL=property.d.ts.map