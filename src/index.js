// Stumble Sleep - backend propio.
// Todo el trafico del cliente va aqui; no se usa nada de Stumble Luck ni Discord.
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { connectDb } = require("./db");
const { User, nextId } = require("./models");
const { defaultUser } = require("./defaults");

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use(express.text({ type: "*/*", limit: "2mb" }));

const LOG_DIR = path.join(__dirname, "..", "logs");
fs.mkdirSync(LOG_DIR, { recursive: true });
const LOG_FILE = path.join(LOG_DIR, "requests.log");
const UNKNOWN_FILE = path.join(LOG_DIR, "unknown.log");
try {
  fs.writeFileSync(LOG_FILE, "");
} catch {}

const SHARED = JSON.parse(
  fs.readFileSync(path.join(__dirname, "data", "DefaultShared.json"), "utf8")
);

function safeBody(body) {
  if (body == null) return undefined;
  if (typeof body === "string") return body.slice(0, 2000);
  return body;
}

app.use((req, res, next) => {
  const start = Date.now();
  const line = {
    t: new Date().toISOString(),
    m: req.method,
    url: req.originalUrl,
  };
  res.on("finish", () => {
    line.status = res.statusCode;
    line.ms = Date.now() - start;
    try {
      fs.appendFileSync(LOG_FILE, JSON.stringify(line) + "\n");
    } catch {}
  });
  next();
});

function parseAuth(req) {
  const raw = req.headers.authorization;
  if (!raw || typeof raw !== "string") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return { Token: raw };
  }
}

function clean(doc) {
  if (!doc) return doc;
  const o = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  delete o._id;
  return o;
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function findAuthUser(req) {
  const auth = parseAuth(req);
  if (!auth) return null;
  if (auth.DeviceId) {
    const u = await User.findOne({ DeviceId: auth.DeviceId });
    if (u) return u;
  }
  return null;
}

// ---------- Salud / info ----------
app.get("/", (req, res) =>
  res.json({ name: "Stumble Sleep Backend", status: "online" })
);
app.get("/health", (req, res) => res.json({ status: "ok" }));

// ---------- Login / usuario ----------
app.post("/user/login", async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const auth = parseAuth(req);
    // Ignoramos Id, DiscordToken, GoogleId, etc. Solo cuenta DeviceId.
    let deviceId = body.DeviceId || (auth && auth.DeviceId) || null;
    if (!deviceId) deviceId = "anon-" + crypto.randomUUID();

    let user = await User.findOne({ DeviceId: deviceId });
    if (!user) {
      const id = await nextId("user");
      user = await User.create(
        defaultUser({ id, deviceId, version: body.Version })
      );
      console.log(`Nuevo usuario Id=${id} DeviceId=${deviceId}`);
    } else {
      user.Version = body.Version || user.Version;
      user.LastLogin = new Date().toISOString();
      await user.save();
    }
    res.json({ User: clean(user) });
  } catch (e) {
    console.error("login error", e);
    res.status(500).json({ error: "login_failed" });
  }
});

app.post("/user/equipped-cosmetics/update", async (req, res) => {
  try {
    const user = await findAuthUser(req);
    const body = req.body && typeof req.body === "object" ? req.body : {};
    if (user) {
      for (const key of [
        "SelectedSkin",
        "SelectedEmote",
        "SelectedAnimation",
        "SelectedFootstep",
        "SkinVariants",
      ]) {
        if (body[key] !== undefined) user[key] = body[key];
      }
      user.markModified("misc");
      await user.save();
    }
    res.json({});
  } catch (e) {
    res.json({});
  }
});

app.post("/user/cheat", (req, res) => {
  // El cliente avisa de que la DLL/metadata estan parcheadas; lo ignoramos.
  res.json({});
});

// ---------- Shared (defaults del juego) ----------
app.get("/shared/:version/:type", async (req, res) => {
  res.json(SHARED);
});

