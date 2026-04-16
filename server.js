const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const SQLiteStoreFactory = require("connect-sqlite3");

const app = express();
const db = new Database("crm.db");
const SQLiteStore = SQLiteStoreFactory(session);

const ROLES = {
  SELLER: "SELLER",
  MANAGER: "MANAGER",
};

const LEAD_STATUSES = [
  "NÃO QUALIFICADO",
  "QUENTE",
  "MORNO",
  "LIGAR DEPOIS",
  "ENVIAR PROPOSTA",
];

app.use(express.urlencoded({ extended: false }));
app.use(
  session({
    store: new SQLiteStore({ db: "sessions.db" }),
    secret: "simple-crm-secret",
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 8 },
  })
);

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      user_role TEXT NOT NULL CHECK (user_role IN ('SELLER', 'MANAGER'))
    );

    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      organization TEXT NOT NULL,
      course TEXT NOT NULL,
      owner_id INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('NOT_QUALIFIED', 'HOT', 'WARM', 'SEND_PROPOSAL')),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(owner_id) REFERENCES users(id)
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS leads_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      organization TEXT NOT NULL,
      course TEXT NOT NULL,
      owner_id INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('NÃO QUALIFICADO', 'QUENTE', 'MORNO', 'LIGAR DEPOIS', 'ENVIAR PROPOSTA')),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(owner_id) REFERENCES users(id)
    );
  `);

  const oldLeads = db.prepare("SELECT * FROM leads").all();
  db.exec("DELETE FROM leads_new");
  const insertLead = db.prepare(`
    INSERT INTO leads_new (id, name, phone, organization, course, owner_id, status, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const mapStatus = (status) => {
    if (status === "NOT_QUALIFIED") return "NÃO QUALIFICADO";
    if (status === "HOT") return "QUENTE";
    if (status === "WARM") return "MORNO";
    if (status === "SEND_PROPOSAL") return "ENVIAR PROPOSTA";
    if (status === "LIGAR DEPOIS") return "LIGAR DEPOIS";
    if (status === "NÃO QUALIFICADO") return "NÃO QUALIFICADO";
    if (status === "QUENTE") return "QUENTE";
    if (status === "MORNO") return "MORNO";
    if (status === "ENVIAR PROPOSTA") return "ENVIAR PROPOSTA";
    return "MORNO";
  };
  for (const lead of oldLeads) {
    insertLead.run(
      lead.id,
      lead.name,
      lead.phone,
      lead.organization,
      lead.course,
      lead.owner_id,
      mapStatus(lead.status),
      lead.notes || "",
      lead.created_at,
      lead.updated_at
    );
  }

  db.exec("DROP TABLE leads");
  db.exec("ALTER TABLE leads_new RENAME TO leads");

  const existingUsers = db.prepare("SELECT COUNT(*) AS total FROM users").get().total;
  if (existingUsers === 0) {
    const insertUser = db.prepare(
      "INSERT INTO users (name, email, password_hash, user_role) VALUES (?, ?, ?, ?)"
    );
    insertUser.run("Vendedor", "seller@crm.local", bcrypt.hashSync("123456", 10), ROLES.SELLER);
    insertUser.run("Gerente", "manager@crm.local", bcrypt.hashSync("123456", 10), ROLES.MANAGER);
  }
}

function getCurrentUser(req) {
  if (!req.session.userId) return null;
  return db.prepare("SELECT id, name, email, user_role FROM users WHERE id = ?").get(req.session.userId);
}

function authRequired(req, res, next) {
  const user = getCurrentUser(req);
  if (!user) return res.redirect("/login");
  req.user = user;
  return next();
}

function roleRequired(role) {
  return (req, res, next) => {
    if (!req.user || req.user.user_role !== role) return res.status(403).send(renderForbidden(req.user));
    return next();
  };
}

