
/*******************************************************
 * QRVERSE - FRONTEND ENGINE
 *******************************************************/

/* GANTI DENGAN URL DEPLOYMENT APPS SCRIPT */
const API_URL =
  "https://script.google.com/macros/s/AKfycbwxIXtt__rsqEWPLFImnMqac7odmizRMCZwHYZNPXQj03Ws0De1tXBiOSa5J-nAtsYdxw/exec";

/* APPLICATION STATE */
let adminToken = sessionStorage.getItem("qrverse_token") || "";
let scanner = null;
let scanning = false;
let cameraMode = "environment";
let currentResult = "";
let scanLocked = false;

let historyData = [];
let activityChart = null;
let typeChart = null;

let pendingRequest = null;

/*******************************************************
 * BACKEND COMMUNICATION
 *******************************************************/

function sendRequest(action, data = {}) {

  return new Promise((resolve, reject) => {

    if (!API_URL.startsWith("https://script.google.com/")) {
      reject(new Error("URL backend belum dikonfigurasi."));
      return;
    }

    if (pendingRequest) {
      reject(new Error("Permintaan sebelumnya masih berjalan."));
      return;
    }

    const requestId =
      "QRV-" + Date.now() + "-" +
      Math.random().toString(36).slice(2);

    const iframe = document.getElementById("apiFrame");
    const form = document.getElementById("apiForm");

    document.getElementById("apiAction").value = action;
    document.getElementById("apiUsername").value =
      data.username || "";
    document.getElementById("apiPassword").value =
      data.password || "";
    document.getElementById("apiToken").value =
      data.token || adminToken;
    document.getElementById("apiData").value =
      data.data || "";
    document.getElementById("apiRequestId").value =
      requestId;

    const timeout = setTimeout(() => {
      if (pendingRequest?.id === requestId) {
        pendingRequest = null;
        reject(new Error("Backend tidak merespons. Periksa URL dan deployment."));
      }
    }, 20000);

    pendingRequest = {
      id: requestId,
      resolve,
      reject,
      timeout
    };

    form.action = API_URL;
    form.submit();

  });
}

/* Terima respons dari iframe backend */
window.addEventListener("message", function(event) {

  const iframe = document.getElementById("apiFrame");

  if (event.source !== iframe.contentWindow) return;

  const message = event.data;

  if (!message || !pendingRequest) return;

  if (message.requestId !== pendingRequest.id) return;

  const request = pendingRequest;

  pendingRequest = null;
  clearTimeout(request.timeout);

  if (!message.result) {
    request.reject(new Error("Respons backend tidak valid."));
    return;
  }

  request.resolve(message.result);

});

/*******************************************************
 * LOGIN ADMIN
 *******************************************************/

async function loginAdmin() {

  const username =
    document.getElementById("loginUsername").value.trim();

  const password =
    document.getElementById("loginPassword").value;

  const error =
    document.getElementById("loginError");

  const button =
    document.querySelector("#loginScreen .primary-btn");

  error.textContent = "";

  if (!username || !password) {
    error.textContent = "Isi username dan password.";
    return;
  }

  button.disabled = true;
  button.style.opacity = ".6";
  button.firstElementChild.textContent = "AUTHENTICATING...";

  try {

    const response = await sendRequest("login", {
      username,
      password
    });

    if (!response.success) {
      throw new Error(response.message);
    }

    adminToken = response.token;

    sessionStorage.setItem("qrverse_token", adminToken);

    document.getElementById("loginPassword").value = "";

    showApplication();

    await loadHistory();

  } catch(err) {

    error.textContent = err.message;

  } finally {

    button.disabled = false;
    button.style.opacity = "1";
    button.firstElementChild.textContent = "LOGIN TO QRVERSE";

  }
}

/*******************************************************
 * APPLICATION INITIALIZATION
 *******************************************************/

async function initializeApp() {

  if (!adminToken) {
    showLogin();
    return;
  }

  try {

    const response = await sendRequest("history");

    if (!response.success) {
      throw new Error(response.message);
    }

    showApplication();

    historyData = response.data || [];

    updateDashboard();
    renderHistory();

  } catch(err) {

    sessionStorage.removeItem("qrverse_token");
    adminToken = "";
    showLogin();

  }
}

function showLogin() {

  document.getElementById("loginScreen")
    .classList.remove("hidden");

  document.getElementById("app")
    .classList.add("hidden");

}

function showApplication() {

  document.getElementById("loginScreen")
    .classList.add("hidden");

  document.getElementById("app")
    .classList.remove("hidden");

  document.getElementById("backendStatus")
    .textContent = "CONNECTED";

}

/*******************************************************
 * LOGOUT
 *******************************************************/

