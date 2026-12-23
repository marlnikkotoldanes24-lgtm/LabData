const $ = (s) => document.querySelector(s);
const ready = SUPABASE_URL.startsWith("https://");
const sb = ready ? supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;
const STATUSES = ["Operational", "Operational with Restrictions", "Under Maintenance", "Out of Service", "Planned", "Retired"];
const CATEGORIES = ["Microscopy", "Analytical", "Computing", "Glassware/Prep", "Safety"];
const PAGES = {
  home: ["Home", "M4 11l8-7 8 7v9h-5v-6H9v6H4z"],
  equipment: ["Equipment", "M9 3h6M10 3v6l-5 10a1 1 0 001 2h12a1 1 0 001-2L14 9V3"],
  years: ["Years", "M5 20V11M12 20V4M19 20v-7"],
  calendar: ["Calendar", "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"],
  logs: ["Logs", "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"],
};
let data = { labs: [], items: [], logs: [], history: [] };
let page = "home", status = "", search = "", lab = "", category = "", year = "", planned = false, month = new Date(), day = "", save;

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const badge = (v) => `<span class="badge ${esc(v).replaceAll(" ", "-")}">${esc(v)}</span>`;
const iso = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const options = (list, chosen) => list.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(chosen ?? "") ? "selected" : ""}>${esc(t)}</option>`; }).join("");
const toast = (m) => { $("#toast").textContent = m; setTimeout(() => ($("#toast").textContent = ""), 4000); };
const empty = (m) => `<div class="card mute">${m}</div>`;
const check = ({ data: rows, error }) => { if (error) throw error; return rows; };

async function load() {
  const get = (table, order) => sb.from(table).select("*").order(order, { ascending: false }).then(check);
  const [labs, items, logs, history] = await Promise.all([get("laboratories", "lab_id"), get("equipment", "equipment_id"), get("maintenance_logs", "log_date"), get("status_history", "history_id")]);
  data = { labs, items, logs, history };
  render();
}

function events() {
  const list = [];
  for (const i of data.items.filter((x) => x.status !== "Retired")) {
    if (i.next_calibration_date) list.push({ date: i.next_calibration_date, kind: "Calibration", item: i });
    if (i.status === "Planned" && i.expected_arrival_date) list.push({ date: i.expected_arrival_date, kind: "Expected arrival", item: i });
    const last = data.logs.find((l) => l.equipment_id === i.equipment_id && l.log_type === "Maintenance");
    if (last?.next_due_date) list.push({ date: last.next_due_date, kind: "Maintenance", item: i });
  }
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

const eventCard = (e) => `<div class="card row" data-act="open" data-id="${e.item.equipment_id}"><div><b>${esc(e.item.name)}</b><div class="mute">${e.kind}</div></div><button class="dark" data-act="open" data-id="${e.item.equipment_id}">${e.date.slice(5)}</button></div>`;

const itemCard = (i) => `<div class="card"><div class="row"><b>${esc(i.name)}</b>${badge(i.status)}</div>
<div class="mute">${esc(i.asset_tag)}, ${esc(i.category)}, ${esc(data.labs.find((l) => l.lab_id === i.lab_id)?.lab_name)}</div>
<div class="wrap"><button data-act="open" data-id="${i.equipment_id}">Details</button><button data-act="log" data-id="${i.equipment_id}">Add log</button><button data-act="edit" data-id="${i.equipment_id}">Year ${i.availability_year}, edit</button>
${i.status === "Planned" ? `<button class="dark" data-act="arrive" data-id="${i.equipment_id}">Mark as Arrived / Operational</button>` : ""}</div></div>`;

function filtered() {
  return data.items.filter((i) => `${i.name} ${i.asset_tag} ${i.serial_number || ""}`.toLowerCase().includes(search.toLowerCase())
    && (!status || i.status === status) && (!lab || i.lab_id == lab) && (!category || i.category === category));
}
const listHtml = () => filtered().map(itemCard).join("") || empty("No equipment to show. Tap ＋ to add one.");
const yearItems = () => data.items.filter((i) => (!year || i.availability_year == year) && (!planned || i.status === "Planned"));

const views = {
  home() {
    const n = (...s) => data.items.filter((i) => s.includes(i.status)).length;
    const up = n("Operational", "Operational with Restrictions");
    const rate = data.items.length ? Math.round((up / data.items.length) * 100) : 0;
    const limit = iso(new Date(Date.now() + 60 * 864e5));
    return `<div class="card"><div class="row mute"><span>Total equipment</span><span>${rate}% operational</span></div><span class="big">${data.items.length}</span><div class="meter"><i style="width:${rate}%"></i></div></div>
