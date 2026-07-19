import apiClient from './apiClient'

export const getGuests = async (propertyId?: string) => {
    const response = await apiClient.get(`/guests${propertyId ? `?propertyId=${propertyId}` : ''}`)
    return response.data
}