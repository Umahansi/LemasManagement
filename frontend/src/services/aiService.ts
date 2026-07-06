import axios from "axios";

const API_URL = axios.create({
  baseURL: import.meta.env.VITE_API_URL
});

const askAI = async (question: string) => {
  const response = await API_URL.post("/ai/ask", { question });
  return response.data;
};

export { askAI };