// =============================================================================
// DRF PRO — Dashboard front-end
// All sections inline. Single-page, hash router.
// =============================================================================

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const el = (tag, attrs = {}, children = []) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k === "style") e.style.cssText = v;
    else if (k === "html") e.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else if (v != null && v !== false) e.setAttribute(k, v);
  }
  for (const c of [].concat(children)) {
    if (c == null) continue;
    e.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return e;
};

const escapeHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// --------------- API helpers ---------------
async function api(path, opts = {}) {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
    body: opts.body && typeof opts.body !== "string" ? JSON.stringify(opts.body) : opts.body,
  });
  if (res.status === 401) {
    state.authenticated = false;
    showLanding();
    throw new Error("unauth");
  }
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || res.statusText);
  }
  return res.json();
}

function toast(msg, type = "info") {
  const t = el("div", { class: `toast ${type}` }, msg);
  $("#toasts").appendChild(t);
  setTimeout(() => {
    t.style.opacity = "0";
    setTimeout(() => t.remove(), 250);
  }, 3000);
}

function modal({ title, body, footer }) {
  $("#modalTitle").textContent = title || "";
  const b = $("#modalBody");
  b.innerHTML = "";
  if (typeof body === "string") b.innerHTML = body;
  else if (body) b.appendChild(body);
  const f = $("#modalFoot");
  f.innerHTML = "";
  if (footer) {
    for (const btn of footer) f.appendChild(btn);
  }
  $("#modal").classList.remove("hidden");
}
function closeModal() { $("#modal").classList.add("hidden"); }
$("#modalClose").addEventListener("click", closeModal);
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });

// --------------- State ---------------
const state = {
  authenticated: false,
  user: null,
  guilds: [],
  inviteUrl: null,
  ownerContact: "DIS",
  currentGuildId: null,
  guildInfo: null,
  config: null,
  route: "overview",
};

// --------------- Boot ---------------
async function boot() {
  try {
    const me = await api("/api/me");
    state.inviteUrl = me.inviteUrl;
    state.ownerContact = me.ownerContact || "DIS";
    if (me.authenticated) {
      state.authenticated = true;
      state.user = me.user;
      state.guilds = me.guilds || [];
      showApp();
    } else {
      showLanding();
    }
  } catch (e) {
    showLanding();
  } finally {
    setTimeout(() => $("#splash").classList.add("fade-out"), 200);
    setTimeout(() => $("#splash").remove(), 700);
  }
}

function setLoginButtons() {
  for (const id of ["loginBtnTop", "loginBtnHero", "loginBtnBand"]) {
    const b = document.getElementById(id);
    if (b) b.addEventListener("click", () => (window.location.href = "/auth/login"));
  }
  const inv = document.getElementById("inviteBtnHero");
  if (inv && state.inviteUrl) inv.href = state.inviteUrl;
  const cf = document.getElementById("contactFooter");
  if (cf) cf.textContent = state.ownerContact;
}

async function showLanding() {
  $("#app").classList.add("hidden");
  $("#landing").classList.remove("hidden");
  setLoginButtons();
  // Public stats
  try {
    const s = await api("/api/stats");
    $("#statGuilds").textContent = s.guildCount || 0;
    $("#statUsers").textContent = (s.userCount || 0).toLocaleString("ar-EG");
    $("#statPing").textContent = s.ping >= 0 ? Math.round(s.ping) : "—";
  } catch {}
}

async function showApp() {
  $("#landing").classList.add("hidden");
  $("#app").classList.remove("hidden");

  // user pane
  $("#sideUser").innerHTML = "";
  $("#sideUser").appendChild(
    el("img", { src: state.user.avatar })
  );
  const info = el("div", {}, [
    el("div", { class: "name" }, state.user.globalName || state.user.username),
    el("div", { class: "id" }, "@" + state.user.username),
  ]);
  $("#sideUser").appendChild(info);

  $("#logoutBtn").onclick = async () => {
    await fetch("/auth/logout", { method: "POST", credentials: "include" });
    window.location.href = "/";
  };
  $("#hamburger").onclick = () => $(".sidebar").classList.toggle("open");
  $("#helpBtn").onclick = (e) => {
    e.preventDefault();
    modal({
      title: "الدعم والمساعدة",
      body: `<p>للحصول على دعم فني، أو طلب الاشتراك في البريميوم، أو الإبلاغ عن مشكلة، تواصل مع مالك البوت على ديسكورد:</p>
             <p style="text-align:center;font-size:22px;color:var(--gold-2);font-family:Amiri,serif;margin:20px 0;"><strong>${escapeHtml(state.ownerContact)}</strong></p>`,
      footer: [el("button", { class: "btn btn-primary", onclick: closeModal }, "تمام")],
    });
  };

  buildServerMenu();

  // Restore last guild from localStorage
  const saved = localStorage.getItem("drf_guild");
  if (saved && state.guilds.find((g) => g.id === saved)) {
    await selectGuild(saved);
  } else if (state.guilds.length > 0) {
    await selectGuild(state.guilds[0].id);
  } else {
    renderNoServers();
  }

  // Hash routing
  window.addEventListener("hashchange", handleRoute);
  handleRoute();

  // Sidebar nav active state
  $$("#sideNav a").forEach((a) => {
    a.addEventListener("click", () => {
      $(".sidebar").classList.remove("open");
    });
  });
}

function buildServerMenu() {
  const menu = $("#serverMenu");
  menu.innerHTML = "";
  if (!state.guilds.length) {
    menu.appendChild(el("div", { class: "empty" }, "لا توجد سيرفرات تديرها"));
  } else {
    for (const g of state.guilds) {
      const row = el("div", { class: "server-item", onclick: () => selectGuild(g.id) }, [
        g.icon
          ? el("img", { src: g.icon, alt: g.name })
          : el("div", { class: "server-icon-fallback" }, (g.name || "?")[0]),
        el("div", { class: "server-name" }, g.name),
        el(
          "div",
          { class: "server-tag" + (g.botPresent ? "" : " miss") },
          g.botPresent ? "متصل" : "غير مضاف"
        ),
      ]);
      menu.appendChild(row);
    }
    menu.appendChild(
      el("div", { class: "server-item", onclick: () => (window.location.href = state.inviteUrl) }, [
        el("div", { class: "server-icon-fallback", style: "background:var(--primary);color:#1a0f08" }, "+"),
        el("div", { class: "server-name" }, "أضف البوت لسيرفر جديد"),
      ])
    );
  }
  $("#serverPick").onclick = () => menu.classList.toggle("hidden");
  document.addEventListener("click", (e) => {
    if (!$("#sideServer").contains(e.target)) menu.classList.add("hidden");
  });
}

function renderNoServers() {
  $("#topbarTitle").textContent = "ابدأ";
  $("#content").innerHTML = `
    <div class="card">
      <h2 style="font-family:Amiri,serif;font-size:26px;margin:0 0 12px">ما عندك سيرفرات تديرها</h2>
      <p>أضف البوت لسيرفرك الخاص (تحتاج صلاحية إدارة السيرفر) ثم ارجع هنا.</p>
      <a class="btn btn-primary" href="${state.inviteUrl}" target="_blank">أضف البوت لسيرفر</a>
    </div>`;
}

async function selectGuild(gid) {
  state.currentGuildId = gid;
  localStorage.setItem("drf_guild", gid);
  const g = state.guilds.find((x) => x.id === gid);
  $("#serverPickName").textContent = g ? g.name : "—";
  $("#serverMenu").classList.add("hidden");
  try {
    state.guildInfo = await api(`/api/guilds/${gid}`);
    if (!state.guildInfo.botPresent) {
      $("#botStatus").textContent = "البوت غير مضاف";
      $("#botStatus").className = "badge bad";
      state.config = null;
    } else {
      $("#botStatus").textContent = "البوت متصل";
      $("#botStatus").className = "badge";
      state.config = await api(`/api/guilds/${gid}/config`);
    }
  } catch (e) {
    toast("فشل تحميل بيانات السيرفر", "err");
  }
  handleRoute();
}