function esc(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function statusClass(status) {
  switch (status) {
    case "NÃO QUALIFICADO":
      return "badge-gray";
    case "QUENTE":
      return "badge-red";
    case "MORNO":
      return "badge-orange";
    case "LIGAR DEPOIS":
      return "badge-purple";
    case "ENVIAR PROPOSTA":
      return "badge-blue";
    default:
      return "badge-gray";
  }
}

function normalizePhone(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  if (!digits) return null;
  const withCountry = digits.startsWith("55") ? digits : `55${digits}`;
  return withCountry;
}

function buildWhatsAppLink(lead) {
  const normalized = normalizePhone(lead.phone);
  if (!normalized) return null;
  const message = `Olá ${lead.name}, tudo bem? Estou entrando em contato sobre o curso ${lead.course}. Podemos conversar?`;
  const encodedMessage = encodeURIComponent(message);
  return `https://wa.me/${normalized}?text=${encodedMessage}`;
}

function displayRole(role) {
  if (role === ROLES.SELLER) return "Vendedor";
  if (role === ROLES.MANAGER) return "Gerente";
  return role;
}

function displayUserLabel(user) {
  if (!user) return "";
  return user.name;
}

function renderLayout(user, title, content) {
  const links = user
    ? user.user_role === ROLES.SELLER
      ? `
        <a href="/">Painel</a>
        <a href="/leads">Leads</a>
        <a href="/kanban">Kanban</a>
      `
      : `
        <a href="/">Painel</a>
        <a href="/proposals-received">Propostas Recebidas</a>
      `
    : "";

  return `
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${esc(title)}</title>
        <style>
          :root {
            --bg: #f4f7fb;
            --surface: #ffffff;
            --surface-soft: #f8fbff;
            --text: #0f172a;
            --muted: #64748b;
            --border: #e5eaf3;
            --primary: #316dff;
            --secondary: #64748b;
            --danger: #dc3c4a;
            --header-bg: linear-gradient(180deg, #0f1f3d 0%, #0b1730 100%);
            --header-link: #d7e5ff;
            --header-link-hover: rgba(255, 255, 255, 0.1);
            --ring: rgba(49, 109, 255, 0.2);
            --shadow-sm: 0 8px 24px rgba(15, 23, 42, 0.06);
            --shadow-md: 0 18px 40px rgba(15, 23, 42, 0.1);
          }
          * { box-sizing: border-box; }
          body { font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 0; background: radial-gradient(circle at top, #fbfcff 0%, var(--bg) 42%); color: var(--text); line-height: 1.5; }
          .app-shell { max-width: 1120px; margin: 0 auto; padding: 0 20px 36px; }
          header { background: var(--header-bg); color: #fff; padding: 16px 0; margin-bottom: 28px; box-shadow: 0 14px 30px rgba(6, 17, 39, 0.22); }
          .header-inner { max-width: 1120px; margin: 0 auto; padding: 0 20px; display: flex; justify-content: space-between; align-items: center; gap: 18px; }
          .brand { display: flex; align-items: center; gap: 12px; }
          .brand-mark { width: 38px; height: 38px; border-radius: 12px; background: linear-gradient(135deg, #4f8cff, #8b5cf6); box-shadow: inset 0 1px 0 rgba(255,255,255,0.35); }
          .brand-title { font-size: 16px; font-weight: 700; letter-spacing: -0.01em; }
          .brand-subtitle { color: rgba(255,255,255,0.72); font-size: 12px; margin-top: 2px; }
          .header-actions { display: flex; align-items: center; gap: 12px; }
          nav { display: inline-flex; gap: 8px; margin-right: 4px; padding: 4px; border-radius: 14px; background: rgba(255, 255, 255, 0.05); }
          nav a { color: var(--header-link); text-decoration: none; padding: 9px 14px; border-radius: 10px; font-size: 13px; font-weight: 600; letter-spacing: 0.01em; transition: background-color 140ms ease, color 140ms ease, transform 140ms ease; }
          nav a:hover { background: var(--header-link-hover); color: #fff; }
          main { background: var(--surface); border-radius: 18px; padding: 28px; box-shadow: var(--shadow-md); border: 1px solid var(--border); }
          h1, h2, h3 { margin-top: 0; }
          h1 { margin-bottom: 8px; font-size: 30px; letter-spacing: -0.03em; line-height: 1.1; }
          h2 { margin-bottom: 14px; font-size: 18px; letter-spacing: -0.02em; line-height: 1.2; }
          h3 { font-size: 15px; letter-spacing: -0.01em; }
          p { margin: 0; }
          .page-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 22px; }
          .page-subtitle { color: var(--muted); font-size: 14px; margin-top: 6px; }
          .section-stack > * + * { margin-top: 18px; }
          .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 16px; }
          .form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; }
          .field-full { grid-column: 1 / -1; }
          .card { border: 1px solid var(--border); border-radius: 16px; padding: 18px; background: #fff; box-shadow: var(--shadow-sm); }
          .card-soft { background: linear-gradient(180deg, #ffffff 0%, #fbfdff 100%); }
          .stats-card { padding: 20px; }
          .stats-label { color: var(--muted); font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; margin-bottom: 12px; }
          .stats-value { font-size: 34px; line-height: 1; font-weight: 700; letter-spacing: -0.04em; margin-bottom: 8px; }
          .stats-helper { color: var(--muted); font-size: 13px; }
          .kanban { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; align-items: start; }
          .kanban-col { border: 1px solid var(--border); border-radius: 16px; padding: 14px; background: linear-gradient(180deg, #fbfdff 0%, #f7faff 100%); min-height: 260px; box-shadow: var(--shadow-sm); }
          .kanban-col-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
          .kanban-count { min-width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; background: #fff; border: 1px solid var(--border); color: var(--muted); font-size: 12px; font-weight: 700; }
          .kanban-list { display: grid; gap: 12px; }
          .kanban-item { border: 1px solid var(--border); border-radius: 14px; background: #fff; padding: 14px; box-shadow: 0 8px 18px rgba(15, 23, 42, 0.05); }
          .kanban-item-title { font-weight: 700; font-size: 14px; margin-bottom: 6px; }
          .kanban-item-meta { color: var(--muted); font-size: 13px; margin-bottom: 10px; }
          .table-wrap { overflow-x: hidden; border: 1px solid var(--border); border-radius: 16px; width: 100%; background: #fff; box-shadow: var(--shadow-sm); }
          table { width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; }
          th, td { border-bottom: 1px solid #edf2f7; padding: 16px 14px; text-align: left; vertical-align: middle; line-height: 1.42; font-size: 13px; }
          th { background: #f8fafc; font-size: 11px; color: #526075; letter-spacing: 0.08em; font-weight: 700; text-transform: uppercase; }
          td { color: #1f2c42; font-weight: 500; }
          tbody tr:hover { background: #f9fbff; transition: background-color 120ms ease; }
          form.inline { display: inline; }
          input, select, textarea { width: 100%; padding: 11px 12px; margin: 6px 0 10px; border: 1px solid #d6deeb; border-radius: 12px; background: #fff; color: #1f2c42; transition: border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease; }
          input:focus, select:focus, textarea:focus { outline: none; border-color: #7ea3ff; box-shadow: 0 0 0 4px var(--ring); }
          label { display: block; font-size: 12px; color: #425169; font-weight: 700; letter-spacing: 0.02em; margin-bottom: 2px; }
          textarea { min-height: 88px; resize: vertical; }
          .btn { color: #fff; border: none; padding: 9px 14px; border-radius: 12px; cursor: pointer; font-weight: 600; font-size: 12px; text-decoration: none; display: inline-block; transition: transform 120ms ease, filter 120ms ease, box-shadow 120ms ease; box-shadow: 0 8px 16px rgba(15, 23, 42, 0.12); }
          .btn:hover { filter: brightness(0.98); transform: translateY(-1px); box-shadow: 0 12px 20px rgba(15, 23, 42, 0.14); }
          .btn-primary { background: var(--primary); }
          .btn-secondary { background: var(--secondary); }
          .btn-danger { background: var(--danger); }
          .btn + .btn { margin-left: 6px; }
          .btn-ghost { background: #e1f7eb; color: #047857; box-shadow: none; }
          .action-group { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
          .badge { display: inline-flex; align-items: center; padding: 6px 12px; border-radius: 999px; font-size: 11px; font-weight: 700; margin-bottom: 10px; letter-spacing: 0.01em; }
          .badge-gray { background: #eef2f7; color: #475569; }
          .badge-red { background: #feecef; color: #b42335; }
          .badge-orange { background: #fff1e5; color: #b45309; }
          .badge-purple { background: #f1edff; color: #6d28d9; }
          .badge-blue { background: #e9f0ff; color: #2452c6; }
          .status-cell { min-width: 170px; }
          .status-form { display: grid; gap: 6px; }
          .notes-col { max-width: 190px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
          .muted { color: var(--muted); font-size: 13px; }
          .danger { color: #b91c1c; }
          .login-shell { max-width: 460px; margin: 40px auto 10px; }
          .login-card { padding: 24px; }
          .login-card form { margin-top: 18px; }
          .table-title-row { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 14px; }
          .filters-bar { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px 14px; margin-bottom: 16px; }
          .filters-group { display: flex; flex-wrap: wrap; gap: 10px 14px; }
          .filters-bar .field { min-width: 180px; }
          @media (max-width: 960px) {
            .kanban { grid-template-columns: 1fr 1fr; }
            .page-head { flex-direction: column; align-items: flex-start; }
          }
          @media (max-width: 680px) {
            .form-grid { grid-template-columns: 1fr; }
            .kanban { grid-template-columns: 1fr; }
            .app-shell { padding: 0 12px 20px; }
            .header-inner { padding: 0 12px; }
            .header-actions { width: 100%; flex-direction: column; align-items: stretch; }
            nav { width: 100%; justify-content: center; }
            main { padding: 18px; }
            .table-wrap { overflow-x: auto; }
            table { min-width: 840px; }
          }
        </style>
      </head>
      <body>
        <header>
          <div class="header-inner">
            <div class="brand">
              <div class="brand-mark"></div>
              <div>
                <div class="brand-title">CRM ONE</div>
                <div class="brand-subtitle">${user ? `${esc(displayUserLabel(user))}` : "Painel comercial"}</div>
              </div>
            </div>
            <div class="header-actions">
              <nav>${links}</nav>
              ${user ? `<form class="inline" method="POST" action="/logout"><button class="btn btn-secondary">Sair</button></form>` : ""}
            </div>
          </div>
        </header>
        <div class="app-shell">
          <main>${content}</main>
        </div>
      </body>
    </html>
  `;
}

function renderForbidden(user) {
  return renderLayout(user, "Acesso negado", "<h1>403</h1><p>Você não tem permissão para acessar esta página.</p>");
}

app.get("/login", (req, res) => {
  if (getCurrentUser(req)) return res.redirect("/");
  return res.send(
    renderLayout(
      null,
      "Entrar",
      `
      <div class="login-shell">
        <div class="card card-soft login-card">
          <div class="page-head">
            <div>
              <h1>Entrar</h1>
              <p class="page-subtitle">Acesse seu painel comercial com um visual mais claro e organizado.</p>
            </div>
          </div>
          <p class="muted">Usuários de teste: seller@crm.local / 123456 e manager@crm.local / 123456</p>
          <form method="POST" action="/login">
            <label>E-mail</label>
            <input name="email" type="email" required />
            <label>Senha</label>
            <input name="password" type="password" required />
            <button class="btn btn-primary" type="submit">Entrar</button>
          </form>
        </div>
      </div>
    `
    )
  );
});

app.post("/login", (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).send(
      renderLayout(
        null,
        "Entrar",
        `
        <div class="login-shell">
          <div class="card card-soft login-card">
            <div class="page-head">
              <div>
                <h1>Entrar</h1>
                <p class="page-subtitle">Acesse seu painel comercial com um visual mais claro e organizado.</p>
              </div>
            </div>
            <p class="danger">Credenciais inválidas.</p>
            <form method="POST" action="/login">
              <label>E-mail</label>
              <input name="email" type="email" required />
              <label>Senha</label>
              <input name="password" type="password" required />
              <button class="btn btn-primary" type="submit">Entrar</button>
            </form>
          </div>
        </div>
      `
      )
    );
  }
  req.session.userId = user.id;
  return res.redirect("/");
});

