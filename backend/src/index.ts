import express from 'express';
import connectDB from './config/database';
import dotenv from 'dotenv';
import cors from 'cors';
import { swaggerUi, swaggerSpec, darkStyle } from './config/swagger'

import propertyRoutes from './features/properties/propertyRoute';
import bookingRoutes from './features/bookings/bookingRoute';
import guestRoutes from './features/guests/guestRoute';
import invoiceRoutes from './features/invoices/invoiceRoute';
import invoiceTemplateRoutes from './features/invoices/invoiceTemplateRoute';
import unitRoutes from './features/properties/unitRoute';
import { runAllCalendarSyncs, startCalendarSync } from './features/channels/channelSync'
import channelRoutes from './features/channels/channelRoute'
import aiRoutes from './features/ai/aiRoute'
import authRoutes from './features/auth/authRoute'
import adminRoutes from './features/auth/adminRoute'
import { seedAllowedEmails } from './features/auth/seedAllowedEmails'
import notificationRoutes from './features/notifications/notificationRoute'
import ownerRoutes from './features/owner/ownerRoute'
import nestizRoutes from './features/nestiz/nestizRoute'
import auditRoutes from './features/audit/auditRoute'
import reservationImportRoutes from './features/reservationImport/reservationImportRoute'
import { startNestizCrons } from './features/nestiz/nestizCron'
import { handleNestizWebhook } from './features/nestiz/nestizWebhook'
import { startPushCleanupCrons } from './features/notifications/pushCleanup'
import { startBookingReminderCron } from './features/notifications/bookingReminders'
dotenv.config();
const app = express();

const allowedOrigins = [
    'http://localhost:5173',
    'https://lemas-management-sth8.vercel.app',
];

app.use(cors({
    origin: allowedOrigins,
}));

// Mounted BEFORE express.json() on purpose. The Nestiz signature is an HMAC
// over the RAW request body, and once express.json() has parsed and
// re-serialised it the bytes can differ (key order, whitespace) and the digest
// will never match. Public and unauthenticated - the signature is the auth.
app.post('/api/nestiz/webhook', express.raw({ type: '*/*', limit: '1mb' }), handleNestizWebhook);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
// No blanket app.use(authenticate) here - GET /api/properties/:id/ical-export.ics
// must stay public (Booking.com's own servers fetch it directly), so auth is
// applied per-router instead, after any route that needs to remain public.
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/properties', propertyRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/guests', guestRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/invoice-templates', invoiceTemplateRoutes);
app.use('/api/units', unitRoutes);
app.use('/api/ai', aiRoutes)
app.use('/api/notifications', notificationRoutes)
app.use('/api/owner', ownerRoutes)
app.use('/api/channels', channelRoutes)
// POST /api/nestiz/tick is public (secret-guarded) for the external pinger;
// everything else under it is admin-only - see nestizRoute.ts.
app.use('/api/nestiz', nestizRoutes)
app.use('/api/audit', auditRoutes)
app.use('/api/reservation-import', reservationImportRoutes)

//swagger
app.use('/swagger', swaggerUi.serve, swaggerUi.setup(swaggerSpec, { customCss: darkStyle }))
connectDB().then(seedAllowedEmails);
// Airbnb / Expedia / Agoda direct links, then the existing Booking.com sync -
// on startup and every 15 minutes.
runAllCalendarSyncs()
startCalendarSync()
startPushCleanupCrons()
startBookingReminderCron()
startNestizCrons()

app.get('/', (req, res) => {
    res.send("Hello Lemas database system");
});


// Coerced and defaulted rather than passed through raw. A PORT that is set
// but empty - which is what a hosting dashboard gives you when the variable
// exists with no value - reaches app.listen as '' and throws
// ERR_SOCKET_BAD_PORT before anything binds, taking the service down at boot.
// A missing or unusable value should fall back, not crash.
const port = Number(process.env.PORT) || 5000;
if (process.env.PORT && Number.isNaN(Number(process.env.PORT))) {
    console.warn(`[startup] PORT is "${process.env.PORT}", which is not a number - falling back to ${port}`);
}

app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
    console.log(`http://localhost:${port}/`);
});