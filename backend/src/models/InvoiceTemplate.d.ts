import mongoose from "mongoose";
declare const InvoiceTemplate: mongoose.Model<{
    propertyId: mongoose.Types.ObjectId;
    kind: "invoice" | "proforma";
    currency: "LKR" | "USD";
    fileName: string;
    fileData: Buffer<ArrayBufferLike>;
    pageWidth: number;
    pageHeight: number;
    fields: mongoose.Types.DocumentArray<{
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, mongoose.Types.Subdocument<mongoose.mongo.ObjectId, unknown, {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, {}, {}> & {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }>;
} & mongoose.DefaultTimestampProps, {}, {}, {
    id: string;
}, mongoose.Document<unknown, {}, {
    propertyId: mongoose.Types.ObjectId;
    kind: "invoice" | "proforma";
    currency: "LKR" | "USD";
    fileName: string;
    fileData: Buffer<ArrayBufferLike>;
    pageWidth: number;
    pageHeight: number;
    fields: mongoose.Types.DocumentArray<{
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, mongoose.Types.Subdocument<mongoose.mongo.ObjectId, unknown, {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, {}, {}> & {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }>;
} & mongoose.DefaultTimestampProps, {
    id: string;
}, {
    timestamps: true;
}> & Omit<{
    propertyId: mongoose.Types.ObjectId;
    kind: "invoice" | "proforma";
    currency: "LKR" | "USD";
    fileName: string;
    fileData: Buffer<ArrayBufferLike>;
    pageWidth: number;
    pageHeight: number;
    fields: mongoose.Types.DocumentArray<{
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, mongoose.Types.Subdocument<mongoose.mongo.ObjectId, unknown, {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, {}, {}> & {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }>;
} & mongoose.DefaultTimestampProps & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}, mongoose.Schema<any, mongoose.Model<any, any, any, any, any, any, any>, {}, {}, {}, {}, {
    timestamps: true;
}, {
    propertyId: mongoose.Types.ObjectId;
    kind: "invoice" | "proforma";
    currency: "LKR" | "USD";
    fileName: string;
    fileData: Buffer<ArrayBufferLike>;
    pageWidth: number;
    pageHeight: number;
    fields: mongoose.Types.DocumentArray<{
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, mongoose.Types.Subdocument<mongoose.mongo.ObjectId, unknown, {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, {}, {}> & {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }>;
} & mongoose.DefaultTimestampProps, mongoose.Document<unknown, {}, {
    propertyId: mongoose.Types.ObjectId;
    kind: "invoice" | "proforma";
    currency: "LKR" | "USD";
    fileName: string;
    fileData: Buffer<ArrayBufferLike>;
    pageWidth: number;
    pageHeight: number;
    fields: mongoose.Types.DocumentArray<{
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, mongoose.Types.Subdocument<mongoose.mongo.ObjectId, unknown, {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, {}, {}> & {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }>;
} & mongoose.DefaultTimestampProps, {
    id: string;
}, Omit<mongoose.DefaultSchemaOptions, "timestamps"> & {
    timestamps: true;
}> & Omit<{
    propertyId: mongoose.Types.ObjectId;
    kind: "invoice" | "proforma";
    currency: "LKR" | "USD";
    fileName: string;
    fileData: Buffer<ArrayBufferLike>;
    pageWidth: number;
    pageHeight: number;
    fields: mongoose.Types.DocumentArray<{
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, mongoose.Types.Subdocument<mongoose.mongo.ObjectId, unknown, {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, {}, {}> & {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }>;
} & mongoose.DefaultTimestampProps & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}, unknown, {
    propertyId: mongoose.Types.ObjectId;
    kind: "invoice" | "proforma";
    currency: "LKR" | "USD";
    fileName: string;
    fileData: mongoose.mongo.Binary;
    pageWidth: number;
    pageHeight: number;
    fields: mongoose.Types.DocumentArray<{
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, mongoose.Types.Subdocument<mongoose.mongo.ObjectId, unknown, {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, {}, {}> & {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }>;
    createdAt: NativeDate;
    updatedAt: NativeDate;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>, {
    propertyId: mongoose.Types.ObjectId;
    kind: "invoice" | "proforma";
    currency: "LKR" | "USD";
    fileName: string;
    fileData: mongoose.mongo.Binary;
    pageWidth: number;
    pageHeight: number;
    fields: mongoose.Types.DocumentArray<{
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, mongoose.Types.Subdocument<mongoose.mongo.ObjectId, unknown, {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }, {}, {}> & {
        key: string;
        x: number;
        y: number;
        width: number;
        height: number;
    }>;
    createdAt: NativeDate;
    updatedAt: NativeDate;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>;
export default InvoiceTemplate;
//# sourceMappingURL=InvoiceTemplate.d.ts.map