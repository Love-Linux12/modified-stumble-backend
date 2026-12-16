const mongoose = require("mongoose");

const counterSchema = new mongoose.Schema({
  _id: String,
  seq: { type: Number, default: 0 },
});
const Counter = mongoose.model("Counter", counterSchema);

async function nextId(name) {
  const c = await Counter.findByIdAndUpdate(
    name,
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return c.seq;
}

// Usuario con campos PascalCase iguales a los del cliente (strict:false para guardar todo).
const userSchema = new mongoose.Schema(
  {
    Id: { type: Number, index: true },
    DeviceId: { type: String, index: true },
  },
  { strict: false, minimize: false, versionKey: false }
);
const User = mongoose.model("User", userSchema);

// Torneos propios: se guardan en Mongo y se sirven al cliente con el formato del juego.
const tournamentSchema = new mongoose.Schema(
  {
    Id: { type: Number, index: true },
    Name: { type: String, default: "Torneo" },
    Status: { type: Number, default: 1 }, // 0 NotStarted, 1 InvitationOpen, 2 InvitationClose, 3 Finished, 4 Canceled, 5 Running
    Type: { type: Number, default: 0 },
    TournamentTime: { type: Date, default: () => new Date(Date.now() + 24 * 3600 * 1000) },
    Icon: { type: String, default: "" },
    ThemeColor: { type: String, default: "#ff8a00" },
    MaxInvites: { type: Number, default: 100000 },
    CurrentInvites: { type: Number, default: 0 },
    PartySize: { type: Number, default: 1 },
    RoundCount: { type: Number, default: 1 },
    Season: { type: Number, default: 1 },
    SeasonPart: { type: Number, default: 1 },
    Description: { type: String, default: "" },
  },
  { strict: false, minimize: false, versionKey: false }
);
const Tournament = mongoose.model("Tournament", tournamentSchema);

module.exports = { Counter, User, Tournament, nextId };