// --------------- Routing ---------------
const routes = {};
function handleRoute() {
  const route = (location.hash || "#overview").slice(1);
  state.route = route;
  $$("#sideNav a").forEach((a) =>
    a.classList.toggle("active", a.dataset.route === route)
  );
  const renderer = routes[route] || routes.overview;
  const titles = {
    overview: "نظرة عامة", general: "الإعدادات العامة",
    welcome: "الترحيب", goodbye: "الوداع",
    autoroles: "الرتب التلقائية", reactionroles: "رتب بالتفاعل",
    voice: "الغرف الصوتية",
    embeds: "منشئ الإيمبد", sticky: "الرسائل الثابتة",
    shortcuts: "الاختصارات", responder: "الردود التلقائية",
    social: "التنبيهات الاجتماعية",
    levels: "نظام المستويات", coins: "DRF COINS", fun: "الترفيه", music: "الموسيقى",
    moderation: "الحماية والإدارة", tickets: "نظام التذاكر", logs: "السجلات", commands: "الأوامر",
    premium: "البريميوم",
  };
  $("#topbarTitle").textContent = titles[route] || route;
  if (state.guildInfo && !state.guildInfo.botPresent) return renderBotMissing();
  renderer(state.config || {});
}

function renderBotMissing() {
  const inv = `https://discord.com/oauth2/authorize?client_id=&permissions=8&scope=bot%20applications.commands&guild_id=${state.currentGuildId}&disable_guild_select=true`;
  $("#content").innerHTML = `
    <div class="warn-banner">
      <div class="ico">⚠️</div>
      <div class="text">
        <strong>البوت غير موجود في هذا السيرفر.</strong>
        <p style="margin:6px 0 0;color:var(--text-2)">لازم تضيف البوت أولاً عشان تقدر تتحكم في الإعدادات.</p>
      </div>
      <a class="btn btn-primary" href="${state.guildInfo?.inviteUrl || state.inviteUrl}" target="_blank">أضف البوت</a>
    </div>`;
}

// --------------- Save helpers ---------------
async function saveSection(section, value, msg = "تم الحفظ") {
  try {
    await api(`/api/guilds/${state.currentGuildId}/config/${section}`, {
      method: "POST",
      body: value,
    });
    state.config[section] = { ...state.config[section], ...value };
    toast(msg, "ok");
  } catch (e) {
    toast("فشل الحفظ: " + e.message, "err");
  }
}

function channelOptions(includeCategory = false, selected = "") {
  if (!state.guildInfo || !state.guildInfo.channels) return "<option value=''>—</option>";
  const opts = ["<option value=''>— لا شيء —</option>"];
  for (const c of state.guildInfo.channels) {
    if (!includeCategory && c.isCategory) continue;
    if (!c.isText && !includeCategory) continue;
    const prefix = c.isCategory ? "📁 " : "# ";
    opts.push(`<option value="${c.id}" ${c.id === selected ? "selected" : ""}>${prefix}${escapeHtml(c.name)}</option>`);
  }
  return opts.join("");
}
function roleOptions(selected = "", includeNone = true) {
  if (!state.guildInfo || !state.guildInfo.roles) return "<option value=''>—</option>";
  const opts = includeNone ? ["<option value=''>— لا شيء —</option>"] : [];
  for (const r of state.guildInfo.roles) {
    opts.push(`<option value="${r.id}" ${r.id === selected ? "selected" : ""}>${escapeHtml(r.name)}</option>`);
  }
  return opts.join("");
}
function categoryOptions(selected = "") {
  if (!state.guildInfo) return "<option value=''>—</option>";
  const opts = ["<option value=''>— بدون —</option>"];
  for (const c of state.guildInfo.channels) if (c.isCategory) {
    opts.push(`<option value="${c.id}" ${c.id === selected ? "selected" : ""}>${escapeHtml(c.name)}</option>`);
  }
  return opts.join("");
}

function pageHead(title, sub) {
  return `<div class="page-head"><div><h1>${title}</h1><p>${sub || ""}</p></div></div>`;
}

// =============================================================================
// PAGE: Overview
// =============================================================================
routes.overview = (cfg) => {
  const g = state.guildInfo || {};
  const totalEmbeds = (cfg.embeds || []).length;
  const features = [
    ["الترحيب", "👋", cfg.welcome?.enabled],
    ["الوداع", "🚪", cfg.goodbye?.enabled],
    ["الحماية", "🛡️", cfg.moderation?.antiLink || cfg.moderation?.antiSpam || cfg.moderation?.antiInvite],
    ["التذاكر", "🎫", cfg.tickets?.enabled],
    ["المستويات", "📈", cfg.levels?.enabled],
    ["DRF COINS", "💰", cfg.coins?.enabled],
    ["السجلات", "📜", cfg.logs?.enabled],
    ["الغرف الصوتية", "🎙️", cfg.voice?.enabled],
  ];
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("نظرة عامة", "ملخص حالة السيرفر والمزايا المفعّلة")}
      <div class="grid grid-3">
        <div class="stat-tile"><div class="label">الأعضاء</div><div class="value">${(g.memberCount || 0).toLocaleString("ar-EG")}</div></div>
        <div class="stat-tile"><div class="label">القنوات</div><div class="value">${(g.channels || []).filter(c=>c.isText).length}</div></div>
        <div class="stat-tile"><div class="label">الرتب</div><div class="value">${(g.roles || []).length}</div></div>
        <div class="stat-tile"><div class="label">الإيمبدات المُرسلة</div><div class="value">${totalEmbeds}</div></div>
      </div>

      <div class="card">
        <div class="card-head"><h2>المزايا المفعّلة</h2></div>
        <div class="grid grid-4">
          ${features.map(([n, i, on]) => `
            <div class="stat-tile" style="text-align:center">
              <div style="font-size:30px;margin-bottom:6px">${i}</div>
              <div style="font-weight:700">${n}</div>
              <div class="badge ${on ? "" : "bad"}" style="margin-top:8px">${on ? "مفعّل" : "متوقف"}</div>
            </div>`).join("")}
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2>روابط سريعة</h2></div>
        <div class="row">
          <a class="btn btn-primary" href="#welcome">إعداد الترحيب</a>
          <a class="btn" href="#tickets">إعداد التذاكر</a>
          <a class="btn" href="#embeds">منشئ الإيمبد</a>
          <a class="btn" href="#moderation">الحماية</a>
          <a class="btn btn-gold" href="#premium">ترقية البريميوم</a>
        </div>
      </div>
    </div>`;
};

// =============================================================================
// PAGE: General
// =============================================================================
routes.general = (cfg) => {
  const g = cfg.general || { prefix: "!", language: "ar" };
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("الإعدادات العامة", "البريفكس واللغة وإعدادات أساسية")}
      <div class="card">
        <div class="grid grid-2">
          <label class="field"><span>البريفكس (يستخدم لكل الأوامر)</span>
            <input id="g_prefix" type="text" maxlength="5" value="${escapeHtml(g.prefix || "!")}">
            <span class="hint">مثال: !رصيد، ?مساعدة</span>
          </label>
          <label class="field"><span>اللغة</span>
            <select id="g_lang">
              <option value="ar" ${g.language === "ar" ? "selected" : ""}>العربية</option>
              <option value="en" ${g.language === "en" ? "selected" : ""}>English</option>
            </select>
          </label>
          <label class="field"><span>اسم البوت في السيرفر (Nickname)</span>
            <input id="g_nick" type="text" maxlength="32" placeholder="DRF PRO" value="${escapeHtml(g.botNickname || "")}">
            <span class="hint">يحتاج تطبيق يدوي من ديسكورد إذا كان البوت موجود</span>
          </label>
          <label class="field"><span class="lbl">حذف رسالة الأمر بعد التنفيذ</span>
            <label class="switch"><input id="g_delcmd" type="checkbox" ${g.deleteCommandsAfter ? "checked" : ""}><span class="knob"></span></label>
          </label>
        </div>
        <div class="row" style="margin-top:14px"><button class="btn btn-primary" id="g_save">حفظ الإعدادات</button></div>
      </div>
    </div>`;
  $("#g_save").onclick = () =>
    saveSection("general", {
      prefix: $("#g_prefix").value || "!",
      language: $("#g_lang").value,
      botNickname: $("#g_nick").value,
      deleteCommandsAfter: $("#g_delcmd").checked,
    });
};

