import apiClient from "../../../shared/services/apiClient";

export type AllowedEmail = {
    _id: string;
    email: string;
    role: "admin" | "staff";
    addedBy?: string;
    createdAt: string;
    registered: boolean;
    name?: string;
};

const getAllowedEmails = async (): Promise<AllowedEmail[]> => {
    const response = await apiClient.get("/admin/allowed-emails");
    return response.data;
};

const addAllowedEmail = async (email: string, role: "admin" | "staff"): Promise<AllowedEmail> => {
    const response = await apiClient.post("/admin/allowed-emails", { email, role });
    return response.data;
};

const updateAllowedEmailRole = async (id: string, role: "admin" | "staff"): Promise<AllowedEmail> => {
    const response = await apiClient.put(`/admin/allowed-emails/${id}`, { role });
    return response.data;
};

const removeAllowedEmail = async (id: string) => {
    const response = await apiClient.delete(`/admin/allowed-emails/${id}`);
    return response.data;
};

export { getAllowedEmails, addAllowedEmail, updateAllowedEmailRole, removeAllowedEmail };
