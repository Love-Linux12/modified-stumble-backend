// Conexion a MongoDB: usa MONGODB_URI si existe; si no, MongoDB en memoria (local).
const mongoose = require("mongoose");

let memoryServer = null;

async function connectDb() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URL;
  if (uri) {
    await mongoose.connect(uri);
    console.log("MongoDB: conectado a MONGODB_URI");
    return;
  }
  const { MongoMemoryServer } = require("mongodb-memory-server");
  memoryServer = await MongoMemoryServer.create();
  await mongoose.connect(memoryServer.getUri());
  console.log("MongoDB: en memoria (los datos se pierden al reiniciar)");
}

module.exports = { connectDb };