app.post("/logout", (req, res) => {
  req.session.destroy(() => {
    res.redirect("/login");
  });
});

app.get("/", authRequired, (req, res) => {
  if (req.user.user_role === ROLES.SELLER) {
    const stats = db
      .prepare(
        `
      SELECT status, COUNT(*) AS total
      FROM leads
      WHERE owner_id = ?
      GROUP BY status
    `
      )
      .all(req.user.id);
    const total = db.prepare("SELECT COUNT(*) AS total FROM leads WHERE owner_id = ?").get(req.user.id).total;
    const cards = LEAD_STATUSES.map((status) => {
      const hit = stats.find((s) => s.status === status);
      return `<div class="card stats-card"><div class="stats-label">${status}</div><div class="stats-value">${hit ? hit.total : 0}</div><div class="stats-helper">Leads nesta etapa</div></div>`;
    }).join("");
    return res.send(
      renderLayout(
        req.user,
        "Painel",
        `<div class="section-stack"><div class="page-head"><div><h1>Painel</h1><p class="page-subtitle">Acompanhe rapidamente o volume e a distribuição dos seus leads.</p></div></div><div class="card stats-card"><div class="stats-label">Total de Leads</div><div class="stats-value">${total}</div><div class="stats-helper">Visão geral da sua carteira atual</div></div><div class="grid">${cards}</div></div>`
      )
    );
  }

  const totals = db.prepare("SELECT COUNT(*) AS total FROM leads").get().total;
  const proposals = db.prepare("SELECT COUNT(*) AS total FROM leads WHERE status = 'ENVIAR PROPOSTA'").get().total;
  return res.send(
    renderLayout(
      req.user,
      "Painel",
      `<div class="section-stack"><div class="page-head"><div><h1>Painel</h1><p class="page-subtitle">Resumo executivo do pipeline comercial e das propostas recebidas.</p></div></div><div class="grid"><div class="card stats-card"><div class="stats-label">Todos os Leads</div><div class="stats-value">${totals}</div><div class="stats-helper">Base total acompanhada pelo time</div></div><div class="card stats-card"><div class="stats-label">Propostas Recebidas</div><div class="stats-value">${proposals}</div><div class="stats-helper">Leads aguardando análise gerencial</div></div></div></div>`
    )
  );
});

