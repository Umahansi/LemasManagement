"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const database_1 = __importDefault(require("./config/database"));
const dotenv_1 = __importDefault(require("dotenv"));
const cors_1 = __importDefault(require("cors"));
const swagger_1 = require("./config/swagger");
const propertyRoute_1 = __importDefault(require("./features/properties/propertyRoute"));
const bookingRoute_1 = __importDefault(require("./features/bookings/bookingRoute"));
const guestRoute_1 = __importDefault(require("./features/guests/guestRoute"));
const invoiceRoute_1 = __importDefault(require("./features/invoices/invoiceRoute"));
const invoiceTemplateRoute_1 = __importDefault(require("./features/invoices/invoiceTemplateRoute"));
const unitRoute_1 = __importDefault(require("./features/properties/unitRoute"));
const icalSync_1 = require("./features/properties/icalSync");
const aiRoute_1 = __importDefault(require("./features/ai/aiRoute"));
const authRoute_1 = __importDefault(require("./features/auth/authRoute"));
dotenv_1.default.config();
const app = (0, express_1.default)();
const allowedOrigins = [
    'http://localhost:5173',
    'https://lemas-management-sth8.vercel.app',
];
app.use((0, cors_1.default)({
    origin: allowedOrigins,
}));
app.use(express_1.default.json());
app.use(express_1.default.urlencoded({ extended: true }));
// No blanket app.use(authenticate) here - GET /api/properties/:id/ical-export.ics
// must stay public (Booking.com's own servers fetch it directly), so auth is
// applied per-router instead, after any route that needs to remain public.
app.use('/api/auth', authRoute_1.default);
app.use('/api/properties', propertyRoute_1.default);
app.use('/api/bookings', bookingRoute_1.default);
app.use('/api/guests', guestRoute_1.default);
app.use('/api/invoices', invoiceRoute_1.default);
app.use('/api/invoice-templates', invoiceTemplateRoute_1.default);
app.use('/api/units', unitRoute_1.default);
app.use('/api/ai', aiRoute_1.default);
//swagger
app.use('/swagger', swagger_1.swaggerUi.serve, swagger_1.swaggerUi.setup(swagger_1.swaggerSpec, { customCss: swagger_1.darkStyle }));
(0, database_1.default)();
(0, icalSync_1.syncIcalBookings)();
(0, icalSync_1.startIcalSync)();
app.get('/', (req, res) => {
    res.send("Hello Lemas database system");
});
app.listen(process.env.PORT, () => {
    console.log(`Server is running on port ${process.env.PORT}`);
    console.log(`http://localhost:${process.env.PORT}/`);
});
//# sourceMappingURL=index.js.map