// =============================================================================
// PAGE: Welcome
// =============================================================================
routes.welcome = (cfg) => {
  const w = cfg.welcome || {};
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("الترحيب", "رسالة ترحيب لكل عضو جديد. تدعم متغيرات: {user} {server} {count}")}
      <div class="card">
        <div class="form-row inline">
          <label class="switch"><input id="w_enabled" type="checkbox" ${w.enabled ? "checked" : ""}><span class="knob"></span><span class="lbl">تفعيل رسالة الترحيب</span></label>
        </div>
        <div class="grid grid-2">
          <label class="field"><span>قناة الترحيب</span>
            <select id="w_channel">${channelOptions(false, w.channelId)}</select>
          </label>
          <label class="field"><span>عنوان الإيمبد</span>
            <input id="w_title" type="text" value="${escapeHtml(w.title || "")}">
          </label>
          <label class="field"><span>رسالة الترحيب</span>
            <textarea id="w_msg">${escapeHtml(w.message || "")}</textarea>
            <span class="hint">المتغيرات: {user} {username} {server} {count}</span>
          </label>
          <label class="field"><span>لون الإيمبد</span>
            <input id="w_color" type="color" value="${w.embedColor || "#d4a574"}">
          </label>
          <label class="field"><span>صورة كبيرة (اختياري)</span>
            <input id="w_image" type="url" value="${escapeHtml(w.image || "")}" placeholder="https://...">
          </label>
          <label class="field"><span class="lbl">استخدام إيمبد (وإلا رسالة عادية)</span>
            <label class="switch"><input id="w_useembed" type="checkbox" ${w.useEmbed !== false ? "checked" : ""}><span class="knob"></span></label>
          </label>
        </div>
        <div class="row" style="margin-top:14px">
          <button class="btn btn-primary" id="w_save">حفظ</button>
          <button class="btn" id="w_test">اختبار في القناة</button>
        </div>
      </div>
    </div>`;
  $("#w_save").onclick = () =>
    saveSection("welcome", {
      enabled: $("#w_enabled").checked,
      channelId: $("#w_channel").value,
      title: $("#w_title").value,
      message: $("#w_msg").value,
      embedColor: $("#w_color").value,
      image: $("#w_image").value,
      useEmbed: $("#w_useembed").checked,
    });
  $("#w_test").onclick = async () => {
    const channelId = $("#w_channel").value;
    if (!channelId) return toast("اختر قناة أولاً", "err");
    try {
      await api(`/api/guilds/${state.currentGuildId}/embed`, {
        method: "POST",
        body: {
          channelId,
          embed: {
            title: $("#w_title").value || "ترحيب",
            description: $("#w_msg").value
              .replaceAll("{user}", `<@${state.user.id}>`)
              .replaceAll("{server}", state.guildInfo.name)
              .replaceAll("{count}", state.guildInfo.memberCount),
            color: $("#w_color").value,
            image: $("#w_image").value,
            timestamp: true,
          },
        },
      });
      toast("تم إرسال رسالة الاختبار", "ok");
    } catch (e) { toast("فشل الإرسال", "err"); }
  };
};

// =============================================================================
// PAGE: Goodbye
// =============================================================================
routes.goodbye = (cfg) => {
  const w = cfg.goodbye || {};
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("الوداع", "رسالة عند مغادرة عضو")}
      <div class="card">
        <div class="form-row inline">
          <label class="switch"><input id="gb_enabled" type="checkbox" ${w.enabled ? "checked" : ""}><span class="knob"></span><span class="lbl">تفعيل رسالة الوداع</span></label>
        </div>
        <div class="grid grid-2">
          <label class="field"><span>قناة الوداع</span><select id="gb_channel">${channelOptions(false, w.channelId)}</select></label>
          <label class="field"><span>لون الإيمبد</span><input id="gb_color" type="color" value="${w.embedColor || "#8b4a3c"}"></label>
          <label class="field" style="grid-column:1/-1"><span>الرسالة</span>
            <textarea id="gb_msg">${escapeHtml(w.message || "")}</textarea>
            <span class="hint">المتغيرات: {user} {username} {server}</span>
          </label>
          <label class="field"><span class="lbl">استخدام إيمبد</span>
            <label class="switch"><input id="gb_useembed" type="checkbox" ${w.useEmbed !== false ? "checked" : ""}><span class="knob"></span></label>
          </label>
        </div>
        <button class="btn btn-primary" id="gb_save">حفظ</button>
      </div>
    </div>`;
  $("#gb_save").onclick = () =>
    saveSection("goodbye", {
      enabled: $("#gb_enabled").checked,
      channelId: $("#gb_channel").value,
      embedColor: $("#gb_color").value,
      message: $("#gb_msg").value,
      useEmbed: $("#gb_useembed").checked,
    });
};

// =============================================================================
// PAGE: Auto Roles
// =============================================================================
routes.autoroles = (cfg) => {
  const cur = cfg.autoRoles || [];
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("الرتب التلقائية", "رتب تُمنح تلقائياً لكل عضو جديد")}
      <div class="card">
        <label class="field"><span>اختر رتبة لإضافتها</span>
          <select id="ar_select">${roleOptions("", true)}</select>
        </label>
        <button class="btn btn-primary" id="ar_add">إضافة الرتبة</button>
        <div class="divider"></div>
        <div id="ar_list" class="row"></div>
        <div class="row" style="margin-top:14px"><button class="btn" id="ar_save">حفظ</button></div>
      </div>
    </div>`;
  const list = $("#ar_list");
  const renderList = () => {
    list.innerHTML = cur.length ? "" : '<div class="muted">لا توجد رتب تلقائية بعد.</div>';
    cur.forEach((rid, idx) => {
      const role = (state.guildInfo.roles || []).find(r => r.id === rid);
      const tag = el("span", { class: "pill role" }, [
        role ? role.name : rid,
        el("span", { class: "x", onclick: () => { cur.splice(idx, 1); renderList(); } }, "✕"),
      ]);
      list.appendChild(tag);
    });
  };
  renderList();
  $("#ar_add").onclick = () => {
    const v = $("#ar_select").value;
    if (!v || cur.includes(v)) return;
    cur.push(v);
    renderList();
  };
  $("#ar_save").onclick = async () => {
    try {
      await api(`/api/guilds/${state.currentGuildId}/autoroles`, { method: "POST", body: { roles: cur } });
      state.config.autoRoles = cur;
      toast("تم حفظ الرتب التلقائية", "ok");
    } catch (e) { toast("فشل الحفظ", "err"); }
  };
};

// =============================================================================
// PAGE: Reaction Roles
// =============================================================================
routes.reactionroles = (cfg) => {
  const list = cfg.reactionRoles || [];
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("رتب بالتفاعل", "أنشئ رسالة تعطي رتبة عند التفاعل بإيموجي")}
      <div class="card">
        <h2 style="margin:0 0 14px">إنشاء رسالة جديدة</h2>
        <div class="grid grid-2">
          <label class="field"><span>القناة</span><select id="rr_channel">${channelOptions(false, "")}</select></label>
          <label class="field"><span>عنوان الإيمبد</span><input id="rr_title" type="text" value="اختر اهتمامك"></label>
          <label class="field" style="grid-column:1/-1"><span>وصف</span><textarea id="rr_desc" placeholder="نص يظهر في الإيمبد"></textarea></label>
        </div>
        <h3 style="margin:14px 0 8px;font-size:14px;color:var(--text-2)">الإيموجي → الرتبة</h3>
        <div id="rr_maps"></div>
        <button class="btn btn-sm" id="rr_addmap">+ إضافة سطر</button>
        <div class="divider"></div>
        <button class="btn btn-primary" id="rr_send">إرسال للقناة</button>
      </div>
      <div class="card">
        <h2 style="margin:0 0 14px">الرسائل المنشأة (${list.length})</h2>
        <div id="rr_list">${list.length ? list.map(r => `
          <div class="list-row"><div>📌 رسالة في <code>${r.messageId}</code> — قناة <code>${r.channelId}</code></div>
            <div class="muted">${r.mappings.map(m => `${m.emoji} → &lt;@&amp;${m.roleId}&gt;`).join(" • ")}</div></div>`).join("") : '<div class="muted">لم تُنشأ رسائل بعد.</div>'}
        </div>
      </div>
    </div>`;
  const maps = [];
  const drawMaps = () => {
    const root = $("#rr_maps");
    root.innerHTML = "";
    maps.forEach((m, i) => {
      const row = el("div", { class: "row-grid" }, []);
      row.appendChild(el("label", { class: "field" }, [
        el("span", {}, "إيموجي"),
        el("input", { type: "text", value: m.emoji || "", oninput: (e) => (m.emoji = e.target.value) }),
      ]));
      const sel = el("select", { onchange: (e) => (m.roleId = e.target.value) });
      sel.innerHTML = roleOptions(m.roleId);
      row.appendChild(el("label", { class: "field" }, [el("span", {}, "الرتبة"), sel]));
      row.appendChild(el("button", { class: "btn btn-sm btn-danger", onclick: () => { maps.splice(i, 1); drawMaps(); } }, "حذف"));
      root.appendChild(row);
    });
  };
  $("#rr_addmap").onclick = () => { maps.push({ emoji: "", roleId: "" }); drawMaps(); };
  $("#rr_addmap").onclick();
  $("#rr_send").onclick = async () => {
    const channelId = $("#rr_channel").value;
    if (!channelId) return toast("اختر قناة", "err");
    if (!maps.length || !maps.every(m => m.emoji && m.roleId)) return toast("أكمل جميع الإيموجيات والرتب", "err");
    try {
      await api(`/api/guilds/${state.currentGuildId}/reaction-role`, {
        method: "POST",
        body: { channelId, title: $("#rr_title").value, description: $("#rr_desc").value, mappings: maps },
      });
      toast("تم إرسال رسالة رتب التفاعل", "ok");
      state.config = await api(`/api/guilds/${state.currentGuildId}/config`);
      handleRoute();
    } catch (e) { toast("فشل الإرسال: " + e.message, "err"); }
  };
};