app.get("/leads", authRequired, roleRequired(ROLES.SELLER), (req, res) => {
  const editId = Number(req.query.edit || 0);
  const searchCourse = (req.query.search || "").toString().trim();
  const statusFilter = (req.query.statusFilter || "").toString().trim();

  const where = ["l.owner_id = ?"];
  const params = [req.user.id];

  if (statusFilter && LEAD_STATUSES.includes(statusFilter)) {
    where.push("l.status = ?");
    params.push(statusFilter);
  }

  if (searchCourse) {
    where.push("LOWER(l.course) LIKE ?");
    params.push(`%${searchCourse.toLowerCase()}%`);
  }

  const leads = db
    .prepare(
      `
    SELECT l.*, u.name AS owner_name
    FROM leads l
    JOIN users u ON u.id = l.owner_id
    WHERE ${where.join(" AND ")}
    ORDER BY l.updated_at DESC
  `
    )
    .all(...params);

  const leadToEdit = leads.find((lead) => lead.id === editId);

  const rows = leads
    .map(
      (lead) => {
        const waLink = buildWhatsAppLink(lead);
        return `
    <tr>
      <td>${esc(lead.name)}</td>
      <td>${esc(lead.phone)}</td>
      <td>${esc(lead.organization)}</td>
      <td>${esc(lead.course)}</td>
      <td>${esc(lead.owner_name)}</td>
      <td class="status-cell">
        <form method="POST" action="/leads/${lead.id}/status">
          <span class="badge ${statusClass(lead.status)}">${esc(lead.status)}</span>
          <select name="status">
            ${LEAD_STATUSES.map((s) => `<option ${s === lead.status ? "selected" : ""} value="${s}">${s}</option>`).join("")}
          </select>
          <button class="btn btn-secondary" type="submit">Salvar</button>
        </form>
      </td>
      <td class="notes-col" title="${esc(lead.notes)}">${esc(lead.notes)}</td>
      <td>
        <div class="action-group">
          <a class="btn btn-secondary" href="/leads?edit=${lead.id}">Editar</a>
          <form class="inline" method="POST" action="/leads/${lead.id}/delete" onsubmit="return confirm('Excluir este lead?');">
            <button class="btn btn-danger" type="submit">Excluir</button>
          </form>
          ${
            waLink
              ? `<a class="btn btn-ghost" href="${waLink}" target="_blank" rel="noopener noreferrer">WhatsApp</a>`
              : `<button class="btn btn-secondary" type="button" onclick="alert('Telefone inválido')">WhatsApp</button>`
          }
        </div>
      </td>
    </tr>
  `;
      }
    )
    .join("");

  return res.send(
    renderLayout(
      req.user,
      "Leads",
      `
      <div class="section-stack">
      <div class="page-head">
        <div>
          <h1>Leads</h1>
          <p class="page-subtitle">Cadastre, acompanhe e atualize sua carteira em uma interface mais clara.</p>
        </div>
      </div>
      <div class="card card-soft">
        <h2>Novo Lead</h2>
        <form method="POST" action="/leads" class="form-grid">
          <div><label>Nome</label><input name="name" required /></div>
          <div><label>Telefone</label><input name="phone" required /></div>
          <div><label>Organização</label><input name="organization" required /></div>
          <div><label>Curso</label><input name="course" required /></div>
          <div>
            <label>Status</label>
            <select name="status">${LEAD_STATUSES.map((s) => `<option value="${s}">${s}</option>`).join("")}</select>
          </div>
          <div class="field-full"><label>Observações</label><textarea name="notes"></textarea></div>
          <div class="field-full"><button class="btn btn-primary" type="submit">Criar Lead</button></div>
        </form>
      </div>
      ${
        leadToEdit
          ? `
      <div class="card card-soft">
        <h2>Editar Lead</h2>
        <form method="POST" action="/leads/${leadToEdit.id}/edit" class="form-grid">
          <div><label>Nome</label><input name="name" value="${esc(leadToEdit.name)}" required /></div>
          <div><label>Telefone</label><input name="phone" value="${esc(leadToEdit.phone)}" required /></div>
          <div><label>Organização</label><input name="organization" value="${esc(leadToEdit.organization)}" required /></div>
          <div><label>Curso</label><input name="course" value="${esc(leadToEdit.course)}" required /></div>
          <div class="field-full"><label>Observações</label><textarea name="notes">${esc(leadToEdit.notes)}</textarea></div>
          <div class="field-full">
            <button class="btn btn-primary" type="submit">Salvar</button>
            <a class="btn btn-secondary" href="/leads">Cancelar</a>
          </div>
        </form>
      </div>
      `
          : ""
      }
      <div class="card">
        <div class="table-title-row">
          <div>
            <h2>Seus Leads</h2>
            <p class="page-subtitle">Visualização tabular com leitura mais limpa e ações agrupadas.</p>
          </div>
        </div>
        <div class="filters-bar">
          <form method="GET" action="/leads" class="filters-group">
            <div class="field">
              <label>Buscar por curso</label>
              <input
                name="search"
                placeholder="Buscar por curso..."
                value="${esc(searchCourse)}"
              />
            </div>
            <div class="field">
              <label>Filtrar por status</label>
              <select name="statusFilter">
                <option value="">Todos</option>
                ${LEAD_STATUSES.map(
                  (s) =>
                    `<option value="${s}" ${
                      statusFilter === s ? "selected" : ""
                    }>${s}</option>`
                ).join("")}
              </select>
            </div>
            <div class="field">
              <button class="btn btn-secondary" type="submit">Filtrar</button>
            </div>
          </form>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Nome</th><th>Telefone</th><th>Organização</th><th>Curso</th><th>Responsável</th><th>Status</th><th>Observações</th><th>Ações</th></tr>
            </thead>
            <tbody>${rows || "<tr><td colspan='8'>Nenhum lead ainda.</td></tr>"}</tbody>
          </table>
        </div>
      </div>
      </div>
    `
    )
  );
});

