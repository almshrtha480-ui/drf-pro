// =============================================================================
// DRF PRO — Discord Bot Control Dashboard
// All-in-one backend: Express + Sessions + Discord OAuth2 + Bot client
// =============================================================================

import express from "express";
import session from "express-session";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ButtonBuilder,
  ActionRowBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  Events,
  AttachmentBuilder,
} from "discord.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------- Environment ----------
const PORT = parseInt(process.env.PORT || "5000", 10);
const CLIENT_ID = process.env.DISCORD_CLIENT_ID || "";
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || "";
const BOT_TOKEN = process.env.DISCORD_BOT_TOKEN || "";
const SESSION_SECRET = process.env.SESSION_SECRET || "drft-pro-fallback-secret-change-me";
const PUBLIC_HOST =
  process.env.PUBLIC_HOST ||
  (process.env.REPLIT_DOMAINS ? process.env.REPLIT_DOMAINS.split(",")[0] : "") ||
  `localhost:${PORT}`;
const PROTOCOL = PUBLIC_HOST.includes("localhost") ? "http" : "https";
const REDIRECT_URI = `${PROTOCOL}://${PUBLIC_HOST}/auth/callback`;
const OWNER_CONTACT = process.env.OWNER_CONTACT || "DIS";

// ---------- Storage (simple JSON file) ----------
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "store.json");
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

let store = { guilds: {}, users: {}, premium: {}, stats: { startedAt: Date.now() } };
if (fs.existsSync(DATA_FILE)) {
  try {
    store = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    if (!store.guilds) store.guilds = {};
    if (!store.users) store.users = {};
    if (!store.premium) store.premium = {};
    if (!store.stats) store.stats = { startedAt: Date.now() };
  } catch (e) {
    console.error("[store] failed to read, starting fresh", e);
  }
}

let saveTimer = null;
function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2));
    } catch (e) {
      console.error("[store] save failed", e);
    }
  }, 400);
}

function defaultGuildConfig() {
  return {
    general: {
      prefix: "!",
      language: "ar",
      deleteCommandsAfter: false,
      botNickname: "",
    },
    welcome: {
      enabled: false,
      channelId: "",
      message: "أهلاً وسهلاً {user} في {server}! نتشرف بانضمامك.",
      embedColor: "#d4a574",
      useEmbed: true,
      title: "عضو جديد في القبيلة",
      image: "",
    },
    goodbye: {
      enabled: false,
      channelId: "",
      message: "وداعاً {user} 🌅 نتمنى لك التوفيق في رحلتك.",
      embedColor: "#8b4a3c",
      useEmbed: true,
    },
    autoRoles: [],
    moderation: {
      antiLink: false,
      antiInvite: false,
      antiSpam: false,
      antiCaps: false,
      antiBadwords: false,
      badwords: ["بادورد1", "بادورد2"],
      logChannelId: "",
      muteRoleId: "",
      maxMentions: 5,
    },
    tickets: {
      enabled: false,
      categoryId: "",
      supportRoleId: "",
      logChannelId: "",
      panelTitle: "نظام التذاكر — DRF PRO",
      panelDescription:
        "اضغط على الزر بالأسفل لفتح تذكرة دعم. سيتم التواصل معك من قبل فريق الدعم في أقرب وقت.",
      buttonLabel: "افتح تذكرة 🎫",
      buttonColor: "primary",
      welcomeMessage:
        "مرحباً {user}، شكراً لفتحك تذكرة. وضح طلبك وسيتم الرد عليك قريباً.",
    },
    levels: {
      enabled: false,
      xpPerMessage: 15,
      cooldownSec: 60,
      announceChannelId: "",
      announceMessage: "مبروك {user}! وصلت للمستوى **{level}** 🌟",
      rewards: [],
    },
    coins: {
      enabled: true,
      name: "DRF COINS",
      perMessage: 5,
      cooldownSec: 30,
      dailyAmount: 100,
      symbol: "💰",
    },
    shortcuts: [
      { trigger: "!سلام", response: "وعليكم السلام ورحمة الله وبركاته 🌙" },
      { trigger: "!قوانين", response: "اقرأ القوانين في #القوانين" },
    ],
    autoResponder: [
      { match: "السلام عليكم", mode: "contains", response: "وعليكم السلام ورحمة الله 🌙" },
    ],
    reactionRoles: [],
    logs: {
      enabled: false,
      channelId: "",
      events: {
        messageDelete: true,
        messageEdit: true,
        memberJoin: true,
        memberLeave: true,
        roleAdd: true,
        roleRemove: true,
        channelCreate: false,
        channelDelete: false,
        nicknameChange: false,
      },
    },
    sticky: [],
    voice: {
      enabled: false,
      lobbyChannelId: "",
      categoryId: "",
      defaultName: "غرفة {user}",
    },
    music: {
      enabled: false,
      channelId: "",
      djRoleId: "",
      maxQueue: 50,
    },
    fun: {
      enabled: true,
      memes: true,
      eightBall: true,
      jokes: true,
      gif: true,
    },
    commands: {
      disabled: [],
    },
    socialAlerts: [],
    warns: {},
    embeds: [],
  };
}

function getGuildConfig(gid) {
  if (!store.guilds[gid]) {
    store.guilds[gid] = defaultGuildConfig();
    saveSoon();
  }
  // backfill missing keys
  const def = defaultGuildConfig();
  for (const k of Object.keys(def)) {
    if (store.guilds[gid][k] === undefined) store.guilds[gid][k] = def[k];
  }
  return store.guilds[gid];
}

function getUserKey(uid, gid) {
  return `${gid}_${uid}`;
}
function getUserData(uid, gid) {
  const k = getUserKey(uid, gid);
  if (!store.users[k]) {
    store.users[k] = { xp: 0, level: 0, coins: 0, lastXp: 0, lastCoin: 0, lastDaily: 0 };
    saveSoon();
  }
  return store.users[k];
}

// XP curve: level n requires n * 100 XP
function xpForNextLevel(level) {
  return (level + 1) * 100;
}

// ---------- Express setup ----------
const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

app.use(
  session({
    name: "drft.sid",
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: PROTOCOL === "https",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  })
);

// ---------- Discord OAuth2 ----------
const DISCORD_API = "https://discord.com/api/v10";
const SCOPES = ["identify", "guilds"];

app.get("/auth/login", (req, res) => {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: SCOPES.join(" "),
    prompt: "none",
  });
  res.redirect(`${DISCORD_API}/oauth2/authorize?${params.toString()}`);
});

