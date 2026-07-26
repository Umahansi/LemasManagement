import mongoose from "mongoose";

// One document per calendar day (UTC), counting how many PDF->Word
// conversions have gone through CloudConvert that day - CloudConvert's own
// free-tier credit balance isn't readable with our task-scoped API key, and
// tracking it ourselves is simpler than requesting a broader key scope.
const wordDownloadUsage = new mongoose.Schema({
    date: { type: String, required: true, unique: true }, // "YYYY-MM-DD"
    count: { type: Number, required: true, default: 0 },
});

const WordDownloadUsage = mongoose.model("WordDownloadUsage", wordDownloadUsage);

export default WordDownloadUsage;
