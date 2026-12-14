(() => {
  "use strict";

  const LANG_STORAGE_KEY = "neer_language";
  const LOCAL_REPORTS_KEY = "neer_bengaluru_complaints_v3";
  const REPORTER_TOKEN_KEY = "neer_citizen_device_token";
  let officerSessionToken = "";
  const BENGALURU_CENTER = [12.9716, 77.5946];
  const STATUS_ORDER = ["Submitted", "Verified", "In Progress", "Resolved"];
  const RECURRING_WARNING_TEXT =
    "Recurring drainage problem detected. This location was reported earlier and marked as resolved. Re-inspection is recommended.";

  // Shared application state
  let currentLang = "en";
  let activeView = "citizen";
  let activeCitizenTab = "report";
  let activeRepeatWatchTab = "candidates";
  let isOfficerAuthenticated = false;
  let geminiConfiguredOnServer = false;
  let backendOnline = false;

  let allWards = [];
  let wardSearchQuery = "";
  let complaints = [];

  // Citizen submission temporary state
  let detectedCoordinates = null;
  let detectedAddressText = "";
  let pendingPhotoDataUrl = null;
  let pendingPhotoName = "";
  let pendingAiVerification = null;

  // Camera stream state
  let cameraStream = null;
  let capturedCameraDataUrl = null;

  // Tracking state
  let trackedComplaintId = "";
  let trackPollTimer = null;

  // Officer filter state
  let officerFilterWard = "all";
  let officerFilterSeverity = "all";
  let officerFilterStatus = "all";

  // Leaflet map instances
  let gpsPreviewMap = null;
  let gpsPreviewMarker = null;
  let citizenMap = null;
  let citizenMarkersLayer = null;
  let officerMap = null;
  let officerMarkersLayer = null;

  // DOM References
  const langSelect = document.getElementById("language-select");
  const langSwitcherWrap = document.getElementById("language-switcher-wrap");
  const navCitizenBtn = document.getElementById("nav-citizen-btn");
  const navOfficerBtn = document.getElementById("nav-officer-btn");
  const citizenView = document.getElementById("citizen-view");
  const officerView = document.getElementById("officer-view");

  // Citizen Tabs
  const citizenTabButtons = document.querySelectorAll("[data-citizen-tab]");
  const panelReport = document.getElementById("citizen-panel-report");
  const panelTrack = document.getElementById("citizen-panel-track");
  const panelMap = document.getElementById("citizen-panel-map");

  // Citizen Form & GPS
  const complaintForm = document.getElementById("complaint-form");
  const useGpsBtn = document.getElementById("use-gps-btn");
  const gpsStatusMsg = document.getElementById("gps-status-msg");
  const gpsPreviewWrap = document.getElementById("gps-preview-wrap");
  const gpsDetectedAddressEl = document.getElementById("gps-detected-address");

  const wardSearchInput = document.getElementById("ward-search-input");
  const wardMatchCount = document.getElementById("ward-match-count");
  const wardSelect = document.getElementById("ward-select");
  const landmarkInput = document.getElementById("landmark-input");
  const categorySelect = document.getElementById("category-select");
  const reporterInput = document.getElementById("reporter-input");
  const descriptionInput = document.getElementById("description-input");

  const uploadPhotoTriggerBtn = document.getElementById("upload-photo-trigger-btn");
  const captureCameraBtn = document.getElementById("capture-camera-btn");
  const photoInput = document.getElementById("photo-input");
  const cameraPanel = document.getElementById("camera-panel");
  const cameraLiveStage = document.getElementById("camera-live-stage");
  const cameraCapturedStage = document.getElementById("camera-captured-stage");
  const cameraVideo = document.getElementById("camera-video");
  const cameraCanvas = document.getElementById("camera-canvas");
  const cameraCapturedImg = document.getElementById("camera-captured-img");
  const snapPhotoBtn = document.getElementById("snap-photo-btn");
  const cancelCameraBtn = document.getElementById("cancel-camera-btn");
  const retakePhotoBtn = document.getElementById("retake-photo-btn");
  const acceptPhotoBtn = document.getElementById("accept-photo-btn");

  const photoPreviewContainer = document.getElementById("photo-preview-container");
  const photoPreviewImg = document.getElementById("photo-preview-img");
  const photoFileName = document.getElementById("photo-file-name");
  const removePhotoBtn = document.getElementById("remove-photo-btn");

  const aiVerificationBox = document.getElementById("ai-verification-box");
  const aiVerificationBadge = document.getElementById("ai-verification-badge");
  const aiVerificationReason = document.getElementById("ai-verification-reason");

  const wardError = document.getElementById("ward-error");
  const landmarkError = document.getElementById("landmark-error");
  const severityError = document.getElementById("severity-error");
  const descriptionError = document.getElementById("description-error");
  const photoError = document.getElementById("photo-error");
  const submitAlertBtn = document.getElementById("submit-alert-btn");

  const confirmationBanner = document.getElementById("confirmation-banner");
  const confirmedTrackingId = document.getElementById("confirmed-tracking-id");
  const repeatWatchBannerNote = document.getElementById("repeat-watch-banner-note");
  const trackSubmittedBtn = document.getElementById("track-submitted-btn");
  const viewInDashboardBtn = document.getElementById("view-in-dashboard-btn");
  const submitAnotherBtn = document.getElementById("submit-another-btn");

  // Track My Complaint DOM
  const trackForm = document.getElementById("track-form");
  const trackIdInput = document.getElementById("track-id-input");
  const trackError = document.getElementById("track-error");
  const trackResult = document.getElementById("track-result");
  const trackResId = document.getElementById("track-res-id");
  const trackResStatusBadge = document.getElementById("track-res-status-badge");
  const trackStepper = document.getElementById("track-stepper");
  const trackResWard = document.getElementById("track-res-ward");
  const trackResLandmark = document.getElementById("track-res-landmark");
  const trackResPriority = document.getElementById("track-res-priority");
  const trackResDate = document.getElementById("track-res-date");
  const trackResGps = document.getElementById("track-res-gps");
  const trackResOfficerVerify = document.getElementById("track-res-officer-verify");
  const trackResCategory = document.getElementById("track-res-category");
  const trackResDesc = document.getElementById("track-res-desc");
  const trackResAiBlock = document.getElementById("track-res-ai-block");
  const trackResAi = document.getElementById("track-res-ai");
  const trackResPhotoBlock = document.getElementById("track-res-photo-block");
  const trackResPhoto = document.getElementById("track-res-photo");
  const trackResResolutionPhotoBlock = document.getElementById("track-res-resolution-photo-block");
  const trackResResolutionPhoto = document.getElementById("track-res-resolution-photo");
  const trackResTimeline = document.getElementById("track-res-timeline");

  // Citizen Map DOM
  const citizenMapStatusFilter = document.getElementById("citizen-map-status");
  const citizenMapWardFilter = document.getElementById("citizen-map-ward");
  const citizenMapPriorityFilter = document.getElementById("citizen-map-priority");
  const citizenMapResetBtn = document.getElementById("citizen-map-reset");
  const citizenMapCriticalCount = document.getElementById("citizen-map-critical-count");
  const citizenMapProgressCount = document.getElementById("citizen-map-progress-count");
  const citizenMapResolvedCount = document.getElementById("citizen-map-resolved-count");
  const citizenNoGpsList = document.getElementById("citizen-no-gps-list");

  // Officer View DOM
  const officerLoginScreen = document.getElementById("officer-login-screen");
  const officerLoginForm = document.getElementById("officer-login-form");
  const officerPasswordInput = document.getElementById("officer-password-input");
  const togglePasswordBtn = document.getElementById("toggle-password-btn");
  const loginError = document.getElementById("login-error");

  const officerDashboard = document.getElementById("officer-dashboard");
  const geminiServerStatus = document.getElementById("gemini-server-status");
  const loadDemoBtn = document.getElementById("load-demo-btn");
  const clearDemoBtn = document.getElementById("clear-demo-btn");
  const logoutBtn = document.getElementById("logout-btn");

  const statTotal = document.getElementById("stat-total");
  const statCritical = document.getElementById("stat-critical");
  const statProgress = document.getElementById("stat-progress");
  const statResolved = document.getElementById("stat-resolved");

  const officerMapCriticalCount = document.getElementById("officer-map-critical-count");
  const officerMapProgressCount = document.getElementById("officer-map-progress-count");
  const officerMapResolvedCount = document.getElementById("officer-map-resolved-count");
  const officerNoGpsList = document.getElementById("officer-no-gps-list");

  const filterWardSelect = document.getElementById("filter-ward");
  const filterSeveritySelect = document.getElementById("filter-severity");
  const filterStatusSelect = document.getElementById("filter-status");
  const resetFiltersBtn = document.getElementById("reset-filters-btn");
  const emptyResetBtn = document.getElementById("empty-reset-btn");
  const filterCountText = document.getElementById("filter-count-text");
  const reportsList = document.getElementById("reports-list");
  const emptyReportsState = document.getElementById("empty-reports-state");

  // RepeatWatch DOM
  const rwCountCandidates = document.getElementById("rw-count-candidates");
  const rwCountConfirmed = document.getElementById("rw-count-confirmed");
  const rwCountReinspect = document.getElementById("rw-count-reinspect");
  const rwCountNew = document.getElementById("rw-count-new");
  const rwTabButtons = document.querySelectorAll("[data-rw-tab]");
  const repeatWatchList = document.getElementById("repeatwatch-list");

  // Photo Modal DOM
  const photoModal = document.getElementById("photo-modal");
  const modalBackdrop = document.getElementById("modal-backdrop");
  const closeModalBtn = document.getElementById("close-modal-btn");
  const modalPhotoImg = document.getElementById("modal-photo-img");

  // History Modal DOM
  const historyModal = document.getElementById("history-modal");
  const historyModalBackdrop = document.getElementById("history-modal-backdrop");
  const closeHistoryModalBtn = document.getElementById("close-history-modal-btn");
  const historyModalTitle = document.getElementById("history-modal-title");
  const historyModalBody = document.getElementById("history-modal-body");

  /* ===========================
     Translation Helpers
     =========================== */
  function t(key) {
    const dict = (window.NEER_I18N && window.NEER_I18N[currentLang]) || window.NEER_I18N.en;
    return dict[key] !== undefined ? dict[key] : window.NEER_I18N.en[key] || key;
  }

  function translateStatus(status) {
    const map = {
      Submitted: t("trackStatusSubmitted"),
      Verified: t("trackStatusVerified"),
      "In Progress": t("trackStatusInProgress"),
      Resolved: t("trackStatusResolved")
    };
    return map[status] || status;
  }

  function applyTranslations() {
    document.documentElement.lang = currentLang;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (key) el.textContent = t(key);
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const key = el.getAttribute("data-i18n-placeholder");
      if (key) el.placeholder = t(key);
    });

    populateWardDropdown();
    if (trackedComplaintId) {
      const found = complaints.find((c) => c.id === trackedComplaintId);
      if (found) renderTrackedComplaint(found);
    }
    if (activeCitizenTab === "map") {
      renderCitizenMap();
    }
  }

  /* ===========================
     API & Local Fallback Helpers
     =========================== */
  function buildClientDemoRecords() {
    const now = Date.now();
    return [
      {
        id: "NEER-DEMO-101",
        wardId: 179,
        wardName: "Madivala",
        wardLabel: "Ward 179 – Madivala",
        landmark: "Silk Board Junction",
        severity: "Critical",
        description:
          "[DEMO DATA] Heavy silt and plastic buildup blocking main storm drain near flyover ramp.",
        status: "Submitted",
        officerVerification: "Pending Review",
        officerNote: "",
        coordinates: { lat: 12.9177, lng: 77.6238, accuracy: 25 },
        detectedAddress: "Silk Board Junction, Outer Ring Road, Bengaluru",
        photoUrl: null,
        aiVerification: null,
        repeatWatchCount: 1,
        isRepeatLocation: false,
        relatedComplaintIds: [],
        isDemo: true,
        createdAt: now - 12 * 60 * 1000,
        history: [
          {
            status: "Submitted",
            timestamp: now - 12 * 60 * 1000,
            note: "Demo incident logged for Silk Board Junction."
          }
        ]
      },
      {
        id: "NEER-DEMO-102",
        wardId: 63,
        wardName: "Hebbala",
        wardLabel: "Ward 63 – Hebbala",
        landmark: "Hebbal Flyover Service Road",
        severity: "Critical",
        description:
          "[DEMO DATA] Water pooling across left lane due to clogged shoulder grate.",
        status: "In Progress",
        officerVerification: "Verified by Officer",
        officerNote: "Drainage jetting crew dispatched to Hebbal ramp.",
        coordinates: { lat: 13.0358, lng: 77.597, accuracy: 20 },
        detectedAddress: "Hebbal Flyover Service Road, Bengaluru",
        photoUrl: null,
        aiVerification: null,
        repeatWatchCount: 1,
        isRepeatLocation: false,
        relatedComplaintIds: [],
        isDemo: true,
        createdAt: now - 35 * 60 * 1000,
        history: [
          { status: "Submitted", timestamp: now - 35 * 60 * 1000, note: "Demo incident logged." },
          { status: "Verified", timestamp: now - 28 * 60 * 1000, note: "Verified by BBMP Officer." },
          {
            status: "In Progress",
            timestamp: now - 20 * 60 * 1000,
            note: "Drainage jetting crew dispatched to Hebbal ramp."
          }
        ]
      },
      {
        id: "NEER-DEMO-103",
        wardId: 113,
        wardName: "Hoysala Nagar",
        wardLabel: "Ward 113 – Hoysala Nagar",
        landmark: "100 Feet Road, Indiranagar",
        severity: "Medium",
        description: "[DEMO DATA] Dry leaves and construction debris covering drain inlet.",
        status: "Verified",
        officerVerification: "Verified by Officer",
        officerNote: "Scheduled for ward sweeper clearance.",
        coordinates: { lat: 12.9784, lng: 77.6408, accuracy: 30 },
        detectedAddress: "100 Feet Road, Indiranagar, Bengaluru",
        photoUrl: null,
        aiVerification: null,
        repeatWatchCount: 1,
        isRepeatLocation: false,
        relatedComplaintIds: [],
        isDemo: true,
        createdAt: now - 60 * 60 * 1000,
        history: [
          { status: "Submitted", timestamp: now - 60 * 60 * 1000, note: "Demo incident logged." },
          { status: "Verified", timestamp: now - 45 * 60 * 1000, note: "Verified by BBMP Officer." }
        ]
      },
      {
        id: "NEER-DEMO-104",
        wardId: 174,
        wardName: "Koramangala",
        wardLabel: "Ward 174 – Koramangala",
        landmark: "80 Feet Road, Koramangala 4th Block",
        issueCategory: "Blocked Storm Drain",
        severity: "Low",
        description: "[DEMO DATA] Minor blockage cleared by ward maintenance team.",
        status: "Resolved",
        officerVerification: "Verified by Officer",
        officerNote: "Silt cleared and stormwater flow restored.",
        coordinates: { lat: 12.9352, lng: 77.6245, accuracy: 18 },
        detectedAddress: "80 Feet Road, Koramangala 4th Block, Bengaluru",
        photoUrl: null,
        resolutionPhotoUrl: "data/uploads/NEER-DEMO-104-resolved.svg",
        resolvedAt: now - 65 * 60 * 1000,
        aiVerification: null,
        reporterKey: "demo-citizen-4",
        repeatWatchCount: 2,
        isRepeatLocation: true,
        repeatWatchStatus: "None",
        matchedResolvedId: null,
        independentVerifiedCount: 2,
        relatedComplaintIds: ["NEER-DEMO-105"],
        isDemo: true,
        createdAt: now - 180 * 60 * 1000,
        history: [
          { status: "Submitted", timestamp: now - 180 * 60 * 1000, note: "Demo incident logged." },
          { status: "Verified", timestamp: now - 150 * 60 * 1000, note: "Verified by BBMP Officer." },
          { status: "In Progress", timestamp: now - 110 * 60 * 1000, note: "Maintenance crew on site." },
          {
            status: "Resolved",
            timestamp: now - 65 * 60 * 1000,
            note: "Silt cleared and stormwater flow restored. Completion photo uploaded."
          }
        ]
      },
      {
        id: "NEER-DEMO-105",
        wardId: 174,
        wardName: "Koramangala",
        wardLabel: "Ward 174 – Koramangala",
        landmark: "80 Feet Road, Koramangala 4th Block",
        issueCategory: "Blocked Storm Drain",
        severity: "Critical",
        description:
          "[DEMO DATA] Drain grate re-clogged with mud and overflow after evening rain near earlier resolved spot.",
        status: "Verified",
        officerVerification: "Verified by Officer",
        officerNote: "Verified citizen report; flagged for RepeatWatch check against NEER-DEMO-104.",
        coordinates: { lat: 12.9354, lng: 77.6247, accuracy: 20 },
        detectedAddress: "80 Feet Road, Koramangala 4th Block, Bengaluru",
        photoUrl: null,
        resolutionPhotoUrl: null,
        resolvedAt: null,
        aiVerification: null,
        reporterKey: "demo-citizen-5",
        repeatWatchCount: 2,
        isRepeatLocation: true,
        repeatWatchStatus: "Candidate Match",
        matchedResolvedId: "NEER-DEMO-104",
        independentVerifiedCount: 2,
        relatedComplaintIds: ["NEER-DEMO-104"],
        isDemo: true,
        createdAt: now - 10 * 60 * 1000,
        history: [
          { status: "Submitted", timestamp: now - 10 * 60 * 1000, note: "Demo RepeatWatch candidate report logged." },
          {
            status: "Verified",
            timestamp: now - 5 * 60 * 1000,
            note: "Verified by BBMP Officer (Candidate match with previously resolved NEER-DEMO-104)."
          }
        ]
      }
    ];
  }

  function getCitizenReporterKey(optionalContact) {
    const cleaned = String(optionalContact || "").trim().toLowerCase();
    if (cleaned.length >= 3) return `person:${cleaned}`;
    let token = localStorage.getItem(REPORTER_TOKEN_KEY);
    if (!token) {
      token = `dev-${Math.random().toString(36).slice(2, 10)}`;
      try {
        localStorage.setItem(REPORTER_TOKEN_KEY, token);
      } catch {
        // ignore storage errors
      }
    }
    return token;
  }

  function approximatePublicCoords(coords) {
    if (!coords || typeof coords.lat !== "number" || typeof coords.lng !== "number") return null;
    // Round to 3 decimal places (~110-150m area approximation) to keep exact GPS private from public
    return {
      lat: Number(coords.lat.toFixed(3)),
      lng: Number(coords.lng.toFixed(3))
    };
  }

  function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function normalizeTextSimple(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function areSpotsCloseOrSame(a, b) {
    if (
      a.coordinates &&
      typeof a.coordinates.lat === "number" &&
      typeof a.coordinates.lng === "number" &&
      b.coordinates &&
      typeof b.coordinates.lat === "number" &&
      typeof b.coordinates.lng === "number"
    ) {
      if (haversineMeters(a.coordinates.lat, a.coordinates.lng, b.coordinates.lat, b.coordinates.lng) <= 200) {
        return true;
      }
    }
    const lmA = normalizeTextSimple(a.landmark);
    const lmB = normalizeTextSimple(b.landmark);
    return a.wardLabel === b.wardLabel && lmA.length >= 5 && (lmA === lmB || lmA.includes(lmB) || lmB.includes(lmA));
  }

  function countIndependentVerifiedForSpot(list, target) {
    const uniqueReporters = new Set();
    for (const c of list) {
      if (c.officerVerification !== "Verified by Officer") continue;
      if (!areSpotsCloseOrSame(c, target)) continue;
      const key = normalizeTextSimple(c.reporterKey || c.id) || c.id;
      uniqueReporters.add(key);
    }
    return uniqueReporters.size;
  }

  function evaluateClientRepeatWatch(existingList, candidate) {
    const nearby = existingList.filter((c) => areSpotsCloseOrSame(c, candidate));
    const resolvedMatches = nearby
      .filter((c) => c.status === "Resolved")
      .sort((a, b) => (b.resolvedAt || b.createdAt) - (a.resolvedAt || a.createdAt));
    const matchedResolved = resolvedMatches[0] || null;
    return {
      repeatWatchCount: nearby.length + 1,
      isRepeatLocation: nearby.length > 0,
      relatedComplaintIds: nearby.map((m) => m.id),
      matchedResolvedId: matchedResolved ? matchedResolved.id : null,
      repeatWatchStatus: matchedResolved ? "Candidate Match" : "None",
      independentVerifiedCount: countIndependentVerifiedForSpot(existingList, candidate)
    };
  }

  function loadLocalFallbackComplaints() {
    try {
      const raw = localStorage.getItem(LOCAL_REPORTS_KEY);
      if (raw === null) {
        const seeded = buildClientDemoRecords();
        localStorage.setItem(LOCAL_REPORTS_KEY, JSON.stringify(seeded));
        return seeded;
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : buildClientDemoRecords();
    } catch {
      return buildClientDemoRecords();
    }
  }

  function saveLocalFallbackComplaints(list) {
    try {
      localStorage.setItem(LOCAL_REPORTS_KEY, JSON.stringify(list));
    } catch {
      try {
        const compact = list.map((c, idx) => (idx === 0 ? c : { ...c, photoUrl: null }));
        localStorage.setItem(LOCAL_REPORTS_KEY, JSON.stringify(compact));
      } catch {
        // ignore storage quota overflow
      }
    }
  }

  function findNearestWardCentroid(lat, lng) {
    let best = null;
    let bestDist = Infinity;
    for (const w of allWards) {
      if (!w.centroid) continue;
      const d = (w.centroid.lat - lat) ** 2 + (w.centroid.lng - lng) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = w;
      }
    }
    return best;
  }

  async function apiFetch(url, options = {}) {
    if (window.location.protocol === "file:") {
      throw new Error("Local file mode");
    }
    const res = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(officerSessionToken ? { Authorization: "Bearer " + officerSessionToken } : {}),
        ...(options.headers || {})
      }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  async function refreshComplaintsFromServer() {
    if (backendOnline) {
      try {
        const data = await apiFetch("/api/complaints");
        complaints = Array.isArray(data.complaints) ? data.complaints : [];
        populateMapAndOfficerWardFilters();
        if (activeCitizenTab === "map") renderCitizenMap();
        if (isOfficerAuthenticated && activeView === "officer") renderDashboard();
        return;
      } catch (err) {
        console.error("Failed to fetch complaints:", err.message);
      }
    }
    complaints = loadLocalFallbackComplaints();
    populateMapAndOfficerWardFilters();
    if (activeCitizenTab === "map") renderCitizenMap();
    if (isOfficerAuthenticated && activeView === "officer") renderDashboard();
  }

  async function refreshHealth() {
    try {
      const h = await apiFetch("/api/health");
      backendOnline = true;
      geminiConfiguredOnServer = Boolean(h.geminiConfigured);
      if (geminiConfiguredOnServer) {
        geminiServerStatus.textContent = "Gemini AI: Active";
        geminiServerStatus.className = "server-status-pill active";
      } else {
        geminiServerStatus.textContent = "Gemini AI: Key Not Set (Manual Fallback)";
        geminiServerStatus.className = "server-status-pill fallback";
      }
    } catch {
      backendOnline = false;
      geminiConfiguredOnServer = false;
      geminiServerStatus.textContent = "Local Browser Mode (Run node server.js for Gemini AI)";
      geminiServerStatus.className = "server-status-pill fallback";
    }
  }

  /* ===========================
     225-Ward Authoritative Dropdown & Search
     =========================== */
  function formatWardOptionLabel(ward) {
    if (currentLang === "kn" && ward.nameKa) {
      return `ವಾರ್ಡ್ ${ward.id} – ${ward.nameKa} (${ward.nameEn})`;
    }
    return `Ward ${ward.id} – ${ward.nameEn}`;
  }

  function populateWardDropdown() {
    const prevValue = wardSelect.value;
    const query = wardSearchQuery.trim().toLowerCase();

    const filtered = allWards.filter((w) => {
      if (!query) return true;
      const haystack = [
        String(w.id),
        w.nameEn,
        w.nameKa,
        w.constituency,
        ...(w.aliases || [])
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });

    wardSelect.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.disabled = true;
    placeholder.selected = !prevValue;
    placeholder.textContent = t("optionSelectWard");
    wardSelect.appendChild(placeholder);

    // Group by Assembly Constituency
    const groups = new Map();
    for (const w of filtered) {
      const groupKey = w.constituency || "Bengaluru";
      if (!groups.has(groupKey)) groups.set(groupKey, []);
      groups.get(groupKey).push(w);
    }

    for (const [constituency, list] of groups.entries()) {
      const optgroup = document.createElement("optgroup");
      optgroup.label = `${constituency} (${list.length})`;
      for (const w of list) {
        const opt = document.createElement("option");
        opt.value = String(w.id);
        opt.textContent = formatWardOptionLabel(w);
        if (String(w.id) === prevValue) opt.selected = true;
        optgroup.appendChild(opt);
      }
      wardSelect.appendChild(optgroup);
    }

    wardMatchCount.textContent = t("wardMatchesCount")
      .replace("{count}", String(filtered.length))
      .replace("{total}", String(allWards.length));
  }

  function populateMapAndOfficerWardFilters() {
    const usedWardLabels = [...new Set(complaints.map((c) => c.wardLabel))].sort();

    [
      { el: citizenMapWardFilter, allText: t("mapFilterAll") },
      { el: filterWardSelect, allText: "All Wards" }
    ].forEach(({ el, allText }) => {
      const current = el.value || "all";
      el.innerHTML = "";
      const allOpt = document.createElement("option");
      allOpt.value = "all";
      allOpt.textContent = allText;
      el.appendChild(allOpt);

      // Show wards with active reports first, then full list grouped or clean options
      const seen = new Set();
      usedWardLabels.forEach((lbl) => {
        seen.add(lbl);
        const opt = document.createElement("option");
        opt.value = lbl;
        opt.textContent = lbl;
        el.appendChild(opt);
      });

      allWards.forEach((w) => {
        if (seen.has(w.label)) return;
        const opt = document.createElement("option");
        opt.value = w.label;
        opt.textContent = w.label;
        el.appendChild(opt);
      });

      el.value = [...el.options].some((o) => o.value === current) ? current : "all";
    });
  }

  /* ===========================
     Automatic Browser GPS & Mini Map
     =========================== */
  function showGpsStatus(type, text) {
    gpsStatusMsg.className = `gps-status ${type}`;
    gpsStatusMsg.textContent = text;
    gpsStatusMsg.classList.remove("hidden");
  }

  function renderGpsPreviewMap(lat, lng, label) {
    gpsPreviewWrap.classList.remove("hidden");
    if (!window.L) return;

    if (!gpsPreviewMap) {
      gpsPreviewMap = L.map("gps-preview-map", {
        center: [lat, lng],
        zoom: 16,
        zoomControl: true
      });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap"
      }).addTo(gpsPreviewMap);
      gpsPreviewMarker = L.marker([lat, lng]).addTo(gpsPreviewMap);
    } else {
      gpsPreviewMap.setView([lat, lng], 16);
      gpsPreviewMarker.setLatLng([lat, lng]);
    }
    if (label) gpsPreviewMarker.bindPopup(label).openPopup();
    setTimeout(() => gpsPreviewMap && gpsPreviewMap.invalidateSize(), 120);
  }

  async function handleUseCurrentLocation() {
    if (!navigator.geolocation) {
      showGpsStatus("warn", t("gpsUnsupported"));
      return;
    }

    showGpsStatus("info", t("gpsLocating"));
    useGpsBtn.disabled = true;

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const accuracy = Math.round(pos.coords.accuracy || 0);
        detectedCoordinates = { lat, lng, accuracy };

        try {
          let geo = null;
          if (backendOnline) {
            geo = await apiFetch(
              `/api/reverse-geocode?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
            );
          } else {
            const nearest = findNearestWardCentroid(lat, lng);
            let addressText = "";
            let landmarkSuggestion = "";
            let reverseStatus = "unavailable";
            try {
              const nomRes = await fetch(
                `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
                  lat
                )}&lon=${encodeURIComponent(lng)}&addressdetails=1`
              );
              if (nomRes.ok) {
                const nom = await nomRes.json();
                addressText = nom.display_name || "";
                const addr = nom.address || {};
                landmarkSuggestion =
                  [addr.amenity || addr.building || "", addr.road || "", addr.suburb || addr.neighbourhood || ""]
                    .filter(Boolean)
                    .join(", ") || addressText.split(",").slice(0, 2).join(", ");
                reverseStatus = "ok";
              }
            } catch {
              reverseStatus = "unavailable";
            }
            geo = { ward: nearest, addressText, landmarkSuggestion, reverseStatus };
          }

          let statusParts = [`${t("gpsSuccessPrefix")} ${lat.toFixed(5)}, ${lng.toFixed(5)} (±${accuracy}m)`];

          if (geo.ward && geo.ward.id) {
            wardSearchQuery = "";
            wardSearchInput.value = "";
            populateWardDropdown();
            wardSelect.value = String(geo.ward.id);
            wardError.textContent = "";
            statusParts.push(`${t("gpsWardMatchedPrefix")} ${geo.ward.label}`);
          } else {
            statusParts.push(t("gpsWardNoMatch"));
          }

          if (geo.landmarkSuggestion) {
            landmarkInput.value = geo.landmarkSuggestion;
            landmarkError.textContent = "";
          }

          detectedAddressText = geo.addressText || "";
          gpsDetectedAddressEl.textContent =
            geo.addressText ||
            (geo.reverseStatus === "unavailable"
              ? t("gpsReverseFail")
              : `${lat.toFixed(5)}, ${lng.toFixed(5)}`);

          showGpsStatus("success", statusParts.join(" • "));
          renderGpsPreviewMap(lat, lng, geo.landmarkSuggestion || "Detected Location");
        } catch {
          showGpsStatus("warn", t("gpsReverseFail"));
          gpsDetectedAddressEl.textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
          renderGpsPreviewMap(lat, lng, "Detected GPS Coordinates");
        } finally {
          useGpsBtn.disabled = false;
        }
      },
      () => {
        detectedCoordinates = null;
        showGpsStatus("warn", t("gpsDenied"));
        useGpsBtn.disabled = false;
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  /* ===========================
     Photo Upload, Live Camera & Gemini Vision Verification
     =========================== */
  function stopCameraStream() {
    if (cameraStream) {
      cameraStream.getTracks().forEach((tr) => tr.stop());
      cameraStream = null;
    }
    cameraVideo.srcObject = null;
  }

  async function openLiveCamera() {
    photoError.textContent = "";
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      photoError.textContent = t("cameraUnsupported");
      return;
    }

    try {
      stopCameraStream();
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false
      });
      cameraVideo.srcObject = cameraStream;
      cameraLiveStage.classList.remove("hidden");
      cameraCapturedStage.classList.add("hidden");
      cameraPanel.classList.remove("hidden");
    } catch {
      stopCameraStream();
      cameraPanel.classList.add("hidden");
      photoError.textContent = t("cameraDenied");
    }
  }

  function snapCameraPhoto() {
    const width = cameraVideo.videoWidth || 640;
    const height = cameraVideo.videoHeight || 480;
    const maxDim = 1024;
    const ratio = Math.min(1, maxDim / Math.max(width, height));
    cameraCanvas.width = Math.round(width * ratio);
    cameraCanvas.height = Math.round(height * ratio);

    const ctx = cameraCanvas.getContext("2d");
    ctx.drawImage(cameraVideo, 0, 0, cameraCanvas.width, cameraCanvas.height);
    capturedCameraDataUrl = cameraCanvas.toDataURL("image/jpeg", 0.82);

    cameraCapturedImg.src = capturedCameraDataUrl;
    cameraLiveStage.classList.add("hidden");
    cameraCapturedStage.classList.remove("hidden");
    stopCameraStream();
  }

  function clearPhotoAndAi() {
    pendingPhotoDataUrl = null;
    pendingPhotoName = "";
    pendingAiVerification = null;
    capturedCameraDataUrl = null;
    photoInput.value = "";
    photoPreviewImg.src = "";
    photoPreviewContainer.classList.add("hidden");
    aiVerificationBox.classList.add("hidden");
    photoError.textContent = "";
  }

  function renderAiVerificationResult(result) {
    aiVerificationBox.classList.remove("hidden", "genuine", "suspicious", "not-relevant", "unavailable");

    let cls = "unavailable";
    let localizedLabel = t("aiUnavailable");

    if (result.status === "Genuine") {
      cls = "genuine";
      localizedLabel = t("aiGenuine");
    } else if (result.status === "Suspicious") {
      cls = "suspicious";
      localizedLabel = t("aiSuspicious");
    } else if (result.status === "Not Relevant") {
      cls = "not-relevant";
      localizedLabel = t("aiNotRelevant");
    } else if (result.status === "Error") {
      cls = "unavailable";
      localizedLabel = t("aiError");
    }

    aiVerificationBox.classList.add(cls);
    aiVerificationBadge.textContent = localizedLabel;
    aiVerificationReason.textContent = result.reason || "";
  }

  async function runGeminiVerification(dataUrl) {
    const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) return;

    if (!backendOnline) {
      pendingAiVerification = {
        configured: false,
        status: "Unavailable",
        label: "Gemini AI Unavailable – Manual Verification Required",
        reason:
          "Running without the Node backend server. Start `node server.js` with GEMINI_API_KEY configured to run live Gemini Vision analysis."
      };
      renderAiVerificationResult(pendingAiVerification);
      return;
    }

    aiVerificationBox.classList.remove("hidden", "genuine", "suspicious", "not-relevant", "unavailable");
    aiVerificationBadge.textContent = t("aiAnalyzing");
    aiVerificationReason.textContent = "";

    try {
      const result = await apiFetch("/api/verify-photo", {
        method: "POST",
        body: JSON.stringify({
          mimeType: match[1],
          imageBase64: match[2],
          description: descriptionInput.value.trim()
        })
      });
      pendingAiVerification = result;
      renderAiVerificationResult(result);
    } catch (err) {
      pendingAiVerification = {
        configured: false,
        status: "Error",
        label: "Manual Verification Fallback",
        reason: err.message || "Could not reach verification endpoint."
      };
      renderAiVerificationResult(pendingAiVerification);
    }
  }

  function setSelectedPhoto(dataUrl, fileName) {
    pendingPhotoDataUrl = dataUrl;
    pendingPhotoName = fileName;
    photoPreviewImg.src = dataUrl;
    photoFileName.textContent = fileName;
    photoPreviewContainer.classList.remove("hidden");
    runGeminiVerification(dataUrl);
  }

  function prepareImageFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Read error"));
      reader.onload = () => {
        const rawUrl = String(reader.result || "");
        const img = new Image();
        img.onerror = () => resolve(rawUrl);
        img.onload = () => {
          const maxDim = 1024;
          let { width, height } = img;
          if (width <= maxDim && height <= maxDim && file.size <= 450 * 1024) {
            resolve(rawUrl);
            return;
          }
          const ratio = Math.min(1, maxDim / Math.max(width, height));
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL("image/jpeg", 0.82));
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  async function handleFileInputChange(event) {
    photoError.textContent = "";
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      photoError.textContent = t("errInvalidImage");
      return;
    }
    try {
      const prepared = await prepareImageFile(file);
      setSelectedPhoto(prepared, file.name);
    } catch {
      photoError.textContent = t("errInvalidImage");
    }
  }

  /* ===========================
     Complaint Submission
     =========================== */
  function clearFormErrors() {
    wardError.textContent = "";
    landmarkError.textContent = "";
    severityError.textContent = "";
    descriptionError.textContent = "";
    photoError.textContent = "";
  }

  async function handleComplaintSubmit(event) {
    event.preventDefault();
    clearFormErrors();

    const selectedWardId = wardSelect.value ? Number(wardSelect.value) : null;
    const wardObj = allWards.find((w) => w.id === selectedWardId) || null;
    const landmark = landmarkInput.value.trim();
    const issueCategory = categorySelect ? categorySelect.value : "Blocked Storm Drain";
    const reporterKey = getCitizenReporterKey(reporterInput ? reporterInput.value : "");
    const severityRadio = complaintForm.querySelector('input[name="severity"]:checked');
    const severity = severityRadio ? severityRadio.value : "";
    const description = descriptionInput.value.trim();

    let valid = true;
    if (!wardObj) {
      wardError.textContent = t("errWard");
      valid = false;
    }
    if (!landmark) {
      landmarkError.textContent = t("errLandmark");
      valid = false;
    }
    if (!severity) {
      severityError.textContent = t("errSeverity");
      valid = false;
    }
    if (!description) {
      descriptionError.textContent = t("errDescription");
      valid = false;
    }
    if (!valid) return;

    submitAlertBtn.disabled = true;
    submitAlertBtn.textContent = t("btnSubmitting");

    try {
      let complaint = null;
      if (backendOnline) {
        const res = await apiFetch("/api/complaints", {
          method: "POST",
          body: JSON.stringify({
            wardId: wardObj.id,
            wardName: wardObj.nameEn,
            wardLabel: wardObj.label,
            landmark,
            issueCategory,
            reporterKey,
            severity,
            description,
            coordinates: detectedCoordinates,
            detectedAddress: detectedAddressText,
            photoDataUrl: pendingPhotoDataUrl,
            aiVerification: pendingAiVerification
          })
        });
        complaint = res.complaint;
      } else {
        const existingIds = new Set(complaints.map((c) => c.id));
        let trackingId = "";
        do {
          trackingId = `NEER-BLR-${Math.floor(1000 + Math.random() * 9000)}`;
        } while (existingIds.has(trackingId));
        const now = Date.now();
        const repeatInfo = evaluateClientRepeatWatch(complaints, {
          wardLabel: wardObj.label,
          landmark,
          coordinates: detectedCoordinates,
          issueCategory,
          reporterKey
        });
        complaint = {
          id: trackingId,
          wardId: wardObj.id,
          wardName: wardObj.nameEn,
          wardLabel: wardObj.label,
          landmark,
          issueCategory,
          severity,
          description,
          status: "Submitted",
          officerVerification: "Pending Review",
          officerNote: "",
          coordinates: detectedCoordinates,
          detectedAddress: detectedAddressText,
          photoUrl: pendingPhotoDataUrl,
          resolutionPhotoUrl: null,
          resolvedAt: null,
          aiVerification: pendingAiVerification,
          reporterKey,
          repeatWatchCount: repeatInfo.repeatWatchCount,
          isRepeatLocation: repeatInfo.isRepeatLocation,
          repeatWatchStatus: repeatInfo.repeatWatchStatus,
          matchedResolvedId: repeatInfo.matchedResolvedId,
          independentVerifiedCount: repeatInfo.independentVerifiedCount,
          relatedComplaintIds: repeatInfo.relatedComplaintIds,
          isDemo: false,
          createdAt: now,
          history: [
            {
              status: "Submitted",
              timestamp: now,
              note: repeatInfo.matchedResolvedId
                ? `Submitted via Citizen Portal (RepeatWatch candidate match near resolved ${repeatInfo.matchedResolvedId}).`
                : "Submitted via Citizen Portal."
            }
          ]
        };
      }

      complaints = [complaint, ...complaints];
      if (!backendOnline) saveLocalFallbackComplaints(complaints);
      populateMapAndOfficerWardFilters();

      confirmedTrackingId.textContent = complaint.id;
      if (complaint.isRepeatLocation) {
        repeatWatchBannerNote.textContent = `${t("confirmRepeatPrefix")} ${t("confirmRepeatText")} ${complaint.repeatWatchCount}`;
        repeatWatchBannerNote.classList.remove("hidden");
      } else {
        repeatWatchBannerNote.classList.add("hidden");
      }
      confirmationBanner.classList.remove("hidden");

      // Reset form cleanly
      complaintForm.reset();
      wardSearchQuery = "";
      wardSearchInput.value = "";
      populateWardDropdown();
      detectedCoordinates = null;
      detectedAddressText = "";
      gpsStatusMsg.classList.add("hidden");
      gpsPreviewWrap.classList.add("hidden");
      clearPhotoAndAi();

      confirmationBanner.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (err) {
      photoError.textContent = err.message || t("errSubmitFailed");
    } finally {
      submitAlertBtn.disabled = false;
      submitAlertBtn.textContent = t("btnSubmitAlert");
    }
  }

  /* ===========================
     Citizen Complaint Tracking
     =========================== */
  function getStatusBadgeClass(status) {
    if (status === "Resolved") return "status-resolved";
    if (status === "In Progress") return "status-in-progress";
    if (status === "Verified") return "status-verified";
    return "status-submitted";
  }

  function getSeverityClass(severity) {
    if (severity === "Critical") return "severity-critical";
    if (severity === "Medium") return "severity-medium";
    return "severity-low";
  }

  function renderTrackedComplaint(c) {
    trackedComplaintId = c.id;
    trackError.textContent = "";
    trackResult.classList.remove("hidden");

    trackResId.textContent = c.id;
    trackResStatusBadge.className = `status-badge ${getStatusBadgeClass(c.status)}`;
    trackResStatusBadge.textContent = translateStatus(c.status);

    // Update 4-step progress tracker
    const currentIndex = STATUS_ORDER.indexOf(c.status);
    const stepItems = trackStepper.querySelectorAll(".step-item");
    const stepLines = trackStepper.querySelectorAll(".step-line");
    stepItems.forEach((item, idx) => {
      item.classList.remove("done", "current");
      if (idx < currentIndex || (idx === currentIndex && c.status === "Resolved")) {
        item.classList.add("done");
      } else if (idx === currentIndex) {
        item.classList.add("current");
      }
    });
    stepLines.forEach((line, idx) => {
      line.classList.toggle("done", idx < currentIndex);
    });

    trackResWard.textContent = c.wardLabel;
    trackResLandmark.textContent = c.landmark;

    trackResPriority.className = `severity-badge ${getSeverityClass(c.severity)}`;
    trackResPriority.textContent = c.severity;

    trackResDate.textContent = new Date(c.createdAt).toLocaleString();
    const approx = approximatePublicCoords(c.coordinates);
    trackResGps.textContent = approx
      ? `~${approx.lat.toFixed(3)}, ${approx.lng.toFixed(3)}`
      : t("trackFieldNoGps");
    trackResOfficerVerify.textContent = c.officerVerification || "Pending Review";
    trackResCategory.textContent = c.issueCategory || "Blocked Storm Drain";
    trackResDesc.textContent = c.description;

    if (c.aiVerification && c.aiVerification.label) {
      trackResAiBlock.classList.remove("hidden");
      trackResAi.textContent = `${c.aiVerification.label}${
        c.aiVerification.reason ? ` — ${c.aiVerification.reason}` : ""
      }`;
    } else {
      trackResAiBlock.classList.add("hidden");
    }

    if (c.photoUrl) {
      trackResPhotoBlock.classList.remove("hidden");
      trackResPhoto.src = c.photoUrl;
    } else {
      trackResPhotoBlock.classList.add("hidden");
    }

    if (c.resolutionPhotoUrl) {
      trackResResolutionPhotoBlock.classList.remove("hidden");
      trackResResolutionPhoto.src = c.resolutionPhotoUrl;
    } else {
      trackResResolutionPhotoBlock.classList.add("hidden");
    }

    trackResTimeline.innerHTML = "";
    (c.history || []).forEach((ev) => {
      const li = document.createElement("li");
      li.textContent = `${new Date(ev.timestamp).toLocaleString()} — ${translateStatus(ev.status)}: ${ev.note}`;
      trackResTimeline.appendChild(li);
    });
  }

  async function lookupTrackingId(rawId) {
    const cleaned = String(rawId || "").trim().toUpperCase();
    if (!cleaned) {
      trackResult.classList.add("hidden");
      trackError.textContent = t("trackEmptyErr");
      return;
    }
    try {
      let found = null;
      if (backendOnline) {
        const res = await apiFetch(`/api/complaints/${encodeURIComponent(cleaned)}`);
        found = res.complaint;
      } else {
        found = complaints.find((c) => c.id.toUpperCase() === cleaned) || null;
      }
      if (!found) throw new Error("Not found");
      renderTrackedComplaint(found);
    } catch {
      trackedComplaintId = "";
      trackResult.classList.add("hidden");
      trackError.textContent = t("trackNotFound");
    }
  }

  /* ===========================
     Interactive Bengaluru Maps (Citizen + Officer)
     =========================== */
  function getMarkerColor(complaint) {
    if (complaint.status === "Resolved") return "#16a34a";
    if (complaint.status === "In Progress") return "#eab308";
    if (complaint.severity === "Critical") return "#dc2626";
    return "#2563eb";
  }

  function renderMapStats(list, criticalEl, progressEl, resolvedEl) {
    criticalEl.textContent = String(
      list.filter((c) => c.severity === "Critical" && c.status !== "Resolved").length
    );
    progressEl.textContent = String(list.filter((c) => c.status === "In Progress").length);
    resolvedEl.textContent = String(list.filter((c) => c.status === "Resolved").length);
  }

  function renderNoGpsList(list, containerEl, isOfficer) {
    const missing = list.filter(
      (c) => !c.coordinates || typeof c.coordinates.lat !== "number" || typeof c.coordinates.lng !== "number"
    );
    containerEl.innerHTML = "";
    if (missing.length === 0) {
      const p = document.createElement("span");
      p.textContent = isOfficer
        ? "All matching complaints have GPS coordinates plotted on the map."
        : t("mapNoGpsEmpty");
      containerEl.appendChild(p);
      return;
    }
    missing.forEach((c) => {
      const chip = document.createElement("span");
      chip.className = "no-gps-chip";
      chip.textContent = `${c.id} • ${c.wardLabel} (${c.landmark}) — ${c.status}`;
      containerEl.appendChild(chip);
    });
  }

  function buildMarkerPopupElement(c, isOfficer) {
    const wrap = document.createElement("div");
    wrap.style.minWidth = "210px";

    const title = document.createElement("div");
    title.innerHTML = `<strong>${c.id}</strong>`;

    const lines = [
      `${isOfficer ? "Ward" : t("mapPopupWard")}: ${c.wardLabel}`,
      `${isOfficer ? "Priority" : t("mapPopupPriority")}: ${c.severity}`,
      `${isOfficer ? "Status" : t("mapPopupStatus")}: ${isOfficer ? c.status : translateStatus(c.status)}`,
      `${isOfficer ? "Description" : t("mapPopupDesc")}: ${c.description}`
    ];
    wrap.appendChild(title);
    lines.forEach((text) => {
      const p = document.createElement("div");
      p.style.fontSize = "12px";
      p.style.marginTop = "4px";
      p.textContent = text;
      wrap.appendChild(p);
    });

    if (isOfficer) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-primary btn-sm";
      btn.style.marginTop = "8px";
      btn.textContent = "Open Complaint Details";
      btn.addEventListener("click", () => focusOfficerCard(c.id));
      wrap.appendChild(btn);
    }

    return wrap;
  }

  function renderCitizenMap() {
    if (!window.L) return;
    if (!citizenMap) {
      citizenMap = L.map("citizen-leaflet-map", { center: BENGALURU_CENTER, zoom: 12 });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors"
      }).addTo(citizenMap);
      citizenMarkersLayer = L.layerGroup().addTo(citizenMap);
    }

    const fStatus = citizenMapStatusFilter.value;
    const fWard = citizenMapWardFilter.value;
    const fPriority = citizenMapPriorityFilter.value;

    const filtered = complaints.filter((c) => {
      if (fStatus !== "all" && c.status !== fStatus) return false;
      if (fWard !== "all" && c.wardLabel !== fWard) return false;
      if (fPriority !== "all" && c.severity !== fPriority) return false;
      return true;
    });

    renderMapStats(
      filtered,
      citizenMapCriticalCount,
      citizenMapProgressCount,
      citizenMapResolvedCount
    );
    renderNoGpsList(filtered, citizenNoGpsList, false);

    citizenMarkersLayer.clearLayers();
    const bounds = [];

    filtered.forEach((c) => {
      const approx = approximatePublicCoords(c.coordinates);
      if (!approx) return;
      const color = getMarkerColor(c);
      const marker = L.circleMarker([approx.lat, approx.lng], {
        radius: 9,
        fillColor: color,
        color: "#ffffff",
        weight: 2.5,
        opacity: 1,
        fillOpacity: 0.92
      });
      marker.bindPopup(buildMarkerPopupElement(c, false));
      marker.addTo(citizenMarkersLayer);
      bounds.push([approx.lat, approx.lng]);
    });

    const syncSize = () => {
      citizenMap.invalidateSize();
      if (bounds.length > 0) {
        citizenMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
      } else {
        citizenMap.setView(BENGALURU_CENTER, 12);
      }
    };
    setTimeout(syncSize, 60);
    setTimeout(syncSize, 260);
  }

  function renderOfficerMap(filteredList) {
    if (!window.L) return;
    if (!officerMap) {
      officerMap = L.map("officer-leaflet-map", { center: BENGALURU_CENTER, zoom: 12 });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors"
      }).addTo(officerMap);
      officerMarkersLayer = L.layerGroup().addTo(officerMap);
    }

    renderMapStats(
      filteredList,
      officerMapCriticalCount,
      officerMapProgressCount,
      officerMapResolvedCount
    );
    renderNoGpsList(filteredList, officerNoGpsList, true);

    officerMarkersLayer.clearLayers();
    const bounds = [];

    filteredList.forEach((c) => {
      if (!c.coordinates || typeof c.coordinates.lat !== "number") return;
      const color = getMarkerColor(c);
      const marker = L.circleMarker([c.coordinates.lat, c.coordinates.lng], {
        radius: 9,
        fillColor: color,
        color: "#ffffff",
        weight: 2.5,
        opacity: 1,
        fillOpacity: 0.92
      });
      marker.bindPopup(buildMarkerPopupElement(c, true));
      marker.addTo(officerMarkersLayer);
      bounds.push([c.coordinates.lat, c.coordinates.lng]);
    });

    const syncOfficerSize = () => {
      officerMap.invalidateSize();
      if (bounds.length > 0) {
        officerMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
      } else {
        officerMap.setView(BENGALURU_CENTER, 12);
      }
    };
    setTimeout(syncOfficerSize, 60);
    setTimeout(syncOfficerSize, 260);
  }

  function focusOfficerCard(reportId) {
    const card = reportsList.querySelector(`[data-report-id="${reportId}"]`);
    if (!card) return;
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.classList.add("highlight-card");
    setTimeout(() => card.classList.remove("highlight-card"), 2200);
  }

  /* ===========================
     BBMP Officer Dashboard
     =========================== */
  function renderOfficerStats() {
    statTotal.textContent = String(complaints.length);
    statCritical.textContent = String(
      complaints.filter((c) => c.severity === "Critical" && c.status !== "Resolved").length
    );
    statProgress.textContent = String(
      complaints.filter((c) => c.status === "In Progress").length
    );
    statResolved.textContent = String(
      complaints.filter((c) => c.status === "Resolved").length
    );
  }

  function formatRelativeTime(timestampMs) {
    const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
    if (diffSec < 60) return "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return diffMin === 1 ? "1 min ago" : `${diffMin} mins ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return diffHr === 1 ? "1 hour ago" : `${diffHr} hours ago`;
    const diffDay = Math.floor(diffHr / 24);
    return diffDay === 1 ? "1 day ago" : `${diffDay} days ago`;
  }

  async function patchComplaint(reportId, body) {
    try {
      if (backendOnline) {
        const { complaint } = await apiFetch(`/api/complaints/${encodeURIComponent(reportId)}`, {
          method: "PATCH",
          body: JSON.stringify(body)
        });
        complaints = complaints.map((c) => (c.id === complaint.id ? complaint : c));
        renderDashboard();
        if (trackedComplaintId === complaint.id) {
          renderTrackedComplaint(complaint);
        }
      } else {
        const target = complaints.find((c) => c.id === reportId);
        if (!target) return;
        const now = Date.now();
        target.history = Array.isArray(target.history) ? target.history : [];
        if (body.resolutionPhotoDataUrl) {
          target.resolutionPhotoUrl = body.resolutionPhotoDataUrl;
          target.history.push({
            status: target.status,
            timestamp: now,
            note: "After-repair completion photograph uploaded by BBMP Officer."
          });
        }
        if (body.status && body.status !== target.status) {
          target.status = body.status;
          if (body.status === "Verified" && target.officerVerification === "Pending Review") {
            target.officerVerification = "Verified by Officer";
          }
          if (body.status === "Resolved") {
            target.resolvedAt = now;
          }
          target.history.push({
            status: body.status,
            timestamp: now,
            note: `Status updated to ${body.status} by BBMP Officer.`
          });
        }
        if (body.officerVerification && body.officerVerification !== target.officerVerification) {
          target.officerVerification = body.officerVerification;
          if (body.officerVerification === "Verified by Officer" && target.status === "Submitted") {
            target.status = "Verified";
          }
          target.history.push({
            status: target.status,
            timestamp: now,
            note: `Officer review marked: ${body.officerVerification}.`
          });
        }
        if (body.repeatWatchAction === "confirm") {
          if (target.officerVerification !== "Verified by Officer") {
            alert("Only administrator-verified complaints can be confirmed as a Recurring Issue.");
            return;
          }
          target.repeatWatchStatus = "Confirmed Recurring Issue";
          target.history.push({
            status: target.status,
            timestamp: now,
            note: `Confirmed as Recurring Issue by BBMP Officer (matched ${target.matchedResolvedId || "previous resolved report"}).`
          });
        } else if (body.repeatWatchAction === "reject") {
          target.repeatWatchStatus = "Not Related";
          target.history.push({
            status: target.status,
            timestamp: now,
            note: "RepeatWatch candidate match rejected by BBMP Officer as unrelated."
          });
        }
        target.independentVerifiedCount = countIndependentVerifiedForSpot(complaints, target);
        saveLocalFallbackComplaints(complaints);
        renderDashboard();
        if (trackedComplaintId === target.id) {
          renderTrackedComplaint(target);
        }
      }
    } catch (err) {
      alert(`Failed to update complaint: ${err.message}`);
    }
  }

  function createOfficerReportCard(report) {
    const card = document.createElement("article");
    card.className = "card report-card";
    card.dataset.reportId = report.id;

    // Top Badges
    const topRow = document.createElement("div");
    topRow.className = "report-card-top";

    const badges = document.createElement("div");
    badges.className = "report-badges";

    const sevBadge = document.createElement("span");
    sevBadge.className = `severity-badge ${getSeverityClass(report.severity)}`;
    sevBadge.textContent = report.severity;

    const statusBadge = document.createElement("span");
    statusBadge.className = `status-badge ${getStatusBadgeClass(report.status)}`;
    statusBadge.textContent = report.status;

    badges.append(sevBadge, statusBadge);

    if (report.isRepeatLocation) {
      const rep = document.createElement("span");
      rep.className = "repeat-badge";
      rep.textContent = `RepeatWatch ×${report.repeatWatchCount}`;
      badges.appendChild(rep);
    }

    if (report.isDemo) {
      const demo = document.createElement("span");
      demo.className = "demo-tag";
      demo.textContent = "DEMO DATA";
      badges.appendChild(demo);
    }

    const trackingSpan = document.createElement("span");
    trackingSpan.className = "report-tracking";
    trackingSpan.textContent = report.id;
    topRow.append(badges, trackingSpan);

    // Location & Ward
    const locBlock = document.createElement("div");
    locBlock.className = "report-location-block";

    const locTitle = document.createElement("h3");
    locTitle.textContent = report.landmark;

    const wardMeta = document.createElement("div");
    wardMeta.className = "report-ward-meta";
    wardMeta.textContent = report.coordinates
      ? `${report.wardLabel} • GPS: ${report.coordinates.lat.toFixed(4)}, ${report.coordinates.lng.toFixed(4)}`
      : `${report.wardLabel} • GPS: Location unavailable`;

    locBlock.append(locTitle, wardMeta);

    // Description
    const desc = document.createElement("p");
    desc.className = "report-description";
    desc.textContent = report.description;

    card.append(topRow, locBlock, desc);

    // Photo + AI vs Officer Verification
    if (report.photoUrl || report.aiVerification) {
      if (report.photoUrl) {
        const photoRow = document.createElement("div");
        photoRow.className = "report-photo-row";

        const thumb = document.createElement("img");
        thumb.className = "report-photo-thumb";
        thumb.src = report.photoUrl;
        thumb.alt = `Photo for ${report.id}`;
        thumb.addEventListener("click", () => openPhotoModal(report.photoUrl, report.id));

        const cap = document.createElement("span");
        cap.className = "report-photo-caption";
        cap.textContent = report.aiVerification
          ? `Gemini AI: ${report.aiVerification.status}`
          : "Citizen photo attached";

        const viewBtn = document.createElement("button");
        viewBtn.type = "button";
        viewBtn.className = "report-photo-btn";
        viewBtn.textContent = "Inspect Photo";
        viewBtn.addEventListener("click", () => openPhotoModal(report.photoUrl, report.id));

        photoRow.append(thumb, cap, viewBtn);
        card.appendChild(photoRow);
      }

      const reviewRow = document.createElement("div");
      reviewRow.className = "officer-review-row";

      const reviewInfo = document.createElement("span");
      const aiNote = report.aiVerification
        ? `AI Check: ${report.aiVerification.label} `
        : "";
      reviewInfo.textContent = `${aiNote}| Officer Review: ${report.officerVerification || "Pending Review"}`;

      const reviewActions = document.createElement("div");
      reviewActions.className = "officer-review-actions";

      const verifyBtn = document.createElement("button");
      verifyBtn.type = "button";
      verifyBtn.className = "action-btn";
      verifyBtn.textContent = "Verify Photo";
      verifyBtn.disabled = report.officerVerification === "Verified by Officer";
      verifyBtn.addEventListener("click", () =>
        patchComplaint(report.id, { officerVerification: "Verified by Officer" })
      );

      const flagBtn = document.createElement("button");
      flagBtn.type = "button";
      flagBtn.className = "action-btn";
      flagBtn.textContent = "Flag Photo";
      flagBtn.disabled = report.officerVerification === "Flagged / Unrelated Photo";
      flagBtn.addEventListener("click", () =>
        patchComplaint(report.id, { officerVerification: "Flagged / Unrelated Photo" })
      );

      reviewActions.append(verifyBtn, flagBtn);
      reviewRow.append(reviewInfo, reviewActions);
      card.appendChild(reviewRow);
    }

    // Confirmed Recurring Issue Warning Banner on Officer Card
    if (report.repeatWatchStatus === "Confirmed Recurring Issue") {
      const warnBox = document.createElement("div");
      warnBox.className = "rw-warning-box";
      warnBox.textContent = RECURRING_WARNING_TEXT;
      card.appendChild(warnBox);
    }

    // BBMP Officer After-Repair Completion Photo Upload
    const resRow = document.createElement("div");
    resRow.className = "resolution-upload-row";

    const resInfo = document.createElement("div");
    resInfo.className = "resolution-upload-info";

    if (report.resolutionPhotoUrl) {
      const resThumb = document.createElement("img");
      resThumb.src = report.resolutionPhotoUrl;
      resThumb.alt = `After-repair photo for ${report.id}`;
      resThumb.addEventListener("click", () =>
        openPhotoModal(report.resolutionPhotoUrl, `${report.id} – After Repair`)
      );
      resInfo.appendChild(resThumb);
    }

    const resLabel = document.createElement("span");
    resLabel.textContent = report.resolutionPhotoUrl
      ? "After-repair completion photo uploaded (shown in citizen tracking)."
      : "Upload after-repair completion photo (shown when resolved):";
    resInfo.appendChild(resLabel);

    const resInput = document.createElement("input");
    resInput.type = "file";
    resInput.accept = "image/*";
    resInput.className = "hidden";
    resInput.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file || !file.type.startsWith("image/")) return;
      const prepared = await prepareImageFile(file);
      await patchComplaint(report.id, { resolutionPhotoDataUrl: prepared });
    });

    const resUploadBtn = document.createElement("button");
    resUploadBtn.type = "button";
    resUploadBtn.className = "action-btn";
    resUploadBtn.textContent = report.resolutionPhotoUrl
      ? "Replace Repair Photo"
      : "Upload After-Repair Photo";
    resUploadBtn.addEventListener("click", () => resInput.click());

    resRow.append(resInfo, resInput, resUploadBtn);
    card.appendChild(resRow);

    // Footer: Timestamp + 4-stage Status Transitions
    const footer = document.createElement("div");
    footer.className = "report-meta-footer";

    const timeSpan = document.createElement("span");
    timeSpan.className = "report-time";
    timeSpan.textContent = `Reported: ${formatRelativeTime(report.createdAt)}`;

    const actions = document.createElement("div");
    actions.className = "status-actions";

    STATUS_ORDER.forEach((st) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "action-btn";
      btn.dataset.status = st;
      btn.textContent = st;
      if (report.status === st) {
        btn.classList.add("is-current");
        btn.disabled = true;
      } else {
        btn.addEventListener("click", () => patchComplaint(report.id, { status: st }));
      }
      actions.appendChild(btn);
    });

    footer.append(timeSpan, actions);
    card.appendChild(footer);

    return card;
  }

  function openHistoryModal(prevReport, newReport) {
    historyModalTitle.textContent = `Previous Complaint History (${prevReport.id})`;
    historyModalBody.innerHTML = "";

    const summary = document.createElement("div");
    summary.className = "rw-meta-grid";
    const items = [
      ["Previous Complaint ID", prevReport.id],
      ["New Complaint ID", newReport ? newReport.id : "—"],
      ["Location", `${prevReport.landmark} (${prevReport.wardLabel})`],
      ["Issue Category", prevReport.issueCategory || "Blocked Storm Drain"],
      ["Previous Resolution Date", prevReport.resolvedAt ? new Date(prevReport.resolvedAt).toLocaleString() : "N/A"],
      ["Officer Verification", prevReport.officerVerification || "Pending Review"]
    ];
    items.forEach(([lbl, val]) => {
      const cell = document.createElement("div");
      cell.className = "rw-meta-cell";
      const s = document.createElement("span");
      s.textContent = lbl;
      const b = document.createElement("strong");
      b.textContent = val;
      cell.append(s, b);
      summary.appendChild(cell);
    });
    historyModalBody.appendChild(summary);

    if (prevReport.resolutionPhotoUrl || prevReport.photoUrl) {
      const photosGrid = document.createElement("div");
      photosGrid.className = "track-photos-grid";
      if (prevReport.photoUrl) {
        const b1 = document.createElement("div");
        b1.className = "track-photo-block";
        const l1 = document.createElement("span");
        l1.className = "track-detail-label";
        l1.textContent = "Previous Reported Photo (Before)";
        const i1 = document.createElement("img");
        i1.src = prevReport.photoUrl;
        i1.alt = "Previous reported photo";
        i1.addEventListener("click", () => openPhotoModal(prevReport.photoUrl, prevReport.id));
        b1.append(l1, i1);
        photosGrid.appendChild(b1);
      }
      if (prevReport.resolutionPhotoUrl) {
        const b2 = document.createElement("div");
        b2.className = "track-photo-block";
        const l2 = document.createElement("span");
        l2.className = "track-detail-label";
        l2.textContent = "Previous Completion Photo (After Repair)";
        const i2 = document.createElement("img");
        i2.src = prevReport.resolutionPhotoUrl;
        i2.alt = "Previous completion photo";
        i2.addEventListener("click", () =>
          openPhotoModal(prevReport.resolutionPhotoUrl, `${prevReport.id} Completion`)
        );
        b2.append(l2, i2);
        photosGrid.appendChild(b2);
      }
      historyModalBody.appendChild(photosGrid);
    }

    const histTitle = document.createElement("h4");
    histTitle.style.margin = "16px 0 6px";
    histTitle.textContent = "Previous Complaint Timeline";
    historyModalBody.appendChild(histTitle);

    const ul = document.createElement("ul");
    ul.className = "timeline-list";
    (prevReport.history || []).forEach((ev) => {
      const li = document.createElement("li");
      li.textContent = `${new Date(ev.timestamp).toLocaleString()} — ${ev.status}: ${ev.note}`;
      ul.appendChild(li);
    });
    historyModalBody.appendChild(ul);

    historyModal.classList.remove("hidden");
  }

  function closeHistoryModal() {
    historyModal.classList.add("hidden");
    historyModalBody.innerHTML = "";
  }

  function renderRepeatWatch() {
    const candidates = complaints.filter((c) => c.repeatWatchStatus === "Candidate Match");
    const confirmed = complaints.filter((c) => c.repeatWatchStatus === "Confirmed Recurring Issue");
    const reinspect = confirmed.filter((c) => c.status !== "Resolved");
    const newComplaints = complaints.filter((c) => c.status === "Submitted");

    rwCountCandidates.textContent = String(candidates.length);
    rwCountConfirmed.textContent = String(confirmed.length);
    rwCountReinspect.textContent = String(reinspect.length);
    rwCountNew.textContent = String(newComplaints.length);

    let list = candidates;
    if (activeRepeatWatchTab === "confirmed") list = confirmed;
    else if (activeRepeatWatchTab === "reinspect") list = reinspect;
    else if (activeRepeatWatchTab === "new") list = newComplaints;

    repeatWatchList.innerHTML = "";
    if (list.length === 0) {
      const empty = document.createElement("div");
      empty.className = "rw-empty";
      empty.textContent = "No complaints currently in this RepeatWatch view.";
      repeatWatchList.appendChild(empty);
      return;
    }

    list.forEach((c) => {
      const prev = c.matchedResolvedId
        ? complaints.find((item) => item.id === c.matchedResolvedId)
        : null;

      const card = document.createElement("div");
      card.className =
        c.repeatWatchStatus === "Confirmed Recurring Issue"
          ? "rw-item rw-item-confirmed"
          : "rw-item";

      // Header Badges
      const top = document.createElement("div");
      top.className = "report-card-top";
      const badges = document.createElement("div");
      badges.className = "report-badges";

      const stBadge = document.createElement("span");
      stBadge.className = `status-badge ${getStatusBadgeClass(c.status)}`;
      stBadge.textContent = c.status;
      badges.appendChild(stBadge);

      const verBadge = document.createElement("span");
      verBadge.className = "repeat-badge";
      verBadge.textContent = c.officerVerification || "Pending Review";
      badges.appendChild(verBadge);

      if (c.isDemo) {
        const demo = document.createElement("span");
        demo.className = "demo-tag";
        demo.textContent = "DEMO DATA";
        badges.appendChild(demo);
      }

      const idSpan = document.createElement("span");
      idSpan.className = "report-tracking";
      idSpan.textContent = c.id;
      top.append(badges, idSpan);
      card.appendChild(top);

      // Required Warning when Confirmed Recurring Issue
      if (c.repeatWatchStatus === "Confirmed Recurring Issue") {
        const warn = document.createElement("div");
        warn.className = "rw-warning-box";
        warn.textContent = RECURRING_WARNING_TEXT;
        card.appendChild(warn);
      }

      const independentCount = countIndependentVerifiedForSpot(complaints, c);
      const grid = document.createElement("div");
      grid.className = "rw-meta-grid";
      const fields = [
        ["Previous Complaint ID", prev ? prev.id : c.matchedResolvedId || "None"],
        ["New Complaint ID", c.id],
        ["Location", `${c.landmark} • ${c.wardLabel}`],
        [
          "Previous Resolution Date",
          prev && prev.resolvedAt ? new Date(prev.resolvedAt).toLocaleString() : "N/A"
        ],
        ["Date of New Complaint", new Date(c.createdAt).toLocaleString()],
        ["Independent Verified Reports", String(independentCount)]
      ];
      fields.forEach(([label, val]) => {
        const cell = document.createElement("div");
        cell.className = "rw-meta-cell";
        const sp = document.createElement("span");
        sp.textContent = label;
        const st = document.createElement("strong");
        st.textContent = val;
        cell.append(sp, st);
        grid.appendChild(cell);
      });
      card.appendChild(grid);

      if (prev && prev.resolutionPhotoUrl) {
        const photoRow = document.createElement("div");
        photoRow.className = "rw-prev-photo-row";
        const img = document.createElement("img");
        img.src = prev.resolutionPhotoUrl;
        img.alt = `Previous completion photo for ${prev.id}`;
        img.addEventListener("click", () =>
          openPhotoModal(prev.resolutionPhotoUrl, `${prev.id} – Previous Completion Photo`)
        );
        const cap = document.createElement("span");
        cap.textContent = `Previous completion photo (${prev.id})`;
        photoRow.append(img, cap);
        card.appendChild(photoRow);
      }

      const actions = document.createElement("div");
      actions.className = "rw-actions";

      if (prev) {
        const histBtn = document.createElement("button");
        histBtn.type = "button";
        histBtn.className = "btn btn-ghost btn-sm";
        histBtn.textContent = "View Previous History";
        histBtn.addEventListener("click", () => openHistoryModal(prev, c));
        actions.appendChild(histBtn);
      }

      if (c.repeatWatchStatus === "Candidate Match") {
        const confirmBtn = document.createElement("button");
        confirmBtn.type = "button";
        confirmBtn.className = "btn btn-primary btn-sm";
        confirmBtn.textContent =
          c.officerVerification === "Verified by Officer"
            ? "Confirm Recurring Issue"
            : "Verify & Confirm Recurring Issue";
        confirmBtn.addEventListener("click", async () => {
          if (c.officerVerification !== "Verified by Officer") {
            await patchComplaint(c.id, {
              officerVerification: "Verified by Officer",
              repeatWatchAction: "confirm"
            });
          } else {
            await patchComplaint(c.id, { repeatWatchAction: "confirm" });
          }
        });

        const rejectBtn = document.createElement("button");
        rejectBtn.type = "button";
        rejectBtn.className = "btn btn-outline-danger btn-sm";
        rejectBtn.textContent = "Reject Match";
        rejectBtn.addEventListener("click", () =>
          patchComplaint(c.id, { repeatWatchAction: "reject" })
        );

        actions.append(confirmBtn, rejectBtn);
      }

      const jumpBtn = document.createElement("button");
      jumpBtn.type = "button";
      jumpBtn.className = "btn btn-outline-slate btn-sm";
      jumpBtn.textContent = "Open Report Card";
      jumpBtn.addEventListener("click", () => focusOfficerCard(c.id));
      actions.appendChild(jumpBtn);

      card.appendChild(actions);
      repeatWatchList.appendChild(card);
    });
  }

  function renderDashboard() {
    renderOfficerStats();
    renderRepeatWatch();

    const hasDemo = complaints.some((c) => c.isDemo);
    clearDemoBtn.classList.toggle("hidden", !hasDemo);

    const filtered = complaints
      .filter((c) => {
        if (officerFilterWard !== "all" && c.wardLabel !== officerFilterWard) return false;
        if (officerFilterSeverity !== "all" && c.severity !== officerFilterSeverity) return false;
        if (officerFilterStatus !== "all" && c.status !== officerFilterStatus) return false;
        return true;
      })
      .sort((a, b) => b.createdAt - a.createdAt);

    renderOfficerMap(filtered);

    filterCountText.textContent = `Showing ${filtered.length} of ${complaints.length} report${
      complaints.length === 1 ? "" : "s"
    }`;

    reportsList.innerHTML = "";
    if (filtered.length === 0) {
      emptyReportsState.classList.remove("hidden");
    } else {
      emptyReportsState.classList.add("hidden");
      const frag = document.createDocumentFragment();
      filtered.forEach((c) => frag.appendChild(createOfficerReportCard(c)));
      reportsList.appendChild(frag);
    }
  }

  /* ===========================
     View & Tab Navigation
     =========================== */
  function switchCitizenTab(tabName) {
    activeCitizenTab = tabName;
    citizenTabButtons.forEach((btn) => {
      const isMatch = btn.dataset.citizenTab === tabName;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-selected", String(isMatch));
    });

    panelReport.classList.toggle("hidden", tabName !== "report");
    panelTrack.classList.toggle("hidden", tabName !== "track");
    panelMap.classList.toggle("hidden", tabName !== "map");

    if (trackPollTimer) {
      clearInterval(trackPollTimer);
      trackPollTimer = null;
    }

    if (tabName === "map") {
      refreshComplaintsFromServer().then(() => renderCitizenMap());
    } else if (tabName === "track") {
      if (trackedComplaintId) lookupTrackingId(trackedComplaintId);
      trackPollTimer = setInterval(() => {
        if (trackedComplaintId && activeView === "citizen" && activeCitizenTab === "track") {
          lookupTrackingId(trackedComplaintId);
        }
      }, 10000);
    }
  }

  function switchView(targetView) {
    activeView = targetView === "officer" ? "officer" : "citizen";
    const isCitizen = activeView === "citizen";

    navCitizenBtn.classList.toggle("active", isCitizen);
    navCitizenBtn.setAttribute("aria-pressed", String(isCitizen));
    navOfficerBtn.classList.toggle("active", !isCitizen);
    navOfficerBtn.setAttribute("aria-pressed", String(!isCitizen));

    langSwitcherWrap.classList.toggle("hidden", !isCitizen);

    citizenView.classList.toggle("hidden", !isCitizen);
    officerView.classList.toggle("hidden", isCitizen);

    if (isCitizen) {
      if (activeCitizenTab === "track" && trackedComplaintId) {
        lookupTrackingId(trackedComplaintId);
      } else if (activeCitizenTab === "map") {
        refreshComplaintsFromServer();
      }
    } else {
      renderOfficerGate();
    }
  }

  function renderOfficerGate() {
    if (isOfficerAuthenticated) {
      officerLoginScreen.classList.add("hidden");
      officerDashboard.classList.remove("hidden");
      refreshHealth();
      refreshComplaintsFromServer();
    } else {
      officerDashboard.classList.add("hidden");
      officerLoginScreen.classList.remove("hidden");
      officerPasswordInput.value = "";
      officerPasswordInput.type = "password";
      togglePasswordBtn.textContent = "Show";
      togglePasswordBtn.setAttribute("aria-pressed", "false");
      loginError.textContent = "";
    }
  }

  function openPhotoModal(src, trackingId) {
    modalPhotoImg.src = src;
    document.getElementById("modal-title").textContent = `Attached Drain Photo (${trackingId})`;
    photoModal.classList.remove("hidden");
  }

  function closePhotoModal() {
    photoModal.classList.add("hidden");
    modalPhotoImg.src = "";
  }

  /* ===========================
     Initialization
     =========================== */
  async function init() {
    const savedLang = localStorage.getItem(LANG_STORAGE_KEY);
    if (savedLang && window.NEER_I18N && window.NEER_I18N[savedLang]) {
      currentLang = savedLang;
    }
    langSelect.value = currentLang;

    // Immediately load embedded 225 official wards so dropdown works in all environments
    if (window.NEER_WARDS_PAYLOAD && Array.isArray(window.NEER_WARDS_PAYLOAD.wards)) {
      allWards = window.NEER_WARDS_PAYLOAD.wards;
    }

    await refreshHealth();
    if (backendOnline) {
      try {
        const [wardsRes, complaintsRes] = await Promise.all([
          apiFetch("/api/wards"),
          apiFetch("/api/complaints")
        ]);
        if (Array.isArray(wardsRes.wards) && wardsRes.wards.length > 0) {
          allWards = wardsRes.wards;
        }
        complaints = Array.isArray(complaintsRes.complaints) ? complaintsRes.complaints : [];
      } catch (err) {
        console.error("Server initialization fallback:", err.message);
        complaints = loadLocalFallbackComplaints();
      }
    } else {
      complaints = loadLocalFallbackComplaints();
    }

    applyTranslations();
    populateMapAndOfficerWardFilters();

    // Language switcher
    langSelect.addEventListener("change", (e) => {
      currentLang = e.target.value;
      localStorage.setItem(LANG_STORAGE_KEY, currentLang);
      applyTranslations();
    });

    // Role switcher
    navCitizenBtn.addEventListener("click", () => switchView("citizen"));
    navOfficerBtn.addEventListener("click", () => switchView("officer"));

    // Citizen tabs
    citizenTabButtons.forEach((btn) => {
      btn.addEventListener("click", () => switchCitizenTab(btn.dataset.citizenTab));
    });

    // GPS & Ward search
    useGpsBtn.addEventListener("click", handleUseCurrentLocation);
    wardSearchInput.addEventListener("input", (e) => {
      wardSearchQuery = e.target.value;
      populateWardDropdown();
    });

    // Photo Upload & Live Camera
    uploadPhotoTriggerBtn.addEventListener("click", () => {
      stopCameraStream();
      cameraPanel.classList.add("hidden");
      photoInput.click();
    });
    photoInput.addEventListener("change", handleFileInputChange);
    captureCameraBtn.addEventListener("click", openLiveCamera);
    snapPhotoBtn.addEventListener("click", snapCameraPhoto);
    cancelCameraBtn.addEventListener("click", () => {
      stopCameraStream();
      cameraPanel.classList.add("hidden");
    });
    retakePhotoBtn.addEventListener("click", openLiveCamera);
    acceptPhotoBtn.addEventListener("click", () => {
      if (capturedCameraDataUrl) {
        const name = `camera-capture-${Date.now()}.jpg`;
        cameraPanel.classList.add("hidden");
        setSelectedPhoto(capturedCameraDataUrl, name);
      }
    });
    removePhotoBtn.addEventListener("click", clearPhotoAndAi);

    // Complaint form & confirmation actions
    complaintForm.addEventListener("submit", handleComplaintSubmit);
    trackSubmittedBtn.addEventListener("click", () => {
      const id = confirmedTrackingId.textContent;
      trackIdInput.value = id;
      switchCitizenTab("track");
      lookupTrackingId(id);
    });
    viewInDashboardBtn.addEventListener("click", () => switchView("officer"));
    submitAnotherBtn.addEventListener("click", () => {
      confirmationBanner.classList.add("hidden");
      wardSelect.focus();
    });

    // Tracking lookup
    trackForm.addEventListener("submit", (e) => {
      e.preventDefault();
      lookupTrackingId(trackIdInput.value);
    });
    trackResPhoto.addEventListener("click", () => {
      if (trackResPhoto.src) openPhotoModal(trackResPhoto.src, trackedComplaintId);
    });
    trackResResolutionPhoto.addEventListener("click", () => {
      if (trackResResolutionPhoto.src) {
        openPhotoModal(trackResResolutionPhoto.src, `${trackedComplaintId} – After Repair`);
      }
    });

    // RepeatWatch tabs
    rwTabButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        activeRepeatWatchTab = btn.dataset.rwTab;
        rwTabButtons.forEach((b) => b.classList.toggle("active", b === btn));
        renderRepeatWatch();
      });
    });

    // Citizen Map Filters
    [citizenMapStatusFilter, citizenMapWardFilter, citizenMapPriorityFilter].forEach((sel) => {
      sel.addEventListener("change", renderCitizenMap);
    });
    citizenMapResetBtn.addEventListener("click", () => {
      citizenMapStatusFilter.value = "all";
      citizenMapWardFilter.value = "all";
      citizenMapPriorityFilter.value = "all";
      renderCitizenMap();
    });

    // Officer Auth
    officerLoginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      loginError.textContent = "";
      try {
        const result = await apiFetch("/api/admin/login", {
          method: "POST",
          body: JSON.stringify({ password: officerPasswordInput.value })
        });
        officerSessionToken = result.token || "";
        if (!officerSessionToken) throw new Error("Officer login could not start.");
        isOfficerAuthenticated = true;
        renderOfficerGate();
      } catch (err) {
        loginError.textContent = err.message || "Unable to sign in.";
        officerPasswordInput.focus();
        officerPasswordInput.select();
      }
    });
    togglePasswordBtn.addEventListener("click", () => {
      const isHidden = officerPasswordInput.type === "password";
      officerPasswordInput.type = isHidden ? "text" : "password";
      togglePasswordBtn.textContent = isHidden ? "Hide" : "Show";
      togglePasswordBtn.setAttribute("aria-pressed", String(isHidden));
    });
    logoutBtn.addEventListener("click", () => {
      isOfficerAuthenticated = false;
      officerSessionToken = "";
      renderOfficerGate();
    });

    // Officer Demo Data Helper
    loadDemoBtn.addEventListener("click", async () => {
      if (backendOnline) {
        await apiFetch("/api/demo/seed", { method: "POST" });
      } else {
        const existingIds = new Set(complaints.map((c) => c.id));
        const demos = buildClientDemoRecords().filter((d) => !existingIds.has(d.id));
        complaints = [...complaints, ...demos];
        saveLocalFallbackComplaints(complaints);
      }
      await refreshComplaintsFromServer();
    });
    clearDemoBtn.addEventListener("click", async () => {
      if (backendOnline) {
        await apiFetch("/api/demo/clear", { method: "DELETE" });
      } else {
        complaints = complaints.filter((c) => !c.isDemo);
        saveLocalFallbackComplaints(complaints);
      }
      await refreshComplaintsFromServer();
    });

    // Officer Filters
    filterWardSelect.addEventListener("change", (e) => {
      officerFilterWard = e.target.value;
      renderDashboard();
    });
    filterSeveritySelect.addEventListener("change", (e) => {
      officerFilterSeverity = e.target.value;
      renderDashboard();
    });
    filterStatusSelect.addEventListener("change", (e) => {
      officerFilterStatus = e.target.value;
      renderDashboard();
    });

    const resetOfficerFilters = () => {
      officerFilterWard = "all";
      officerFilterSeverity = "all";
      officerFilterStatus = "all";
      filterWardSelect.value = "all";
      filterSeveritySelect.value = "all";
      filterStatusSelect.value = "all";
      renderDashboard();
    };
    resetFiltersBtn.addEventListener("click", resetOfficerFilters);
    emptyResetBtn.addEventListener("click", resetOfficerFilters);

    // Modals
    closeModalBtn.addEventListener("click", closePhotoModal);
    modalBackdrop.addEventListener("click", closePhotoModal);
    closeHistoryModalBtn.addEventListener("click", closeHistoryModal);
    historyModalBackdrop.addEventListener("click", closeHistoryModal);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!photoModal.classList.contains("hidden")) closePhotoModal();
        if (!historyModal.classList.contains("hidden")) closeHistoryModal();
      }
    });

    switchView("citizen");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