app.get("/auth/callback", async (req, res) => {
  const code = req.query.code;
  if (!code) return res.redirect("/?error=no_code");
  try {
    const tokenRes = await fetch(`${DISCORD_API}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
      }),
    });
    if (!tokenRes.ok) {
      const t = await tokenRes.text();
      console.error("[oauth] token exchange failed", t);
      return res.redirect("/?error=oauth_failed");
    }
    const token = await tokenRes.json();

    const userRes = await fetch(`${DISCORD_API}/users/@me`, {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    const user = await userRes.json();

    const guildsRes = await fetch(`${DISCORD_API}/users/@me/guilds`, {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    const guilds = await guildsRes.json();

    req.session.user = {
      id: user.id,
      username: user.username,
      globalName: user.global_name || user.username,
      avatar: user.avatar
        ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
        : `https://cdn.discordapp.com/embed/avatars/${(parseInt(user.id) >> 22) % 6}.png`,
    };
    // filter guilds where user has MANAGE_GUILD
    const MANAGE_GUILD = 0x20n;
    req.session.guilds = (Array.isArray(guilds) ? guilds : [])
      .filter((g) => (BigInt(g.permissions || "0") & MANAGE_GUILD) === MANAGE_GUILD || g.owner)
      .map((g) => ({
        id: g.id,
        name: g.name,
        icon: g.icon
          ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=128`
          : null,
        owner: !!g.owner,
      }));
    res.redirect("/dashboard");
  } catch (e) {
    console.error("[oauth] error", e);
    res.redirect("/?error=oauth_error");
  }
});

app.post("/auth/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "unauthorized" });
  next();
}

function requireGuildAccess(req, res, next) {
  const gid = req.params.gid;
  if (!req.session.user) return res.status(401).json({ error: "unauthorized" });
  const allowed = (req.session.guilds || []).some((g) => g.id === gid);
  if (!allowed) return res.status(403).json({ error: "forbidden" });
  next();
}

// ---------- API routes ----------
app.get("/api/me", (req, res) => {
  if (!req.session.user)
    return res.json({
      authenticated: false,
      botName: "DRF PRO",
      ownerContact: OWNER_CONTACT,
      inviteUrl: CLIENT_ID
        ? `https://discord.com/oauth2/authorize?client_id=${CLIENT_ID}&permissions=8&scope=bot%20applications.commands`
        : null,
    });
  // augment guilds with whether bot is in them
  const guilds = (req.session.guilds || []).map((g) => ({
    ...g,
    botPresent: !!(bot && bot.guilds.cache.get(g.id)),
  }));
  res.json({
    authenticated: true,
    user: req.session.user,
    guilds,
    botName: "DRF PRO",
    ownerContact: OWNER_CONTACT,
    inviteUrl: CLIENT_ID
      ? `https://discord.com/oauth2/authorize?client_id=${CLIENT_ID}&permissions=8&scope=bot%20applications.commands`
      : null,
  });
});

app.get("/api/stats", (req, res) => {
  const ready = bot && bot.isReady();
  res.json({
    botName: "DRF PRO",
    ready,
    guildCount: ready ? bot.guilds.cache.size : 0,
    userCount: ready
      ? bot.guilds.cache.reduce((a, g) => a + (g.memberCount || 0), 0)
      : 0,
    ping: ready ? bot.ws.ping : -1,
    uptime: Date.now() - (store.stats.startedAt || Date.now()),
  });
});

app.get("/api/guilds/:gid", requireGuildAccess, (req, res) => {
  const gid = req.params.gid;
  const guild = bot && bot.guilds.cache.get(gid);
  if (!guild) {
    return res.json({
      botPresent: false,
      inviteUrl: `https://discord.com/oauth2/authorize?client_id=${CLIENT_ID}&permissions=8&scope=bot%20applications.commands&guild_id=${gid}&disable_guild_select=true`,
    });
  }
  const channels = guild.channels.cache
    .filter((c) =>
      [
        ChannelType.GuildText,
        ChannelType.GuildAnnouncement,
        ChannelType.GuildCategory,
      ].includes(c.type)
    )
    .map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      isCategory: c.type === ChannelType.GuildCategory,
      isText:
        c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
  const roles = guild.roles.cache
    .filter((r) => r.id !== guild.id)
    .map((r) => ({ id: r.id, name: r.name, color: r.hexColor, position: r.position }))
    .sort((a, b) => b.position - a.position);
  res.json({
    botPresent: true,
    id: guild.id,
    name: guild.name,
    icon: guild.iconURL({ size: 128 }) || null,
    memberCount: guild.memberCount,
    channels,
    roles,
  });
});

app.get("/api/guilds/:gid/config", requireGuildAccess, (req, res) => {
  res.json(getGuildConfig(req.params.gid));
});

app.post("/api/guilds/:gid/config/:section", requireGuildAccess, (req, res) => {
  const cfg = getGuildConfig(req.params.gid);
  const section = req.params.section;
  if (!(section in cfg)) return res.status(400).json({ error: "unknown_section" });
  cfg[section] = { ...cfg[section], ...req.body };
  saveSoon();
  res.json({ ok: true, section, value: cfg[section] });
});

app.post("/api/guilds/:gid/shortcuts", requireGuildAccess, (req, res) => {
  const cfg = getGuildConfig(req.params.gid);
  cfg.shortcuts = Array.isArray(req.body.shortcuts) ? req.body.shortcuts.slice(0, 100) : [];
  saveSoon();
  res.json({ ok: true, shortcuts: cfg.shortcuts });
});

app.post("/api/guilds/:gid/autoroles", requireGuildAccess, (req, res) => {
  const cfg = getGuildConfig(req.params.gid);
  cfg.autoRoles = Array.isArray(req.body.roles) ? req.body.roles.slice(0, 20) : [];
  saveSoon();
  res.json({ ok: true, roles: cfg.autoRoles });
});

// Send arbitrary embed
app.post("/api/guilds/:gid/embed", requireGuildAccess, async (req, res) => {
  const gid = req.params.gid;
  const guild = bot && bot.guilds.cache.get(gid);
  if (!guild) return res.status(400).json({ error: "bot_not_in_guild" });
  const { channelId, embed, content } = req.body || {};
  const channel = guild.channels.cache.get(channelId);
  if (!channel || !channel.isTextBased())
    return res.status(400).json({ error: "invalid_channel" });
  try {
    const eb = buildEmbed(embed || {});
    await channel.send({ content: content || undefined, embeds: [eb] });
    // Save embed to history
    const cfg = getGuildConfig(gid);
    cfg.embeds = [
      { ...embed, channelId, sentAt: Date.now() },
      ...(cfg.embeds || []).slice(0, 49),
    ];
    saveSoon();
    res.json({ ok: true });
  } catch (e) {
    console.error("[embed] send failed", e);
    res.status(500).json({ error: "send_failed", message: String(e.message || e) });
  }
});

// Send ticket panel
app.post("/api/guilds/:gid/tickets/panel", requireGuildAccess, async (req, res) => {
  const gid = req.params.gid;
  const guild = bot && bot.guilds.cache.get(gid);
  if (!guild) return res.status(400).json({ error: "bot_not_in_guild" });
  const cfg = getGuildConfig(gid);
  const { channelId } = req.body || {};
  const channel = guild.channels.cache.get(channelId);
  if (!channel || !channel.isTextBased())
    return res.status(400).json({ error: "invalid_channel" });
  try {
    const embed = new EmbedBuilder()
      .setTitle(cfg.tickets.panelTitle || "نظام التذاكر")
      .setDescription(cfg.tickets.panelDescription || "اضغط الزر أدناه لفتح تذكرة")
      .setColor(0xd4a574)
      .setFooter({ text: "DRF PRO • نظام التذاكر" });
    const styleMap = {
      primary: ButtonStyle.Primary,
      success: ButtonStyle.Success,
      danger: ButtonStyle.Danger,
      secondary: ButtonStyle.Secondary,
    };
    const btn = new ButtonBuilder()
      .setCustomId(`ticket_open:${gid}`)
      .setLabel(cfg.tickets.buttonLabel || "افتح تذكرة")
      .setStyle(styleMap[cfg.tickets.buttonColor] || ButtonStyle.Primary);
    const row = new ActionRowBuilder().addComponents(btn);
    await channel.send({ embeds: [embed], components: [row] });
    res.json({ ok: true });
  } catch (e) {
    console.error("[ticket] panel failed", e);
    res.status(500).json({ error: "panel_failed", message: String(e.message || e) });
  }
});

// Levels leaderboard
app.get("/api/guilds/:gid/levels", requireGuildAccess, (req, res) => {
  const gid = req.params.gid;
  const list = Object.entries(store.users)
    .filter(([k]) => k.startsWith(`${gid}_`))
    .map(([k, v]) => ({
      userId: k.split("_")[1],
      xp: v.xp || 0,
      level: v.level || 0,
    }))
    .sort((a, b) => b.xp - a.xp)
    .slice(0, 50);
  // augment with user info from cache
  const guild = bot && bot.guilds.cache.get(gid);
  const enriched = list.map((u) => {
    const m = guild ? guild.members.cache.get(u.userId) : null;
    return {
      ...u,
      username: m ? m.user.username : `user_${u.userId.slice(-4)}`,
      avatar: m ? m.user.displayAvatarURL({ size: 64 }) : null,
    };
  });
  res.json({ leaderboard: enriched });
});

// Coins leaderboard
app.get("/api/guilds/:gid/coins", requireGuildAccess, (req, res) => {
  const gid = req.params.gid;
  const list = Object.entries(store.users)
    .filter(([k]) => k.startsWith(`${gid}_`))
    .map(([k, v]) => ({ userId: k.split("_")[1], coins: v.coins || 0 }))
    .sort((a, b) => b.coins - a.coins)
    .slice(0, 50);
  const guild = bot && bot.guilds.cache.get(gid);
  const enriched = list.map((u) => {
    const m = guild ? guild.members.cache.get(u.userId) : null;
    return {
      ...u,
      username: m ? m.user.username : `user_${u.userId.slice(-4)}`,
      avatar: m ? m.user.displayAvatarURL({ size: 64 }) : null,
    };
  });
  res.json({ leaderboard: enriched });
});

// Premium status (always "contact owner")
app.get("/api/premium/:gid", requireGuildAccess, (req, res) => {
  const gid = req.params.gid;
  res.json({
    active: !!store.premium[gid],
    contact: OWNER_CONTACT,
    plans: [
      {
        id: "monthly",
        name: "بريميوم شهري",
        price: "29 ريال",
        period: "شهرياً",
        features: [
          "إيمبدات لا محدودة",
          "تذاكر متقدمة + سجل كامل",
          "نظام مستويات بدون قيود",
          "حماية متقدمة + لوقات مفصلة",
          "دعم فني خاص 24/7",
          "أولوية في تنفيذ الطلبات",
        ],
      },
      {
        id: "lifetime",
        name: "بريميوم مدى الحياة",
        price: "299 ريال",
        period: "مرة واحدة",
        features: [
          "كل مزايا الشهري",
          "بدون تجديد، للأبد",
          "ميزات مستقبلية مجاناً",
          "علامة بريميوم على البوت",
          "أولوية قصوى",
        ],
        recommended: true,
      },
    ],
  });
});

// ---------- Helper: build embed from spec ----------
function buildEmbed(spec) {
  const eb = new EmbedBuilder();
  if (spec.title) eb.setTitle(String(spec.title).slice(0, 256));
  if (spec.description) eb.setDescription(String(spec.description).slice(0, 4000));
  if (spec.color) {
    try {
      const hex = spec.color.replace("#", "");
      eb.setColor(parseInt(hex, 16));
    } catch {}
  } else {
    eb.setColor(0xd4a574);
  }
  if (spec.url) eb.setURL(spec.url);
  if (spec.thumbnail) eb.setThumbnail(spec.thumbnail);
  if (spec.image) eb.setImage(spec.image);
  if (spec.author && spec.author.name) {
    eb.setAuthor({
      name: String(spec.author.name).slice(0, 256),
      iconURL: spec.author.icon || undefined,
      url: spec.author.url || undefined,
    });
  }
  if (spec.footer && spec.footer.text) {
    eb.setFooter({
      text: String(spec.footer.text).slice(0, 2048),
      iconURL: spec.footer.icon || undefined,
    });
  }
  if (spec.timestamp) eb.setTimestamp(new Date());
  if (Array.isArray(spec.fields)) {
    for (const f of spec.fields.slice(0, 25)) {
      if (!f.name || !f.value) continue;
      eb.addFields({
        name: String(f.name).slice(0, 256),
        value: String(f.value).slice(0, 1024),
        inline: !!f.inline,
      });
    }
  }
  return eb;
}

function replacePlaceholders(text, ctx) {
  if (!text) return "";
  return text
    .replaceAll("{user}", ctx.user || "")
    .replaceAll("{username}", ctx.username || "")
    .replaceAll("{server}", ctx.server || "")
    .replaceAll("{count}", String(ctx.count || ""))
    .replaceAll("{level}", String(ctx.level || ""))
    .replaceAll("{coins}", String(ctx.coins || ""));
}

// ---------- Discord Bot ----------
let bot = null;
function startBot() {
  if (!BOT_TOKEN) {
    console.warn("[bot] DISCORD_BOT_TOKEN not set, skipping bot startup");
    return;
  }
  bot = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.GuildVoiceStates,
    ],
    partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.GuildMember, Partials.User],
  });

  bot.once(Events.ClientReady, async (c) => {
    console.log(`[bot] DRF PRO ready as ${c.user.tag} in ${c.guilds.cache.size} guilds`);
    c.user.setPresence({
      activities: [{ name: "DRF PRO ", type: 3 }],
      status: "online",
    });
  });

  // Member join: welcome + autoroles
  bot.on(Events.GuildMemberAdd, async (member) => {
    const cfg = getGuildConfig(member.guild.id);
    // autoroles
    if (cfg.autoRoles && cfg.autoRoles.length) {
      for (const rid of cfg.autoRoles) {
        try {
          await member.roles.add(rid);
        } catch {}
      }
    }
    if (cfg.welcome.enabled && cfg.welcome.channelId) {
      const ch = member.guild.channels.cache.get(cfg.welcome.channelId);
      if (ch && ch.isTextBased()) {
        const ctx = {
          user: `<@${member.id}>`,
          username: member.user.username,
          server: member.guild.name,
          count: member.guild.memberCount,
        };
        const msg = replacePlaceholders(cfg.welcome.message, ctx);
        try {
          if (cfg.welcome.useEmbed) {
            const eb = new EmbedBuilder()
              .setTitle(cfg.welcome.title || "عضو جديد")
              .setDescription(msg)
              .setColor(parseInt((cfg.welcome.embedColor || "#d4a574").replace("#", ""), 16))
              .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
              .setFooter({ text: `العضو رقم ${member.guild.memberCount}` })
              .setTimestamp(new Date());
            if (cfg.welcome.image) eb.setImage(cfg.welcome.image);
            await ch.send({ content: `<@${member.id}>`, embeds: [eb] });
          } else {
            await ch.send(msg);
          }
        } catch (e) {
          console.error("[welcome] failed", e);
        }
      }
    }
  });

  bot.on(Events.GuildMemberRemove, async (member) => {
    const cfg = getGuildConfig(member.guild.id);
    if (cfg.goodbye.enabled && cfg.goodbye.channelId) {
      const ch = member.guild.channels.cache.get(cfg.goodbye.channelId);
      if (ch && ch.isTextBased()) {
        const ctx = {
          user: `**${member.user?.username || "عضو"}**`,
          username: member.user?.username || "عضو",
          server: member.guild.name,
        };
        const msg = replacePlaceholders(cfg.goodbye.message, ctx);
        try {
          if (cfg.goodbye.useEmbed) {
            const eb = new EmbedBuilder()
              .setTitle("وداعاً 🌅")
              .setDescription(msg)
              .setColor(parseInt((cfg.goodbye.embedColor || "#8b4a3c").replace("#", ""), 16))
              .setThumbnail(member.user?.displayAvatarURL({ size: 256 }) || null)
              .setTimestamp(new Date());
            await ch.send({ embeds: [eb] });
          } else {
            await ch.send(msg);
          }
        } catch (e) {
          console.error("[goodbye] failed", e);
        }
      }
    }
  });

  // Message handler: auto-mod, levels, coins, shortcuts, simple commands
  const spamMap = new Map(); // userId -> [timestamps]
  bot.on(Events.MessageCreate, async (msg) => {
    if (msg.author.bot || !msg.guild) return;
    const cfg = getGuildConfig(msg.guild.id);

    // ---- Auto-moderation ----
    const mod = cfg.moderation;
    let deleted = false;
    const lowered = msg.content.toLowerCase();
    if (mod.antiInvite && /discord\.gg\/|discord\.com\/invite\//i.test(msg.content)) {
      try {
        await msg.delete();
        await msg.channel.send(`<@${msg.author.id}> ممنوع نشر روابط الدعوات.`).then((m) =>
          setTimeout(() => m.delete().catch(() => {}), 5000)
        );
        logMod(msg.guild, cfg, `حذف دعوة ديسكورد من <@${msg.author.id}>`);
        deleted = true;
      } catch {}
    }
    if (
      !deleted &&
      mod.antiLink &&
      /(https?:\/\/|www\.)/i.test(msg.content) &&
      !msg.member?.permissions.has(PermissionFlagsBits.ManageMessages)
    ) {
      try {
        await msg.delete();
        await msg.channel
          .send(`<@${msg.author.id}> الروابط ممنوعة في هذا السيرفر.`)
          .then((m) => setTimeout(() => m.delete().catch(() => {}), 5000));
        logMod(msg.guild, cfg, `حذف رابط من <@${msg.author.id}>`);
        deleted = true;
      } catch {}
    }
    if (!deleted && mod.antiCaps && msg.content.length > 10) {
      const letters = msg.content.replace(/[^A-Za-z]/g, "");
      if (letters.length > 8) {
        const upper = letters.replace(/[^A-Z]/g, "").length;
        if (upper / letters.length > 0.7) {
          try {
            await msg.delete();
            logMod(msg.guild, cfg, `حذف رسالة بأحرف كبيرة من <@${msg.author.id}>`);
            deleted = true;
          } catch {}
        }
      }
    }
    if (
      !deleted &&
      mod.antiBadwords &&
      Array.isArray(mod.badwords) &&
      mod.badwords.some((w) => w && lowered.includes(String(w).toLowerCase()))
    ) {
      try {
        await msg.delete();
        logMod(msg.guild, cfg, `حذف رسالة تحوي كلمة محظورة من <@${msg.author.id}>`);
        deleted = true;
      } catch {}
    }
    if (
      !deleted &&
      mod.maxMentions &&
      msg.mentions.users.size > mod.maxMentions
    ) {
      try {
        await msg.delete();
        logMod(msg.guild, cfg, `حذف رسالة فيها منشنات كثيرة من <@${msg.author.id}>`);
        deleted = true;
      } catch {}
    }
    if (!deleted && mod.antiSpam) {
      const now = Date.now();
      const arr = (spamMap.get(msg.author.id) || []).filter((t) => now - t < 5000);
      arr.push(now);
      spamMap.set(msg.author.id, arr);
      if (arr.length > 5) {
        try {
          const recent = await msg.channel.messages.fetch({ limit: 10 });
          const mine = recent.filter(
            (m) => m.author.id === msg.author.id && now - m.createdTimestamp < 8000
          );
          await msg.channel.bulkDelete(mine, true).catch(() => {});
          logMod(msg.guild, cfg, `حذف سبام من <@${msg.author.id}>`);
          deleted = true;
        } catch {}
      }
    }
    if (deleted) return;

    // ---- Shortcuts ----
    if (Array.isArray(cfg.shortcuts)) {
      for (const sc of cfg.shortcuts) {
        if (!sc.trigger) continue;
        if (msg.content.trim() === sc.trigger.trim()) {
          try {
            await msg.channel.send(replacePlaceholders(sc.response || "", {
              user: `<@${msg.author.id}>`,
              username: msg.author.username,
              server: msg.guild.name,
            }));
          } catch {}
          break;
        }
      }
    }

    // ---- Levels XP ----
    if (cfg.levels.enabled) {
      const ud = getUserData(msg.author.id, msg.guild.id);
      const now = Date.now();
      if (now - (ud.lastXp || 0) >= (cfg.levels.cooldownSec || 60) * 1000) {
        ud.lastXp = now;
        ud.xp = (ud.xp || 0) + (cfg.levels.xpPerMessage || 15);
        let leveledUp = false;
        while (ud.xp >= xpForNextLevel(ud.level || 0)) {
          ud.xp -= xpForNextLevel(ud.level || 0);
          ud.level = (ud.level || 0) + 1;
          leveledUp = true;
        }
        saveSoon();
        if (leveledUp) {
          // role rewards
          if (Array.isArray(cfg.levels.rewards)) {
            for (const r of cfg.levels.rewards) {
              if (r.level === ud.level && r.roleId) {
                try {
                  await msg.member.roles.add(r.roleId);
                } catch {}
              }
            }
          }
          const announceCh = cfg.levels.announceChannelId
            ? msg.guild.channels.cache.get(cfg.levels.announceChannelId)
            : msg.channel;
          if (announceCh && announceCh.isTextBased()) {
            const text = replacePlaceholders(
              cfg.levels.announceMessage || "مبروك {user}! وصلت للمستوى {level} 🌟",
              {
                user: `<@${msg.author.id}>`,
                username: msg.author.username,
                level: ud.level,
              }
            );
            try {
              await announceCh.send(text);
            } catch {}
          }
        }
      }
    }

    // ---- Coins ----
    if (cfg.coins.enabled) {
      const ud = getUserData(msg.author.id, msg.guild.id);
      const now = Date.now();
      if (now - (ud.lastCoin || 0) >= (cfg.coins.cooldownSec || 30) * 1000) {
        ud.lastCoin = now;
        ud.coins = (ud.coins || 0) + (cfg.coins.perMessage || 5);
        saveSoon();
      }
    }

    // ---- Auto Responder (contains/exact/regex) ----
    if (Array.isArray(cfg.autoResponder)) {
      for (const ar of cfg.autoResponder) {
        if (!ar.match || !ar.response) continue;
        let hit = false;
        try {
          if (ar.mode === "exact") {
            hit = msg.content.trim().toLowerCase() === String(ar.match).toLowerCase();
          } else if (ar.mode === "regex") {
            hit = new RegExp(ar.match, "i").test(msg.content);
          } else {
            hit = msg.content.toLowerCase().includes(String(ar.match).toLowerCase());
          }
        } catch {}
        if (hit) {
          try {
            await msg.channel.send(replacePlaceholders(ar.response, {
              user: `<@${msg.author.id}>`,
              username: msg.author.username,
              server: msg.guild.name,
            }));
          } catch {}
          break;
        }
      }
    }

    // ---- Sticky messages ----
    if (Array.isArray(cfg.sticky)) {
      const s = cfg.sticky.find((x) => x.channelId === msg.channel.id && x.content);
      if (s) {
        const now = Date.now();
        if (now - (s.lastSent || 0) > 5000) {
          s.lastSent = now;
          try {
            if (s.lastMessageId) {
              const old = await msg.channel.messages.fetch(s.lastMessageId).catch(() => null);
              if (old) await old.delete().catch(() => {});
            }
            const eb = new EmbedBuilder()
              .setDescription("📌 " + s.content)
              .setColor(0xd4a574)
              .setFooter({ text: "رسالة ثابتة • DRF PRO" });
            const sent = await msg.channel.send({ embeds: [eb] });
            s.lastMessageId = sent.id;
            saveSoon();
          } catch {}
        }
      }
    }

    // ---- Built-in text commands ----
    const prefix = (cfg.general && cfg.general.prefix) || "!";
    const raw = msg.content.trim();
    const c = raw.toLowerCase();
    const isDisabled = (name) =>
      Array.isArray(cfg.commands?.disabled) && cfg.commands.disabled.includes(name);
    const cmd = c.startsWith(prefix) ? c.slice(prefix.length).split(/\s+/)[0] : null;
    if (!cmd) return;
    const isCmd = (...names) => names.includes(c) || names.map((n) => n.replace(/^!/, prefix)).includes(c) || names.includes(prefix + cmd);
    if ((c === prefix + "رصيد" || c === prefix + "balance" || c === prefix + "coins") && !isDisabled("balance")) {
      const ud = getUserData(msg.author.id, msg.guild.id);
      const eb = new EmbedBuilder()
        .setTitle(`${cfg.coins.symbol || "💰"} ${cfg.coins.name || "DRF COINS"}`)
        .setDescription(`<@${msg.author.id}> رصيدك: **${ud.coins || 0}** ${cfg.coins.name || "DRF COINS"}`)
        .setColor(0xd4af37);
      try {
        await msg.channel.send({ embeds: [eb] });
      } catch {}
    } else if ((c === prefix + "مستوى" || c === prefix + "level" || c === prefix + "rank") && !isDisabled("level")) {
      const ud = getUserData(msg.author.id, msg.guild.id);
      const need = xpForNextLevel(ud.level || 0);
      const eb = new EmbedBuilder()
        .setTitle(`📊 المستوى — ${msg.author.username}`)
        .setDescription(
          `المستوى: **${ud.level || 0}**\nالخبرة: **${ud.xp || 0} / ${need}**`
        )
        .setColor(0xd4a574)
        .setThumbnail(msg.author.displayAvatarURL());
      try {
        await msg.channel.send({ embeds: [eb] });
      } catch {}
    } else if ((c === prefix + "توب" || c === prefix + "top" || c === prefix + "leaderboard") && !isDisabled("top")) {
      const list = Object.entries(store.users)
        .filter(([k]) => k.startsWith(`${msg.guild.id}_`))
        .map(([k, v]) => ({ id: k.split("_")[1], coins: v.coins || 0, level: v.level || 0, xp: v.xp || 0 }))
        .sort((a, b) => b.coins - a.coins)
        .slice(0, 10);
      const desc = list.length
        ? list
            .map((u, i) => `**${i + 1}.** <@${u.id}> — ${u.coins} ${cfg.coins.name || "DRF COINS"}`)
            .join("\n")
        : "لا يوجد بيانات بعد.";
      const eb = new EmbedBuilder()
        .setTitle(`🏆 توب ${cfg.coins.name || "DRF COINS"}`)
        .setDescription(desc)
        .setColor(0xd4af37);
      try {
        await msg.channel.send({ embeds: [eb] });
      } catch {}
    } else if ((c === prefix + "يومي" || c === prefix + "daily") && !isDisabled("daily")) {
      const ud = getUserData(msg.author.id, msg.guild.id);
      const now = Date.now();
      const DAY = 24 * 60 * 60 * 1000;
      if (now - (ud.lastDaily || 0) < DAY) {
        const wait = DAY - (now - ud.lastDaily);
        const h = Math.floor(wait / 3600000);
        const m = Math.floor((wait % 3600000) / 60000);
        try {
          await msg.channel.send(
            `<@${msg.author.id}> يومياتك جاهزة بعد **${h}س ${m}د**.`
          );
        } catch {}
      } else {
        ud.lastDaily = now;
        ud.coins = (ud.coins || 0) + (cfg.coins.dailyAmount || 100);
        saveSoon();
        try {
          await msg.channel.send(
            `<@${msg.author.id}> 🎁 استلمت **${cfg.coins.dailyAmount || 100}** ${cfg.coins.name || "DRF COINS"}!`
          );
        } catch {}
      }
    } else if ((c === prefix + "help" || c === prefix + "مساعدة" || c === prefix + "h") && !isDisabled("help")) {
      const eb = new EmbedBuilder()
        .setTitle(" DRF PRO — قائمة الأوامر")
        .setColor(0xd4a574)
        .setDescription(
          [
            "**اقتصاد:**",
            "`!رصيد` — اعرض رصيدك",
            "`!يومي` — استلم يومياتك",
            "`!توب` — توب الأعضاء",
            "",
            "**المستويات:**",
            "`!مستوى` — مستواك الحالي",
            "",
            "**الإدارة (للمشرفين):**",
            "كل شي يتسوى من الداش بورد على الموقع",
          ].join("\n")
        )
        .setFooter({ text: "DRF PRO • " });
      try {
        await msg.channel.send({ embeds: [eb] });
      } catch {}
    } else if ((c === prefix + "8ball" || c === prefix + "كرة") && cfg.fun.enabled && cfg.fun.eightBall) {
      const answers = ["نعم بالتأكيد", "لا أعتقد", "ربما", "اسأل لاحقاً", "بكل تأكيد", "لا أبداً", "الإجابة غامضة"];
      try { await msg.channel.send(`🎱 ${answers[Math.floor(Math.random() * answers.length)]}`); } catch {}
    } else if ((c === prefix + "نكتة" || c === prefix + "joke") && cfg.fun.enabled && cfg.fun.jokes) {
      const jokes = [
        "ليش الجوال ما يطفي؟ لأن عنده شحن.",
        "قال له: وش الفرق بين الأسد والقطة؟ قال: حركة الذيل.",
        "وحد دخل المطعم قال أبي وجبة سرية، الكاشير قال: تمام.. هذي الفاتورة 😅",
      ];
      try { await msg.channel.send("🤣 " + jokes[Math.floor(Math.random() * jokes.length)]); } catch {}
    } else if (c.startsWith(prefix + "تحذير") || c.startsWith(prefix + "warn")) {
      if (!msg.member.permissions.has(PermissionFlagsBits.ModerateMembers)) return;
      const target = msg.mentions.users.first();
      if (!target) return msg.channel.send("اذكر العضو الذي تريد تحذيره.");
      cfg.warns = cfg.warns || {};
      cfg.warns[target.id] = (cfg.warns[target.id] || 0) + 1;
      saveSoon();
      try {
        await msg.channel.send(`⚠️ تم تحذير <@${target.id}> — مجموع التحذيرات: **${cfg.warns[target.id]}**`);
        logMod(msg.guild, cfg, `تحذير لـ <@${target.id}> من <@${msg.author.id}>`);
      } catch {}
    }
  });

  // ---- Logs: message events ----
  bot.on(Events.MessageDelete, async (msg) => {
    if (!msg.guild || msg.partial || msg.author?.bot) return;
    const cfg = getGuildConfig(msg.guild.id);
    if (!cfg.logs.enabled || !cfg.logs.events.messageDelete) return;
    sendLog(msg.guild, cfg, {
      title: "🗑️ رسالة محذوفة",
      desc: `**القناة:** <#${msg.channel.id}>\n**العضو:** <@${msg.author?.id}>\n**المحتوى:**\n\`\`\`${(msg.content || "—").slice(0, 1500)}\`\`\``,
      color: 0xc14b3a,
    });
  });
  bot.on(Events.MessageUpdate, async (oldMsg, newMsg) => {
    if (!newMsg.guild || newMsg.author?.bot) return;
    if (oldMsg.content === newMsg.content) return;
    const cfg = getGuildConfig(newMsg.guild.id);
    if (!cfg.logs.enabled || !cfg.logs.events.messageEdit) return;
    sendLog(newMsg.guild, cfg, {
      title: "✏️ رسالة معدّلة",
      desc: `**القناة:** <#${newMsg.channel.id}>\n**العضو:** <@${newMsg.author?.id}>\n**قبل:**\n\`\`\`${(oldMsg.content || "—").slice(0, 700)}\`\`\`\n**بعد:**\n\`\`\`${(newMsg.content || "—").slice(0, 700)}\`\`\``,
      color: 0xd4a574,
    });
  });
  bot.on(Events.GuildMemberUpdate, async (oldM, newM) => {
    const cfg = getGuildConfig(newM.guild.id);
    if (!cfg.logs.enabled) return;
    if (cfg.logs.events.nicknameChange && oldM.nickname !== newM.nickname) {
      sendLog(newM.guild, cfg, {
        title: "📝 تغيير الاسم",
        desc: `<@${newM.id}>\n**قبل:** ${oldM.nickname || "—"}\n**بعد:** ${newM.nickname || "—"}`,
        color: 0xd4a574,
      });
    }
    if (cfg.logs.events.roleAdd || cfg.logs.events.roleRemove) {
      const added = newM.roles.cache.filter((r) => !oldM.roles.cache.has(r.id));
      const removed = oldM.roles.cache.filter((r) => !newM.roles.cache.has(r.id));
      if (added.size && cfg.logs.events.roleAdd) {
        sendLog(newM.guild, cfg, {
          title: "➕ إضافة رتبة",
          desc: `<@${newM.id}>\n**رتبة:** ${added.map((r) => `<@&${r.id}>`).join(", ")}`,
          color: 0x6fa86f,
        });
      }
      if (removed.size && cfg.logs.events.roleRemove) {
        sendLog(newM.guild, cfg, {
          title: "➖ إزالة رتبة",
          desc: `<@${newM.id}>\n**رتبة:** ${removed.map((r) => `<@&${r.id}>`).join(", ")}`,
          color: 0xc14b3a,
        });
      }
    }
  });
  bot.on(Events.GuildMemberAdd, async (member) => {
    const cfg = getGuildConfig(member.guild.id);
    if (cfg.logs.enabled && cfg.logs.events.memberJoin) {
      sendLog(member.guild, cfg, {
        title: "🟢 عضو دخل",
        desc: `<@${member.id}> (${member.user.tag})\n**العدد الحالي:** ${member.guild.memberCount}`,
        color: 0x6fa86f,
      });
    }
  });
  bot.on(Events.GuildMemberRemove, async (member) => {
    const cfg = getGuildConfig(member.guild.id);
    if (cfg.logs.enabled && cfg.logs.events.memberLeave) {
      sendLog(member.guild, cfg, {
        title: "🔴 عضو خرج",
        desc: `${member.user?.tag || "عضو"}\n**العدد الحالي:** ${member.guild.memberCount}`,
        color: 0xc14b3a,
      });
    }
  });
  bot.on(Events.ChannelCreate, async (ch) => {
    if (!ch.guild) return;
    const cfg = getGuildConfig(ch.guild.id);
    if (cfg.logs.enabled && cfg.logs.events.channelCreate) {
      sendLog(ch.guild, cfg, { title: "📢 قناة جديدة", desc: `<#${ch.id}> (${ch.name})`, color: 0x6fa86f });
    }
  });
  bot.on(Events.ChannelDelete, async (ch) => {
    if (!ch.guild) return;
    const cfg = getGuildConfig(ch.guild.id);
    if (cfg.logs.enabled && cfg.logs.events.channelDelete) {
      sendLog(ch.guild, cfg, { title: "🗑️ حذف قناة", desc: `${ch.name}`, color: 0xc14b3a });
    }
  });

  // ---- Reaction Roles ----
  bot.on(Events.MessageReactionAdd, async (reaction, user) => {
    if (user.bot || !reaction.message.guild) return;
    if (reaction.partial) await reaction.fetch().catch(() => {});
    const cfg = getGuildConfig(reaction.message.guild.id);
    const rr = (cfg.reactionRoles || []).find((x) => x.messageId === reaction.message.id);
    if (!rr) return;
    const emojiKey = reaction.emoji.id || reaction.emoji.name;
    const m = (rr.mappings || []).find((x) => x.emoji === emojiKey || x.emoji === reaction.emoji.name);
    if (!m) return;
    const member = await reaction.message.guild.members.fetch(user.id).catch(() => null);
    if (member) member.roles.add(m.roleId).catch(() => {});
  });
  bot.on(Events.MessageReactionRemove, async (reaction, user) => {
    if (user.bot || !reaction.message.guild) return;
    if (reaction.partial) await reaction.fetch().catch(() => {});
    const cfg = getGuildConfig(reaction.message.guild.id);
    const rr = (cfg.reactionRoles || []).find((x) => x.messageId === reaction.message.id);
    if (!rr) return;
    const emojiKey = reaction.emoji.id || reaction.emoji.name;
    const m = (rr.mappings || []).find((x) => x.emoji === emojiKey || x.emoji === reaction.emoji.name);
    if (!m) return;
    const member = await reaction.message.guild.members.fetch(user.id).catch(() => null);
    if (member) member.roles.remove(m.roleId).catch(() => {});
  });

  // ---- Voice rooms (join lobby → create personal channel) ----
  bot.on(Events.VoiceStateUpdate, async (oldS, newS) => {
    const guild = newS.guild;
    const cfg = getGuildConfig(guild.id);
    if (!cfg.voice.enabled || !cfg.voice.lobbyChannelId) return;
    // joined lobby -> create personal channel
    if (newS.channelId === cfg.voice.lobbyChannelId) {
      try {
        const member = newS.member;
        const name = (cfg.voice.defaultName || "غرفة {user}").replaceAll(
          "{user}",
          member.displayName
        );
        const ch = await guild.channels.create({
          name,
          type: ChannelType.GuildVoice,
          parent: cfg.voice.categoryId || newS.channel.parentId || undefined,
          permissionOverwrites: [
            {
              id: member.id,
              allow: [
                PermissionFlagsBits.ManageChannels,
                PermissionFlagsBits.MoveMembers,
                PermissionFlagsBits.MuteMembers,
              ],
            },
          ],
        });
        await member.voice.setChannel(ch).catch(() => {});
      } catch (e) {
        console.error("[voice] create failed", e);
      }
    }
    // left a channel that's empty and is a temp room (auto-cleanup)
    if (oldS.channelId && oldS.channelId !== cfg.voice.lobbyChannelId) {
      const ch = guild.channels.cache.get(oldS.channelId);
      if (ch && ch.type === ChannelType.GuildVoice && ch.members.size === 0) {
        // only auto-delete if name starts with default prefix or contains "غرفة"
        if (ch.name.includes("غرفة") || ch.name.startsWith(cfg.voice.defaultName?.split("{")[0] || "")) {
          ch.delete().catch(() => {});
        }
      }
    }
  });

  // Ticket button + close button
  bot.on(Events.InteractionCreate, async (i) => {
    try {
      if (!i.isButton()) return;
      if (i.customId.startsWith("ticket_open:")) {
        const gid = i.customId.split(":")[1];
        const cfg = getGuildConfig(gid);
        const guild = i.guild;
        if (!guild) return;
        // check for existing open ticket
        const existing = guild.channels.cache.find(
          (c) => c.name === `ticket-${i.user.username.toLowerCase().slice(0, 20)}`
        );
        if (existing) {
          return i.reply({ content: `لديك تذكرة مفتوحة بالفعل: ${existing}`, ephemeral: true });
        }
        const overwrites = [
          { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
          {
            id: i.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.AttachFiles,
            ],
          },
          {
            id: bot.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ManageChannels,
              PermissionFlagsBits.ReadMessageHistory,
            ],
          },
        ];
        if (cfg.tickets.supportRoleId) {
          overwrites.push({
            id: cfg.tickets.supportRoleId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.ManageMessages,
            ],
          });
        }
        const ch = await guild.channels.create({
          name: `ticket-${i.user.username.toLowerCase().slice(0, 20)}`,
          type: ChannelType.GuildText,
          parent: cfg.tickets.categoryId || undefined,
          permissionOverwrites: overwrites,
        });
        const welcome = replacePlaceholders(
          cfg.tickets.welcomeMessage || "مرحباً {user}، فريق الدعم سيتواصل معك.",
          { user: `<@${i.user.id}>`, username: i.user.username, server: guild.name }
        );
        const eb = new EmbedBuilder()
          .setTitle("🎫 تذكرة جديدة")
          .setDescription(welcome)
          .setColor(0xd4a574)
          .setFooter({ text: "DRF PRO • نظام التذاكر" });
        const closeBtn = new ButtonBuilder()
          .setCustomId(`ticket_close:${gid}`)
          .setLabel("إغلاق التذكرة 🔒")
          .setStyle(ButtonStyle.Danger);
        const row = new ActionRowBuilder().addComponents(closeBtn);
        const supportMention = cfg.tickets.supportRoleId
          ? `<@&${cfg.tickets.supportRoleId}>`
          : "";
        await ch.send({
          content: `<@${i.user.id}> ${supportMention}`,
          embeds: [eb],
          components: [row],
        });
        await i.reply({ content: `تم فتح تذكرتك: ${ch}`, ephemeral: true });
      } else if (i.customId.startsWith("ticket_close:")) {
        const gid = i.customId.split(":")[1];
        const cfg = getGuildConfig(gid);
        await i.reply({ content: "سيتم إغلاق التذكرة خلال 5 ثوانٍ...", ephemeral: false });
        // log transcript
        if (cfg.tickets.logChannelId) {
          try {
            const logCh = i.guild.channels.cache.get(cfg.tickets.logChannelId);
            if (logCh && logCh.isTextBased()) {
              const msgs = await i.channel.messages.fetch({ limit: 100 });
              const transcript = msgs
                .reverse()
                .map(
                  (m) =>
                    `[${new Date(m.createdTimestamp).toLocaleString("ar")}] ${m.author.tag}: ${m.content}`
                )
                .join("\n");
              const buffer = Buffer.from(transcript || "تذكرة فارغة", "utf8");
              const file = new AttachmentBuilder(buffer, {
                name: `transcript-${i.channel.name}.txt`,
              });
              const eb = new EmbedBuilder()
                .setTitle("📁 تذكرة مغلقة")
                .setDescription(
                  `**القناة:** ${i.channel.name}\n**أُغلقت بواسطة:** <@${i.user.id}>`
                )
                .setColor(0x8b4a3c)
                .setTimestamp(new Date());
              await logCh.send({ embeds: [eb], files: [file] });
            }
          } catch (e) {
            console.error("[ticket] transcript failed", e);
          }
        }
        setTimeout(() => i.channel.delete().catch(() => {}), 5000);
      }
    } catch (e) {
      console.error("[interaction] error", e);
    }
  });

  bot.login(BOT_TOKEN).catch((e) => {
    console.error("[bot] login failed", e.message);
  });
}