<div class="grid stats">${[["Operational", up], ["Under maintenance", n("Under Maintenance")], ["Out of service", n("Out of Service")], ["Planned", n("Planned")]].map(([t, v]) => `<div class="card"><div class="mute">${t}</div><span class="big">${v}</span></div>`).join("")}</div>
<h2>Due soon</h2>${events().filter((e) => e.kind !== "Expected arrival" && e.date <= limit).map(eventCard).join("") || empty("Nothing due in the next 60 days.")}
<div class="wrap"><button data-act="lab">Add laboratory room</button></div>`;
  },
  equipment() {
    return `<input class="full" id="search" type="search" placeholder="Search name, tag or serial" value="${esc(search)}">
<div class="chips">${["", ...STATUSES].map((s) => `<button class="chip ${s === status ? "on" : ""}" data-act="chip" data-id="${s}">${s || "All"}</button>`).join("")}</div>
<div class="grid filters"><select data-filter="lab" aria-label="Room">${options([["", "All rooms"], ...data.labs.map((l) => [l.lab_id, l.lab_name])], lab)}</select><select data-filter="category" aria-label="Category">${options([["", "All categories"], ...CATEGORIES], category)}</select></div><h2>Inventory</h2><div id="list">${listHtml()}</div>`;
  },
  years() {
    const years = [...new Set(data.items.map((i) => i.availability_year))].sort();
    const counts = years.map((y) => data.items.filter((i) => i.availability_year === y).length);
    const max = Math.max(1, ...counts);
    return `<div class="card"><b>Availability roadmap</b><div class="bars">${years.map((y, k) => `<div><b>${counts[k]}</b><i style="height:${(counts[k] / max) * 75}%"></i><span class="mute">${y}</span></div>`).join("") || "<div class='mute'>No years yet</div>"}</div></div>
<div class="wrap"><select data-filter="year" aria-label="Year">${options([["", "All years"], ...years], year)}</select><button class="chip ${planned ? "on" : ""}" data-act="planned">Planned additions</button><button data-act="csv">Export CSV</button></div>
${years.map((y) => { const rows = yearItems().filter((i) => i.availability_year === y); return rows.length ? `<h2>${y}</h2>${rows.map(itemCard).join("")}` : ""; }).join("")}`;
  },
  calendar() {
    const y = month.getFullYear(), m = month.getMonth(), all = events();
    const blanks = (new Date(y, m, 1).getDay() + 6) % 7, count = new Date(y, m + 1, 0).getDate();
    const days = Array.from({ length: count }, (_, k) => iso(new Date(y, m, k + 1)));
    const shown = all.filter((e) => (day ? e.date === day : e.date.startsWith(days[0].slice(0, 7))));
    return `<div class="card"><div class="row"><button data-act="month" data-id="-1" aria-label="Previous month">‹</button><b>${month.toLocaleString("en", { month: "long", year: "numeric" })}</b><button data-act="month" data-id="1" aria-label="Next month">›</button></div>
