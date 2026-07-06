import axios from 'axios'

const API_URL = axios.create({
    baseURL: import.meta.env.VITE_API_URL
})

export const getGuests = async (propertyId?: string) => {
    const response = await API_URL.get(`/guests${propertyId ? `?propertyId=${propertyId}` : ''}`)
    return response.data
}