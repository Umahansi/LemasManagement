import mongoose from "mongoose";
declare const User: mongoose.Model<{
    name: string;
    createdAt: NativeDate;
    email: string;
    role: "admin" | "staff";
    passwordHash: string;
    avatar?: string | null;
}, {}, {}, {
    id: string;
}, mongoose.Document<unknown, {}, {
    name: string;
    createdAt: NativeDate;
    email: string;
    role: "admin" | "staff";
    passwordHash: string;
    avatar?: string | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    name: string;
    createdAt: NativeDate;
    email: string;
    role: "admin" | "staff";
    passwordHash: string;
    avatar?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}, mongoose.Schema<any, mongoose.Model<any, any, any, any, any, any, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, {
    name: string;
    createdAt: NativeDate;
    email: string;
    role: "admin" | "staff";
    passwordHash: string;
    avatar?: string | null;
}, mongoose.Document<unknown, {}, {
    name: string;
    createdAt: NativeDate;
    email: string;
    role: "admin" | "staff";
    passwordHash: string;
    avatar?: string | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    name: string;
    createdAt: NativeDate;
    email: string;
    role: "admin" | "staff";
    passwordHash: string;
    avatar?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}, unknown, {
    name: string;
    createdAt: NativeDate;
    email: string;
    role: "admin" | "staff";
    passwordHash: string;
    avatar?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>, {
    name: string;
    createdAt: NativeDate;
    email: string;
    role: "admin" | "staff";
    passwordHash: string;
    avatar?: string | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>;
export default User;
//# sourceMappingURL=User.d.ts.map