// =============================================================================
// PAGE: Voice rooms
// =============================================================================
routes.voice = (cfg) => {
  const v = cfg.voice || {};
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("الغرف الصوتية", "إنشاء روم صوتي تلقائي لكل عضو ينضم للوبي")}
      <div class="card">
        <div class="form-row inline">
          <label class="switch"><input id="v_enabled" type="checkbox" ${v.enabled ? "checked" : ""}><span class="knob"></span><span class="lbl">تفعيل الغرف الصوتية التلقائية</span></label>
        </div>
        <div class="grid grid-2">
          <label class="field"><span>اللوبي (روم صوتي يدخله الأعضاء لإنشاء غرفة)</span>
            <select id="v_lobby">${channelOptions(true, v.lobbyChannelId)}</select>
            <span class="hint">يجب أن يكون روم صوتي. اختر اسمه من القائمة (لو ما ظهر، أنشئه ثم أعد التحميل).</span>
          </label>
          <label class="field"><span>الفئة (Category)</span>
            <select id="v_cat">${categoryOptions(v.categoryId)}</select>
          </label>
          <label class="field" style="grid-column:1/-1"><span>الاسم الافتراضي للغرفة</span>
            <input id="v_name" type="text" value="${escapeHtml(v.defaultName || "غرفة {user}")}">
            <span class="hint">{user} يُستبدل باسم العضو</span>
          </label>
        </div>
        <button class="btn btn-primary" id="v_save">حفظ</button>
      </div>
    </div>`;
  $("#v_save").onclick = () => saveSection("voice", {
    enabled: $("#v_enabled").checked,
    lobbyChannelId: $("#v_lobby").value,
    categoryId: $("#v_cat").value,
    defaultName: $("#v_name").value,
  });
};

// =============================================================================
// PAGE: Embed Builder
// =============================================================================
routes.embeds = (cfg) => {
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("منشئ الإيمبد", "صمّم رسالة احترافية وأرسلها لأي قناة")}
      <div class="embed-builder">
        <div class="card">
          <label class="field"><span>القناة</span><select id="e_channel">${channelOptions(false, "")}</select></label>
          <label class="field"><span>محتوى نصي قبل الإيمبد (اختياري)</span><textarea id="e_content" rows="2"></textarea></label>
          <div class="grid grid-2">
            <label class="field"><span>العنوان</span><input id="e_title" type="text" maxlength="256"></label>
            <label class="field"><span>اللون</span><input id="e_color" type="color" value="#d4a574"></label>
            <label class="field" style="grid-column:1/-1"><span>الوصف</span><textarea id="e_desc" maxlength="4000"></textarea></label>
            <label class="field"><span>صورة مصغّرة (Thumbnail)</span><input id="e_thumb" type="url"></label>
            <label class="field"><span>صورة كبيرة (Image)</span><input id="e_image" type="url"></label>
            <label class="field"><span>اسم المؤلف (Author)</span><input id="e_authorname" type="text"></label>
            <label class="field"><span>صورة المؤلف</span><input id="e_authoricon" type="url"></label>
            <label class="field"><span>نص الفوتر</span><input id="e_footer" type="text"></label>
            <label class="field"><span>صورة الفوتر</span><input id="e_footericon" type="url"></label>
            <label class="field"><span>رابط (URL)</span><input id="e_url" type="url"></label>
            <label class="field"><span class="lbl">إضافة وقت الإرسال</span>
              <label class="switch"><input id="e_ts" type="checkbox" checked><span class="knob"></span></label>
            </label>
          </div>
          <h3 style="margin:18px 0 8px;font-size:14px;color:var(--text-2)">الحقول (Fields)</h3>
          <div id="e_fields"></div>
          <button class="btn btn-sm" id="e_addfield">+ إضافة حقل</button>
          <div class="divider"></div>
          <button class="btn btn-primary btn-lg" id="e_send">إرسال للقناة</button>
        </div>

        <div class="embed-preview">
          <div class="muted" style="margin-bottom:8px">معاينة فورية</div>
          <div class="preview-msg">
            <div class="ava">B</div>
            <div class="body">
              <div class="name">DRF PRO <small>اليوم</small></div>
              <div class="preview-embed" id="pe">
                <div class="pe-author hidden" id="pe_author"></div>
                <div class="pe-title hidden" id="pe_title"></div>
                <div class="pe-desc" id="pe_desc">سيظهر الإيمبد هنا حسب ما تكتب.</div>
                <img id="pe_thumb" class="pe-thumb hidden">
                <div class="pe-fields" id="pe_fields"></div>
                <img id="pe_image" class="pe-image hidden">
                <div class="pe-foot hidden" id="pe_foot"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;

  const fieldsState = [];
  const drawFields = () => {
    const root = $("#e_fields");
    root.innerHTML = "";
    fieldsState.forEach((f, i) => {
      const row = el("div", { class: "list-row" }, []);
      row.appendChild(el("div", { class: "row-controls" }, [
        el("input", { type: "text", placeholder: "اسم الحقل", value: f.name, oninput: (e) => { f.name = e.target.value; updatePreview(); } }),
        el("input", { type: "text", placeholder: "قيمة", value: f.value, oninput: (e) => { f.value = e.target.value; updatePreview(); } }),
        el("label", { class: "switch" }, [
          el("input", { type: "checkbox", checked: f.inline ? true : null, onchange: (e) => { f.inline = e.target.checked; updatePreview(); } }),
          el("span", { class: "knob" }),
          el("span", { class: "lbl" }, "بجانب بعض"),
        ]),
        el("button", { class: "btn btn-sm btn-danger", onclick: () => { fieldsState.splice(i, 1); drawFields(); updatePreview(); } }, "حذف"),
      ]));
      root.appendChild(row);
    });
  };
  $("#e_addfield").onclick = () => { fieldsState.push({ name: "", value: "", inline: false }); drawFields(); };

  const updatePreview = () => {
    const color = $("#e_color").value;
    $("#pe").style.borderRightColor = color;
    const setOrHide = (id, val, isImg = false) => {
      const e = $(id);
      if (val) {
        e.classList.remove("hidden");
        if (isImg) e.src = val;
        else e.textContent = val;
      } else {
        e.classList.add("hidden");
      }
    };
    setOrHide("#pe_title", $("#e_title").value);
    $("#pe_desc").textContent = $("#e_desc").value || "سيظهر الإيمبد هنا حسب ما تكتب.";
    setOrHide("#pe_thumb", $("#e_thumb").value, true);
    setOrHide("#pe_image", $("#e_image").value, true);
    const author = $("#e_authorname").value;
    const authorIcon = $("#e_authoricon").value;
    const footer = $("#e_footer").value;
    const footerIcon = $("#e_footericon").value;
    const peA = $("#pe_author");
    peA.innerHTML = "";
    if (author) {
      peA.classList.remove("hidden");
      if (authorIcon) peA.appendChild(el("img", { src: authorIcon }));
      peA.appendChild(document.createTextNode(author));
    } else peA.classList.add("hidden");
    const peF = $("#pe_foot");
    peF.innerHTML = "";
    if (footer) {
      peF.classList.remove("hidden");
      if (footerIcon) peF.appendChild(el("img", { src: footerIcon }));
      peF.appendChild(document.createTextNode(footer));
    } else peF.classList.add("hidden");
    const peFields = $("#pe_fields");
    peFields.innerHTML = "";
    fieldsState.forEach(f => {
      if (!f.name && !f.value) return;
      const d = el("div", { class: "pe-field" + (f.inline ? " inline" : "") });
      d.appendChild(el("strong", {}, f.name || ""));
      d.appendChild(el("span", {}, f.value || ""));
      d.style.gridColumn = f.inline ? "auto" : "1 / -1";
      peFields.appendChild(d);
    });
    peFields.style.gridTemplateColumns = "repeat(3, 1fr)";
  };

  ["e_title", "e_desc", "e_color", "e_thumb", "e_image", "e_authorname", "e_authoricon", "e_footer", "e_footericon"]
    .forEach(id => $("#" + id).addEventListener("input", updatePreview));
  updatePreview();

  $("#e_send").onclick = async () => {
    const channelId = $("#e_channel").value;
    if (!channelId) return toast("اختر قناة", "err");
    const embed = {
      title: $("#e_title").value, description: $("#e_desc").value,
      color: $("#e_color").value, url: $("#e_url").value,
      thumbnail: $("#e_thumb").value, image: $("#e_image").value,
      author: { name: $("#e_authorname").value, icon: $("#e_authoricon").value },
      footer: { text: $("#e_footer").value, icon: $("#e_footericon").value },
      timestamp: $("#e_ts").checked,
      fields: fieldsState.filter(f => f.name && f.value),
    };
    try {
      await api(`/api/guilds/${state.currentGuildId}/embed`, {
        method: "POST", body: { channelId, content: $("#e_content").value, embed },
      });
      toast("تم إرسال الإيمبد", "ok");
    } catch (e) { toast("فشل الإرسال: " + e.message, "err"); }
  };
};

// =============================================================================
// PAGE: Sticky messages
// =============================================================================
routes.sticky = (cfg) => {
  const list = JSON.parse(JSON.stringify(cfg.sticky || []));
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("الرسائل الثابتة", "رسالة تنعاد كل ما أحد كتب في القناة")}
      <div class="card">
        <div id="st_list"></div>
        <button class="btn btn-sm" id="st_add">+ إضافة رسالة ثابتة</button>
        <div class="divider"></div>
        <button class="btn btn-primary" id="st_save">حفظ</button>
      </div>
    </div>`;
  const draw = () => {
    const root = $("#st_list");
    root.innerHTML = list.length ? "" : '<div class="muted">لا توجد رسائل ثابتة.</div>';
    list.forEach((s, i) => {
      const sel = el("select", { onchange: (e) => (s.channelId = e.target.value) });
      sel.innerHTML = channelOptions(false, s.channelId);
      const ta = el("textarea", { oninput: (e) => (s.content = e.target.value) }, s.content || "");
      root.appendChild(el("div", { class: "list-row" }, [
        el("label", { class: "field" }, [el("span", {}, "القناة"), sel]),
        el("label", { class: "field" }, [el("span", {}, "الرسالة"), ta]),
        el("div", { class: "row-actions" }, [
          el("button", { class: "btn btn-sm btn-danger", onclick: () => { list.splice(i, 1); draw(); } }, "حذف"),
        ]),
      ]));
    });
  };
  $("#st_add").onclick = () => { list.push({ channelId: "", content: "" }); draw(); };
  draw();
  $("#st_save").onclick = async () => {
    try {
      await api(`/api/guilds/${state.currentGuildId}/sticky`, { method: "POST", body: { sticky: list.filter(x => x.channelId && x.content) } });
      state.config.sticky = list;
      toast("تم الحفظ", "ok");
    } catch (e) { toast("فشل الحفظ", "err"); }
  };
};

