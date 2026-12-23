import mongoose from 'mongoose';

/**
 * Persistent atomic sequence counter exclusively for chat messages (`chatSeq`).
 * Completely separate from cricket ball sequence numbers (`Match.lastSeq` / `Ball.seq`).
 */
const chatCounterSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    seq: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
  },
  {
    collection: 'chat_counters',
    versionKey: false,
  }
);

const ChatCounter = mongoose.model('ChatCounter', chatCounterSchema);

export async function nextChatSeq(matchId) {
  const doc = await ChatCounter.findOneAndUpdate(
    { matchId },
    { $inc: { seq: 1 } },
    { upsert: true, new: true }
  ).lean();
  return doc.seq;
}

export default ChatCounter;
