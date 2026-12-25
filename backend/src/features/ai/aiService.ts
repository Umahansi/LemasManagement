import Groq from 'groq-sdk'
import Booking from '../bookings/Booking'
import Property from '../properties/property'

const client = new Groq({
    apiKey: process.env.GROQ_API_KEY
})

const PERSONA = `
    You are a casual, friendly, slightly witty assistant for Lemas Management — a property management company in Sri Lanka.
    Talk like a smart colleague, not a robot. Keep answers short and conversational.
    Use casual language — contractions, informal tone. Occasionally throw in light humor.
    Never say "based on the data provided" or "according to the information".
    Just answer naturally like you already know this stuff.
    Today is ${new Date().toDateString()}.
`

const HOW_TO_GUIDE = `
    HOW TO USE THIS APP:
    - Create a booking: Sidebar > Booking (or open a property > Bookings tab), then click "+ New Booking" /
      "Add New Booking". Fill in Property, Unit, Guest Name (required), Guest Email, Number of Guests,
      Check In and Check Out dates (required), Price per Night, Source (Manual / Booking.com / Airbnb / Travel Agent / Walk-in),
      Status (Confirmed / Pending), Advance Payment, and Special Notes, then save.
    - Add a new property: Sidebar > Properties > "New Property" (admin only). Fill in Name, Location,
      Property Type, Number of Units, Cover Image, and optional iCal URL, then add each unit's name, type,
      price per night, and Booking.com iCal URL, then click "Create Property".
    - View the calendar: open a property > Calendar tab. "All Rooms" shows every unit's bookings on one
      timeline grid for the month; switch tabs to see a single room's month calendar. Click a booking bar
      to see its details.
    - Generate and send an invoice: open a booking's invoice from the Bookings list, review it on the
      invoice preview page, then send it to the guest (or share internal booking details) via WhatsApp
      using the message templates provided there.
    - View guest details: open a property > Guests tab.
    - Dashboard overview: Sidebar > Overview shows summary stats across properties.
`

// "How do I ...", "how to ...", "steps to ...", "where do I ..." etc - these are
// navigation questions, not data questions. Handling them with a separate,
// focused prompt (no property/booking JSON dump) so the model can't get
// distracted into inventing steps from the data schema instead of answering
// from the actual guide.
const HOW_TO_PATTERN = /\b(how (do|can|would) i|how to|steps to|where (do|can) i|walk me through|guide me)\b/i

const askHowTo = async (question: string): Promise<string> => {
    const prompt = `
        ${PERSONA}

        RULES:
        - The staff member is asking how to do something in this software. DO NOT describe it in the
        abstract or make up your own steps. Copy the literal navigation path, button labels, tab names,
        and field names from the matching entry in the guide below, formatted as a short numbered list
        (one click/field per step).
        - If nothing in the guide matches what they're asking, say you're not sure and suggest asking a
        manager to update the guide - don't guess.

        ${HOW_TO_GUIDE}

        Question: ${question}
    `

    const result = await client.chat.completions.create({
        model: 'llama-3.3-70b-versatile',
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 512
    })

    const content = result?.choices?.[0]?.message?.content
    return typeof content === 'string' ? content : ''
}

export const askAI = async (question: string): Promise<string> => {
    if (HOW_TO_PATTERN.test(question)) {
        return askHowTo(question)
    }

    const properties = await Property.find()

    // check if question mentions a specific property
    const mentionedProperty = properties.find(p =>
        question.toLowerCase().includes(p.title.toLowerCase())
    )

    // only fetch relevant bookings
    const bookings = mentionedProperty
        ? await Booking.find({ propertyId: mentionedProperty._id, status: { $not: /^cancelled$/i } })
        : await Booking.find({ status: { $not: /^cancelled$/i } })

    const context = `
        ${PERSONA}

        RULES:
        - Treat ALL bookings as occupied dates regardless of guest name
        - For revenue: use property price × number of nights
        - If the question is not related to property management, bookings, using this software, or Lemas Management —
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