// =============================================================================
// PAGE: Shortcuts
// =============================================================================
routes.shortcuts = (cfg) => {
  const list = JSON.parse(JSON.stringify(cfg.shortcuts || []));
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("الاختصارات", "كلمة معينة تُكتب → البوت يرد بنص محدد")}
      <div class="card">
        <div id="sc_list"></div>
        <button class="btn btn-sm" id="sc_add">+ إضافة اختصار</button>
        <div class="divider"></div>
        <button class="btn btn-primary" id="sc_save">حفظ الكل</button>
      </div>
    </div>`;
  const draw = () => {
    const root = $("#sc_list");
    root.innerHTML = list.length ? "" : '<div class="muted">لا توجد اختصارات.</div>';
    list.forEach((s, i) => {
      root.appendChild(el("div", { class: "list-row" }, [
        el("label", { class: "field" }, [
          el("span", {}, "كلمة الاستدعاء"),
          el("input", { type: "text", value: s.trigger || "", oninput: (e) => (s.trigger = e.target.value) }),
        ]),
        el("label", { class: "field" }, [
          el("span", {}, "الرد"),
          el("textarea", { oninput: (e) => (s.response = e.target.value) }, s.response || ""),
        ]),
        el("div", { class: "row-actions" }, [
          el("button", { class: "btn btn-sm btn-danger", onclick: () => { list.splice(i, 1); draw(); } }, "حذف"),
        ]),
      ]));
    });
  };
  $("#sc_add").onclick = () => { list.push({ trigger: "", response: "" }); draw(); };
  draw();
  $("#sc_save").onclick = async () => {
    try {
      await api(`/api/guilds/${state.currentGuildId}/shortcuts`, { method: "POST", body: { shortcuts: list.filter(x => x.trigger && x.response) } });
      state.config.shortcuts = list;
      toast("تم الحفظ", "ok");
    } catch (e) { toast("فشل الحفظ", "err"); }
  };
};

// =============================================================================
// PAGE: Auto Responder
// =============================================================================
routes.responder = (cfg) => {
  const list = JSON.parse(JSON.stringify(cfg.autoResponder || []));
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("الردود التلقائية", "البوت يرد عند احتواء الرسالة على كلمة، أو مطابقتها، أو نمط ريجيكس")}
      <div class="card">
        <div id="ar_list"></div>
        <button class="btn btn-sm" id="ar_add">+ إضافة رد تلقائي</button>
        <div class="divider"></div>
        <button class="btn btn-primary" id="ar_save">حفظ الكل</button>
      </div>
    </div>`;
  const draw = () => {
    const root = $("#ar_list");
    root.innerHTML = list.length ? "" : '<div class="muted">لا توجد ردود تلقائية.</div>';
    list.forEach((s, i) => {
      const modeSel = el("select", { onchange: (e) => (s.mode = e.target.value) });
      modeSel.innerHTML = `
        <option value="contains" ${s.mode === "contains" ? "selected" : ""}>يحتوي</option>
        <option value="exact" ${s.mode === "exact" ? "selected" : ""}>مطابق تماماً</option>
        <option value="regex" ${s.mode === "regex" ? "selected" : ""}>ريجيكس</option>`;
      root.appendChild(el("div", { class: "list-row" }, [
        el("label", { class: "field" }, [el("span", {}, "النص أو النمط"),
          el("input", { type: "text", value: s.match || "", oninput: (e) => (s.match = e.target.value) })]),
        el("label", { class: "field" }, [el("span", {}, "نمط المطابقة"), modeSel]),
        el("label", { class: "field" }, [el("span", {}, "الرد"),
          el("textarea", { oninput: (e) => (s.response = e.target.value) }, s.response || "")]),
        el("div", { class: "row-actions" }, [
          el("button", { class: "btn btn-sm btn-danger", onclick: () => { list.splice(i, 1); draw(); } }, "حذف"),
        ]),
      ]));
    });
  };
  $("#ar_add").onclick = () => { list.push({ match: "", mode: "contains", response: "" }); draw(); };
  draw();
  $("#ar_save").onclick = async () => {
    try {
      await api(`/api/guilds/${state.currentGuildId}/auto-responder`, { method: "POST", body: { responders: list.filter(x => x.match && x.response) } });
      state.config.autoResponder = list;
      toast("تم الحفظ", "ok");
    } catch (e) { toast("فشل الحفظ", "err"); }
  };
};

