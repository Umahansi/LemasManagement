import axios from "axios";

const API_URL = axios.create({
  baseURL: "http://localhost:5000/api"
});

const getProperties = async () => {
    const response = await API_URL.get("/properties");
    return response.data;
}

export {getProperties};
