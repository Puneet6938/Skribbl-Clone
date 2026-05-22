import mongoose from 'mongoose';

const playerSchema = new mongoose.Schema(
  {
    id: String,
    name: String,
    score: Number,
    isHost: Boolean,
    connected: Boolean
  },
  { _id: false }
);

const roomSnapshotSchema = new mongoose.Schema(
  {
    code: { type: String, index: true, unique: true },
    name: String,
    isPrivate: Boolean,
    status: String,
    settings: mongoose.Schema.Types.Mixed,
    players: [playerSchema],
    roundNumber: Number,
    turnsCompleted: Number,
    winner: mongoose.Schema.Types.Mixed,
    lastWord: String
  },
  { timestamps: true }
);

export const RoomSnapshot =
  mongoose.models.RoomSnapshot || mongoose.model('RoomSnapshot', roomSnapshotSchema);