// =============================================================================
// PAGE: Social Alerts
// =============================================================================
routes.social = (cfg) => {
  const list = JSON.parse(JSON.stringify(cfg.socialAlerts || []));
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("التنبيهات الاجتماعية", "إشعار في القناة عند نزول فيديو يوتيوب أو بث تويتش")}
      <div class="card">
        <div id="so_list"></div>
        <button class="btn btn-sm" id="so_add">+ إضافة تنبيه</button>
        <div class="divider"></div>
        <button class="btn btn-primary" id="so_save">حفظ</button>
        <div class="muted" style="margin-top:14px">سيتم تفعيل المراقبة الفعلية للقنوات في تحديث قادم — الإعدادات تُحفظ الآن.</div>
      </div>
    </div>`;
  const draw = () => {
    const root = $("#so_list");
    root.innerHTML = list.length ? "" : '<div class="muted">لا توجد تنبيهات.</div>';
    list.forEach((s, i) => {
      const typeSel = el("select", { onchange: (e) => (s.type = e.target.value) });
      typeSel.innerHTML = `
        <option value="youtube" ${s.type === "youtube" ? "selected" : ""}>يوتيوب</option>
        <option value="twitch" ${s.type === "twitch" ? "selected" : ""}>تويتش</option>
        <option value="twitter" ${s.type === "twitter" ? "selected" : ""}>إكس / تويتر</option>`;
      const chSel = el("select", { onchange: (e) => (s.notifyChannelId = e.target.value) });
      chSel.innerHTML = channelOptions(false, s.notifyChannelId);
      root.appendChild(el("div", { class: "list-row" }, [
        el("label", { class: "field" }, [el("span", {}, "المنصة"), typeSel]),
        el("label", { class: "field" }, [el("span", {}, "اسم/معرّف القناة"),
          el("input", { type: "text", value: s.channel || "", oninput: (e) => (s.channel = e.target.value) })]),
        el("label", { class: "field" }, [el("span", {}, "قناة الإشعار في ديسكورد"), chSel]),
        el("div", { class: "row-actions" }, [
          el("button", { class: "btn btn-sm btn-danger", onclick: () => { list.splice(i, 1); draw(); } }, "حذف"),
        ]),
      ]));
    });
  };
  $("#so_add").onclick = () => { list.push({ type: "youtube", channel: "", notifyChannelId: "" }); draw(); };
  draw();
  $("#so_save").onclick = async () => {
    try {
      await api(`/api/guilds/${state.currentGuildId}/social-alerts`, { method: "POST", body: { alerts: list.filter(x => x.channel && x.notifyChannelId) } });
      state.config.socialAlerts = list;
      toast("تم الحفظ", "ok");
    } catch (e) { toast("فشل الحفظ", "err"); }
  };
};

// =============================================================================
// PAGE: Levels
// =============================================================================
routes.levels = (cfg) => {
  const l = cfg.levels || {};
  const rewards = JSON.parse(JSON.stringify(l.rewards || []));
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("نظام المستويات", "XP لكل رسالة + رتب جوائز عند مستوى معين")}
      <div class="card">
        <div class="form-row inline">
          <label class="switch"><input id="lv_en" type="checkbox" ${l.enabled ? "checked" : ""}><span class="knob"></span><span class="lbl">تفعيل المستويات</span></label>
        </div>
        <div class="grid grid-3">
          <label class="field"><span>XP لكل رسالة</span><input id="lv_xp" type="number" min="1" max="200" value="${l.xpPerMessage || 15}"></label>
          <label class="field"><span>التهدئة (ثانية)</span><input id="lv_cd" type="number" min="5" max="600" value="${l.cooldownSec || 60}"></label>
          <label class="field"><span>قناة الإعلان</span><select id="lv_ch">${channelOptions(false, l.announceChannelId)}</select></label>
        </div>
        <label class="field"><span>رسالة الإعلان</span>
          <input id="lv_msg" type="text" value="${escapeHtml(l.announceMessage || "")}">
          <span class="hint">المتغيرات: {user} {level}</span>
        </label>
        <h3 style="margin:14px 0 8px;font-size:14px;color:var(--text-2)">رتب الجوائز</h3>
        <div id="lv_rewards"></div>
        <button class="btn btn-sm" id="lv_addr">+ إضافة جائزة</button>
        <div class="divider"></div>
        <button class="btn btn-primary" id="lv_save">حفظ</button>
      </div>

      <div class="card">
        <div class="card-head"><h2>توب الأعضاء (XP)</h2><button class="btn btn-sm" id="lv_refresh">تحديث</button></div>
        <div id="lv_lb"><div class="muted">جاري التحميل...</div></div>
      </div>
    </div>`;
  const drawRewards = () => {
    const root = $("#lv_rewards");
    root.innerHTML = "";
    rewards.forEach((r, i) => {
      const sel = el("select", { onchange: (e) => (r.roleId = e.target.value) });
      sel.innerHTML = roleOptions(r.roleId, false);
      root.appendChild(el("div", { class: "list-row" }, [
        el("label", { class: "field" }, [el("span", {}, "المستوى"),
          el("input", { type: "number", min: 1, value: r.level || 1, oninput: (e) => (r.level = parseInt(e.target.value) || 1) })]),
        el("label", { class: "field" }, [el("span", {}, "الرتبة"), sel]),
        el("div", { class: "row-actions" }, [el("button", { class: "btn btn-sm btn-danger", onclick: () => { rewards.splice(i, 1); drawRewards(); } }, "حذف")]),
      ]));
    });
  };
  $("#lv_addr").onclick = () => { rewards.push({ level: 5, roleId: "" }); drawRewards(); };
  drawRewards();
  $("#lv_save").onclick = () => saveSection("levels", {
    enabled: $("#lv_en").checked,
    xpPerMessage: parseInt($("#lv_xp").value) || 15,
    cooldownSec: parseInt($("#lv_cd").value) || 60,
    announceChannelId: $("#lv_ch").value,
    announceMessage: $("#lv_msg").value,
    rewards: rewards.filter(r => r.roleId),
  });
  const loadLB = async () => {
    try {
      const res = await api(`/api/guilds/${state.currentGuildId}/levels`);
      $("#lv_lb").innerHTML = "";
      if (!res.leaderboard.length) { $("#lv_lb").innerHTML = '<div class="empty"><div class="ico">📊</div>لا توجد بيانات بعد. عند بدء تفاعل الأعضاء ستظهر هنا.</div>'; return; }
      res.leaderboard.forEach((u, i) => {
        const need = (u.level + 1) * 100;
        const pct = Math.min(100, ((u.xp || 0) / need) * 100);
        $("#lv_lb").appendChild(el("div", { class: "lb-row" }, [
          el("div", { class: "pos" }, "#" + (i + 1)),
          u.avatar ? el("img", { src: u.avatar }) : el("div", { class: "server-icon-fallback" }, (u.username || "?")[0]),
          el("div", { class: "meta" }, [
            el("b", {}, u.username || u.userId),
            el("span", {}, `XP: ${u.xp}`),
            el("div", { class: "bar" }, [el("div", { style: `width:${pct}%` })]),
          ]),
          el("div", { class: "val" }, "Lv " + (u.level || 0)),
        ]));
      });
    } catch (e) { $("#lv_lb").innerHTML = '<div class="muted">فشل التحميل</div>'; }
  };
  $("#lv_refresh").onclick = loadLB;
  loadLB();
};

// =============================================================================
// PAGE: DRF COINS
// =============================================================================
routes.coins = (cfg) => {
  const c = cfg.coins || {};
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("DRF COINS — اقتصاد السيرفر", "عملة سيرفرك. الأعضاء يكسبون عند الكتابة وعبر اليوميات")}
      <div class="card">
        <div class="form-row inline">
          <label class="switch"><input id="co_en" type="checkbox" ${c.enabled !== false ? "checked" : ""}><span class="knob"></span><span class="lbl">تفعيل DRF COINS</span></label>
        </div>
        <div class="grid grid-3">
          <label class="field"><span>اسم العملة</span><input id="co_name" type="text" value="${escapeHtml(c.name || "DRF COINS")}"></label>
          <label class="field"><span>رمز العملة</span><input id="co_sym" type="text" value="${escapeHtml(c.symbol || "💰")}"></label>
          <label class="field"><span>عدد المكتسبة لكل رسالة</span><input id="co_per" type="number" min="0" max="500" value="${c.perMessage || 5}"></label>
          <label class="field"><span>التهدئة بين المكتسبات (ثانية)</span><input id="co_cd" type="number" min="0" value="${c.cooldownSec || 30}"></label>
          <label class="field"><span>مبلغ اليومي</span><input id="co_daily" type="number" min="0" value="${c.dailyAmount || 100}"></label>
        </div>
        <div class="row" style="margin-top:8px">
          <button class="btn btn-primary" id="co_save">حفظ</button>
          <span class="muted">الأوامر: <code>!رصيد</code> <code>!يومي</code> <code>!توب</code></span>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2>توب الأغنياء</h2><button class="btn btn-sm" id="co_refresh">تحديث</button></div>
        <div id="co_lb"><div class="muted">جاري التحميل...</div></div>
      </div>
    </div>`;
  $("#co_save").onclick = () => saveSection("coins", {
    enabled: $("#co_en").checked,
    name: $("#co_name").value || "DRF COINS",
    symbol: $("#co_sym").value || "💰",
    perMessage: parseInt($("#co_per").value) || 0,
    cooldownSec: parseInt($("#co_cd").value) || 30,
    dailyAmount: parseInt($("#co_daily").value) || 100,
  });
  const load = async () => {
    try {
      const r = await api(`/api/guilds/${state.currentGuildId}/coins`);
      $("#co_lb").innerHTML = "";
      if (!r.leaderboard.length) { $("#co_lb").innerHTML = '<div class="empty"><div class="ico">💰</div>لا توجد بيانات بعد.</div>'; return; }
      r.leaderboard.forEach((u, i) => $("#co_lb").appendChild(el("div", { class: "lb-row" }, [
        el("div", { class: "pos" }, "#" + (i + 1)),
        u.avatar ? el("img", { src: u.avatar }) : el("div", { class: "server-icon-fallback" }, (u.username || "?")[0]),
        el("div", { class: "meta" }, [el("b", {}, u.username || u.userId), el("span", {}, "DRF COINS")]),
        el("div", { class: "val" }, (u.coins || 0).toLocaleString("ar-EG")),
      ])));
    } catch (e) { $("#co_lb").innerHTML = '<div class="muted">فشل التحميل</div>'; }
  };
  $("#co_refresh").onclick = load;
  load();
};

// =============================================================================
// PAGE: Fun
// =============================================================================
routes.fun = (cfg) => {
  const f = cfg.fun || {};
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("الترفيه", "أوامر مرحة للأعضاء")}
      <div class="card">
        <div class="form-row inline">
          <label class="switch"><input id="f_en" type="checkbox" ${f.enabled ? "checked" : ""}><span class="knob"></span><span class="lbl">تفعيل أوامر الترفيه</span></label>
        </div>
        <div class="grid grid-2">
          <label class="form-row inline"><span>كرة الإجابات السحرية (!كرة / !8ball)</span>
            <label class="switch"><input id="f_8" type="checkbox" ${f.eightBall ? "checked" : ""}><span class="knob"></span></label>
          </label>
          <label class="form-row inline"><span>النكت (!نكتة / !joke)</span>
            <label class="switch"><input id="f_j" type="checkbox" ${f.jokes ? "checked" : ""}><span class="knob"></span></label>
          </label>
          <label class="form-row inline"><span>الميمز (قريباً)</span>
            <label class="switch"><input id="f_m" type="checkbox" ${f.memes ? "checked" : ""}><span class="knob"></span></label>
          </label>
          <label class="form-row inline"><span>GIF (قريباً)</span>
            <label class="switch"><input id="f_g" type="checkbox" ${f.gif ? "checked" : ""}><span class="knob"></span></label>
          </label>
        </div>
        <button class="btn btn-primary" id="f_save">حفظ</button>
      </div>
    </div>`;
  $("#f_save").onclick = () => saveSection("fun", {
    enabled: $("#f_en").checked,
    eightBall: $("#f_8").checked,
    jokes: $("#f_j").checked,
    memes: $("#f_m").checked,
    gif: $("#f_g").checked,
  });
};

