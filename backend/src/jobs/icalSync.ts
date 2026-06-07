import cron from 'node-cron'
import ical from 'node-ical'
import Property from '../models/property'
import Booking from '../models/Booking'

export const syncIcalBookings = async () => {
    console.log('Starting iCal sync...')
    const properties = await Property.find({ icalUrl: { $exists: true, $ne: '' } })
    console.log(`Found ${properties.length} properties with iCal URL`)
    
    for (const property of properties) {
        await Booking.deleteMany({ 
            propertyId: property._id, 
            source: 'booking.com' 
        })
        
        console.log(`Syncing property:`)
        try {
            const events = await ical.async.fromURL(property.icalUrl!)
            
            for (const event of Object.values(events)) {
                if (!event || event.type !== 'VEVENT') continue
                
                await Booking.create({
                    propertyId: property._id,
                    guestName:'Booking.com Guest',
                    checkIn: event.start as Date,
                    checkOut: event.end as Date,
                    source: 'booking.com',
                    status: 'confirmed'
                })
            }
        } catch (error) {
            console.error(`Failed to sync property ${property._id}:`, error)
        }
    }
}

export const startIcalSync = () => {
    cron.schedule('*/15 * * * *', () => {
        console.log('Running iCal sync...')
        syncIcalBookings()
    })
}