<div class="cal">${[..."MTWTFSS"].map((d) => `<span class="mute">${d}</span>`).join("")}${"<span></span>".repeat(blanks)}${days.map((d, k) => `<button data-act="day" data-id="${d}" class="${d === day ? "dark " : ""}${all.some((e) => e.date === d) ? "has" : ""}">${k + 1}</button>`).join("")}</div></div>
<h2>${day || "This month"}</h2>${shown.map(eventCard).join("") || empty("No scheduled work.")}`;
  },
  logs() {
    return data.logs.map((l) => `<div class="card"><div class="row"><b>${esc(data.items.find((i) => i.equipment_id === l.equipment_id)?.name)}</b>${badge(l.outcome)}</div><div class="mute">${esc(l.log_type)} on ${l.log_date} by ${esc(l.performed_by)}</div><div>${esc(l.remarks)}</div></div>`).join("") || empty("No logs yet. Add one from an equipment card.");
  },
};

function render() {
  $("#title").textContent = PAGES[page][0];
  $("#tools").hidden = $("#nav").hidden = false;
  $("#nav").innerHTML = Object.entries(PAGES).map(([k, [t, d]]) => `<button data-act="page" data-id="${k}" class="${k === page ? "on" : ""}" aria-label="${t}"><svg viewBox="0 0 24 24"><path d="${d}"/></svg><span>${t}</span></button>`).join("");
  $("#view").innerHTML = views[page]();
}

function modal(title, body, onSave) {
  save = onSave;
  $("#form").innerHTML = `<h2>${esc(title)}</h2>${body}<div class="row"><button type="button" data-act="close">Close</button>${onSave ? '<button class="dark">Save</button>' : ""}</div>`;
  $("#modal").showModal();
}
const fields = (list, values) => list.map(([name, label, type, extra]) => `<label>${label}${Array.isArray(type) ? `<select name="${name}">${options(type, values[name])}</select>` : `<input name="${name}" type="${type}" value="${esc(values[name])}" ${extra || ""}>`}</label>`).join("");

function editItem(item) {
  if (!data.labs.length) return labForm("Add a laboratory room first");
  modal(item ? "Edit equipment" : "Add equipment", fields([["asset_tag", "Asset tag", "text", "required"], ["name", "Name", "text", "required"], ["category", "Category", CATEGORIES], ["lab_id", "Laboratory room", data.labs.map((l) => [l.lab_id, l.lab_name])], ["serial_number", "Serial number", "text"], ["quantity", "Quantity", "number", "min=0 required"], ["item_condition", "Condition", ["New", "Good", "Fair", "Poor"]], ["status", "Status", STATUSES], ["availability_year", "Availability year", "number", "min=1990 max=2100 required"], ["expected_arrival_date", "Purchase or expected date", "date"], ["next_calibration_date", "Next calibration", "date"], ["notes", "Notes", "text"]], item || { quantity: 1, availability_year: new Date().getFullYear() }),
    (row) => item ? sb.from("equipment").update(row).eq("equipment_id", item.equipment_id) : sb.from("equipment").insert(row));
}
function labForm(title) {
  modal(title || "Add laboratory room", fields([["lab_name", "Laboratory name", "text", "required"], ["building_room", "Building and room", "text", "required"], ["in_charge", "Person in charge", "text"]], {}), (row) => sb.from("laboratories").insert(row));
}
function logForm(item) {
  modal(`Log for ${item.name}`, fields([["log_type", "Log type", ["Maintenance", "Calibration", "Breakdown", "Repair", "Status Update"]], ["log_date", "Date", "date", `required max=${iso(new Date())}`], ["next_due_date", "Next due date", "date"], ["performed_by", "Performed by", "text", "required"], ["outcome", "Outcome", ["Conforming", "Needs Attention", "Non-Conforming"]], ["remarks", "Remarks", "text"]], { log_date: iso(new Date()) }),
    (row) => sb.from("maintenance_logs").insert({ ...row, equipment_id: item.equipment_id }));
}
function details(item) {
  const mine = (list) => list.filter((x) => x.equipment_id === item.equipment_id);
  const info = [["Asset tag", item.asset_tag], ["Serial", item.serial_number], ["Quantity", item.quantity], ["Condition", item.item_condition], ["Year", item.availability_year], ["Next calibration", item.next_calibration_date], ["Notes", item.notes]];
  modal(item.name, `${info.map(([k, v]) => `<div class="row"><span class="mute">${k}</span><b>${esc(v ?? "Not set")}</b></div>`).join("")}
