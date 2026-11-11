import apiClient from "../../../shared/services/apiClient";

export type Role = "admin" | "staff" | "owner";

export type AllowedEmail = {
    _id: string;
    email: string;
    role: Role;
    // Owners only - which properties they may see. Assigned here by an admin
    // and copied onto the account at registration, so nothing the person
    // sends when signing up can widen it.
    propertyIds?: string[];
    addedBy?: string;
    createdAt: string;
    registered: boolean;
    name?: string;
    // Owners only. Single use: once they register it stops working, which is
    // why inviteUsedAt is shown rather than the code alone.
    inviteCode?: string | null;
    inviteExpiresAt?: string | null;
    inviteUsedAt?: string | null;
};

const getAllowedEmails = async (): Promise<AllowedEmail[]> => {
    const response = await apiClient.get("/admin/allowed-emails");
    return response.data;
};

const addAllowedEmail = async (email: string, role: Role, propertyIds: string[] = []): Promise<AllowedEmail> => {
    const response = await apiClient.post("/admin/allowed-emails", { email, role, propertyIds });
    return response.data;
};

const updateAllowedEmailRole = async (id: string, role: Role, propertyIds?: string[]): Promise<AllowedEmail> => {
    const response = await apiClient.put(`/admin/allowed-emails/${id}`, {
        role,
        ...(propertyIds ? { propertyIds } : {}),
    });
    return response.data;
};

const reissueInviteCode = async (id: string): Promise<{ inviteCode: string; inviteExpiresAt: string }> => {
    const response = await apiClient.post(`/admin/allowed-emails/${id}/invite`);
    return response.data;
};

const removeAllowedEmail = async (id: string) => {
    const response = await apiClient.delete(`/admin/allowed-emails/${id}`);
    return response.data;
};

export { getAllowedEmails, addAllowedEmail, updateAllowedEmailRole, reissueInviteCode, removeAllowedEmail };