async function logoutAdmin() {

  if (!confirm("Apakah kamu yakin ingin logout?")) return;

  if (scanning) {
    await stopScanner();
  }

  try {
    await sendRequest("logout", { token: adminToken });
  } catch(err) {
    // Sesi lokal tetap dihapus.
  }

  adminToken = "";
  historyData = [];

  sessionStorage.removeItem("qrverse_token");

  showLogin();

  document.getElementById("loginUsername").value = "";
  document.getElementById("loginPassword").value = "";

}

/*******************************************************
 * NAVIGATION
 *******************************************************/

function showPage(page) {

  const pages = [
    "home",
    "scanner",
    "activity",
    "analytics",
    "profile",
    "settings"
  ];

  if (!pages.includes(page)) return;

  if (page !== "scanner" && scanning) {
    stopScanner();
  }

  document.querySelectorAll(".page").forEach(el => {
    el.classList.remove("active");
  });

  document.getElementById("page-" + page)
    .classList.add("active");

  document.querySelectorAll("[data-page]").forEach(el => {
    el.classList.toggle(
      "active",
      el.dataset.page === page
    );
  });

  const titles = {
    home: "Overview",
    scanner: "QR Scanner",
    activity: "Scan Activity",
    analytics: "Analytics",
    profile: "My Profile",
    settings: "Settings"
  };

  document.getElementById("pageTitle").textContent =
    titles[page];

  if (page === "analytics") {
    renderTypeChart();
  }

  if (page === "activity") {
    renderHistory();
  }

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });

}

/*******************************************************
 * LOAD DATABASE HISTORY
 *******************************************************/

async function loadHistory() {

  try {

    const response = await sendRequest("history");

    if (!response.success) {
      throw new Error(response.message);
    }

    historyData = response.data || [];

    updateDashboard();
    renderHistory();
    renderRecent();

    if (document.getElementById("page-analytics").classList.contains("active")) {
      renderTypeChart();
    }

  } catch(err) {

    showToast(err.message);

  }

}

/*******************************************************
 * DASHBOARD STATISTICS
 *******************************************************/

function updateDashboard() {

  const total = historyData.length;

  const today = new Date();

  const todayText = [
    String(today.getDate()).padStart(2,"0"),
    String(today.getMonth()+1).padStart(2,"0"),
    today.getFullYear()
  ].join("/");

  const todayCount = historyData.filter(item => {
    return String(item.time).startsWith(todayText);
  }).length;

  const urlCount = historyData.filter(item =>
    item.type === "URL"
  ).length;

  const otherCount = total - urlCount;

  setText("totalScans", total);
  setText("todayScans", todayCount);
  setText("urlScans", urlCount);
  setText("otherScans", otherCount);

  setText("analyticsUrl", urlCount);

  setText(
    "analyticsText",
    historyData.filter(x => x.type === "TEXT").length
  );

  setText(
    "analyticsContact",
    historyData.filter(x => x.type === "CONTACT").length
  );

  setText(
    "analyticsOther",
    historyData.filter(x =>
      !["URL","TEXT","CONTACT"].includes(x.type)
    ).length
  );

  renderActivityChart();

}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

/*******************************************************
 * LIVE CAMERA SCANNER
 *******************************************************/

async function startScanner() {

  if (scanning) return;

  if (!window.Html5Qrcode) {
    showToast("Library scanner belum tersedia.");
    return;
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    showToast("Kamera membutuhkan HTTPS.");
    return;
  }

  try {

    if (!scanner) {
      scanner = new Html5Qrcode("reader");
    }

    document.getElementById("cameraStatus")
      .textContent = "STARTING...";

    await scanner.start(
      { facingMode: cameraMode },
      {
        fps: 10,
        qrbox: function(width, height) {
          const size = Math.floor(
            Math.min(width,height) * .72
          );

          return {
            width: size,
            height: size
          };
        }
      },
      function(decodedText) {
        onScanSuccess(decodedText);
      }
    );

    scanning = true;

    document.getElementById("cameraPlaceholder")
      .style.display = "none";

    document.getElementById("cameraStatus")
      .textContent = "CAMERA ACTIVE";

    document.getElementById("startCameraBtn")
      .textContent = "CAMERA ACTIVE";

    showToast("Kamera berhasil diaktifkan.");

  } catch(err) {

    scanning = false;

    document.getElementById("cameraStatus")
      .textContent = "CAMERA ERROR";

    showToast("Kamera gagal dibuka: " + err);

  }

}

/*******************************************************
 * STOP CAMERA
 *******************************************************/

async function stopScanner() {

  if (!scanner || !scanning) return;

  try {

    await scanner.stop();

    scanning = false;

    document.getElementById("cameraPlaceholder")
      .style.display = "flex";

    document.getElementById("cameraStatus")
      .textContent = "CAMERA OFF";

    document.getElementById("startCameraBtn")
      .textContent = "START CAMERA";

  } catch(err) {

    showToast("Gagal menghentikan kamera.");

  }

}

