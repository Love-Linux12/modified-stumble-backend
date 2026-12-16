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

module.exports = { Counter, User, nextId };