app.post("/leads", authRequired, roleRequired(ROLES.SELLER), (req, res) => {
  const { name, phone, organization, course, notes } = req.body;
  let { status } = req.body;
  if (!LEAD_STATUSES.includes(status)) status = "MORNO";

  db.prepare(
    `
    INSERT INTO leads (name, phone, organization, course, owner_id, status, notes, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `
  ).run(name, phone, organization, course, req.user.id, status, notes || "");

  return res.redirect("/leads");
});

app.post("/leads/:id/edit", authRequired, roleRequired(ROLES.SELLER), (req, res) => {
  const leadId = Number(req.params.id);
  const lead = db.prepare("SELECT * FROM leads WHERE id = ?").get(leadId);
  if (!lead || lead.owner_id !== req.user.id) return res.status(404).send("Lead não encontrado");

  const { name, phone, organization, course, notes } = req.body;
  db.prepare(
    `
    UPDATE leads
    SET name = ?, phone = ?, organization = ?, course = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `
  ).run(name, phone, organization, course, notes || "", leadId);

  return res.redirect("/leads");
});

app.post("/leads/:id/status", authRequired, roleRequired(ROLES.SELLER), (req, res) => {
  const leadId = Number(req.params.id);
  const { status } = req.body;
  if (!LEAD_STATUSES.includes(status)) return res.status(400).send("Status inválido");

  const lead = db.prepare("SELECT * FROM leads WHERE id = ?").get(leadId);
  if (!lead || lead.owner_id !== req.user.id) return res.status(404).send("Lead não encontrado");

  db.prepare("UPDATE leads SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(status, leadId);
  return res.redirect("/leads");
});

app.post("/leads/:id/delete", authRequired, roleRequired(ROLES.SELLER), (req, res) => {
  const leadId = Number(req.params.id);
  const lead = db.prepare("SELECT * FROM leads WHERE id = ?").get(leadId);
  if (!lead || lead.owner_id !== req.user.id) return res.status(404).send("Lead não encontrado");

  db.prepare("DELETE FROM leads WHERE id = ?").run(leadId);
  return res.redirect("/leads");
});

app.get("/kanban", authRequired, roleRequired(ROLES.SELLER), (req, res) => {
  const leads = db.prepare("SELECT * FROM leads WHERE owner_id = ? ORDER BY updated_at DESC").all(req.user.id);
  const cols = LEAD_STATUSES.map((status) => {
    const filtered = leads.filter((lead) => lead.status === status);
    const items = filtered
      .filter((lead) => lead.status === status)
      .map(
        (lead) => `
      <div class="kanban-item">
        <div class="kanban-item-title">${esc(lead.name)}</div>
        <div class="kanban-item-meta">${esc(lead.phone)}</div>
        <span class="badge ${statusClass(lead.status)}">${esc(lead.status)}</span>
      </div>
      `
      )
      .join("");
    return `<div class="kanban-col"><div class="kanban-col-header"><h3>${status}</h3><span class="kanban-count">${filtered.length}</span></div><div class="kanban-list">${items || "<p class='muted'>Sem leads</p>"}</div></div>`;
  }).join("");

  return res.send(
    renderLayout(
      req.user,
      "Kanban",
      `<div class="section-stack"><div class="page-head"><div><h1>Kanban</h1><p class="page-subtitle">Visualize rapidamente o pipeline por etapa com cartões mais organizados.</p></div></div><div class="kanban">${cols}</div></div>`
    )
  );
});

app.get("/proposals-received", authRequired, roleRequired(ROLES.MANAGER), (req, res) => {
  const leads = db
    .prepare(
      `
    SELECT l.*, u.name AS owner_name
    FROM leads l
    JOIN users u ON u.id = l.owner_id
    WHERE l.status = 'ENVIAR PROPOSTA'
    ORDER BY l.updated_at DESC
  `
    )
    .all();

  const rows = leads
    .map(
      (lead) => `
    <tr>
      <td>${esc(lead.name)}</td>
      <td>${esc(lead.phone)}</td>
      <td>${esc(lead.organization)}</td>
      <td>${esc(lead.course)}</td>
      <td>${esc(lead.owner_name)}</td>
      <td><span class="badge ${statusClass(lead.status)}">${esc(lead.status)}</span></td>
      <td class="notes-col" title="${esc(lead.notes)}">${esc(lead.notes)}</td>
    </tr>
  `
    )
    .join("");

  return res.send(
    renderLayout(
      req.user,
      "Propostas Recebidas",
      `
      <div class="section-stack">
        <div class="page-head">
          <div>
            <h1>Propostas Recebidas</h1>
            <p class="page-subtitle">Acompanhe apenas os leads que já chegaram na etapa de envio de proposta.</p>
          </div>
        </div>
        <div class="card">
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Nome</th><th>Telefone</th><th>Organização</th><th>Curso</th><th>Responsável</th><th>Status</th><th>Observações</th></tr>
              </thead>
              <tbody>${rows || "<tr><td colspan='7'>Nenhuma proposta ainda.</td></tr>"}</tbody>
            </table>
          </div>
        </div>
      </div>
    `
    )
  );
});

app.use(authRequired, (req, res) => {
  res.status(404).send(renderLayout(req.user, "Não encontrado", "<h1>404</h1><p>Página não encontrada.</p>"));
});

initDb();
const port = 3000;
app.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`CRM running on http://localhost:${port}`);
});