// =============================================================================
// PAGE: Music
// =============================================================================
routes.music = (cfg) => {
  const m = cfg.music || {};
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("الموسيقى", "إعدادات نظام الموسيقى")}
      <div class="contact-banner">ميزة الموسيقى متوفرة في خطة <strong>البريميوم</strong>. للتفعيل تواصل: <strong>${escapeHtml(state.ownerContact)}</strong></div>
      <div class="card">
        <div class="form-row inline">
          <label class="switch"><input id="m_en" type="checkbox" ${m.enabled ? "checked" : ""}><span class="knob"></span><span class="lbl">تفعيل الموسيقى (يحتاج بريميوم)</span></label>
        </div>
        <div class="grid grid-2">
          <label class="field"><span>قناة أوامر الموسيقى</span><select id="m_ch">${channelOptions(false, m.channelId)}</select></label>
          <label class="field"><span>رتبة DJ (تحكم بالتشغيل)</span><select id="m_dj">${roleOptions(m.djRoleId)}</select></label>
          <label class="field"><span>أقصى عدد في القائمة</span><input id="m_q" type="number" min="10" max="500" value="${m.maxQueue || 50}"></label>
        </div>
        <button class="btn btn-primary" id="m_save">حفظ</button>
      </div>
    </div>`;
  $("#m_save").onclick = () => saveSection("music", {
    enabled: $("#m_en").checked,
    channelId: $("#m_ch").value,
    djRoleId: $("#m_dj").value,
    maxQueue: parseInt($("#m_q").value) || 50,
  });
};

// =============================================================================
// PAGE: Moderation
// =============================================================================
routes.moderation = (cfg) => {
  const m = cfg.moderation || {};
  const bw = (m.badwords || []).join(", ");
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("الحماية والإدارة", "حماية ضد السبام، الروابط، الكابيتال، الكلمات المحظورة، والمنشنات")}
      <div class="card">
        <div class="grid grid-2">
          <label class="form-row inline"><span class="lbl">منع السبام</span>
            <label class="switch"><input id="md_sp" type="checkbox" ${m.antiSpam ? "checked" : ""}><span class="knob"></span></label>
          </label>
          <label class="form-row inline"><span class="lbl">منع الروابط</span>
            <label class="switch"><input id="md_lk" type="checkbox" ${m.antiLink ? "checked" : ""}><span class="knob"></span></label>
          </label>
          <label class="form-row inline"><span class="lbl">منع دعوات ديسكورد</span>
            <label class="switch"><input id="md_in" type="checkbox" ${m.antiInvite ? "checked" : ""}><span class="knob"></span></label>
          </label>
          <label class="form-row inline"><span class="lbl">منع الكتابة بأحرف كبيرة</span>
            <label class="switch"><input id="md_cap" type="checkbox" ${m.antiCaps ? "checked" : ""}><span class="knob"></span></label>
          </label>
          <label class="form-row inline"><span class="lbl">منع الكلمات المحظورة</span>
            <label class="switch"><input id="md_bw" type="checkbox" ${m.antiBadwords ? "checked" : ""}><span class="knob"></span></label>
          </label>
        </div>
        <label class="field"><span>الكلمات المحظورة (افصل بفواصل)</span>
          <input id="md_words" type="text" value="${escapeHtml(bw)}">
        </label>
        <div class="grid grid-2">
          <label class="field"><span>أقصى عدد منشنات في رسالة</span>
            <input id="md_men" type="number" min="1" max="50" value="${m.maxMentions || 5}">
          </label>
          <label class="field"><span>قناة سجل الحماية</span>
            <select id="md_log">${channelOptions(false, m.logChannelId)}</select>
          </label>
          <label class="field"><span>رتبة الميوت</span>
            <select id="md_mute">${roleOptions(m.muteRoleId)}</select>
          </label>
        </div>
        <button class="btn btn-primary" id="md_save">حفظ</button>
      </div>

      <div class="card">
        <div class="card-head"><h2>إجراءات سريعة على عضو</h2></div>
        <div class="grid grid-3">
          <label class="field"><span>معرّف العضو (User ID)</span><input id="ma_uid" type="text" placeholder="123456789012345678"></label>
          <label class="field"><span>السبب</span><input id="ma_reason" type="text" placeholder="اختياري"></label>
          <label class="field"><span>—</span>
            <div class="row">
              <button class="btn btn-sm" onclick="window.modAction('warn')">تحذير</button>
              <button class="btn btn-sm" onclick="window.modAction('kick')">طرد</button>
              <button class="btn btn-sm btn-danger" onclick="window.modAction('ban')">حظر</button>
              <button class="btn btn-sm" onclick="window.modAction('unban')">رفع حظر</button>
            </div>
          </label>
        </div>
      </div>
    </div>`;
  $("#md_save").onclick = () => {
    const words = $("#md_words").value.split(",").map(s => s.trim()).filter(Boolean);
    saveSection("moderation", {
      antiSpam: $("#md_sp").checked, antiLink: $("#md_lk").checked,
      antiInvite: $("#md_in").checked, antiCaps: $("#md_cap").checked,
      antiBadwords: $("#md_bw").checked, badwords: words,
      maxMentions: parseInt($("#md_men").value) || 5,
      logChannelId: $("#md_log").value, muteRoleId: $("#md_mute").value,
    });
  };
  window.modAction = async (action) => {
    const userId = $("#ma_uid").value.trim();
    const reason = $("#ma_reason").value.trim();
    if (!userId) return toast("اكتب معرّف العضو", "err");
    try {
      await api(`/api/guilds/${state.currentGuildId}/moderate/${action}`, { method: "POST", body: { userId, reason } });
      toast("تم تنفيذ الإجراء", "ok");
    } catch (e) { toast("فشل: " + e.message, "err"); }
  };
};

