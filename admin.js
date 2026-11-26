/* =========================================================
   Cabinet Santé DZ — Reception Admin Dashboard
   Reads/updates appointments from Supabase
   ========================================================= */

// SUPABASE_CONFIG
const SUPABASE_URL = "https://jjegvdpmmbbsfjctmilb.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lJW1c4Icp8eQAENVqwkwcA_ImdJ6wub";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

(() => {
  "use strict";

  const STATUS_LABELS = {
    confirmed: "Confirmé",
    completed: "Terminé",
    cancelled: "Annulé",
    no_show: "Absent"
  };

  const state = {
    appointments: [],
    filtered: [],
    loading: false
  };

  const $ = (id) => document.getElementById(id);
  const dom = {};

  function cacheDom() {
    dom.body = $("appointments-body");
    dom.meta = $("table-meta");
    dom.feedback = $("admin-feedback");
    dom.search = $("filter-search");
    dom.date = $("filter-date");
    dom.status = $("filter-status");
    dom.consultation = $("filter-consultation");
    dom.clearBtn = $("clear-filters-btn");
    dom.refreshBtn = $("refresh-btn");
    dom.toast = $("toast");
    dom.statTotal = $("stat-total");
    dom.statToday = $("stat-today");
    dom.statConfirmed = $("stat-confirmed");
    dom.statCompleted = $("stat-completed");
    dom.footerYear = $("footer-year");
  }

  function pad(n) { return String(n).padStart(2, "0"); }
  function toISODate(d) { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; }
  function formatDateShortFr(iso) {
    if (!iso) return "—";
    const [y, m, d] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat("fr-DZ", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(y, m - 1, d));
  }
  function formatFeeDA(amount) { return `${new Intl.NumberFormat("fr-DZ").format(Number(amount) || 0)} DA`; }
  function escapeHTML(str) {
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function refreshIcons() { if (window.lucide && window.lucide.createIcons) window.lucide.createIcons(); }

  function showToast(message) {
    dom.toast.textContent = message;
    dom.toast.classList.add("visible");
    dom.toast.setAttribute("aria-hidden", "false");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => {
      dom.toast.classList.remove("visible");
      dom.toast.setAttribute("aria-hidden", "true");
    }, 2600);
  }

  function setFeedback(message, type) {
    dom.feedback.textContent = message || "";
    dom.feedback.className = "admin-feedback" + (message ? ` visible ${type || "error"}` : "");
  }

  function mapRow(row) {
    return {
      id: row.id,
      ref: row.ref,
      date: row.date,
      time: String(row.time || "").slice(0, 5),
      fullName: row.full_name,
      age: row.age,
      phone: row.phone,
      consultationId: row.consultation_id,
      consultationName: row.consultation_name,
      fee: row.fee_da,
      visitType: row.visit_type,
      note: row.note || "",
      status: row.status || "confirmed",
      createdAt: row.created_at
    };
  }

  async function fetchAppointments() {
    state.loading = true;
    renderLoading();
    setFeedback("", "");
    try {
      const { data, error } = await supabaseClient
        .from("appointments")
        .select("*")
        .order("date", { ascending: true })
        .order("time", { ascending: true })
        .order("created_at", { ascending: false });
      if (error) throw error;
      state.appointments = (data || []).map(mapRow);
      applyFilters();
      renderStats();
    } catch (err) {
      console.error(err);
      state.appointments = [];
      state.filtered = [];
      renderStats();
      renderTable();
      setFeedback(`Impossible de charger les rendez-vous. ${err.message || "Vérifiez la configuration Supabase et les politiques RLS."}`, "error");
    } finally {
      state.loading = false;
    }
  }

  function applyFilters() {
    const q = dom.search.value.trim().toLowerCase();
    const date = dom.date.value;
    const status = dom.status.value;
    const consult = dom.consultation.value;

    state.filtered = state.appointments.filter((a) => {
      if (date && a.date !== date) return false;
      if (status && a.status !== status) return false;
      if (consult && a.consultationId !== consult) return false;
      if (q) {
        const hay = `${a.ref} ${a.fullName} ${a.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    renderTable();
  }

  function renderStats() {
    const today = toISODate(new Date());
    const total = state.appointments.length;
    const todayCount = state.appointments.filter((a) => a.date === today && a.status !== "cancelled").length;
    const confirmed = state.appointments.filter((a) => a.status === "confirmed").length;
    const completed = state.appointments.filter((a) => a.status === "completed").length;
    dom.statTotal.textContent = String(total);
    dom.statToday.textContent = String(todayCount);
    dom.statConfirmed.textContent = String(confirmed);
    dom.statCompleted.textContent = String(completed);
  }

  function renderLoading() {
    dom.body.innerHTML = `<tr class="loading-row"><td colspan="8">Chargement des rendez-vous...</td></tr>`;
    dom.meta.textContent = "Chargement...";
  }

  function renderTable() {
    const count = state.filtered.length;
    dom.meta.textContent = `${count} rendez-vous${count > 1 ? "s" : ""}`;

    if (!count) {
      dom.body.innerHTML = `
        <tr>
          <td colspan="8">
            <div class="empty-state">
              <div class="empty-state-icon"><i data-lucide="calendar-x-2"></i></div>
              <p>Aucun rendez-vous trouvé pour ces filtres.</p>
            </div>
          </td>
        </tr>`;
      refreshIcons();
      return;
    }

    dom.body.innerHTML = state.filtered.map((a) => {
      const visit = a.visitType === "followup" ? "Suivi / Contrôle" : "Première visite";
      const statusLabel = STATUS_LABELS[a.status] || a.status;
      const statusClass = `status-${a.status}`;
      return `
        <tr data-id="${escapeHTML(a.id)}">
          <td><span class="cell-ref">${escapeHTML(a.ref)}</span></td>
          <td>
            <span class="cell-mono">${escapeHTML(formatDateShortFr(a.date))}</span>
            <span class="cell-sub">${escapeHTML(a.time)}</span>
          </td>
          <td>
            <span class="cell-patient">${escapeHTML(a.fullName)}</span>
            <span class="cell-sub">${escapeHTML(a.phone)} · ${escapeHTML(String(a.age))} ans</span>
          </td>
          <td>${escapeHTML(a.consultationName)}</td>
          <td>${escapeHTML(visit)}</td>
          <td><span class="cell-fee">${escapeHTML(formatFeeDA(a.fee))}</span></td>
          <td><span class="status-pill ${statusClass}">${escapeHTML(statusLabel)}</span></td>
          <td>
            <select class="status-select" data-action="status" data-id="${escapeHTML(a.id)}" aria-label="Modifier le statut de ${escapeHTML(a.ref)}">
              ${statusOption("confirmed", a.status)}
              ${statusOption("completed", a.status)}
              ${statusOption("no_show", a.status)}
              ${statusOption("cancelled", a.status)}
            </select>
          </td>
        </tr>`;
    }).join("");
    refreshIcons();
  }

  function statusOption(value, current) {
    const sel = value === current ? "selected" : "";
    return `<option value="${value}" ${sel}>${STATUS_LABELS[value]}</option>`;
  }

  async function updateStatus(id, nextStatus) {
    const select = dom.body.querySelector(`select[data-id="${CSS.escape(id)}"]`);
    const appt = state.appointments.find((a) => a.id === id);
    if (!appt) return;
    const prev = appt.status;
    if (prev === nextStatus) return;

    if (select) select.disabled = true;
    setFeedback("", "");
    try {
      const { data, error } = await supabaseClient
        .from("appointments")
        .update({ status: nextStatus })
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      const updated = mapRow(data);
      const idx = state.appointments.findIndex((a) => a.id === id);
      if (idx !== -1) state.appointments[idx] = updated;
      applyFilters();
      renderStats();
      showToast(`${updated.ref} · ${STATUS_LABELS[nextStatus]}`);
    } catch (err) {
      console.error(err);
      if (select) select.value = prev;
      setFeedback(`Mise à jour impossible pour ${appt.ref}. ${err.message || ""}`, "error");
    } finally {
      if (select) select.disabled = false;
    }
  }

  function bindEvents() {
    dom.search.addEventListener("input", applyFilters);
    dom.date.addEventListener("change", applyFilters);
    dom.status.addEventListener("change", applyFilters);
    dom.consultation.addEventListener("change", applyFilters);
    dom.clearBtn.addEventListener("click", () => {
      dom.search.value = "";
      dom.date.value = "";
      dom.status.value = "";
      dom.consultation.value = "";
      applyFilters();
    });
    dom.refreshBtn.addEventListener("click", fetchAppointments);
    dom.body.addEventListener("change", (e) => {
      const sel = e.target.closest('select[data-action="status"]');
      if (!sel) return;
      updateStatus(sel.dataset.id, sel.value);
    });
  }

  async function init() {
    cacheDom();
    dom.footerYear.textContent = String(new Date().getFullYear());
    bindEvents();
    refreshIcons();
    await fetchAppointments();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();