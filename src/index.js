// Stumble Sleep - backend propio.
// Todo el trafico del cliente va aqui; no se usa nada de Stumble Luck ni Discord.
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { connectDb } = require("./db");
const { User, Tournament, nextId } = require("./models");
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

const RECENT = [];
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
      if (!line.url.startsWith("/admin")) {
        line.body = safeBody(req.body);
        RECENT.push(line);
        if (RECENT.length > 400) RECENT.shift();
      }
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
app.post("/api/clanwars/notify", (req, res) => res.json({}));

// ---------- Torneos (formato que lee el cliente) ----------
function tournamentToClient(t, opts) {
  const doc = typeof t.toObject === "function" ? t.toObject() : t;
  const o = opts || {};
  const reg = Array.isArray(doc.Registered) ? doc.Registered : [];
  const base = {
    id: doc.Id,
    name: doc.Name,
    type: doc.Type ?? 0,
    status: doc.Status ?? 1,
    tournamenttime: new Date(doc.TournamentTime || Date.now())
      .toISOString()
      .slice(0, 19),
    "invitation-opens": new Date(doc.InvitationOpens || Date.now() - 86400000)
      .toISOString()
      .slice(0, 19),
    "invitation-closes": new Date(doc.InvitationCloses || doc.TournamentTime || Date.now() + 3600000)
      .toISOString()
      .slice(0, 19),
    "registration-opens": new Date(doc.RegistrationOpens || Date.now() - 86400000)
      .toISOString()
      .slice(0, 19),
    icon: doc.Icon || "",
    image: doc.Image || "",
    "theme-color": doc.ThemeColor || "#ff8a00",
    maxinvites: doc.MaxInvites ?? 100000,
    currentinvites: doc.CurrentInvites ?? reg.length,
    partysize: doc.PartySize ?? 1,
    phasecount: 1,
    roundcount: doc.RoundCount ?? 1,
    season: doc.Season ?? 1,
    seasonpart: doc.SeasonPart ?? 1,
    description: doc.Description || "",
    "cash-tournament": false,
    isAdministrator: false,
    currentphaseid: 0,
    winner: null,
    data: {
      "tournament-data": {
        "invitation-setting": [],
        requirements: [],
        phase: [
          {
            id: 1,
            type: 1,
            "max-teams-per-match": 16,
            "min-teams-per-match": 2,
            "min-checkins-per-team": 1,
            "group-count": 0,
            round: [
              {
                id: 1,
                "max-length": 60,
                "min-game-length": 3,
                "win-score": 1,
                "max-game-count": 1,
                "max-teams": 16,
                "max-loses": 1,
                "allow-skip": false,
              },
            ],
          },
        ],
      },
    },
  };
  if (o.full) {
    base.userParty = null;
    base.userPosition = null;
    base.userMatch = null;
    base.userMatches = [];
    if (o.userId && reg.includes(Number(o.userId))) {
      base.userParty = {
        partyId: "1",
        isPartyLeader: true,
        partyCode: "",
        users: [{ userId: String(o.userId), status: 1, checkIn: true, isPartyLeader: true, userNick: o.nick || "" }],
      };
    }
  }
  return base;
}

app.post("/api/v2/tournamentGetList", async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const maxResults = Math.max(1, Math.min(100, Number(body.maxResults) || 50));
    const page = Math.max(1, Number(body.page) || 1);
    const list = await Tournament.find({})
      .sort({ TournamentTime: 1, Id: 1 })
      .skip((page - 1) * maxResults)
      .limit(maxResults);
    res.json({
      tournaments: list.map((t) => tournamentToClient(t)),
      pagination: { maxResults: list.length },
    });
  } catch (e) {
    console.error("tournamentGetList", e);
    res.json({ tournaments: [], pagination: { maxResults: 0 } });
  }
});

app.post("/api/v2/tournamentGetData", async (req, res) => {
  try {
    const p = paramsOf(req);
    const t = await Tournament.findOne({ Id: Number(p.tournamentId) });
    if (!t) return res.json({});
    let user = null;
    if (p.accessToken) user = await userFromBackboneToken(p.accessToken);
    const full = p.getAllData === "1" || p.getAllData === 1 || p.getAllData === true;
    res.json(tournamentToClient(t, { full, userId: user ? user.Id : null, nick: user ? user.Username : "" }));
  } catch (e) {
    console.error("tournamentGetData", e);
    res.json({});
  }
});