<h2>Logs</h2>${mine(data.logs).map((l) => `<p>${l.log_date}, ${esc(l.log_type)} ${badge(l.outcome)}<br><span class="mute">${esc(l.performed_by)}. ${esc(l.remarks)}</span></p>`).join("") || "<p class='mute'>No logs yet.</p>"}
<h2>Changes</h2>${mine(data.history).map((h) => `<p class="mute">${h.changed_at.slice(0, 10)}: ${esc(h.previous_status || "New")} to ${esc(h.new_status)}, year ${h.new_year}</p>`).join("")}
<div class="wrap"><button type="button" data-act="delete" data-id="${item.equipment_id}">Delete equipment</button></div>`);
}

function exportCsv() {
  const cols = ["availability_year", "asset_tag", "name", "category", "serial_number", "quantity", "item_condition", "status", "expected_arrival_date", "notes"];
  const cell = (v) => `"${String(v ?? "").replace(/^([=+\-@])/, "'$1").replaceAll('"', '""')}"`;
  const text = [cols, ...yearItems().map((i) => cols.map((c) => i[c]))].map((r) => r.map(cell).join(",")).join("\r\n");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv" })), download: "equipment.csv" });
  a.click();
}

function loginScreen() {
  $("#tools").hidden = $("#nav").hidden = true;
  $("#view").innerHTML = ready ? `<form id="login" class="card"><h2>Sign in</h2>${fields([["email", "Email", "email", "required"], ["password", "Password", "password", "required"]], {})}<button class="dark full">Sign in</button></form>` : empty("Add your Supabase URL and key to config.js, then reload.");
}

document.addEventListener("click", async (event) => {
  const el = event.target.closest("[data-act]");
  if (!el) return;
  const { act, id } = el.dataset;
  const item = data.items.find((i) => i.equipment_id == id);
  if (act === "close") return $("#modal").close();
  if (act === "out") return sb.auth.signOut();
  if (act === "add") return editItem();
  if (act === "lab") return labForm();
  if (act === "edit") return editItem(item);
  if (act === "log") return logForm(item);
  if (act === "open") return details(item);
  if (act === "csv") return exportCsv();
  if (act === "arrive" || act === "delete") {
    if (!confirm(act === "arrive" ? "Mark as arrived today?" : "Delete this equipment and its logs?")) return;
    const { error } = act === "arrive" ? await sb.rpc("mark_arrived", { target: Number(id) }) : await sb.from("equipment").delete().eq("equipment_id", id);
    $("#modal").close();
    return error ? toast(error.message) : load().catch((e) => toast(e.message));
  }
  if (act === "page") { page = id; scrollTo(0, 0); }
  if (act === "chip") status = id;
  if (act === "planned") planned = !planned;
  if (act === "month") { month = new Date(month.getFullYear(), month.getMonth() + Number(id), 1); day = ""; }
  if (act === "day") day = day === id ? "" : id;
  render();
});
document.addEventListener("input", (e) => { if (e.target.id === "search") { search = e.target.value; $("#list").innerHTML = listHtml(); } });
document.addEventListener("change", (e) => {
  const key = e.target.dataset.filter;
  if (!key) return;
  if (key === "lab") lab = e.target.value;
  if (key === "category") category = e.target.value;
  if (key === "year") year = e.target.value;
  render();
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const row = Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, v.trim() === "" ? null : v]));
  if (e.target.id === "login") {
    const { error } = await sb.auth.signInWithPassword(row);
    return error && toast(error.message);
  }
  const { error } = await save(row);
  if (error) return alert(error.message);
  $("#modal").close();
  toast("Saved");
  load().catch((x) => toast(x.message));
});

let channel, pending;
loginScreen();
sb?.auth.onAuthStateChange((_, session) => setTimeout(() => {
  if (!session) { if (channel) sb.removeChannel(channel); channel = null; data = { labs: [], items: [], logs: [], history: [] }; $("#modal").close(); return loginScreen(); }
  if (channel) return;
  channel = sb.channel("lab").on("postgres_changes", { event: "*", schema: "public" }, () => { clearTimeout(pending); pending = setTimeout(() => load().catch((e) => toast(e.message)), 400); }).subscribe();
  load().catch((e) => toast(e.message));
}));
