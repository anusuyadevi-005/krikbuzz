import mongoose from 'mongoose';

/**
 * Persistent approved fan chat message.
 * Rejected abusive messages are NEVER stored here or returned in public chat history.
 */
const chatMessageSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
    },
    matchCycle: {
      type: Number,
      required: true,
      min: 1,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    senderName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    senderRole: {
      type: String,
      enum: ['fan', 'admin'],
      required: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500,
    },
    // Dedicated monotonic chat sequence number (never shares Match/Ball seq).
    chatSeq: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'chatSeq must be a safe integer',
      },
    },
    moderationStatus: {
      type: String,
      enum: ['approved', 'removed'],
      default: 'approved',
      required: true,
    },
    removedAt: {
      type: Date,
      default: null,
    },
    removedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    collection: 'chat_messages',
    timestamps: true,
    versionKey: false,
  }
);

chatMessageSchema.index({ matchId: 1, chatSeq: 1 }, { unique: true });
chatMessageSchema.index({ matchId: 1, moderationStatus: 1, chatSeq: -1 });
chatMessageSchema.index({ userId: 1, createdAt: -1 });

chatMessageSchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    id: this._id.toString(),
    matchId: this.matchId,
    chatSeq: this.chatSeq,
    sender: {
      id: this.userId.toString(),
      name: this.senderName,
      role: this.senderRole,
    },
    text: this.text,
    createdAt: this.createdAt instanceof Date ? this.createdAt.toISOString() : this.createdAt,
  };
};

const ChatMessage = mongoose.model('ChatMessage', chatMessageSchema);

export default ChatMessage;