function logMod(guild, cfg, message) {
  if (!cfg.moderation.logChannelId) return;
  const ch = guild.channels.cache.get(cfg.moderation.logChannelId);
  if (!ch || !ch.isTextBased()) return;
  const eb = new EmbedBuilder()
    .setTitle("🛡️ سجل الحماية")
    .setDescription(message)
    .setColor(0xc77b4a)
    .setTimestamp(new Date());
  ch.send({ embeds: [eb] }).catch(() => {});
}

function sendLog(guild, cfg, { title, desc, color }) {
  if (!cfg.logs.channelId) return;
  const ch = guild.channels.cache.get(cfg.logs.channelId);
  if (!ch || !ch.isTextBased()) return;
  const eb = new EmbedBuilder()
    .setTitle(title)
    .setDescription(desc)
    .setColor(color || 0xd4a574)
    .setTimestamp(new Date())
    .setFooter({ text: "DRF PRO • السجلات" });
  ch.send({ embeds: [eb] }).catch(() => {});
}

// ---- Reaction Roles API ----
app.post("/api/guilds/:gid/reaction-role", requireGuildAccess, async (req, res) => {
  const gid = req.params.gid;
  const guild = bot && bot.guilds.cache.get(gid);
  if (!guild) return res.status(400).json({ error: "bot_not_in_guild" });
  const { channelId, title, description, mappings } = req.body || {};
  const channel = guild.channels.cache.get(channelId);
  if (!channel || !channel.isTextBased()) return res.status(400).json({ error: "invalid_channel" });
  try {
    const eb = new EmbedBuilder()
      .setTitle(title || "اختر اهتمامك")
      .setDescription(
        (description ? description + "\n\n" : "") +
          (mappings || []).map((m) => `${m.emoji} → <@&${m.roleId}>`).join("\n")
      )
      .setColor(0xd4a574)
      .setFooter({ text: "DRF PRO • رتب بالتفاعل" });
    const sent = await channel.send({ embeds: [eb] });
    for (const m of mappings || []) {
      try { await sent.react(m.emoji); } catch {}
    }
    const cfg = getGuildConfig(gid);
    cfg.reactionRoles = cfg.reactionRoles || [];
    cfg.reactionRoles.push({ messageId: sent.id, channelId, mappings });
    saveSoon();
    res.json({ ok: true, messageId: sent.id });
  } catch (e) {
    res.status(500).json({ error: "send_failed", message: String(e.message || e) });
  }
});

