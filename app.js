/* Antarmuka dan logika aplikasi. */
(function () {
  "use strict";

  const CONFIG = window.KH_CONFIG;
  const DB = window.KH_DB;
  const state = DB.state;

  let currentPage = "dashboard";
  let selectedClientIds = new Set();
  let searchText = "";
  let serviceFilter = "Semua";
  let handlerFilter = "Semua";
  let activeReportPartId = null;
  let chosenFiles = [];
  let scanResults = [];
  let isScanning = false;
  let scanProgressText = "";
  let toastTimer = null;

  const $ = function (id) { return document.getElementById(id); };
  const pageContent = $("pageContent");

  function escapeHTML(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (char) {
      return {
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
      }[char];
    });
  }

  function notify(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.remove("hidden");
    toast.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.style.display = "none";
    }, 2600);
  }

  function saveAndNotify(message) {
    const saved = DB.save();
    notify(saved ? message : "Perubahan belum berhasil disimpan. Periksa penyimpanan browser.");
  }

  function dateObject(isoDate) {
    if (!isoDate) return null;
    const parts = isoDate.split("-").map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function formatDate(isoDate, year) {
    const date = dateObject(isoDate);
    if (!date) return "—";
    return date.toLocaleDateString("id-ID", year === false
      ? { day: "numeric", month: "short" }
      : { day: "numeric", month: "short", year: "numeric" });
  }

  function formatTalaDate(isoDate) {
    if (!isoDate) return "";
    const parts = String(isoDate).split("-");
    if (parts.length !== 3) return isoDate;
    return parts[2] + "-" + parts[1] + "-" + parts[0];
  }

  function formatDaleelDate(isoDate, includeYear) {
    const date = dateObject(isoDate);
    if (!date) return "";
    const month = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][date.getMonth()];
    return date.getDate() + "-" + month + (includeYear === false ? "" : "-" + date.getFullYear());
  }

  function normalizePersonName(value) {
    return String(value || "").toUpperCase().replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
  }

  function getPartHotels(part) {
    const fromPart = Array.isArray(part.hotels) ? part.hotels : [];
    const fromBookings = (state.hotelBookings || []).filter(function (booking) {
      return Number(booking.partId) === Number(part.id) ||
        (!!booking.groupNumber && !!part.groupNumber && booking.groupNumber === part.groupNumber) ||
        (booking.clientIds || []).some(function (id) { return part.clientIds.includes(id); });
    });
    const combined = fromPart.concat(fromBookings);
    const seen = new Set();
    return combined.filter(function (hotel) {
      const key = [hotel.name, hotel.agreementNumber, hotel.checkIn, hotel.checkOut].join("|").toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function addDays(isoDate, number) {
    const date = dateObject(isoDate);
    if (!date) return "";
    date.setDate(date.getDate() + Number(number));
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("-");
  }

  function inclusiveDays(start, end) {
    const a = dateObject(start);
    const b = dateObject(end);
    if (!a || !b) return 0;
    return Math.round((b - a) / 86400000) + 1;
  }

  function getClientEndDate(client) {
    return client.brnEnd || addDays(client.brnStart, Number(client.brnDays || 1) - 1);
  }

  function sourceInfo(source) {
    return CONFIG.sources[source] || CONFIG.sources["Belum dipilih"];
  }

  function sourceMarker(source) {
    return sourceInfo(source).emoji;
  }

  function getPart(id) {
    return state.parts.find(function (part) { return Number(part.id) === Number(id); });
  }

  function getPartClients(part) {
    return state.clients.filter(function (client) {
      return part.clientIds.includes(client.id);
    });
  }

  function nextClientId() {
    return Math.max(0, ...state.clients.map(function (client) { return Number(client.id) || 0; })) + 1;
  }

  function nextPartId() {
    return Math.max(0, ...state.parts.map(function (part) { return Number(part.id) || 0; })) + 1;
  }

  function selectedClients() {
    return state.clients.filter(function (client) { return selectedClientIds.has(client.id); });
  }

  function updateNavigation() {
    document.querySelectorAll(".nav-link").forEach(function (button) {
      button.classList.toggle("active", button.dataset.page === currentPage);
    });
    const titles = {
      dashboard: "Ringkasan",
      clients: "Database klien",
      parts: "Part management",
      reports: "Format & laporan",
      upload: "Upload & AI Scan"
    };
    $("pageTitle").textContent = titles[currentPage] || "Kawakib Haramain";
  }

  function render() {
    updateNavigation();
    const renderers = {
      dashboard: renderDashboard,
      clients: renderClients,
      parts: renderParts,
      reports: renderReports,
      upload: renderUpload
    };
    pageContent.innerHTML = renderers[currentPage]();
    bindPageEvents();
  }

  function renderDashboard() {
    const totalPaid = state.clients.filter(function (client) { return client.paid; }).length;
    const totalRecorded = state.clients.filter(function (client) { return client.recorded; }).length;
    const isEmpty = state.clients.length === 0 && state.parts.length === 0;
    const pendingHotelBookings = (state.hotelBookings || []).filter(function (booking) {
      const matchedPart = state.parts.some(function (part) {
        return Number(part.id) === Number(booking.partId) || (!!booking.groupNumber && booking.groupNumber === part.groupNumber);
      });
      return !matchedPart && !(booking.clientIds || []).length;
    });

    return `
      <section class="hero">
        <div class="eyebrow">VISA OPERATIONS SYSTEM · VERSION 0.5</div>
        <h2>Upload berkas, baca data, lalu kelola klien dalam satu tempat.</h2>
        <p>Mulai dari dokumen yang masuk. Sistem membantu membaca paspor dan tiket, kemudian hasilnya diperiksa sebelum disimpan ke database.</p>
        <button class="button" data-go="upload">⇧ Upload berkas pertama</button>
      </section>

      <section class="stats-grid">
        <div class="card stat-card"><div class="stat-icon">♙</div><div class="stat-number">${state.clients.length}</div><div class="stat-label">Total klien</div></div>
        <div class="card stat-card"><div class="stat-icon">▤</div><div class="stat-number">${state.parts.length}</div><div class="stat-label">Total part</div></div>
        <div class="card stat-card"><div class="stat-icon">💰</div><div class="stat-number">${totalPaid}</div><div class="stat-label">Sudah dibayar</div></div>
        <div class="card stat-card"><div class="stat-icon">📚</div><div class="stat-number">${totalRecorded}</div><div class="stat-label">Sudah dicatat</div></div>
      </section>

      ${isEmpty ? `
        <section class="card empty-dashboard">
          <div class="empty-illustration">♙</div>
          <h3>Database masih kosong</h3>
          <p class="hint">Belum ada klien atau part contoh. Upload foto paspor dan PDF tiket untuk mulai mengisi database.</p>
          <button class="button button-primary" data-go="upload">Mulai upload dokumen</button>
        </section>
      ` : `
        <section class="page-grid">
          <div class="card">
            <div class="card-head"><h3>Identitas sumber klien</h3><span class="tag">Warna nama</span></div>
            <div class="source-legend">
              ${Object.keys(CONFIG.sources).filter(function (key) { return key !== "Belum dipilih"; }).map(function (key) {
                const item = CONFIG.sources[key];
                return `<div class="source-card"><span class="source-emoji">${item.emoji}</span><div class="source-name">${key}</div><div class="source-caption">Asal klien</div></div>`;
              }).join("")}
            </div>
            <p class="hint" style="margin-top:10px">🟢 Hanif · 🔴 Miftah · 🟡 Dilan</p>
          </div>
          <div class="card">
            <div class="card-head"><h3>Part terbaru</h3><button class="button" data-go="parts">Kelola part</button></div>
            ${state.parts.slice().sort(function (a,b) { return b.id-a.id; }).slice(0,4).map(function (part) {
              return `<div class="client-row"><div><div class="client-name">Part ${part.id} · ${escapeHTML(part.handler)}</div><div class="client-meta">${escapeHTML(part.service)} · ${part.clientIds.length} Pax · ${formatDate(part.brnStart,false)} – ${formatDate(part.brnEnd,false)}</div></div><button class="button" data-open-report="${part.id}">Format</button></div>`;
            }).join("") || `<div class="empty-state">Belum ada part.</div>`}
          </div>
        </section>
      `}

      <section class="card">
        <div class="card-head"><h3>Warna sumber klien</h3><span class="tag">Penanda internal</span></div>
        <div class="source-legend">
          <div class="source-card"><span class="source-emoji">🟢</span><div class="source-name">Hanif</div></div>
          <div class="source-card"><span class="source-emoji">🔴</span><div class="source-name">Miftah</div></div>
          <div class="source-card"><span class="source-emoji">🟡</span><div class="source-name">Dilan</div></div>
        </div>
      </section>
      <section class="card">
        <div class="card-head"><h3>Backup data</h3><span class="tag">Penyimpanan lokal</span></div>
        <p class="hint">Data klien dan part tersimpan di browser pada perangkat ini. Unduh backup secara berkala jika sudah mulai mengisi database.</p>
        <button class="button" id="exportBackup">Unduh backup data JSON</button>
        <button class="button button-danger" id="clearDatabase">Kosongkan database</button>
      </section>
      <section class="card">
        <div class="card-head"><h3>Booking hotel menunggu dipasangkan</h3><span class="tag">${pendingHotelBookings.length} data</span></div>
        ${pendingHotelBookings.length ? pendingHotelBookings.map(function (booking) {
          return `<div class="client-row">
            <div><div class="client-name">${escapeHTML(booking.name || "Hotel")}</div><div class="client-meta">${escapeHTML(booking.agreementNumber || "Agreement belum terbaca")} · ${formatDate(booking.checkIn,false)} – ${formatDate(booking.checkOut,false)}</div></div>
            <select data-assign-hotel="${escapeHTML(booking.id)}" aria-label="Pasangkan booking hotel ke part">
              <option value="">Pilih part</option>
              ${state.parts.map(function (part) { return `<option value="${part.id}">Part ${part.id}</option>`; }).join("")}
            </select>
          </div>`;
        }).join("") : `<div class="empty-state">Tidak ada booking hotel yang menunggu. Data hotel yang cocok dengan klien akan otomatis masuk ke part terkait.</div>`}
      </section>
    `;
  }

  function renderClients() {
    const clients = state.clients.filter(function (client) {
      const matchesSearch = String(client.name || "").toLowerCase().includes(searchText.toLowerCase());
      const matchesService = serviceFilter === "Semua" || client.service === serviceFilter;
      const matchesHandler = handlerFilter === "Semua" || client.handler === handlerFilter;
      return matchesSearch && matchesService && matchesHandler;
    });

    return `
      <section class="card">
        <div class="card-head"><div><h2>Database seluruh klien</h2><div class="hint">Pilih beberapa klien, termasuk yang masuk pada tanggal berbeda.</div></div><span class="tag">${state.clients.length} data</span></div>
        <div class="form-grid">
          <div class="field"><label for="clientSearch">Cari nama klien</label><input id="clientSearch" value="${escapeHTML(searchText)}" placeholder="Ketik nama klien..."></div>
          <div class="field"><label for="serviceFilter">Jenis layanan</label><select id="serviceFilter"><option>Semua</option>${CONFIG.services.map(function (service) { return `<option ${serviceFilter===service?"selected":""}>${service}</option>`; }).join("")}</select></div>
          <div class="field"><label for="handlerFilter">Petugas</label><select id="handlerFilter"><option>Semua</option>${CONFIG.handlers.map(function (handler) { return `<option ${handlerFilter===handler?"selected":""}>${handler}</option>`; }).join("")}</select></div>
          <div class="field"><label>&nbsp;</label><button class="button button-full" id="resetFilters">Reset filter</button></div>
        </div>
        <div class="button-row" style="margin-bottom:10px">
          <button class="button" id="selectVisible">Pilih semua hasil filter</button>
          <button class="button" id="clearSelection">Batalkan pilihan</button>
          <button class="button button-primary" data-go="parts">Buat part (${selectedClientIds.size}) →</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Pilih</th><th>Nama klien</th><th>Sumber</th><th>Layanan</th><th>Petugas</th><th>Awal BRN</th><th>Hari</th><th>Status</th><th>Part</th></tr></thead>
            <tbody>
              ${clients.map(function (client) {
                const info = sourceInfo(client.source);
                return `<tr>
                  <td><input type="checkbox" class="client-pick" data-id="${client.id}" ${selectedClientIds.has(client.id)?"checked":""} aria-label="Pilih ${escapeHTML(client.name)}"></td>
                  <td><strong>${escapeHTML(client.name)}</strong><div class="client-meta">#${client.id}${client.passportNumber ? " · "+escapeHTML(client.passportNumber) : ""}</div><div class="client-meta">${client.documents && client.documents.passport ? "🛂" : "⚪"} ${client.documents && client.documents.arrivalTicket ? "✈️" : "⚪"} ${client.documents && client.documents.returnTicket ? "↩️" : "⚪"}</div>
                    <details class="client-detail-edit"><summary>Edit paspor & penerbangan</summary>
                      <div class="client-detail-grid">
                        <label>Nomor paspor<input data-client-field="passportNumber" data-id="${client.id}" value="${escapeHTML(client.passportNumber || "")}"></label>
                        <label>Tgl datang<input type="date" data-client-field="arrivalDate" data-id="${client.id}" value="${escapeHTML(client.arrivalDate || "")}"></label>
                        <label>Flight datang<input data-client-field="arrivalFlight" data-id="${client.id}" value="${escapeHTML(client.arrivalFlight || "")}"></label>
                        <label>Jam datang<input type="time" data-client-field="arrivalTime" data-id="${client.id}" value="${escapeHTML(client.arrivalTime || "")}"></label>
                        <label>Bandara datang<input data-client-field="arrivalAirport" data-id="${client.id}" value="${escapeHTML(client.arrivalAirport || "")}"></label>
                        <label>Tgl pulang<input type="date" data-client-field="departureDate" data-id="${client.id}" value="${escapeHTML(client.departureDate || "")}"></label>
                        <label>Flight pulang<input data-client-field="departureFlight" data-id="${client.id}" value="${escapeHTML(client.departureFlight || "")}"></label>
                        <label>Jam pulang<input type="time" data-client-field="departureTime" data-id="${client.id}" value="${escapeHTML(client.departureTime || "")}"></label>
                        <label>Bandara pulang<input data-client-field="departureAirport" data-id="${client.id}" value="${escapeHTML(client.departureAirport || "")}"></label>
                        <label>PNR<input data-client-field="pnr" data-id="${client.id}" value="${escapeHTML(client.pnr || "")}"></label>
                      </div>
                    </details></td>
                  <td><select class="client-source" data-id="${client.id}">${Object.keys(CONFIG.sources).map(function (source) { return `<option ${client.source===source?"selected":""}>${source}</option>`; }).join("")}</select><div class="client-meta"><span class="source-dot ${info.colorClass}"></span>${escapeHTML(client.source || "Belum dipilih")}</div></td>
                  <td><select class="client-service" data-id="${client.id}"><option value="">Pilih</option>${CONFIG.services.map(function (service) { return `<option value="${service}" ${client.service===service?"selected":""}>${service}</option>`; }).join("")}</select></td>
                  <td><select class="client-handler" data-id="${client.id}"><option value="">Pilih</option>${CONFIG.handlers.map(function (handler) { return `<option value="${handler}" ${client.handler===handler?"selected":""}>${handler}</option>`; }).join("")}</select></td>
                  <td><input class="client-brn-start" data-id="${client.id}" type="date" value="${escapeHTML(client.brnStart || "")}" aria-label="Awal BRN"></td>
                  <td><input class="client-brn-days" data-id="${client.id}" type="number" min="1" max="365" value="${client.brnDays || ""}" placeholder="—" aria-label="Durasi BRN"></td>
                  <td>${client.paid?"💰":"—"} ${client.recorded?"📚":"—"}</td>
                  <td>${client.partId || "—"}</td>
                </tr>`;
              }).join("") || `<tr><td colspan="9"><div class="empty-state">Belum ada klien. Upload berkas atau tambah klien manual.</div></td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="hint" style="margin-top:10px">🟢 Hanif &nbsp; 🔴 Miftah &nbsp; 🟡 Dilan &nbsp; · Pilih layanan, petugas, dan awal/durasi BRN langsung dari tabel.</div>
      </section>

      <section class="card" id="addClientSection">
        <div class="card-head"><h3>Tambah klien baru</h3><span class="tag">Input manual</span></div>
        <form id="addClientForm">
          <div class="form-grid">
            <div class="field"><label>Nama sesuai paspor *</label><input name="name" required placeholder="Nama lengkap"></div>
            <div class="field"><label>Nomor paspor</label><input name="passportNumber" placeholder="Nomor paspor"></div>
            <div class="field"><label>Asal klien</label><select name="source">${Object.keys(CONFIG.sources).map(function (source) { return `<option ${source === "Belum dipilih" ? "selected" : ""}>${source}</option>`; }).join("")}</select></div>
            <div class="field"><label>Jenis layanan</label><select name="service">${CONFIG.services.map(function (service) { return `<option>${service}</option>`; }).join("")}</select></div>
            <div class="field"><label>Petugas</label><select name="handler">${CONFIG.handlers.map(function (handler) { return `<option>${handler}</option>`; }).join("")}</select></div>
            <div class="field"><label>Awal periode BRN</label><input name="brnStart" type="date" value="2026-11-30" required></div>
            <div class="field"><label>Durasi BRN (hari)</label><input name="brnDays" type="number" min="1" value="8" required></div>
            <div class="field"><label>Tanggal kedatangan</label><input name="arrivalDate" type="date"></div>
            <div class="field"><label>Nomor penerbangan datang</label><input name="arrivalFlight" placeholder="Contoh: VF569"></div>
            <div class="field"><label>Jam kedatangan</label><input name="arrivalTime" type="time"></div>
            <div class="field"><label>Bandara kedatangan</label><select name="arrivalAirport"><option value="">Belum diisi</option><option>Madinah</option><option>Jeddah</option><option>Other</option></select></div>
            <div class="field"><label>Tanggal kepulangan</label><input name="departureDate" type="date"></div>
            <div class="field"><label>Nomor penerbangan pulang</label><input name="departureFlight" placeholder="Contoh: SV834"></div>
            <div class="field"><label>Jam kepulangan</label><input name="departureTime" type="time"></div>
            <div class="field"><label>Bandara kepulangan</label><select name="departureAirport"><option value="">Belum diisi</option><option>Madinah</option><option>Jeddah</option><option>Other</option></select></div>
          </div>
          <div class="button-row"><button class="button button-primary" type="submit">Simpan klien</button></div>
        </form>
      </section>
    `;
  }

  function getPartCalculation(clients, baseDays) {
    if (!clients.length) return null;
    const starts = clients.map(function (client) { return client.brnStart; }).filter(Boolean).sort();
    const ends = clients.map(getClientEndDate).filter(Boolean).sort();
    if (!starts.length || !ends.length) return null;
    const start = starts[0];
    const end = ends[ends.length - 1];
    const totalDays = inclusiveDays(start, end);
    return {
      start: start,
      end: end,
      totalDays: totalDays,
      baseDays: Number(baseDays || 0),
      extraDays: Math.max(0, totalDays - Number(baseDays || 0))
    };
  }

  function renderParts() {
    const clients = selectedClients();
    const defaultBase = clients.length ? Math.max.apply(null, clients.map(function (client) { return Number(client.brnDays || 1); })) : 90;
    const calculation = getPartCalculation(clients, defaultBase);
    const detectedGroupNumbers = Array.from(new Set(clients.map(function (client) { return client.groupNumber; }).filter(Boolean)));
    const suggestedGroupNumber = detectedGroupNumbers.length === 1 ? detectedGroupNumbers[0] : "";
    const detectedServices = Array.from(new Set(clients.map(function (client) { return client.service; }).filter(Boolean)));
    const suggestedService = detectedServices.length === 1 ? detectedServices[0] : "";

    return `
      <div class="page-grid">
        <section class="card">
          <div class="card-head"><h2>Susun part baru</h2><span class="tag">${clients.length} dipilih</span></div>
          <p class="hint">Klien boleh berasal dari tanggal input dan tanggal kedatangan yang berbeda. Admin yang menentukan siapa saja yang digabung.</p>
          ${clients.length ? `<div class="client-list">${clients.map(function (client) {
            return `<div class="client-row"><div><div class="client-name">${escapeHTML(client.name)}</div><div class="client-meta">${escapeHTML(client.service)} · ${client.brnDays} hari</div></div><span>${sourceMarker(client.source)}</span></div>`;
          }).join("")}</div>` : `<div class="empty-state">Belum ada klien dipilih.</div>`}
          <button class="button button-full" data-go="clients">Pilih klien dari database</button>
        </section>

        <section class="card">
          <h3>Pengaturan part</h3>
          <form id="createPartForm">
            <div class="field"><label>Nomor part</label><input name="partNumber" type="number" min="1" value="${nextPartId()}"></div>
            <div class="form-grid">
              <div class="field"><label>Jenis layanan</label><select name="service">${CONFIG.services.map(function (service) { return `<option ${suggestedService===service?"selected":""}>${service}</option>`; }).join("")}</select></div>
              <div class="field"><label>Petugas</label><select name="handler">${CONFIG.handlers.map(function (handler) { return `<option>${handler}</option>`; }).join("")}</select></div>
              <div class="field"><label>Negara / keterangan</label><input name="country" value="Indonesia"></div>
              <div class="field"><label>Group Number</label><input name="groupNumber" value="${escapeHTML(suggestedGroupNumber)}" placeholder="Jika sudah tersedia"></div>
              <div class="field"><label>Dasar durasi part (hari)</label><input name="baseDays" id="partBaseDays" type="number" min="1" value="${defaultBase}"></div>
              <div class="field"><label>Tambahan per pax per hari (Rp)</label><input name="extraRate" type="number" min="0" value="0"></div>
            </div>
            <p class="hint">Tarif Rp0 berarti nominal tambahan belum ditetapkan. Rumus simulasi: tambahan hari × tarif × jumlah pax.</p>
            <button class="button button-primary button-full" type="submit" ${clients.length ? "" : "disabled"}>Buat part & hitung BRN</button>
          </form>
        </section>
      </div>

      <section class="card">
        <h3>Pratinjau perhitungan BRN</h3>
        ${calculation ? `<div class="metric-grid">
          <div class="metric"><span>Jumlah klien</span><strong>${clients.length}</strong></div>
          <div class="metric"><span>Rentang bersama</span><strong>${calculation.totalDays}</strong><span>hari</span></div>
          <div class="metric"><span>Dasar durasi</span><strong id="previewBase">${calculation.baseDays}</strong><span>hari</span></div>
          <div class="metric"><span>Tambahan</span><strong id="previewExtra">${calculation.extraDays}</strong><span>hari</span></div>
        </div><p class="hint" style="margin-top:10px">Mulai ${formatDate(calculation.start)} · Berakhir ${formatDate(calculation.end)}. Tanggal awal dihitung sebagai hari pertama.</p>` : `<div class="empty-state">Pilih klien untuk melihat hitungan rentang BRN.</div>`}
      </section>

      <section class="card">
        <div class="card-head"><h3>Part tersimpan</h3><span class="tag">${state.parts.length} part</span></div>
        ${state.parts.slice().sort(function (a,b) { return b.id-a.id; }).map(function (part) {
          return `<div class="client-row">
            <div><div class="client-name">Part ${part.id} · ${escapeHTML(part.handler)}</div><div class="client-meta">${escapeHTML(part.service)} · ${part.clientIds.length} Pax · ${formatDate(part.brnStart,false)} – ${formatDate(part.brnEnd,false)} (${part.brnDays} hari)</div></div>
            <button class="button" data-open-report="${part.id}">Format part</button>
          </div>`;
        }).join("") || `<div class="empty-state">Belum ada part tersimpan.</div>`}
      </section>
    `;
  }

  function distinctScheduleLines(clients, type) {
    const isArrival = type === "arrival";
    const keys = new Set();
    const lines = [];
    clients.forEach(function (client) {
      const date = isArrival ? client.arrivalDate : client.departureDate;
      const flight = isArrival ? client.arrivalFlight : client.departureFlight;
      const time = isArrival ? client.arrivalTime : client.departureTime;
      const airport = isArrival ? client.arrivalAirport : client.departureAirport;
      if (!date && !flight && !time && !airport) return;
      const key = [date, flight, time, airport].join("|");
      if (keys.has(key)) return;
      keys.add(key);
      lines.push({
        date: date,
        flight: flight || "—",
        time: time || "—",
        airport: airport || "—"
      });
    });
    return lines;
  }

  function airportArabic(airport) {
    if (airport === "Madinah") return "المدينة";
    if (airport === "Jeddah") return "جدة";
    return airport || "—";
  }

  function buildInternalReport(part) {
    const clients = getPartClients(part);
    const names = clients.map(function (client, index) {
      return (index + 1) + ". " + client.name + " " + sourceMarker(client.source) +
        (client.paid ? " 💰" : "") + (client.recorded ? " 📚" : "");
    }).join("\n");

    return [
      "Part " + part.id + " ✅",
      part.service.toUpperCase(),
      part.handler.toUpperCase(),
      "",
      names,
      "",
      "BRN: " + formatDate(part.brnStart, false) + " - " + formatDate(part.brnEnd, false) + " (" + part.brnDays + " hari)"
    ].join("\n");
  }

  function buildTalaReport(part, clients) {
    const arrivals = distinctScheduleLines(clients, "arrival");
    const departures = distinctScheduleLines(clients, "departure");
    const code = part.service === "Long Stay" ? "LS" : part.service === "Visa + Hotel" ? "VH" : "SS";
    const countryArabic = /indonesia/i.test(part.country || "") ? "اندونيسيا" : (part.country || "اندونيسيا");

    function scheduleBlock(items, kind) {
      if (!items.length) return "";
      return items.map(function (item, index) {
        const prefix = items.length > 1 ? (index + 1) + ". " : "";
        const airport = item.airport && item.airport !== "—" ? item.airport : "";
        const airportAr = airport === "Madinah" || airport === "Medina" ? "المدينة" :
          airport === "Jeddah" ? "جدة" : airport;
        if (kind === "arrival") {
          return prefix +
            "تاريخ الوصول : " + formatTalaDate(item.date) + "\n" +
            "رقم رحلة الوصول : " + (item.flight === "—" ? "" : item.flight) + "\n" +
            "وقت وصول الرحلة : " + (item.time === "—" ? "" : item.time.replace(":", ".")) + "\n" +
            "مطار " + airportAr;
        }
        return prefix +
          "تاريخ المغادرة : " + formatTalaDate(item.date) + "\n" +
          "رقم رحلة المغادرة : " + (item.flight === "—" ? "" : item.flight) + "\n" +
          "وقت مغادرة الرحلة : " + (item.time === "—" ? "" : item.time.replace(":", ".")) + "\n" +
          "مطار " + airportAr;
      }).join("\n");
    }

    return [
      "خدمة " + code + " part " + part.id + " - " + countryArabic,
      "",
      "رقم المجموعة : " + (part.groupNumber || ""),
      "العدد : " + clients.length,
      "",
      scheduleBlock(arrivals, "arrival"),
      "",
      scheduleBlock(departures, "departure")
    ].join("\n").trim();
  }

  function buildDaleelReport(part, clients) {
    const arrivals = distinctScheduleLines(clients, "arrival");
    const departures = distinctScheduleLines(clients, "departure");
    const hotels = getPartHotels(part);
    const code = part.service === "Long Stay" ? "LS" : part.service === "Visa + Hotel" ? "VH" : "SS";

    function scheduleLine(item) {
      return [formatDaleelDate(item.date, false), item.flight !== "—" ? item.flight : ""].filter(Boolean).join(" ");
    }

    let text = [
      "NEW GROUP " + code + " part " + part.id,
      "",
      "- Group Number :",
      part.groupNumber || "",
      "Total Pax : " + clients.length + " PAX",
      "Arrival : " + (arrivals.length ? arrivals.map(scheduleLine).join("\n           ") : ""),
      "Departure : " + (departures.length ? departures.map(scheduleLine).join("\n              ") : ""),
      "",
      "________________________"
    ].join("\n");

    if (hotels.length) {
      hotels.forEach(function (hotel, index) {
        text += "\n\n- Hotel Mecca " + (index + 1) + " : " + (hotel.name || "") +
          "\nAgreement Number :\n" + (hotel.agreementNumber || "") +
          "\nDate in : " + formatDaleelDate(hotel.checkIn, true) +
          "\nDate out : " + formatDaleelDate(hotel.checkOut, true);
      });
    } else {
      text += "\n\n- Hotel Mecca 1 :\nAgreement Number :\nDate in :\nDate out :";
    }
    return text;
  }

  function renderHotels(part) {
    const hotels = getPartHotels(part);
    if (!hotels.length) return `<div class="empty-state">Belum ada data hotel yang cocok dengan klien di part ini.</div>`;
    return hotels.map(function (hotel) {
      const guestNames = hotel.guestNames && hotel.guestNames.length ? hotel.guestNames.join(", ") : "";
      return `<div class="client-row">
        <div><div class="client-name">${escapeHTML(hotel.name || "Hotel belum bernama")}</div>
        <div class="client-meta">Agreement: ${escapeHTML(hotel.agreementNumber || "—")} · ${formatDate(hotel.checkIn,false)} – ${formatDate(hotel.checkOut,false)}${hotel.groupNumber ? " · Group: " + escapeHTML(hotel.groupNumber) : ""}${guestNames ? " · Tamu: " + escapeHTML(guestNames) : ""}</div></div>
        <span class="tag">${hotel.sourceFile ? "Dari dokumen" : "Input admin"}</span>
      </div>`;
    }).join("");
  }

  function renderReports() {
    const part = getPart(activeReportPartId) || state.parts[0];
    if (!part) return `<section class="card"><div class="empty-state">Belum ada part. Buat part dari Database Klien terlebih dahulu.</div></section>`;
    activeReportPartId = part.id;
    const clients = getPartClients(part);
    const internal = buildInternalReport(part);
    const tala = buildTalaReport(part, clients);
    const daleel = buildDaleelReport(part, clients);

    return `
      <section class="card">
        <div class="card-head"><div><h2>Generator 3 format</h2><div class="hint">Satu data part dipakai untuk membuat ketiga format.</div></div><span class="tag">Part ${part.id}</span></div>
        <div class="field"><label for="reportPartSelect">Pilih part</label><select id="reportPartSelect">${state.parts.slice().sort(function (a,b) { return b.id-a.id; }).map(function (item) {
          return `<option value="${item.id}" ${item.id===part.id?"selected":""}>Part ${item.id} · ${item.handler || "Petugas belum dipilih"} · ${item.clientIds.length} Pax</option>`;
        }).join("")}</select></div>
        <div class="form-grid">
          <div class="field"><label>Jenis layanan</label><input value="${escapeHTML(part.service || "")}" readonly></div>
          <div class="field"><label>Jumlah klien</label><input value="${clients.length} Pax" readonly></div>
          <div class="field"><label>Periode BRN</label><input value="${formatDate(part.brnStart)} – ${formatDate(part.brnEnd)}" readonly></div>
          <div class="field"><label>Durasi</label><input value="${part.brnDays || ""} hari" readonly></div>
        </div>
        <form id="updatePartMeta" class="form-grid">
          <div class="field"><label>Group Number</label><input name="groupNumber" value="${escapeHTML(part.groupNumber || "")}" placeholder="Masukkan group number"></div>
          <div class="field"><label>Negara</label><input name="country" value="${escapeHTML(part.country || "Indonesia")}"></div>
          <div class="field"><label>&nbsp;</label><button class="button button-primary button-full" type="submit">Simpan informasi part</button></div>
        </form>
      </section>

      <section class="card">
        <div class="card-head"><h3>① Format Part Internal</h3><span class="tag">Grup internal</span></div>
        <div class="format-box" id="internalReportText">${escapeHTML(internal)}</div>
        <button class="button button-primary button-full" id="copyInternalReport" style="margin-top:10px">Salin FORMAT PART</button>
      </section>

      <section class="card">
        <div class="card-head"><h3>② Format Tala</h3><span class="tag">Bahasa Arab</span></div>
        <div class="format-box" id="talaReportText" dir="auto">${escapeHTML(tala)}</div>
        <button class="button button-primary button-full" id="copyTalaReport" style="margin-top:10px">Salin FORMAT TALA</button>
      </section>

      <section class="card">
        <div class="card-head"><h3>③ Format Daleel</h3><span class="tag">Bahasa Inggris</span></div>
        <div class="format-box" id="daleelReportText">${escapeHTML(daleel)}</div>
        <button class="button button-primary button-full" id="copyDaleelReport" style="margin-top:10px">Salin FORMAT DALEEL</button>
      </section>

      <section class="card">
        <div class="card-head"><h3>Data hotel & rooming list</h3><span class="tag">${getPartHotels(part).length} hotel</span></div>
        ${renderHotels(part)}
        <hr>
        <form id="addHotelForm">
          <div class="form-grid">
            <div class="field"><label>Nama hotel</label><input name="name" required placeholder="Contoh: Jawharah Jiwar Mahdudah"></div>
            <div class="field"><label>Agreement Number</label><input name="agreementNumber" placeholder="Nomor agreement"></div>
            <div class="field"><label>Check-in</label><input name="checkIn" type="date"></div>
            <div class="field"><label>Check-out</label><input name="checkOut" type="date"></div>
          </div>
          <div class="field"><label>Nama tamu (opsional, satu nama per baris)</label><textarea name="guestNames" rows="3" placeholder="Nama klien yang masuk booking hotel ini"></textarea></div>
          <button class="button" type="submit">+ Tambah data booking hotel ke part</button>
        </form>
        <p class="hint">Data hotel dari dokumen yang cocok dengan nama klien akan otomatis ditampilkan di sini. Form ini mencatat booking/konfirmasi hotel; pemesanan langsung ke supplier hotel memerlukan integrasi akun atau API supplier.</p>
      </section>
    `;
  }

  function renderUpload() {
    const typeLabels = {
      passport: "Paspor", ticket: "Tiket penerbangan", hotel: "Booking hotel",
      mixed: "Dokumen campuran", other: "Belum dikenali"
    };

    const resultCards = scanResults.map(function (result, index) {
      const f = result.fields || {};
      const segments = Array.isArray(f.flightSegments) ? f.flightSegments : [];
      const hotels = Array.isArray(f.hotels) ? f.hotels : [];
      const direction = segments.length ? segments[0].direction : "unknown";
      const segmentSummary = segments.map(function (segment) {
        const dir = segment.direction === "arrival" ? "Pergi / tiba di Saudi" :
          segment.direction === "departure" ? "Pulang / keluar Saudi" : "Arah belum pasti";
        return `<div class="client-row"><div><strong>${escapeHTML(segment.flightNumber || "Nomor flight belum terbaca")}</strong><div class="client-meta">${escapeHTML(formatDate(segment.date))} · ${escapeHTML(segment.time || "Jam belum terbaca")} · ${escapeHTML(segment.route || "Rute belum terbaca")}</div></div><span class="status-badge ${segment.direction === "unknown" ? "status-warn" : "status-good"}">${dir}</span></div>`;
      }).join("");

      const hotelSummary = hotels.map(function (hotel, hotelIndex) {
        return `<div class="client-row"><div><strong>${escapeHTML(hotel.name || "Nama hotel belum terbaca")}</strong><div class="client-meta">Agreement: ${escapeHTML(hotel.agreementNumber || "—")} · ${escapeHTML(formatDate(hotel.checkIn))} – ${escapeHTML(formatDate(hotel.checkOut))}${hotel.guestNames && hotel.guestNames.length ? " · Tamu: " + escapeHTML(hotel.guestNames.join(", ")) : ""}</div></div><span class="tag">Hotel ${hotelIndex + 1}</span></div>`;
      }).join("");

      return `<article class="scan-result">
        <div class="scan-result-head">
          <div><strong>${escapeHTML(result.fileName)}</strong><div class="client-meta">${typeLabels[result.type] || "Dokumen"} · ${Math.max(1, Math.round((result.size || 0)/1024))} KB</div></div>
          <span class="status-badge ${result.success ? "status-good" : "status-warn"}">${result.success ? "Teks terbaca" : "Perlu dicek"}</span>
        </div>
        ${result.error ? `<p class="scan-error">${escapeHTML(result.error)}</p>` : ""}
        <div class="scan-fields">
          <label><span>Jenis dokumen</span><select class="scan-edit" data-scan-index="${index}" data-scan-field="documentType">
            ${["passport","ticket","hotel","mixed","other"].map(function (type) { return `<option value="${type}" ${result.type===type?"selected":""}>${typeLabels[type]}</option>`; }).join("")}
          </select></label>
          <label><span>Nama penumpang / klien</span><input class="scan-edit" data-scan-index="${index}" data-scan-field="name" value="${escapeHTML(f.name || "")}" placeholder="Belum terbaca"></label>
          <label><span>Nama lain dalam tiket (pisahkan koma)</span><input class="scan-edit" data-scan-index="${index}" data-scan-field="passengerNames" value="${escapeHTML((f.passengerNames || []).join(", "))}" placeholder="Jika satu tiket berisi beberapa pax"></label>
          <label><span>Nomor paspor</span><input class="scan-edit" data-scan-index="${index}" data-scan-field="passportNumber" value="${escapeHTML(f.passportNumber || "")}"></label>
          <label><span>PNR / Booking reference</span><input class="scan-edit" data-scan-index="${index}" data-scan-field="pnr" value="${escapeHTML(f.pnr || "")}"></label>
          <label><span>Group Number (jika ada)</span><input class="scan-edit" data-scan-index="${index}" data-scan-field="groupNumber" value="${escapeHTML(f.groupNumber || "")}"></label>
          <label><span>Nomor Part (jika ada)</span><input class="scan-edit" data-scan-index="${index}" data-scan-field="partNumber" value="${escapeHTML(f.partNumber || "")}"></label>
          <label><span>Arah tiket jika belum terdeteksi</span><select class="scan-edit" data-scan-index="${index}" data-scan-field="flightDirection">
            <option value="unknown" ${direction==="unknown"?"selected":""}>Belum diketahui</option>
            <option value="arrival" ${direction==="arrival"?"selected":""}>Pergi / kedatangan ke Saudi</option>
            <option value="departure" ${direction==="departure"?"selected":""}>Pulang / keberangkatan dari Saudi</option>
          </select></label>
        </div>
        ${segments.length ? `<h4>Jadwal penerbangan yang dikenali</h4>${segmentSummary}` : ""}
        ${f.arrivalFlight || f.departureFlight ? `<div class="hint">Pergi: ${escapeHTML(f.arrivalFlight || "—")} · ${escapeHTML(formatDate(f.arrivalDate))} · ${escapeHTML(f.arrivalTime || "—")} · ${escapeHTML(f.arrivalAirport || "—")}<br>Pulang: ${escapeHTML(f.departureFlight || "—")} · ${escapeHTML(formatDate(f.departureDate))} · ${escapeHTML(f.departureTime || "—")} · ${escapeHTML(f.departureAirport || "—")}</div>` : ""}
        ${hotels.length ? `<h4>Data hotel yang dikenali</h4>${hotelSummary}` : ""}
        <details><summary>Lihat teks hasil baca</summary><pre class="scan-text">${escapeHTML(result.text || "Tidak ada teks terbaca.")}</pre></details>
      </article>`;
    }).join("");

    const hotelCount = scanResults.reduce(function (total, result) {
      return total + ((result.fields && result.fields.hotels) ? result.fields.hotels.length : 0);
    }, 0);

    return `
      <section class="card">
        <div class="card-head"><div><h2>Upload berkas klien</h2><p class="hint">Upload paspor, tiket pergi/pulang, dan dokumen hotel sekaligus. Sistem akan mengelompokkan jenis dokumen.</p></div><span class="tag">PDF · JPG · PNG · WEBP</span></div>
        <label class="upload-zone upload-zone-active" for="documentFiles">
          <div class="upload-icon">⇧</div><strong>Ketuk untuk memilih semua berkas</strong>
          <p class="hint">Boleh campur foto dan PDF. Maksimal 25 MB per file.</p>
          <span class="button button-primary">Pilih berkas</span>
        </label>
        <input id="documentFiles" class="file-input-hidden" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp">
        <div class="card-head" style="margin-top:16px"><h3>Daftar upload</h3><span class="tag">${chosenFiles.length} file</span></div>
        ${chosenFiles.length ? chosenFiles.map(function (file, index) {
          return `<div class="file-item"><span>📄 ${escapeHTML(file.name)}<small>${Math.max(1, Math.round(file.size/1024))} KB</small></span><button class="button button-danger" data-remove-file="${index}" type="button">Hapus</button></div>`;
        }).join("") : `<div class="empty-state">Belum ada berkas yang dipilih.</div>`}
        <div class="button-row" style="margin-top:12px">
          <button class="button button-primary" id="scanDocuments" ${chosenFiles.length && !isScanning ? "" : "disabled"}>${isScanning ? "Sedang membaca..." : "✦ Baca & klasifikasikan otomatis"}</button>
          <button class="button" id="clearFiles" ${chosenFiles.length && !isScanning ? "" : "disabled"}>Kosongkan daftar</button>
        </div>
        ${isScanning ? `<div class="scan-progress" id="scanProgress">${escapeHTML(scanProgressText || "Menyiapkan pembacaan...")}</div>` : ""}
      </section>

      ${scanResults.length ? `
        <section class="card">
          <div class="card-head"><div><h2>Hasil pembacaan & pencocokan</h2><p class="hint">Periksa kategori dokumen, nama, arah penerbangan, dan data hotel. Koreksi jika ada yang salah.</p></div><span class="tag">${scanResults.length} dokumen · ${hotelCount} data hotel</span></div>
          <div class="scan-results-list">${resultCards}</div>
          <div class="notice" style="margin-top:12px"><strong>Aturan pencocokan:</strong> paspor dan tiket digabung berdasarkan nomor paspor atau nama yang cocok. Rute menuju JED/MED dikenali sebagai kedatangan ke Saudi; rute dari JED/MED dikenali sebagai kepulangan. Jika rute tidak jelas, arah tiket harus dipilih admin.</div>
          <button class="button button-primary button-full" id="createDraftClients">Simpan hasil → Database Klien & Booking Hotel</button>
          <p class="hint" style="margin-top:8px">Sistem membuat satu klien per nama penumpang yang dikenali, menggabungkan dokumen yang cocok, dan menyimpan data hotel sebagai catatan booking. Data tetap perlu diverifikasi.</p>
        </section>
      ` : ""}

      <section class="card">
        <div class="card-head"><h3>Yang dikenali sistem</h3><span class="tag">v0.5 Smart Reader</span></div>
        <div class="page-grid">
          <div><strong>🛂 Paspor</strong><p class="hint">Jenis dokumen, nama, nomor paspor, kewarganegaraan, tanggal lahir, jenis kelamin, masa berlaku.</p></div>
          <div><strong>✈️ Tiket pergi & pulang</strong><p class="hint">Nama penumpang, nomor flight, tanggal, jam, rute, PNR, dan arah perjalanan.</p></div>
          <div><strong>🏨 Booking hotel</strong><p class="hint">Nama hotel, agreement number, check-in/out, serta nama tamu jika tertulis di dokumen.</p></div>
          <div><strong>🔗 Pencocokan</strong><p class="hint">Dokumen dengan nama/nomor paspor yang sama digabung ke satu klien. Data hotel yang memiliki nama tamu dapat ditautkan ke klien.</p></div>
        </div>
        <div class="notice" style="margin-top:12px"><strong>Catatan:</strong> pembaca menggunakan OCR dan aturan pengenalan dokumen di browser. Ini belum AI generatif/cloud. File diproses lokal di perangkat; koneksi internet diperlukan untuk memuat library OCR.</div>
      </section>
    `;
  }

  function findClientMatch(name, passportNumber) {
    const passportKey = String(passportNumber || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (passportKey) {
      const byPassport = state.clients.find(function (client) {
        return String(client.passportNumber || "").toUpperCase().replace(/[^A-Z0-9]/g, "") === passportKey;
      });
      if (byPassport) return byPassport;
    }
    const nameKey = normalizePersonName(name);
    if (!nameKey) return null;
    const exact = state.clients.find(function (client) { return normalizePersonName(client.name) === nameKey; });
    if (exact) return exact;

    const targetTokens = nameKey.split(" ").filter(Boolean);
    const possible = state.clients.map(function (client) {
      const tokens = normalizePersonName(client.name).split(" ").filter(Boolean);
      const overlap = targetTokens.filter(function (token) { return tokens.includes(token); }).length;
      const score = overlap / Math.max(targetTokens.length, tokens.length, 1);
      const sameLast = targetTokens[targetTokens.length - 1] === tokens[tokens.length - 1];
      return { client: client, score: score, sameLast: sameLast };
    }).filter(function (item) { return item.score >= 0.8 && item.sameLast; }).sort(function (a,b) { return b.score-a.score; });
    return possible.length ? possible[0].client : null;
  }

  function getOrCreateClient(name, fields) {
    const cleanName = normalizePersonName(name);
    if (!cleanName || cleanName.length < 5) return null;
    let client = findClientMatch(cleanName, fields.passportNumber);
    let created = false;
    if (!client) {
      client = {
        id: nextClientId(),
        name: cleanName,
        passportNumber: fields.passportNumber || "",
        nationality: fields.nationality || "",
        dateOfBirth: fields.dateOfBirth || "",
        sex: fields.sex || "",
        passportExpiry: fields.passportExpiry || "",
        source: "Belum dipilih",
        service: "",
        handler: "",
        brnStart: "",
        brnDays: 0,
        brnEnd: "",
        arrivalDate: "",
        arrivalFlight: "",
        arrivalTime: "",
        arrivalAirport: "",
        departureDate: "",
        departureFlight: "",
        departureTime: "",
        departureAirport: "",
        paid: false,
        recorded: false,
        partId: null,
        documents: { passport: false, arrivalTicket: false, returnTicket: false },
        sourceFiles: [],
        pendingFlights: []
      };
      state.clients.push(client);
      created = true;
    }
    if (fields.passportNumber) client.passportNumber = client.passportNumber || fields.passportNumber;
    if (fields.nationality) client.nationality = client.nationality || fields.nationality;
    if (fields.dateOfBirth) client.dateOfBirth = client.dateOfBirth || fields.dateOfBirth;
    if (fields.sex) client.sex = client.sex || fields.sex;
    if (fields.passportExpiry) client.passportExpiry = client.passportExpiry || fields.passportExpiry;
    if (fields.groupNumber) client.groupNumber = client.groupNumber || fields.groupNumber;
    if (fields.serviceCode && !client.service) {
      client.service = fields.serviceCode === "LS" ? "Long Stay" : fields.serviceCode === "VH" ? "Visa + Hotel" : "Short Stay";
    }
    client.documents = client.documents || { passport: false, arrivalTicket: false, returnTicket: false };
    client.sourceFiles = client.sourceFiles || [];
    return { client: client, created: created };
  }

  function assignFlightToClient(client, segment, fallbackDirection, fileName) {
    if (!segment) return;
    let direction = segment.direction || "unknown";
    if (direction === "unknown" && (fallbackDirection === "arrival" || fallbackDirection === "departure")) direction = fallbackDirection;
    const record = {
      flightNumber: segment.flightNumber || "",
      date: segment.date || "",
      time: segment.time || "",
      route: segment.route || "",
      airport: segment.airport || "",
      sourceFile: fileName || ""
    };
    if (direction === "arrival") {
      client.documents.arrivalTicket = true;
      client.arrivalDate = client.arrivalDate || record.date;
      client.arrivalFlight = client.arrivalFlight || record.flightNumber;
      client.arrivalTime = client.arrivalTime || record.time;
      client.arrivalAirport = client.arrivalAirport || record.airport;
    } else if (direction === "departure") {
      client.documents.returnTicket = true;
      client.departureDate = client.departureDate || record.date;
      client.departureFlight = client.departureFlight || record.flightNumber;
      client.departureTime = client.departureTime || record.time;
      client.departureAirport = client.departureAirport || record.airport;
    } else {
      client.pendingFlights = client.pendingFlights || [];
      const exists = client.pendingFlights.some(function (item) {
        return item.flightNumber === record.flightNumber && item.date === record.date && item.sourceFile === record.sourceFile;
      });
      if (!exists) client.pendingFlights.push(record);
    }
  }

  function importScanResults() {
    let addedClients = 0;
    let updatedClients = 0;
    let addedHotels = 0;
    let unmatchedHotels = 0;

    scanResults.slice().sort(function (a, b) {
      const rank = function (item) { return item.type === "hotel" ? 1 : 0; };
      return rank(a) - rank(b);
    }).forEach(function (result) {
      if (!result.success) return;
      const fields = result.fields || {};
      const names = Array.isArray(fields.passengerNames) ? fields.passengerNames.slice() : [];
      if (!names.length && fields.name) names.push(fields.name);
      if (fields.name && !names.length) names.push(fields.name);

      const isPassport = result.type === "passport" || !!fields.passportNumber;
      const isTicket = result.type === "ticket" || result.type === "mixed" || (fields.flightSegments && fields.flightSegments.length);
      const isHotel = result.type === "hotel" || result.type === "mixed" || (fields.hotels && fields.hotels.length);

      let matchedClients = [];
      if (isPassport && fields.name) {
        const found = getOrCreateClient(fields.name, fields);
        if (found) {
          if (found.created) addedClients += 1; else updatedClients += 1;
          found.client.documents.passport = true;
          matchedClients.push(found.client);
        }
      }

      if (isTicket) {
        names.forEach(function (passengerName) {
          const found = getOrCreateClient(passengerName, fields);
          if (!found) return;
          if (found.created) addedClients += 1; else updatedClients += 1;
          if (matchedClients.indexOf(found.client) === -1) matchedClients.push(found.client);
          const segments = Array.isArray(fields.flightSegments) ? fields.flightSegments : [];
          const fallbackDirection = fields.flightDirection || "unknown";
          if (segments.length) {
            segments.forEach(function (segment) {
              assignFlightToClient(found.client, segment, fallbackDirection, result.fileName);
            });
          } else {
            if (fields.arrivalFlight || fields.arrivalDate) {
              assignFlightToClient(found.client, {
                direction: "arrival", flightNumber: fields.arrivalFlight, date: fields.arrivalDate,
                time: fields.arrivalTime, airport: fields.arrivalAirport
              }, "arrival", result.fileName);
            }
            if (fields.departureFlight || fields.departureDate) {
              assignFlightToClient(found.client, {
                direction: "departure", flightNumber: fields.departureFlight, date: fields.departureDate,
                time: fields.departureTime, airport: fields.departureAirport
              }, "departure", result.fileName);
            }
          }
          found.client.pnr = found.client.pnr || fields.pnr || "";
          found.client.eTicket = found.client.eTicket || fields.eTicket || "";
        });
      }

      matchedClients.forEach(function (client) {
        client.sourceFiles = client.sourceFiles || [];
        if (!client.sourceFiles.includes(result.fileName)) client.sourceFiles.push(result.fileName);
      });

      if (isHotel) {
        const hotels = Array.isArray(fields.hotels) && fields.hotels.length ? fields.hotels : [{
          name: fields.hotelName || "",
          agreementNumber: fields.agreementNumber || "",
          checkIn: fields.checkIn || "",
          checkOut: fields.checkOut || "",
          guestNames: fields.guestNames || []
        }];
        hotels.forEach(function (hotel, index) {
          const agreement = String(hotel.agreementNumber || "").trim();
          const name = String(hotel.name || "").trim();
          const duplicate = (state.hotelBookings || []).some(function (item) {
            return (agreement && item.agreementNumber === agreement) ||
              (!agreement && name && item.name === name && item.checkIn === hotel.checkIn && item.checkOut === hotel.checkOut);
          });
          if (duplicate || (!name && !agreement)) return;
          const guestNames = Array.isArray(hotel.guestNames) ? hotel.guestNames : [];
          const clientIds = guestNames.map(function (guestName) {
            const match = findClientMatch(guestName, "");
            return match ? match.id : null;
          }).filter(Boolean);
          if (!clientIds.length && !fields.groupNumber) unmatchedHotels += 1;
          state.hotelBookings = state.hotelBookings || [];
          state.hotelBookings.push({
            id: "HB-" + Date.now() + "-" + index + "-" + addedHotels,
            name: name,
            agreementNumber: agreement,
            checkIn: hotel.checkIn || "",
            checkOut: hotel.checkOut || "",
            guestNames: guestNames,
            clientIds: clientIds,
            groupNumber: fields.groupNumber || "",
            partId: null,
            sourceFile: result.fileName,
            status: "Data terbaca - perlu konfirmasi"
          });
          addedHotels += 1;
        });
      }

      state.documents = state.documents || [];
      state.documents.push({
        id: "DOC-" + Date.now() + "-" + state.documents.length,
        fileName: result.fileName,
        type: result.type,
        readAt: new Date().toISOString(),
        passengerNames: names,
        status: "Sudah dibaca"
      });
    });

    return { addedClients: addedClients, updatedClients: updatedClients, addedHotels: addedHotels, unmatchedHotels: unmatchedHotels };
  }

  function bindPageEvents() {
    document.querySelectorAll("[data-go]").forEach(function (button) {
      button.addEventListener("click", function () {
        currentPage = button.dataset.go;
        render();
      });
    });

    document.querySelectorAll("[data-open-report]").forEach(function (button) {
      button.addEventListener("click", function () {
        activeReportPartId = Number(button.dataset.openReport);
        currentPage = "reports";
        render();
      });
    });

    if ($("clientSearch")) {
      $("clientSearch").addEventListener("input", function (event) {
        searchText = event.target.value;
        const cursor = event.target.selectionStart;
        pageContent.innerHTML = renderClients();
        bindPageEvents();
        $("clientSearch").focus();
        $("clientSearch").setSelectionRange(cursor, cursor);
      });
    }

    if ($("serviceFilter")) $("serviceFilter").addEventListener("change", function (event) {
      serviceFilter = event.target.value; render();
    });
    if ($("handlerFilter")) $("handlerFilter").addEventListener("change", function (event) {
      handlerFilter = event.target.value; render();
    });
    if ($("resetFilters")) $("resetFilters").addEventListener("click", function () {
      searchText = ""; serviceFilter = "Semua"; handlerFilter = "Semua"; render();
    });

    document.querySelectorAll(".client-pick").forEach(function (checkbox) {
      checkbox.addEventListener("change", function () {
        const id = Number(checkbox.dataset.id);
        if (checkbox.checked) selectedClientIds.add(id);
        else selectedClientIds.delete(id);
        const button = document.querySelector('[data-go="parts"]');
        if (button) button.textContent = "Buat part (" + selectedClientIds.size + ") →";
      });
    });

    if ($("selectVisible")) $("selectVisible").addEventListener("click", function () {
      state.clients.forEach(function (client) {
        const match = String(client.name || "").toLowerCase().includes(searchText.toLowerCase()) &&
          (serviceFilter === "Semua" || client.service === serviceFilter) &&
          (handlerFilter === "Semua" || client.handler === handlerFilter);
        if (match) selectedClientIds.add(client.id);
      });
      render();
    });
    if ($("clearSelection")) $("clearSelection").addEventListener("click", function () {
      selectedClientIds.clear(); render();
    });

    document.querySelectorAll(".client-source").forEach(function (select) {
      select.addEventListener("change", function () {
        const client = state.clients.find(function (item) { return item.id === Number(select.dataset.id); });
        if (!client) return;
        client.source = select.value;
        saveAndNotify("Sumber klien diperbarui.");
        render();
      });
    });

    document.querySelectorAll(".client-service, .client-handler, .client-brn-start, .client-brn-days").forEach(function (control) {
      control.addEventListener("change", function () {
        const client = state.clients.find(function (item) { return item.id === Number(control.dataset.id); });
        if (!client) return;
        if (control.classList.contains("client-service")) client.service = control.value;
        if (control.classList.contains("client-handler")) client.handler = control.value;
        if (control.classList.contains("client-brn-start")) client.brnStart = control.value;
        if (control.classList.contains("client-brn-days")) client.brnDays = Number(control.value || 0);
        client.brnEnd = client.brnStart && Number(client.brnDays || 0) > 0 ? addDays(client.brnStart, Number(client.brnDays) - 1) : "";
        saveAndNotify("Data klien diperbarui.");
      });
    });

    document.querySelectorAll("[data-client-field]").forEach(function (input) {
      input.addEventListener("change", function () {
        const client = state.clients.find(function (item) { return Number(item.id) === Number(input.dataset.id); });
        if (!client) return;
        client[input.dataset.clientField] = input.value.trim();
        saveAndNotify("Detail klien diperbarui.");
      });
    });

    if ($("addClientForm")) $("addClientForm").addEventListener("submit", function (event) {
      event.preventDefault();
      const form = new FormData(event.target);
      const start = form.get("brnStart");
      const days = Number(form.get("brnDays"));
      const client = {
        id: nextClientId(),
        name: String(form.get("name")).trim().toUpperCase(),
        passportNumber: String(form.get("passportNumber") || "").trim(),
        source: form.get("source"),
        service: form.get("service"),
        handler: form.get("handler"),
        brnStart: start,
        brnDays: days,
        brnEnd: addDays(start, days - 1),
        arrivalDate: form.get("arrivalDate") || "",
        arrivalFlight: String(form.get("arrivalFlight") || "").trim(),
        arrivalTime: form.get("arrivalTime") || "",
        arrivalAirport: form.get("arrivalAirport") || "",
        departureDate: form.get("departureDate") || "",
        departureFlight: String(form.get("departureFlight") || "").trim(),
        departureTime: form.get("departureTime") || "",
        departureAirport: form.get("departureAirport") || "",
        paid: false,
        recorded: false,
        partId: null,
        documents: { passport: false, arrivalTicket: false, returnTicket: false }
      };
      state.clients.push(client);
      saveAndNotify("Klien berhasil ditambahkan.");
      render();
    });

    if ($("createPartForm")) {
      const form = $("createPartForm");
      const serviceSelect = form.elements.service;
      serviceSelect.addEventListener("change", function () {
        const suggested = CONFIG.defaultDurations[serviceSelect.value] || 30;
        form.elements.baseDays.value = suggested;
      });

      form.addEventListener("submit", function (event) {
        event.preventDefault();
        const clients = selectedClients();
        if (!clients.length) return notify("Pilih klien terlebih dahulu.");
        const data = new FormData(form);
        const partId = Number(data.get("partNumber"));
        const baseDays = Number(data.get("baseDays"));
        if (!partId || state.parts.some(function (part) { return Number(part.id) === partId; })) {
          return notify("Nomor part kosong atau sudah digunakan.");
        }
        if (!baseDays || baseDays < 1) return notify("Dasar durasi harus lebih dari 0 hari.");

        const calculation = getPartCalculation(clients, baseDays);
        if (!calculation) return notify("Tanggal BRN klien belum lengkap.");

        const arrivalDates = clients.map(function (client) { return client.arrivalDate; }).filter(Boolean).sort();
        const departureDates = clients.map(function (client) { return client.departureDate; }).filter(Boolean).sort();

        const part = {
          id: partId,
          service: data.get("service"),
          handler: data.get("handler"),
          country: String(data.get("country") || "Indonesia"),
          groupNumber: String(data.get("groupNumber") || "").trim(),
          clientIds: clients.map(function (client) { return client.id; }),
          brnStart: calculation.start,
          brnEnd: calculation.end,
          brnDays: calculation.totalDays,
          baseDays: baseDays,
          extraDays: calculation.extraDays,
          extraRatePerPaxPerDay: Number(data.get("extraRate") || 0),
          estimatedExtraCost: calculation.extraDays * Number(data.get("extraRate") || 0) * clients.length,
          arrivalDate: arrivalDates[0] || "",
          departureDate: departureDates[departureDates.length - 1] || "",
          hotels: [],
          createdAt: new Date().toISOString()
        };

        state.parts.unshift(part);
        (state.hotelBookings || []).forEach(function (booking) {
          if ((booking.clientIds || []).some(function (id) { return part.clientIds.includes(id); }) ||
              (!!booking.groupNumber && booking.groupNumber === part.groupNumber)) {
            booking.partId = partId;
          }
        });
        clients.forEach(function (client) {
          client.partId = partId;
          client.service = part.service;
          client.handler = part.handler;
        });
        selectedClientIds.clear();
        activeReportPartId = partId;
        saveAndNotify("Part " + partId + " berhasil dibuat.");
        currentPage = "reports";
        render();
      });
    }

    if ($("reportPartSelect")) $("reportPartSelect").addEventListener("change", function (event) {
      activeReportPartId = Number(event.target.value);
      render();
    });

    if ($("updatePartMeta")) $("updatePartMeta").addEventListener("submit", function (event) {
      event.preventDefault();
      const part = getPart(activeReportPartId);
      if (!part) return;
      const data = new FormData(event.target);
      part.groupNumber = String(data.get("groupNumber") || "").trim();
      part.country = String(data.get("country") || "Indonesia").trim();
      saveAndNotify("Informasi part diperbarui.");
      render();
    });

    if ($("copyInternalReport")) $("copyInternalReport").addEventListener("click", function () {
      copyText(buildInternalReport(getPart(activeReportPartId)));
    });
    if ($("copyTalaReport")) $("copyTalaReport").addEventListener("click", function () {
      const part = getPart(activeReportPartId);
      if (part) copyText(buildTalaReport(part, getPartClients(part)));
    });
    if ($("copyDaleelReport")) $("copyDaleelReport").addEventListener("click", function () {
      const part = getPart(activeReportPartId);
      if (part) copyText(buildDaleelReport(part, getPartClients(part)));
    });

    if ($("addHotelForm")) $("addHotelForm").addEventListener("submit", function (event) {
      event.preventDefault();
      const part = getPart(activeReportPartId);
      if (!part) return;
      const data = new FormData(event.target);
      const guestNames = String(data.get("guestNames") || "").split(/\n|,/).map(function (name) {
        return normalizePersonName(name);
      }).filter(Boolean);
      const clientIds = guestNames.map(function (name) {
        const match = findClientMatch(name, "");
        return match ? match.id : null;
      }).filter(Boolean);
      state.hotelBookings = state.hotelBookings || [];
      state.hotelBookings.push({
        id: "HB-" + Date.now(),
        name: String(data.get("name") || "").trim(),
        agreementNumber: String(data.get("agreementNumber") || "").trim(),
        checkIn: data.get("checkIn") || "",
        checkOut: data.get("checkOut") || "",
        guestNames: guestNames,
        clientIds: clientIds.length ? clientIds : part.clientIds.slice(),
        partId: part.id,
        sourceFile: "",
        status: "Diinput admin"
      });
      saveAndNotify("Data booking hotel ditambahkan ke part.");
      render();
    });

    document.querySelectorAll("[data-remove-hotel]").forEach(function (button) {
      button.addEventListener("click", function () {
        const part = getPart(activeReportPartId);
        part.hotels = part.hotels.filter(function (hotel) { return hotel.id !== button.dataset.removeHotel; });
        saveAndNotify("Hotel dihapus.");
        render();
      });
    });

    if ($("documentFiles")) $("documentFiles").addEventListener("change", function (event) {
      const incoming = Array.from(event.target.files || []);
      const known = new Set(chosenFiles.map(function (file) { return file.name + "|" + file.size; }));
      incoming.forEach(function (file) {
        const key = file.name + "|" + file.size;
        if (!known.has(key)) { chosenFiles.push(file); known.add(key); }
      });
      scanResults = [];
      render();
      notify(incoming.length + " berkas ditambahkan.");
    });

    document.querySelectorAll("[data-remove-file]").forEach(function (button) {
      button.addEventListener("click", function () {
        chosenFiles.splice(Number(button.dataset.removeFile), 1);
        scanResults = [];
        render();
      });
    });

    document.querySelectorAll("[data-scan-field]").forEach(function (input) {
      const eventName = input.tagName === "SELECT" ? "change" : "input";
      input.addEventListener(eventName, function () {
        const result = scanResults[Number(input.dataset.scanIndex)];
        if (!result) return;
        const key = input.dataset.scanField;
        result.fields = result.fields || {};
        if (key === "documentType") result.type = input.value;
        else if (key === "passengerNames") result.fields.passengerNames = input.value.split(/[,;\n]/).map(function (name) { return normalizePersonName(name); }).filter(Boolean);
        else if (key === "partNumber") result.fields.partNumber = Number(input.value || 0) || null;
        else if (key === "flightDirection") {
          result.fields.flightDirection = input.value;
          (result.fields.flightSegments || []).forEach(function (segment) {
            if (segment.direction === "unknown") segment.direction = input.value;
          });
        } else result.fields[key] = input.value.trim();
      });
    });

    if ($("clearFiles")) $("clearFiles").addEventListener("click", function () {
      chosenFiles = [];
      scanResults = [];
      render();
    });

    if ($("scanDocuments")) $("scanDocuments").addEventListener("click", async function () {
      if (!chosenFiles.length || isScanning) return;
      if (!window.KH_SCANNER) return notify("Pembaca dokumen belum termuat. Muat ulang aplikasi.");
      isScanning = true;
      scanProgressText = "Menyiapkan mesin pembaca...";
      render();
      try {
        scanResults = await window.KH_SCANNER.scanFiles(chosenFiles, function (progress) {
          scanProgressText = "Berkas " + (progress.current || "") + "/" + (progress.total || "") + " · " + (progress.stage || "Membaca") + (progress.percent ? " " + progress.percent + "%" : "");
          const progressElement = $("scanProgress");
          if (progressElement) progressElement.textContent = scanProgressText;
        });
        isScanning = false;
        scanProgressText = "";
        render();
        const readCount = scanResults.filter(function (result) { return result.success; }).length;
        notify("Pembacaan selesai: " + readCount + " dari " + scanResults.length + " berkas terbaca.");
      } catch (error) {
        isScanning = false;
        scanProgressText = "";
        render();
        notify(error.message || "Pembacaan dokumen gagal.");
      }
    });

    if ($("createDraftClients")) $("createDraftClients").addEventListener("click", function () {
      const summary = importScanResults();
      if (!summary.addedClients && !summary.updatedClients && !summary.addedHotels) {
        return notify("Belum ada data nama/tiket/hotel yang bisa dimasukkan. Periksa hasil pembacaan.");
      }
      DB.save();
      selectedClientIds.clear();
      currentPage = summary.addedClients || summary.updatedClients ? "clients" : "dashboard";
      render();
      notify(summary.addedClients + " klien baru, " + summary.updatedClients + " klien diperbarui, " + summary.addedHotels + " data hotel disimpan.");
      if (summary.unmatchedHotels) {
        setTimeout(function () {
          notify(summary.unmatchedHotels + " data hotel belum terhubung ke nama klien; perlu dipasangkan admin.");
        }, 2800);
      }
    });

    document.querySelectorAll("[data-assign-hotel]").forEach(function (select) {
      select.addEventListener("change", function () {
        const booking = (state.hotelBookings || []).find(function (item) { return String(item.id) === String(select.dataset.assignHotel); });
        const part = getPart(Number(select.value));
        if (!booking || !part) return;
        booking.partId = part.id;
        if (!booking.clientIds || !booking.clientIds.length) booking.clientIds = part.clientIds.slice();
        saveAndNotify("Booking hotel dipasangkan ke Part " + part.id + ".");
        render();
      });
    });

    if ($("exportBackup")) $("exportBackup").addEventListener("click", exportBackup);
    if ($("clearDatabase")) $("clearDatabase").addEventListener("click", function () {
      if (!window.confirm("Kosongkan seluruh database klien dan part pada browser ini?")) return;
      DB.reset();
      selectedClientIds.clear();
      searchText = "";
      serviceFilter = "Semua";
      handlerFilter = "Semua";
      activeReportPartId = null;
      render();
      notify("Database berhasil dikosongkan.");
    });
  }

  function copyText(text) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        notify("Format berhasil disalin.");
      }).catch(function () {
        fallbackCopy(text);
      });
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand("copy");
      notify("Format berhasil disalin.");
    } catch (error) {
      notify("Salin teks secara manual dari pratinjau.");
    }
    textarea.remove();
  }

  function exportBackup() {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: CONFIG.appName,
      version: CONFIG.version,
      clients: state.clients,
      parts: state.parts,
      hotelBookings: state.hotelBookings || [],
      documents: state.documents || []
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "kawakib-visa-backup-" + new Date().toISOString().slice(0,10) + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    notify("Backup JSON sedang diunduh.");
  }

  document.querySelectorAll(".nav-link").forEach(function (button) {
    button.addEventListener("click", function () {
      currentPage = button.dataset.page;
      render();
    });
  });

  $("quickAddClient").addEventListener("click", function () {
    currentPage = "clients";
    render();
    const form = $("addClientForm");
    if (form) form.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  render();
})();