app.post("/api/v1/tournamentSignup", async (req, res) => {
  try {
    const p = paramsOf(req);
    const t = await Tournament.findOne({ Id: Number(p.tournamentId) });
    if (!t) return res.json({ status: 2, inviteId: "0", inviteStatus: 0 });
    let user = null;
    if (p.accessToken) user = await userFromBackboneToken(p.accessToken);
    const uid = user ? user.Id : Number(p.userId || p.uid);
    const reg = Array.isArray(t.Registered) ? t.Registered : [];
    if (Number.isFinite(uid) && uid > 0 && !reg.includes(uid)) {
      t.Registered = reg.concat(uid);
      t.CurrentInvites = (t.CurrentInvites || 0) + 1;
      await t.save();
    }
    const status = t.Status === 2 || t.Status === 3 || t.Status === 5 ? 5 : 1;
    res.json({ status, inviteId: String(t.Id), inviteStatus: status === 1 ? 1 : 0 });
  } catch (e) {
    console.error("tournamentSignup", e);
    res.json({ status: 7, inviteId: "0", inviteStatus: 0 });
  }
});

app.post("/api/v1/tournamentSignout", async (req, res) => {
  try {
    const p = paramsOf(req);
    const t = await Tournament.findOne({ Id: Number(p.tournamentId) });
    if (!t) return res.json({ status: 2, inviteId: "0", inviteStatus: 0 });
    let user = null;
    if (p.accessToken) user = await userFromBackboneToken(p.accessToken);
    const uid = user ? user.Id : Number(p.userId || p.uid);
    const reg = Array.isArray(t.Registered) ? t.Registered : [];
    if (reg.includes(uid)) {
      t.Registered = reg.filter((x) => x !== uid);
      t.CurrentInvites = Math.max(0, (t.CurrentInvites || 1) - 1);
      await t.save();
    }
    res.json({ status: 1, inviteId: String(t.Id), inviteStatus: 0 });
  } catch (e) {
    res.json({ status: 7, inviteId: "0", inviteStatus: 0 });
  }
});

app.get("/api/tournaments/leaderboard", (req, res) => res.json({ list: [] }));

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

// ---------- SDK Backbone: login y usuario del torneo ----------
// El cliente usa el SDK de torneos (Gimmebreak Backbone). Sin sesion no abre el hub.
function paramsOf(req) {
  const out = {};
  const add = (obj) => {
    if (!obj || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined && v !== null && typeof v !== "object") out[k] = String(v);
    }
  };
  add(req.query);
  if (typeof req.body === "string") {
    try {
      add(Object.fromEntries(new URLSearchParams(req.body)));
    } catch {}
  } else {
    add(req.body);
  }
  return out;
}

function makeBackboneTokens(user) {
  const rnd = crypto.randomBytes(12).toString("hex");
  return {
    accessToken: `bb.${user.Id}.${rnd}`,
    refreshToken: `br.${user.Id}.${crypto.randomBytes(12).toString("hex")}`,
  };
}

async function userFromBackboneToken(tok) {
  if (!tok || typeof tok !== "string") return null;
  const m = /^b[br]\.(\d+)\./.exec(tok);
  if (!m) return null;
  return User.findOne({ Id: Number(m[1]) });
}

function userDataFor(user) {
  const now = new Date().toISOString();
  const created = user.creationDate || now;
  return {
    ban: false,
    id: String(user.Id),
    nick: String(user.Username || ""),
    nickhashnumber: 0,
    createdAt: created,
    logins: [{ platformType: 7, platformId: String(user.Id) }],
    currencies: [],
    rank: 0,
    worldrank: 0,
    lastsync: now,
    usersettingdata: {},
    remainingReports: 0,
    reportsResetAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    ntfupdatedat: now,
  };
}

app.all(["/api/v1/userLoginExternal", "/api/v1/userLogin"], async (req, res) => {
  try {
    const p = paramsOf(req);
    let deviceId = p.deviceId || p.DeviceId || null;
    if (!deviceId) deviceId = "bb-" + crypto.randomUUID();
    let user = null;
    const extId = p.userId || p.UserId;
    if (extId && /^\d+$/.test(String(extId))) {
      user = await User.findOne({ Id: Number(extId) });
    }
    if (!user) user = await User.findOne({ DeviceId: deviceId });
    if (!user && p.createNewUser !== "0") {
      const id = await nextId("user");
      const nick = (p.nickName || "").replace(/<color=[^>]*>/g, "").trim();
      user = await User.create(
        defaultUser({ id, deviceId, username: nick ? `${nick}<color=white>` : undefined })
      );
      console.log(`Nuevo usuario Backbone Id=${id} DeviceId=${deviceId}`);
    }
    if (!user) return res.status(404).json({ code: 1, message: "user_not_found" });
    user.LastLogin = new Date().toISOString();
    await user.save();
    const tokens = makeBackboneTokens(user);
    const expireAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    res.json({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expireAt,
      userId: user.Id,
      nickName: user.Username,
      userData: userDataFor(user),
    });
  } catch (e) {
    console.error("backbone login", e);
    res.status(500).json({ code: 1, message: "login_failed" });
  }
});

