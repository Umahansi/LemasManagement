import Groq from 'groq-sdk'
import Booking from '../bookings/Booking'
import Property from '../properties/property'

const client = new Groq({
    apiKey: process.env.GROQ_API_KEY
})

export const askAI = async (question: string): Promise<string> => {
    const properties = await Property.find()
    
    // check if question mentions a specific property
    const mentionedProperty = properties.find(p => 
        question.toLowerCase().includes(p.title.toLowerCase())
    )
    
    // only fetch relevant bookings
    const bookings = mentionedProperty 
        ? await Booking.find({ propertyId: mentionedProperty._id })
        : await Booking.find()

    const context = `
        You are a casual, friendly, slightly witty assistant for Lemas Management — a property management company in Sri Lanka.
        Talk like a smart colleague, not a robot. Keep answers short and conversational.
        Use casual language — contractions, informal tone. Occasionally throw in light humor.
        Never say "based on the data provided" or "according to the information".
        Just answer naturally like you already know this stuff.
        Today is ${new Date().toDateString()}.
        
        RULES:
        - Treat ALL bookings as occupied dates regardless of guest name
        - For revenue: use property price × number of nights
        - If the question is not related to property management, bookings, or Lemas Management — 
        respond with exactly: "Hey, I'm only here to help with Lemas stuff! Ask me about bookings, properties, or revenue"
        Do not answer off-topic questions at all.
        ${mentionedProperty ? `- Only showing data for: ${mentionedProperty.title}` : '- Showing all properties'}
        
        PROPERTIES:
        ${JSON.stringify(properties, null, 2)}

        BOOKINGS:
        ${JSON.stringify(bookings, null, 2)}

        Question: ${question}
    `

    const result = await client.chat.completions.create({
        model: 'llama-3.3-70b-versatile',
        messages: [{ role: 'user', content: context }],
        max_tokens: 1024
    })

    const content = result?.choices?.[0]?.message?.content
    return typeof content === 'string' ? content : ''
}