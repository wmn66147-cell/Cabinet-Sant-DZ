/* =========================================================
   Cabinet Santé DZ — Appointment Booking
   Single local clinic (Dr. Mansouri · Batna City, Algeria)
   ========================================================= */

// SUPABASE_CONFIG
const SUPABASE_URL = "https://jjegvdpmmbbsfjctmilb.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lJW1c4Icp8eQAENVqwkwcA_ImdJ6wub";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

(() => {
  "use strict";

  // ---------- Constants ----------

  const CONSULTATIONS = [
    { id: "consultation-generale", name: "Consultation Générale", fee: 1500, duration: "20 min", icon: "stethoscope" },
    { id: "suivi-controle", name: "Suivi / Contrôle", fee: 1000, duration: "20 min", icon: "activity" },
    { id: "pediatrie", name: "Pédiatrie", fee: 2000, duration: "20 min", icon: "baby" },
    { id: "certificat-medical", name: "Certificat Médical", fee: 800, duration: "20 min", icon: "file-badge" }
  ];

  const MORNING_SLOTS = generateSlots("08:30", "12:00", 20);
  const AFTERNOON_SLOTS = generateSlots("13:30", "17:00", 20);

  // ---------- Utilities ----------
  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function toISODate(date) {
    const d = new Date(date);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function parseISODate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function formatDateLongFr(iso) {
    const d = parseISODate(iso);
    return new Intl.DateTimeFormat("fr-DZ", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    }).format(d);
  }

  function formatDateShortFr(iso) {
    const d = parseISODate(iso);
    return new Intl.DateTimeFormat("fr-DZ", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric"
    }).format(d);
  }

  function formatFeeDA(amount) {
    return `${new Intl.NumberFormat("fr-DZ").format(amount)} DA`;
  }

  function isFriday(iso) {
    return parseISODate(iso).getDay() === 5;
  }

  function isPastDate(iso) {
    const today = toISODate(new Date());
    return iso < today;
  }

  function isWeekdayOpen(iso) {
    return !isFriday(iso) && !isPastDate(iso);
  }

  function nextOpenDate(fromDate) {
    const d = new Date(fromDate);
    d.setHours(0, 0, 0, 0);
    for (let i = 0; i < 14; i++) {
      const iso = toISODate(d);
      if (!isFriday(iso)) return iso;
      d.setDate(d.getDate() + 1);
    }
    return toISODate(d);
  }

  function generateSlots(startHHMM, endHHMM, stepMinutes) {
    const [sh, sm] = startHHMM.split(":").map(Number);
    const [eh, em] = endHHMM.split(":").map(Number);
    const start = sh * 60 + sm;
    const end = eh * 60 + em;
    const slots = [];
    for (let t = start; t < end; t += stepMinutes) {
      const h = Math.floor(t / 60);
      const m = t % 60;
      slots.push(`${pad(h)}:${pad(m)}`);
    }
    return slots;
  }

  function slotToMinutes(hhmm) {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
  }

  function nowMinutes() {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes();
  }

  function isSlotPast(isoDate, hhmm) {
    const today = toISODate(new Date());
    if (isoDate !== today) return false;
    return slotToMinutes(hhmm) <= nowMinutes();
  }

  function normalizePhone(value) {
    return String(value || "").replace(/\D/g, "").slice(0, 10);
  }

  function isValidAlgerianMobile(phone) {
    return /^0[567]\d{8}$/.test(phone);
  }

  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function generateRef() {
    let counter = parseInt(localStorage.getItem(REF_COUNTER_KEY) || "510", 10);
    if (!Number.isFinite(counter) || counter < 100) counter = 510;
    counter += 1;
    localStorage.setItem(REF_COUNTER_KEY, String(counter));
    return `RDV-${counter}`;
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons();
    }
  }

  function mapAppointmentRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      ref: row.ref,
      status: row.status || "confirmed",
      createdAt: row.created_at,
      consultationId: row.consultation_id,
      consultationName: row.consultation_name,
      fee: row.fee_da,
      date: row.date,
      time: String(row.time || "").slice(0, 5),
      fullName: row.full_name,
      age: row.age,
      phone: row.phone,
      visitType: row.visit_type,
      note: row.note || ""
    };
  }

  // ---------- Data Service (Supabase) ----------
  const dataService = {
    async getConsultations() {
      return structuredClone(CONSULTATIONS);
    },

    async getBookedSlots(date) {
      const { data, error } = await supabaseClient
        .from("appointments")
        .select("time,status")
        .eq("date", date)
        .neq("status", "cancelled");
      if (error) throw error;
      return (data || []).map((r) => String(r.time).slice(0, 5));
    },

    async createAppointment(payload) {
      const baseRef = `RDV-${Math.floor(100 + Math.random() * 900)}`;
      let lastError = null;

      for (let attempt = 0; attempt < 6; attempt++) {
        const ref = attempt === 0 ? baseRef : `RDV-${Math.floor(100 + Math.random() * 9000)}`;
        const row = {
          ref,
          consultation_id: payload.consultationId,
          consultation_name: payload.consultationName,
          fee_da: payload.fee,
          date: payload.date,
          time: payload.time,
          full_name: payload.fullName,
          age: payload.age,
          phone: payload.phone,
          visit_type: payload.visitType,
          note: payload.note || null,
          status: "confirmed"
        };

        const { data, error } = await supabaseClient
          .from("appointments")
          .insert(row)
          .select()
          .single();

        if (!error) return mapAppointmentRow(data);
        lastError = error;

        // Unique slot conflict (date,time) where status != cancelled
        if (error.code === "23505") {
          const msg = String(error.message || "").toLowerCase();
          if (msg.includes("ref")) continue;
          const err = new Error("SLOT_TAKEN");
          err.code = "SLOT_TAKEN";
          throw err;
        }
        throw error;
      }
      throw lastError || new Error("CREATE_FAILED");
    },

    async lookupRdv(ref) {
      const needle = String(ref || "").trim().toUpperCase();
      if (!needle) return null;
      const { data, error } = await supabaseClient
        .from("appointments")
        .select("*")
        .eq("ref", needle)
        .maybeSingle();
      if (error) throw error;
      return mapAppointmentRow(data);
    }
  };

  // ---------- State ----------
  const state = {
    consultations: [],
    selectedConsultationId: null,
    selectedDate: "",
    selectedTime: "",
    bookedSlots: [],
    lastAppointment: null
  };

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const dom = {};

  function cacheDom() {
    dom.consultationList = $("consultation-list");
    dom.dateInput = $("date-input");
    dom.dateHint = $("date-hint");
    dom.slotsMorning = $("slots-morning");
    dom.slotsAfternoon = $("slots-afternoon");
    dom.bookingForm = $("booking-form");
    dom.fullName = $("full-name");
    dom.age = $("age");
    dom.phone = $("phone");
    dom.note = $("note");
    dom.noteCount = $("note-count");
    dom.formFeedback = $("form-feedback");
    dom.selectionSummary = $("selection-summary");
    dom.submitBtn = $("submit-btn");
    dom.lookupForm = $("lookup-form");
    dom.lookupCode = $("lookup-code");
    dom.lookupResult = $("lookup-result");
    dom.slipEmpty = $("slip-empty");
    dom.slipContent = $("slip-content");
    dom.printSlipBtn = $("print-slip-btn");
    dom.toast = $("toast");
    dom.footerYear = $("footer-year");
  }

  // ---------- Rendering ----------
  function renderConsultations() {
    dom.consultationList.innerHTML = state.consultations.map((c) => {
      const checked = state.selectedConsultationId === c.id ? "checked" : "";
      return `
        <label class="consult-option">
          <input type="radio" name="consultation" value="${escapeHTML(c.id)}" ${checked}>
          <span class="consult-card">
            <span class="consult-top">
              <span class="consult-icon"><i data-lucide="${escapeHTML(c.icon)}"></i></span>
              <span class="consult-check"><i data-lucide="check"></i></span>
            </span>
            <span>
              <span class="consult-name">${escapeHTML(c.name)}</span>
              <span class="consult-duration">${escapeHTML(c.duration)}</span>
            </span>
            <span class="consult-price">${new Intl.NumberFormat("fr-DZ").format(c.fee)} <span>DA</span></span>
          </span>
        </label>
      `;
    }).join("");
  }

  function renderSlots() {
    renderSlotGroup(dom.slotsMorning, MORNING_SLOTS);
    renderSlotGroup(dom.slotsAfternoon, AFTERNOON_SLOTS);
    refreshIcons();
  }

  function renderSlotGroup(container, slots) {
    if (!state.selectedDate) {
      container.innerHTML = `<div class="slots-empty">Sélectionnez une date pour voir les créneaux.</div>`;
      return;
    }
    if (isFriday(state.selectedDate)) {
      container.innerHTML = `<div class="slots-empty">Le cabinet est fermé le vendredi.</div>`;
      return;
    }

    container.innerHTML = slots.map((time) => {
      const booked = state.bookedSlots.includes(time);
      const past = isSlotPast(state.selectedDate, time);
      const disabled = booked || past;
      const selected = state.selectedTime === time;
      const classes = ["slot-btn"];
      if (selected) classes.push("selected");
      if (booked) classes.push("booked");
      const reason = booked ? "Créneau réservé" : past ? "Créneau passé" : "Créneau disponible";
      const label = `${time} — ${reason}`;
      return `
        <button
          type="button"
          class="${classes.join(" ")}"
          data-time="${time}"
          ${disabled ? "disabled" : ""}
          aria-pressed="${selected ? "true" : "false"}"
          aria-label="${escapeHTML(label)}"
          title="${escapeHTML(reason)}"
        >${time}</button>
      `;
    }).join("");
  }

  function updateSelectionSummary() {
    const consult = getSelectedConsultation();
    const parts = [];
    if (consult) parts.push(consult.name);
    if (state.selectedDate && state.selectedTime) {
      parts.push(`${formatDateShortFr(state.selectedDate)} à ${state.selectedTime}`);
    } else if (state.selectedDate) {
      parts.push(formatDateShortFr(state.selectedDate));
    }
    const text = parts.length ? parts.join(" · ") : "Choisissez une consultation et un créneau.";
    dom.selectionSummary.querySelector(".summary-value").textContent = text;
  }

  function setFormFeedback(message, type) {
    dom.formFeedback.textContent = message || "";
    dom.formFeedback.className = "form-feedback" + (message ? ` visible ${type || "error"}` : "");
  }

  function clearFieldErrors() {
    dom.bookingForm.querySelectorAll(".field-error").forEach((el) => { el.textContent = ""; });
    dom.bookingForm.querySelectorAll(".field-input").forEach((el) => { el.classList.remove("has-error"); });
  }

  function setFieldError(fieldId, message) {
    const err = dom.bookingForm.querySelector(`[data-error-for="${fieldId}"]`);
    const input = $(fieldId);
    if (err) err.textContent = message;
    if (input) input.classList.add("has-error");
  }

  function showToast(message) {
    dom.toast.textContent = message;
    dom.toast.classList.add("visible");
    dom.toast.setAttribute("aria-hidden", "false");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      dom.toast.classList.remove("visible");
      dom.toast.setAttribute("aria-hidden", "true");
    }, 2600);
  }

  // ---------- Slip ----------
  function renderSlip(appointment) {
    if (!appointment) {
      dom.slipEmpty.classList.remove("hidden");
      dom.slipContent.classList.add("hidden");
      dom.printSlipBtn.disabled = true;
      return;
    }
    $("slip-ref").textContent = appointment.ref;
    $("slip-patient").textContent = appointment.fullName;
    $("slip-age").textContent = `${appointment.age} ans`;
    $("slip-phone").textContent = appointment.phone;
    $("slip-visit").textContent = appointment.visitType === "followup" ? "Suivi / Contrôle" : "Première visite";
    $("slip-consultation").textContent = appointment.consultationName;
    $("slip-fee").textContent = formatFeeDA(appointment.fee);
    $("slip-date").textContent = formatDateLongFr(appointment.date);
    $("slip-time").textContent = appointment.time;

    const noteRow = $("slip-note-row");
    if (appointment.note && appointment.note.trim()) {
      noteRow.classList.remove("hidden");
      $("slip-note").textContent = appointment.note.trim();
    } else {
      noteRow.classList.add("hidden");
      $("slip-note").textContent = "";
    }

    dom.slipEmpty.classList.add("hidden");
    dom.slipContent.classList.remove("hidden");
    dom.printSlipBtn.disabled = false;
    refreshIcons();
  }

  // ---------- Lookup ----------
  function renderLookupResult(appointment, query) {
    if (!query) {
      dom.lookupResult.innerHTML = "";
      return;
    }
    if (!appointment) {
      dom.lookupResult.innerHTML = `<div class="lookup-message error">Aucun rendez-vous trouvé pour <strong>${escapeHTML(query)}</strong>. Vérifiez le code de référence.</div>`;
      return;
    }
    const visitLabel = appointment.visitType === "followup" ? "Suivi / Contrôle" : "Première visite";
    const statusLabels = { confirmed: "Confirmé", completed: "Terminé", cancelled: "Annulé", no_show: "Absent" };
    const statusLabel = statusLabels[appointment.status] || "Confirmé";
    dom.lookupResult.innerHTML = `
      <div class="lookup-found">
        <div class="lookup-found-head">
          <span class="lookup-ref">${escapeHTML(appointment.ref)}</span>
          <span class="lookup-status">${escapeHTML(statusLabel)}</span>
        </div>
        <div class="lookup-details">
          <div><span>Patient :</span> ${escapeHTML(appointment.fullName)}</div>
          <div><span>Consultation :</span> ${escapeHTML(appointment.consultationName)}</div>
          <div><span>Date :</span> ${escapeHTML(formatDateShortFr(appointment.date))} à ${escapeHTML(appointment.time)}</div>
          <div><span>Visite :</span> ${escapeHTML(visitLabel)}</div>
        </div>
      </div>
    `;
  }

  // ---------- Helpers ----------
  function getSelectedConsultation() {
    return state.consultations.find((c) => c.id === state.selectedConsultationId) || null;
  }

  function getVisitType() {
    const checked = dom.bookingForm.querySelector('input[name="visit-type"]:checked');
    return checked ? checked.value : "first";
  }

  function validateDateInputValue(iso) {
    if (!iso) return { ok: false, message: "Veuillez choisir une date." };
    if (isPastDate(iso)) return { ok: false, message: "Les dates passées ne sont pas disponibles." };
    if (isFriday(iso)) return { ok: false, message: "Le cabinet est fermé le vendredi. Veuillez choisir un autre jour." };
    return { ok: true, message: "" };
  }

  async function syncDateAndSlots(preferredTime) {
    const iso = dom.dateInput.value;
    const validation = validateDateInputValue(iso);
    if (!validation.ok) {
      state.selectedDate = "";
      state.selectedTime = "";
      state.bookedSlots = [];
      dom.dateHint.textContent = validation.message;
      dom.dateHint.style.color = "#B91C1C";
      renderSlots();
      updateSelectionSummary();
      return;
    }

    dom.dateHint.textContent = "Créneaux de 20 minutes. Les horaires indisponibles sont grisés.";
    dom.dateHint.style.color = "";
    state.selectedDate = iso;
    state.bookedSlots = await dataService.getBookedSlots(iso);

    // Keep selected time only if still valid
    const candidate = preferredTime !== undefined ? preferredTime : state.selectedTime;
    if (candidate && !state.bookedSlots.includes(candidate) && !isSlotPast(iso, candidate)) {
      state.selectedTime = candidate;
    } else {
      state.selectedTime = "";
    }
    renderSlots();
    updateSelectionSummary();
  }

  function validateForm() {
    clearFieldErrors();
    setFormFeedback("", "");

    const errors = [];
    const consult = getSelectedConsultation();
    if (!consult) errors.push("Veuillez choisir un type de consultation.");

    const dateValidation = validateDateInputValue(dom.dateInput.value);
    if (!dateValidation.ok) {
      errors.push(dateValidation.message);
    }
    if (!state.selectedTime) {
      errors.push("Veuillez sélectionner un créneau horaire disponible.");
    }

    const fullName = dom.fullName.value.trim();
    if (!fullName) {
      setFieldError("full-name", "Le nom complet est requis.");
      errors.push("Le nom complet est requis.");
    } else if (fullName.length < 2) {
      setFieldError("full-name", "Veuillez entrer un nom valide.");
      errors.push("Le nom semble trop court.");
    }

    const ageRaw = dom.age.value.trim();
    const age = Number(ageRaw);
    if (!ageRaw) {
      setFieldError("age", "L'âge est requis.");
      errors.push("L'âge est requis.");
    } else if (!Number.isFinite(age) || age < 0 || age > 120) {
      setFieldError("age", "Veuillez entrer un âge valide (0–120).");
      errors.push("L'âge doit être compris entre 0 et 120.");
    }

    const phone = normalizePhone(dom.phone.value);
    if (!phone) {
      setFieldError("phone", "Le numéro de téléphone est requis.");
      errors.push("Le numéro de téléphone est requis.");
    } else if (!isValidAlgerianMobile(phone)) {
      setFieldError("phone", "Numéro invalide. Utilisez 10 chiffres commençant par 05, 06 ou 07.");
      errors.push("Le numéro de téléphone doit être un mobile algérien valide.");
    }

    if (errors.length) {
      setFormFeedback(errors[0], "error");
      return null;
    }

    return {
      consultationId: consult.id,
      consultationName: consult.name,
      fee: consult.fee,
      date: state.selectedDate,
      time: state.selectedTime,
      fullName,
      age: Math.floor(age),
      phone,
      visitType: getVisitType(),
      note: dom.note.value.trim()
    };
  }

  // ---------- Events ----------
  function bindEvents() {
    dom.consultationList.addEventListener("change", (e) => {
      const input = e.target.closest('input[name="consultation"]');
      if (!input) return;
      state.selectedConsultationId = input.value;
      updateSelectionSummary();
    });

    dom.dateInput.addEventListener("change", async () => {
      await syncDateAndSlots("");
    });

    dom.slotsMorning.addEventListener("click", onSlotClick);
    dom.slotsAfternoon.addEventListener("click", onSlotClick);

    dom.phone.addEventListener("input", () => {
      const normalized = normalizePhone(dom.phone.value);
      if (dom.phone.value !== normalized) dom.phone.value = normalized;
    });

    dom.note.addEventListener("input", () => {
      dom.noteCount.textContent = String(dom.note.value.length);
    });

    dom.bookingForm.addEventListener("submit", onBookingSubmit);

    dom.lookupForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const query = dom.lookupCode.value.trim().toUpperCase();
      dom.lookupCode.value = query;
      if (!query) {
        dom.lookupResult.innerHTML = `<div class="lookup-message info">Entrez un code de référence, par exemple <strong>RDV-512</strong>.</div>`;
        return;
      }
      const appointment = await dataService.lookupRdv(query);
      renderLookupResult(appointment, query);
      if (appointment) {
        state.lastAppointment = appointment;
        renderSlip(appointment);
      }
    });

    dom.printSlipBtn.addEventListener("click", () => {
      if (dom.printSlipBtn.disabled) return;
      window.print();
    });

    // Clear individual field error on edit
    ["full-name", "age", "phone"].forEach((id) => {
      const el = $(id);
      el.addEventListener("input", () => {
        el.classList.remove("has-error");
        const err = dom.bookingForm.querySelector(`[data-error-for="${id}"]`);
        if (err) err.textContent = "";
      });
    });
  }

  function onSlotClick(e) {
    const btn = e.target.closest(".slot-btn");
    if (!btn || btn.disabled) return;
    state.selectedTime = btn.dataset.time || "";
    renderSlots();
    updateSelectionSummary();
  }

  async function onBookingSubmit(e) {
    e.preventDefault();
    const payload = validateForm();
    if (!payload) return;

    const originalBtn = dom.submitBtn.innerHTML;
    dom.submitBtn.disabled = true;
    dom.submitBtn.innerHTML = `<span>Confirmation...</span>`;

    try {
      const appointment = await dataService.createAppointment(payload);
      state.lastAppointment = appointment;
      renderSlip(appointment);
      setFormFeedback("", "");
      showToast(`Rendez-vous confirmé · ${appointment.ref}`);

      // Reset form but keep date for convenience; clear selection/time as it's now booked
      dom.fullName.value = "";
      dom.age.value = "";
      dom.phone.value = "";
      dom.note.value = "";
      dom.noteCount.textContent = "0";
      dom.bookingForm.querySelector('input[name="visit-type"][value="first"]').checked = true;
      clearFieldErrors();

      state.selectedTime = "";
      await syncDateAndSlots("");

      // Pre-fill lookup with the new ref
      dom.lookupCode.value = appointment.ref;
      renderLookupResult(appointment, appointment.ref);

      // Move slip into view on smaller screens
      if (window.matchMedia("(max-width: 1020px)").matches) {
        $("slip-card").scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } catch (err) {
      if (err && err.code === "SLOT_TAKEN") {
        setFormFeedback("Ce créneau vient d'être réservé. Veuillez en choisir un autre.", "error");
        await syncDateAndSlots("");
      } else {
        console.error(err);
        const msg = err && err.message ? ` (${err.message})` : "";
        setFormFeedback("Une erreur est survenue lors de l'enregistrement. Veuillez réessayer." + msg, "error");
      }
    } finally {
      dom.submitBtn.disabled = false;
      dom.submitBtn.innerHTML = originalBtn;
      refreshIcons();
    }
  }

  // ---------- Init ----------
  async function init() {
    cacheDom();
    dom.footerYear.textContent = String(new Date().getFullYear());

    state.consultations = await dataService.getConsultations();
    state.selectedConsultationId = state.consultations[0] ? state.consultations[0].id : null;

    const today = toISODate(new Date());
    const initialDate = nextOpenDate(new Date());
    dom.dateInput.min = today;
    dom.dateInput.value = initialDate;
    state.selectedDate = initialDate;

    renderConsultations();
    bindEvents();
    await syncDateAndSlots("");
    updateSelectionSummary();
    renderSlip(null);
    refreshIcons();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();