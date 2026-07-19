import apiClient from "./apiClient";

const askAI = async (question: string) => {
  const response = await apiClient.post("/ai/ask", { question });
  return response.data;
};

export { askAI };