// ---------- Perfil ----------
app.get("/api/profile/get", async (req, res) => {
  try {
    const uid = Number(req.query.uid);
    const authUser = await findAuthUser(req);
    const target =
      (Number.isFinite(uid) && (await User.findOne({ Id: uid }))) || authUser;
    if (!target) {
      return res.json({ profile: null });
    }
    const level = 1;
    const profile = {
      level,
      id: target.Id,
      name: target.Username,
      username: target.Username,
      crowns: target.Crowns || 0,
      tournamentsWon: target.TournamentsWon || 0,
      trophies: target.Trophies || 0,
      xp: target.Experience || 0,
      experience: target.Experience || 0,
      skinsOwned: Array.isArray(target.Skins) ? target.Skins.length : 0,
      selectedSkin: target.SelectedSkin,
    };
    res.json({
      profile,
      level,
      name: target.Username,
      crowns: target.Crowns || 0,
      tournamentsWon: target.TournamentsWon || 0,
    });
  } catch (e) {
    console.error("profile error", e);
    res.json({ profile: null });
  }
});

// ---------- Temas ----------
app.get("/api/themes/active", (req, res) => res.json({}));

// ---------- Ranked / torneos / clanes ----------
app.get("/api/ranked/status", (req, res) => res.json({}));
app.get("/api/ranked/maps", (req, res) =>
  res.json({ tiers: [], season: 0, rules: {}, maps: [], endsIn: -1 })
);
app.get("/api/ranked/leaderboard", (req, res) => res.json({ list: [] }));
app.get("/api/tournaments/leaderboard", (req, res) => res.json({ list: [] }));
app.post("/api/clanwars/notify", (req, res) => res.json({}));

// ---------- Equipo / amigos / lobby ----------
app.get("/team/state", (req, res) => res.json({ code: "", members: [] }));

app.post("/friends/presence", (req, res) => res.json({}));
app.get("/friends/v2/list", (req, res) => res.json({ friends: [] }));
app.get("/friends/v2/requests", (req, res) => res.json({ requests: [] }));
app.get("/friends/v2/events", async (req, res) => {
  const since = Number(req.query.since);
  if (Number.isFinite(since) && since >= 0) await delay(1000);
  const seq = Number.isFinite(since) && since > 0 ? since : 0;
  res.json({ seq, events: [] });
});

app.get("/api/lobby/poll", async (req, res) => {
  if (Number.isFinite(Number(req.query.user))) await delay(700);
  res.json({});
});

// ---------- Extras del backend principal ----------
app.post("/api/user/tags", async (req, res) => res.json({ tags: [] }));
app.post("/api/gifts/list", async (req, res) => res.json({ gifts: [] }));
app.get("/api/game/control", async (req, res) => {
  if (req.query.wait === "1") await delay(800);
  res.json({ rev: 1 });
});

// ---------- SDK Backbone (/api/v1/*) ----------
// No lo usamos: respondemos vacio para que el cliente no se quede reintentando.
app.use("/api/v1", (req, res) => res.json({}));

// ---------- Desconocidos: log + respuesta vacia ----------
app.use((req, res) => {
  try {
    fs.appendFileSync(
      UNKNOWN_FILE,
      JSON.stringify({
        t: new Date().toISOString(),
        m: req.method,
        url: req.originalUrl,
        body: safeBody(req.body),
      }) + "\n"
    );
  } catch {}
  res.json({});
});

app.use((err, req, res, next) => {
  console.error("error no controlado", err);
  res.status(500).json({ error: "server_error" });
});

// En local: 127.0.0.1:3000. En hosting (Railway, Render...): 0.0.0.0 y su PORT.
const isHosted = !!(
  process.env.NODE_ENV === "production" ||
  process.env.RAILWAY_ENVIRONMENT ||
  process.env.RAILWAY_ENVIRONMENT_NAME ||
  process.env.RAILWAY_PROJECT_ID ||
  process.env.RENDER ||
  process.env.STUMBLE_SLEEP_HOSTED
);
const PORT = process.env.STUMBLE_SLEEP_PORT || (isHosted ? process.env.PORT : 3000) || 3000;
const HOST = process.env.STUMBLE_SLEEP_HOST || (isHosted ? "0.0.0.0" : "127.0.0.1");

connectDb()
  .then(() => {
    app.listen(PORT, HOST, () =>
      console.log(`Stumble Sleep backend en http://${HOST}:${PORT}`)
    );
  })
  .catch((e) => {
    console.error("No se pudo conectar a MongoDB:", e);
    process.exit(1);
  });
