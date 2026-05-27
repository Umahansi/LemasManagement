const express = require('express');
const dotenv = require('dotenv');
const connectDB = require('./database');


dotenv.config()
const app = express();
connectDB();

app.get('/', (req, res) => {
    res.send("Hello Lemas database system");
});


app.listen(process.env.PORT, () => {
    console.log(`Server is running on port ${process.env.PORT}`);
    console.log(`http://localhost:${process.env.PORT}/`);
});