app.all("/api/v1/userGet", async (req, res) => {
  try {
    const p = paramsOf(req);
    const user = await userFromBackboneToken(p.accessToken);
    if (!user) return res.status(401).json({ code: 1, message: "unauthorized" });
    res.json(userDataFor(user));
  } catch (e) {
    console.error("backbone userGet", e);
    res.status(500).json({ code: 1, message: "user_get_failed" });
  }
});

app.all("/api/v1/userChangeNick", async (req, res) => {
  try {
    const p = paramsOf(req);
    const user = await userFromBackboneToken(p.accessToken);
    if (!user) return res.status(401).json({ code: 1, message: "unauthorized" });
    const nick = p.nickName || p.nick || p.name;
    if (nick) {
      const clean = String(nick).replace(/\r|\n|\t|\b|\f/g, "").slice(0, 100);
      user.set("Username", clean);
      await user.save();
    }
    const d = userDataFor(user);
    res.json({ nick: d.nick, nickhashnumber: d.nickhashnumber, userData: d });
  } catch (e) {
    console.error("backbone userChangeNick", e);
    res.status(500).json({ code: 1, message: "nick_change_failed" });
  }
});

// ---------- SDK Backbone (/api/v1/*) ----------
// Rutas no implementadas: respondemos vacio para que el cliente no se quede reintentando.
app.use("/api/v1", (req, res) => res.json({}));

// ---------- API admin (cabecera x-admin-key) ----------
const ADMIN_KEY =
  process.env.ADMIN_KEY || crypto.randomBytes(12).toString("hex");
if (!process.env.ADMIN_KEY) {
  console.log(`ADMIN_KEY no definida; clave temporal: ${ADMIN_KEY}`);
}

function adminAuth(req, res, next) {
  const key = req.headers["x-admin-key"] || (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (key !== ADMIN_KEY) return res.status(401).json({ error: "unauthorized" });
  next();
}

function balanceEntry(user, name) {
  if (!Array.isArray(user.Balances)) user.Balances = [];
  let b = user.Balances.find((x) => x && x.Name === name);
  if (!b) {
    b = { Name: name, Amount: 0, MaxAmount: 0, SecondsPerUnit: 0, SecondsSince: 0 };
    user.Balances.push(b);
  }
  return b;
}

function userSummary(u) {
  const d = typeof u.toObject === "function" ? u.toObject() : u;
  const get = (n) => {
    const b = (d.Balances || []).find((x) => x && x.Name === n);
    return b ? b.Amount : 0;
  };
  return {
    id: d.Id,
    username: d.Username,
    deviceId: d.DeviceId,
    gems: get("gems"),
    coins: get("coins"),
    lastLogin: d.LastLogin,
  };
}

app.get("/admin/logs", adminAuth, (req, res) => {
  const limit = Math.max(1, Math.min(400, Number(req.query.limit) || 200));
  res.json({ recent: RECENT.slice(-limit) });
});

app.get("/admin/users", adminAuth, async (req, res) => {
  try {
    const q = String(req.query.search || "").trim();
    const filter = {};
    if (q) {
      const num = Number(q.replace(/^#/, ""));
      const or = [
        { Username: { $regex: q, $options: "i" } },
        { DeviceId: q },
      ];
      if (Number.isFinite(num) && num > 0) or.push({ Id: num });
      filter.$or = or;
    }
    const users = await User.find(filter).sort({ Id: 1 }).limit(200);
    res.json({ users: users.map(userSummary) });
  } catch (e) {
    res.status(500).json({ error: "list_failed" });
  }
});

app.get("/admin/users/:id", adminAuth, async (req, res) => {
  try {
    const u = await User.findOne({ Id: Number(req.params.id) });
    if (!u) return res.status(404).json({ error: "not_found" });
    res.json({ user: userSummary(u) });
  } catch (e) {
    res.status(500).json({ error: "get_failed" });
  }
});

app.post("/admin/users/:id/rename", adminAuth, async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    let name = String(body.username ?? body.name ?? "").trim();
    if (!name) return res.status(400).json({ error: "username_required" });
    if (name.length > 32) name = name.slice(0, 32);
    if (!name.includes("<color=")) name = `${name}<color=white>`;
    const u = await User.findOne({ Id: Number(req.params.id) });
    if (!u) return res.status(404).json({ error: "not_found" });
    u.set("Username", name);
    u.markModified("Username");
    await u.save();
    res.json({ user: userSummary(u) });
  } catch (e) {
    console.error("rename", e);
    res.status(500).json({ error: "rename_failed" });
  }
});

app.post("/admin/users/:id/gems", adminAuth, async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const amount = Math.trunc(Number(body.amount));
    if (!Number.isFinite(amount)) return res.status(400).json({ error: "amount_required" });
    const u = await User.findOne({ Id: Number(req.params.id) });
    if (!u) return res.status(404).json({ error: "not_found" });
    const b = balanceEntry(u, "gems");
    b.Amount = body.mode === "set" ? Math.max(0, amount) : Math.max(0, (b.Amount || 0) + amount);
    u.markModified("Balances");
    await u.save();
    res.json({ user: userSummary(u) });
  } catch (e) {
    console.error("gems", e);
    res.status(500).json({ error: "gems_failed" });
  }
});

