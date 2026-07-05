import axios from 'axios'

const API_URL = axios.create({
    baseURL: 'http://localhost:5000/api'
})

export const getGuests = async (propertyId?: string) => {
    const response = await API_URL.get(`/guests${propertyId ? `?propertyId=${propertyId}` : ''}`)
    return response.data
}