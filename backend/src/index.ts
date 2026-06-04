import express from 'express';
import connectDB from './database';
import dotenv from 'dotenv';
import cors from 'cors';

    
import propertyRoutes from './routes/property.route';
import { swaggerUi, swaggerSpec, darkStyle } from './swagger'
dotenv.config();    
const app = express();
app.use(cors());

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/api/properties', propertyRoutes);

//swagger
app.use('/swagger', swaggerUi.serve, swaggerUi.setup(swaggerSpec, { customCss: darkStyle }))
connectDB();

app.get('/', (req, res) => {
    res.send("Hello Lemas database system");
});


app.listen(process.env.PORT, () => {
    console.log(`Server is running on port ${process.env.PORT}`);
    console.log(`http://localhost:${process.env.PORT}/`);
});