import express from 'express';
import connectDB from './database';
import dotenv from 'dotenv';
import cors from 'cors';
import { swaggerUi, swaggerSpec, darkStyle } from './swagger'
    
import propertyRoutes from './routes/propertyRoute';
import bookingRoutes from './routes/bookingRoute';
import guestRoutes from './routes/guestRoute';
import invoiceRoutes from './routes/invoiceRoute';
import { startIcalSync, syncIcalBookings } from './jobs/icalSync'
import aiRoutes from './routes/aiRoute'
dotenv.config();    
const app = express();
app.use(cors());

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/api/properties', propertyRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/guests', guestRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/ai', aiRoutes)

//swagger
app.use('/swagger', swaggerUi.serve, swaggerUi.setup(swaggerSpec, { customCss: darkStyle }))
connectDB();
syncIcalBookings()
startIcalSync()

app.get('/', (req, res) => {
    res.send("Hello Lemas database system");
});


app.listen(process.env.PORT, () => {
    console.log(`Server is running on port ${process.env.PORT}`);
    console.log(`http://localhost:${process.env.PORT}/`);
});