// ---- Sticky messages API ----
app.post("/api/guilds/:gid/sticky", requireGuildAccess, (req, res) => {
  const cfg = getGuildConfig(req.params.gid);
  cfg.sticky = Array.isArray(req.body.sticky) ? req.body.sticky.slice(0, 50) : [];
  saveSoon();
  res.json({ ok: true, sticky: cfg.sticky });
});

// ---- Auto Responder API ----
app.post("/api/guilds/:gid/auto-responder", requireGuildAccess, (req, res) => {
  const cfg = getGuildConfig(req.params.gid);
  cfg.autoResponder = Array.isArray(req.body.responders) ? req.body.responders.slice(0, 100) : [];
  saveSoon();
  res.json({ ok: true, responders: cfg.autoResponder });
});

// ---- Social Alerts API (config only — actual polling future work) ----
app.post("/api/guilds/:gid/social-alerts", requireGuildAccess, (req, res) => {
  const cfg = getGuildConfig(req.params.gid);
  cfg.socialAlerts = Array.isArray(req.body.alerts) ? req.body.alerts.slice(0, 30) : [];
  saveSoon();
  res.json({ ok: true, alerts: cfg.socialAlerts });
});

// ---- Bot moderation actions from dashboard ----
app.post("/api/guilds/:gid/moderate/:action", requireGuildAccess, async (req, res) => {
  const gid = req.params.gid;
  const action = req.params.action;
  const { userId, reason } = req.body || {};
  const guild = bot && bot.guilds.cache.get(gid);
  if (!guild) return res.status(400).json({ error: "bot_not_in_guild" });
  if (!userId) return res.status(400).json({ error: "missing_user" });
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member && action !== "unban") return res.status(404).json({ error: "member_not_found" });
  try {
    if (action === "kick") await member.kick(reason || "بواسطة DRF PRO");
    else if (action === "ban") await member.ban({ reason: reason || "بواسطة DRF PRO" });
    else if (action === "unban") await guild.members.unban(userId).catch(() => {});
    else if (action === "warn") {
      const cfg = getGuildConfig(gid);
      cfg.warns = cfg.warns || {};
      cfg.warns[userId] = (cfg.warns[userId] || 0) + 1;
      saveSoon();
    } else return res.status(400).json({ error: "unknown_action" });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: "action_failed", message: String(e.message || e) });
  }
});

// ---- Bulk commands toggle ----
app.post("/api/guilds/:gid/commands", requireGuildAccess, (req, res) => {
  const cfg = getGuildConfig(req.params.gid);
  cfg.commands = { disabled: Array.isArray(req.body.disabled) ? req.body.disabled : [] };
  saveSoon();
  res.json({ ok: true, commands: cfg.commands });
});

// ---------- Static frontend ----------
app.use(express.static(path.join(__dirname, "public")));

// SPA fallback (for /dashboard etc.)
app.get(["/dashboard", "/dashboard/*", "/login"], (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// ---------- Boot ----------
app.listen(PORT, "0.0.0.0", () => {
  console.log(`[web] DRF PRO dashboard running at http://0.0.0.0:${PORT}`);
  console.log(`[web] OAuth redirect URI: ${REDIRECT_URI}`);
  console.log(`[web] Make sure this URI is added to your Discord app's OAuth2 Redirects.`);
  startBot();
});