/*******************************************************
 * SWITCH CAMERA
 *******************************************************/

async function switchCamera() {

  const wasScanning = scanning;

  if (wasScanning) {
    await stopScanner();
  }

  cameraMode =
    cameraMode === "environment"
      ? "user"
      : "environment";

  if (wasScanning) {
    await startScanner();
  }

}

/*******************************************************
 * PROCESS QR RESULT
 *******************************************************/

async function onScanSuccess(text) {

  if (scanLocked) return;

  scanLocked = true;
  currentResult = text;

  const box = document.getElementById("scanResult");

  box.innerHTML = "";

  const tag = document.createElement("span");
  tag.className = "type-tag";
  tag.textContent = detectType(text);

  const content = document.createElement("div");
  content.className = "result-content";
  content.textContent = text;

  const status = document.createElement("div");
  status.className = "result-meta";
  status.textContent = "Menyimpan ke database...";

  box.append(tag,content,status);

  if (navigator.vibrate) navigator.vibrate(100);

  try {

    const response = await sendRequest("save", {
      data: text,
      token: adminToken
    });

    if (!response.success) {
      throw new Error(response.message);
    }

    status.textContent =
      "✓ Berhasil disimpan • " + response.id;

    showToast("QR berhasil disimpan.");

    await loadHistory();

  } catch(err) {

    status.textContent =
      "Gagal menyimpan: " + err.message;

    showToast(err.message);

  } finally {

    setTimeout(() => {
      scanLocked = false;
    }, 1800);

  }

}

/*******************************************************
 * QR TYPE
 *******************************************************/