// =============================================================================
// PAGE: Tickets
// =============================================================================
routes.tickets = (cfg) => {
  const t = cfg.tickets || {};
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("نظام التذاكر", "أنشئ بانل تذاكر، الأعضاء يضغطون الزر فيُنشأ روم خاص لهم")}
      <div class="card">
        <div class="form-row inline">
          <label class="switch"><input id="tk_en" type="checkbox" ${t.enabled ? "checked" : ""}><span class="knob"></span><span class="lbl">تفعيل التذاكر</span></label>
        </div>
        <div class="grid grid-2">
          <label class="field"><span>فئة التذاكر (Category)</span><select id="tk_cat">${categoryOptions(t.categoryId)}</select></label>
          <label class="field"><span>رتبة الدعم</span><select id="tk_role">${roleOptions(t.supportRoleId)}</select></label>
          <label class="field"><span>قناة سجل التذاكر</span><select id="tk_log">${channelOptions(false, t.logChannelId)}</select></label>
          <label class="field"><span>لون الزر</span>
            <select id="tk_btncolor">
              <option value="primary" ${t.buttonColor === "primary" ? "selected" : ""}>أزرق</option>
              <option value="success" ${t.buttonColor === "success" ? "selected" : ""}>أخضر</option>
              <option value="danger" ${t.buttonColor === "danger" ? "selected" : ""}>أحمر</option>
              <option value="secondary" ${t.buttonColor === "secondary" ? "selected" : ""}>رمادي</option>
            </select>
          </label>
          <label class="field"><span>عنوان البانل</span><input id="tk_title" type="text" value="${escapeHtml(t.panelTitle || "")}"></label>
          <label class="field"><span>نص الزر</span><input id="tk_btn" type="text" value="${escapeHtml(t.buttonLabel || "")}"></label>
          <label class="field" style="grid-column:1/-1"><span>وصف البانل</span><textarea id="tk_desc">${escapeHtml(t.panelDescription || "")}</textarea></label>
          <label class="field" style="grid-column:1/-1"><span>رسالة الترحيب داخل التذكرة</span><textarea id="tk_welcome">${escapeHtml(t.welcomeMessage || "")}</textarea>
            <span class="hint">{user} يُستبدل بالعضو</span>
          </label>
        </div>
        <div class="row">
          <button class="btn btn-primary" id="tk_save">حفظ الإعدادات</button>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2>إرسال البانل لقناة</h2></div>
        <div class="grid grid-2">
          <label class="field"><span>القناة</span><select id="tk_panelch">${channelOptions(false, "")}</select></label>
        </div>
        <button class="btn btn-gold" id="tk_panel">إرسال بانل التذاكر</button>
        <div class="muted" style="margin-top:8px">احفظ الإعدادات أولاً ثم أرسل البانل.</div>
      </div>
    </div>`;
  $("#tk_save").onclick = () => saveSection("tickets", {
    enabled: $("#tk_en").checked,
    categoryId: $("#tk_cat").value, supportRoleId: $("#tk_role").value,
    logChannelId: $("#tk_log").value, buttonColor: $("#tk_btncolor").value,
    panelTitle: $("#tk_title").value, buttonLabel: $("#tk_btn").value,
    panelDescription: $("#tk_desc").value, welcomeMessage: $("#tk_welcome").value,
  });
  $("#tk_panel").onclick = async () => {
    const channelId = $("#tk_panelch").value;
    if (!channelId) return toast("اختر القناة", "err");
    try {
      await api(`/api/guilds/${state.currentGuildId}/tickets/panel`, { method: "POST", body: { channelId } });
      toast("تم إرسال البانل", "ok");
    } catch (e) { toast("فشل الإرسال: " + e.message, "err"); }
  };
};

// =============================================================================
// PAGE: Logs
// =============================================================================
routes.logs = (cfg) => {
  const l = cfg.logs || {};
  const ev = l.events || {};
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("السجلات", "سجل لكل ما يصير في السيرفر — رسائل، أعضاء، رتب، قنوات")}
      <div class="card">
        <div class="form-row inline">
          <label class="switch"><input id="lg_en" type="checkbox" ${l.enabled ? "checked" : ""}><span class="knob"></span><span class="lbl">تفعيل السجلات</span></label>
        </div>
        <label class="field"><span>قناة السجلات</span><select id="lg_ch">${channelOptions(false, l.channelId)}</select></label>
        <h3 style="margin:12px 0 6px;font-size:14px;color:var(--text-2)">الأحداث المسجّلة</h3>
        <div class="grid grid-2">
          ${[
            ["messageDelete", "حذف الرسائل"],
            ["messageEdit", "تعديل الرسائل"],
            ["memberJoin", "دخول عضو"],
            ["memberLeave", "خروج عضو"],
            ["roleAdd", "إضافة رتبة لعضو"],
            ["roleRemove", "إزالة رتبة من عضو"],
            ["channelCreate", "إنشاء قناة"],
            ["channelDelete", "حذف قناة"],
            ["nicknameChange", "تغيير الاسم"],
          ].map(([k, label]) => `
            <label class="form-row inline">
              <span class="lbl">${label}</span>
              <label class="switch"><input data-ev="${k}" type="checkbox" ${ev[k] ? "checked" : ""}><span class="knob"></span></label>
            </label>`).join("")}
        </div>
        <button class="btn btn-primary" id="lg_save">حفظ</button>
      </div>
    </div>`;
  $("#lg_save").onclick = () => {
    const events = {};
    $$("[data-ev]").forEach(i => events[i.dataset.ev] = i.checked);
    saveSection("logs", { enabled: $("#lg_en").checked, channelId: $("#lg_ch").value, events });
  };
};

// =============================================================================
// PAGE: Commands
// =============================================================================
routes.commands = (cfg) => {
  const list = ["balance", "level", "top", "daily", "help"];
  const disabled = new Set((cfg.commands && cfg.commands.disabled) || []);
  $("#content").innerHTML = `
    <div class="page">
      ${pageHead("الأوامر", "تشغيل/إيقاف الأوامر الجاهزة")}
      <div class="card">
        ${list.map(cmd => `
          <label class="form-row inline" style="padding:10px 0;border-bottom:1px solid var(--line)">
            <span><code>!${cmd}</code></span>
            <label class="switch"><input data-cmd="${cmd}" type="checkbox" ${disabled.has(cmd) ? "" : "checked"}><span class="knob"></span><span class="lbl">${disabled.has(cmd) ? "متوقف" : "مفعّل"}</span></label>
          </label>`).join("")}
        <div class="row" style="margin-top:12px"><button class="btn btn-primary" id="cm_save">حفظ</button></div>
      </div>
    </div>`;
  $("#cm_save").onclick = async () => {
    const off = [];
    $$("[data-cmd]").forEach(i => { if (!i.checked) off.push(i.dataset.cmd); });
    try {
      await api(`/api/guilds/${state.currentGuildId}/commands`, { method: "POST", body: { disabled: off } });
      state.config.commands = { disabled: off };
      toast("تم الحفظ", "ok");
    } catch (e) { toast("فشل الحفظ", "err"); }
  };
};

// =============================================================================
// PAGE: Premium
// =============================================================================
routes.premium = async () => {
  $("#content").innerHTML = `<div class="muted">جاري التحميل...</div>`;
  try {
    const p = await api(`/api/premium/${state.currentGuildId}`);
    $("#content").innerHTML = `
      <div class="page">
        ${pageHead("بريميوم DRF PRO", "افتح كل المزايا بدون قيود")}
        ${p.active ? `<div class="contact-banner" style="border-color:var(--success);background:rgba(111,168,111,0.08)">سيرفرك مفعّل بريميوم.</div>` : `
          <div class="contact-banner">
            للاشتراك في البريميوم تواصل مباشرة على ديسكورد:
            <div style="margin-top:6px"><strong>${escapeHtml(p.contact)}</strong></div>
          </div>`}
        <div class="prem-grid">
          ${p.plans.map(pl => `
            <div class="prem-card ${pl.recommended ? "recommended" : ""}">
              <h3>${escapeHtml(pl.name)}</h3>
              <div class="prem-price">${escapeHtml(pl.price)}</div>
              <div class="prem-period">${escapeHtml(pl.period)}</div>
              <ul class="prem-features">
                ${pl.features.map(f => `<li>${escapeHtml(f)}</li>`).join("")}
              </ul>
              <button class="btn btn-gold btn-lg" onclick="window.openPremiumContact()">تواصل للاشتراك</button>
            </div>`).join("")}
        </div>
      </div>`;
    window.openPremiumContact = () => modal({
      title: "تواصل للاشتراك في البريميوم",
      body: `<p>للاشتراك تواصل معنا مباشرة على ديسكورد. اذكر اسم سيرفرك ومعرّفه:</p>
             <p style="text-align:center;font-size:24px;color:var(--gold-2);font-family:Amiri,serif;margin:18px 0;"><strong>${escapeHtml(p.contact)}</strong></p>
             <p class="muted" style="text-align:center">معرّف سيرفرك: <code>${state.currentGuildId}</code></p>`,
      footer: [el("button", { class: "btn btn-primary", onclick: closeModal }, "تمام")],
    });
  } catch (e) { toast("فشل التحميل", "err"); }
};

// --------------- Start ---------------
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
