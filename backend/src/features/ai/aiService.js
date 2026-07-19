"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.askAI = void 0;
const groq_sdk_1 = __importDefault(require("groq-sdk"));
const Booking_1 = __importDefault(require("../bookings/Booking"));
const property_1 = __importDefault(require("../properties/property"));
const client = new groq_sdk_1.default({
    apiKey: process.env.GROQ_API_KEY
});
const askAI = (question) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    const properties = yield property_1.default.find();
    // check if question mentions a specific property
    const mentionedProperty = properties.find(p => question.toLowerCase().includes(p.title.toLowerCase()));
    // only fetch relevant bookings
    const bookings = mentionedProperty
        ? yield Booking_1.default.find({ propertyId: mentionedProperty._id })
        : yield Booking_1.default.find();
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
    `;
    const result = yield client.chat.completions.create({
        model: 'llama-3.3-70b-versatile',
        messages: [{ role: 'user', content: context }],
        max_tokens: 1024
    });
    const content = (_c = (_b = (_a = result === null || result === void 0 ? void 0 : result.choices) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.message) === null || _c === void 0 ? void 0 : _c.content;
    return typeof content === 'string' ? content : '';
});
exports.askAI = askAI;
//# sourceMappingURL=aiService.js.map