function detectType(text) {

  if (/^https?:\/\//i.test(text)) return "URL";
  if (/^mailto:/i.test(text)) return "EMAIL";
  if (/^tel:/i.test(text)) return "PHONE";
  if (/^WIFI:/i.test(text)) return "WIFI";
  if (/^BEGIN:VCARD/i.test(text)) return "CONTACT";

  return "TEXT";

}

/*******************************************************
 * SCAN FROM IMAGE
 *******************************************************/

async function scanImage(event) {

  const file = event.target.files[0];

  if (!file) return;

  try {

    if (!scanner) {
      scanner = new Html5Qrcode("reader");
    }

    const result = await scanner.scanFile(file,true);

    await onScanSuccess(result);

  } catch(err) {

    showToast("QR Code tidak ditemukan dalam gambar.");

  }

  event.target.value = "";

}

/*******************************************************
 * COPY RESULT
 *******************************************************/

async function copyResult() {

  if (!currentResult) {
    showToast("Belum ada hasil scan.");
    return;
  }

  try {

    await navigator.clipboard.writeText(currentResult);

    showToast("Hasil berhasil disalin.");

  } catch(err) {

    showToast("Gagal menyalin hasil.");

  }

}

/*******************************************************
 * HISTORY TABLE
 *******************************************************/

function renderHistory() {

  const body = document.getElementById("historyTable");

  const search =
    (document.getElementById("searchHistory")?.value || "")
    .toLowerCase();

  const filtered = historyData.filter(item => {
    return [
      item.id,
      item.data,
      item.type,
      item.time
    ].some(value =>
      String(value).toLowerCase().includes(search)
    );
  });

  body.innerHTML = "";

  if (!filtered.length) {

    const row = document.createElement("tr");
    const cell = document.createElement("td");

    cell.colSpan = 4;
    cell.textContent = "Tidak ada data ditemukan.";

    row.appendChild(cell);
    body.appendChild(row);

    return;
  }

  filtered.forEach(item => {

    const row = document.createElement("tr");

    [
      item.id,
      item.data,
      item.type,
      item.time
    ].forEach(value => {

      const cell = document.createElement("td");
      cell.textContent = value;
      row.appendChild(cell);

    });

    body.appendChild(row);

  });

}

/*******************************************************
 * RECENT ACTIVITY
 *******************************************************/

function renderRecent() {

  const box = document.getElementById("recentList");

  box.innerHTML = "";

  if (!historyData.length) {
    box.textContent = "Belum ada aktivitas.";
    return;
  }

  historyData.slice(0,5).forEach(item => {

    const row = document.createElement("div");
    row.className = "activity-item";

    const icon = document.createElement("div");
    icon.className = "activity-symbol";
    icon.textContent = "⌗";

    const info = document.createElement("div");
    info.className = "activity-info";

    const title = document.createElement("strong");
    title.textContent = item.data;

    const time = document.createElement("small");
    time.textContent = item.type + " • " + item.time;

    info.append(title,time);
    row.append(icon,info);
    box.appendChild(row);

  });

}

/*******************************************************
 * ACTIVITY CHART
 *******************************************************/

function renderActivityChart() {

  const canvas = document.getElementById("activityChart");

  if (!canvas || typeof Chart === "undefined") return;

  const labels = historyData.slice(0,7).reverse()
    .map(item => item.time.slice(0,10));

  const values = labels.map(label =>
    historyData.filter(item =>
      item.time.startsWith(label)
    ).length
  );

  if (activityChart) activityChart.destroy();

  activityChart = new Chart(canvas,{
    type:"line",
    data:{
      labels,
      datasets:[{
        label:"QR Scans",
        data:values,
        borderColor:"#58aaff",
        backgroundColor:"rgba(67,141,255,.15)",
        fill:true,
        tension:.4,
        pointRadius:4
      }]
    },
    options:{
      responsive:true,
      maintainAspectRatio:false,
      plugins:{
        legend:{
          labels:{color:"#9aabc4"}
        }
      },
      scales:{
        x:{ticks:{color:"#8292ad"},grid:{display:false}},
        y:{beginAtZero:true,ticks:{color:"#8292ad",precision:0},grid:{color:"#ffffff10"}}
      }
    }
  });

}

/*******************************************************
 * TYPE ANALYTICS
 *******************************************************/

function renderTypeChart() {

  const canvas = document.getElementById("typeChart");

  if (!canvas || typeof Chart === "undefined") return;

  const types = ["URL","TEXT","EMAIL","PHONE","WIFI","CONTACT"];

  const counts = types.map(type =>
    historyData.filter(item => item.type === type).length
  );

  if (typeChart) typeChart.destroy();

  typeChart = new Chart(canvas,{
    type:"doughnut",
    data:{
      labels:types,
      datasets:[{
        data:counts,
        backgroundColor:[
          "#438dff",
          "#9b7bff",
          "#4bd6a0",
          "#ffad55",
          "#e879f9",
          "#65c7ff"
        ],
        borderWidth:0
      }]
    },
    options:{
      responsive:true,
      plugins:{
        legend:{
          position:"bottom",
          labels:{
            color:"#b9c9df",
            padding:18
          }
        }
      }
    }
  });

}

/*******************************************************
 * EXPORT CSV
 *******************************************************/

function exportCSV() {

  if (!historyData.length) {
    showToast("Belum ada data untuk diekspor.");
    return;
  }

  const rows = [
    ["SCAN ID","TIME","QR CONTENT","TYPE","ADMIN"]
  ];

  historyData.forEach(item => {
    rows.push([
      item.id,
      item.time,
      item.data,
      item.type,
      item.admin
    ]);
  });

  const csv = rows.map(row =>
    row.map(value =>
      '"' + String(value).replace(/"/g,'""') + '"'
    ).join(",")
  ).join("\r\n");

  const blob = new Blob(
    ["\uFEFF" + csv],
    {type:"text/csv;charset=utf-8"}
  );

  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = "QRVERSE_SCAN_HISTORY.csv";
  a.click();

  URL.revokeObjectURL(url);

  showToast("File CSV berhasil dibuat.");

}

/*******************************************************
 * TOAST NOTIFICATION
 *******************************************************/

function showToast(message) {

  let toast = document.getElementById("qrToast");

  if (!toast) {

    toast = document.createElement("div");
    toast.id = "qrToast";

    toast.style.cssText = `
      position:fixed;
      z-index:99999;
      left:50%;
      bottom:90px;
      transform:translateX(-50%);
      padding:14px 20px;
      border:1px solid #438dff55;
      border-radius:14px;
      background:#152b49;
      color:white;
      font-size:12px;
      box-shadow:0 10px 35px #0008;
      max-width:90%;
      text-align:center;
    `;

    document.body.appendChild(toast);
  }

  toast.textContent = message;
  toast.style.display = "block";

  clearTimeout(toast.hideTimer);

  toast.hideTimer = setTimeout(() => {
    toast.style.display = "none";
  },3000);

}

/*******************************************************
 * EVENT LISTENERS
 *******************************************************/

window.addEventListener("message", function(event) {
  const trustedOrigin =
    /^https:\/\/([a-z0-9-]+\.)*(googleusercontent\.com|script\.google\.com)$/i
      .test(event.origin);

  if (!trustedOrigin) return;

  const message = event.data;

  if (!message || !pendingRequest) return;
  if (message.requestId !== pendingRequest.id) return;

  const request = pendingRequest;
  pendingRequest = null;

  clearTimeout(request.timeout);

  if (!message.result) {
    request.reject(new Error("Respons backend tidak valid."));
    return;
  }

  request.resolve(message.result);
});