app.get("/admin/tournaments", adminAuth, async (req, res) => {
  try {
    const list = await Tournament.find({}).sort({ TournamentTime: 1, Id: 1 });
    res.json({ tournaments: list.map(tournamentToClient) });
  } catch (e) {
    res.status(500).json({ error: "list_failed" });
  }
});

app.post("/admin/tournaments", adminAuth, async (req, res) => {
  try {
    const b = req.body && typeof req.body === "object" ? req.body : {};
    const id = Number.isFinite(Number(b.id)) && Number(b.id) > 0 ? Number(b.id) : await nextId("tournament");
    const time = b.tournamentTime || b.time;
    const t = await Tournament.create({
      Id: id,
      Name: String(b.name || b.Name || `Torneo ${id}`),
      Status: b.status !== undefined ? Number(b.status) : 1,
      Type: b.type !== undefined ? Number(b.type) : 0,
      TournamentTime: time ? new Date(time) : new Date(Date.now() + 24 * 3600 * 1000),
      Icon: String(b.icon || ""),
      ThemeColor: String(b.themeColor || b["theme-color"] || "#ff8a00"),
      MaxInvites: Number(b.maxInvites ?? b.maxinvites ?? 100000),
      CurrentInvites: 0,
      PartySize: Number(b.partySize ?? b.partysize ?? 1),
      RoundCount: Number(b.roundCount ?? b.roundcount ?? 1),
      Season: Number(b.season ?? 1),
      SeasonPart: Number(b.seasonPart ?? 1),
      Description: String(b.description || ""),
    });
    res.status(201).json({ tournament: tournamentToClient(t) });
  } catch (e) {
    console.error("create tournament", e);
    res.status(500).json({ error: "create_failed" });
  }
});

app.patch("/admin/tournaments/:id", adminAuth, async (req, res) => {
  try {
    const b = req.body && typeof req.body === "object" ? req.body : {};
    const t = await Tournament.findOne({ Id: Number(req.params.id) });
    if (!t) return res.status(404).json({ error: "not_found" });
    const map = {
      name: "Name",
      status: "Status",
      type: "Type",
      tournamentTime: "TournamentTime",
      time: "TournamentTime",
      icon: "Icon",
      themeColor: "ThemeColor",
      maxInvites: "MaxInvites",
      partySize: "PartySize",
      roundCount: "RoundCount",
      season: "Season",
      seasonPart: "SeasonPart",
      description: "Description",
    };
    for (const [k, field] of Object.entries(map)) {
      if (b[k] === undefined) continue;
      t[field] = field === "TournamentTime" ? new Date(b[k]) : b[k];
    }
    await t.save();
    res.json({ tournament: tournamentToClient(t) });
  } catch (e) {
    res.status(500).json({ error: "update_failed" });
  }
});

app.delete("/admin/tournaments/:id", adminAuth, async (req, res) => {
  try {
    const r = await Tournament.deleteOne({ Id: Number(req.params.id) });
    if (!r.deletedCount) return res.status(404).json({ error: "not_found" });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: "delete_failed" });
  }
});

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
