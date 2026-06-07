import axios from "axios";

const API_URL = axios.create({
  baseURL: "http://localhost:5000/api"
});

const askAI = async (question: string) => {
  const response = await API_URL.post("/ai/ask", { question });
  return response.data;
};

export { askAI };