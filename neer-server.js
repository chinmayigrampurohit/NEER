"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, "data");
const UPLOADS_DIR = path.join(DATA_DIR, "uploads");
const COMPLAINTS_FILE = path.join(DATA_DIR, "complaints.json");
const WARDS_FILE = path.join(DATA_DIR, "wards.json");
const WARDS_GEOJSON_FILE = path.join(DATA_DIR, "bbmp_225_wards.geojson");
const DEMO_SEED_STATE_FILE = path.join(DATA_DIR, ".demo_state.json");

loadEnvFile(path.join(ROOT_DIR, ".env"));

const PORT = Number(process.env.PORT || 3000);
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const ADMIN_TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET || "";
const VALID_SEVERITIES = new Set(["Low", "Medium", "Critical"]);
const VALID_STATUSES = new Set(["Submitted", "Verified", "In Progress", "Resolved"]);
const VALID_OFFICER_REVIEWS = new Set([
  "Pending Review",
  "Verified by Officer",
  "Flagged / Unrelated Photo"
]);

// Vercel Functions have a read-only project filesystem. Local folder setup is
// retained only for development; deployed complaints and photos use Supabase.
if (!process.env.VERCEL) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(COMPLAINTS_FILE)) {
    fs.writeFileSync(COMPLAINTS_FILE, JSON.stringify(buildDemoRecords(), null, 2), "utf8");
    fs.writeFileSync(DEMO_SEED_STATE_FILE, JSON.stringify({ demoInitialized: true }), "utf8");
  } else if (!fs.existsSync(DEMO_SEED_STATE_FILE)) {
    try {
      const cur = JSON.parse(fs.readFileSync(COMPLAINTS_FILE, "utf8"));
      if (Array.isArray(cur) && cur.length === 0) {
        fs.writeFileSync(COMPLAINTS_FILE, JSON.stringify(buildDemoRecords(), null, 2), "utf8");
      }
      fs.writeFileSync(DEMO_SEED_STATE_FILE, JSON.stringify({ demoInitialized: true }), "utf8");
    } catch {
      fs.writeFileSync(COMPLAINTS_FILE, JSON.stringify(buildDemoRecords(), null, 2), "utf8");
      fs.writeFileSync(DEMO_SEED_STATE_FILE, JSON.stringify({ demoInitialized: true }), "utf8");
    }
  }
}

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let val = trimmed.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function getGeminiApiKey() {
  return (process.env.GEMINI_API_KEY || "").trim();
}

// Load authoritative 225 wards metadata and polygon geometries once at startup
let wardsPayload = { wards: [] };
try {
  wardsPayload = JSON.parse(fs.readFileSync(WARDS_FILE, "utf8"));
} catch (err) {
  console.error("Failed to load wards.json:", err.message);
}

let wardFeatures = [];
try {
  const geo = JSON.parse(fs.readFileSync(WARDS_GEOJSON_FILE, "utf8"));
  wardFeatures = (geo.features || []).map((f) => ({
    id: Number(f.properties.id),
    nameEn: String(f.properties.name_en || "").trim(),
    nameKa: String(f.properties.name_ka || "").trim(),
    constituency: String(f.properties.assembly_constituency_name_en || "")
      .replace(/^\d+-/, "")
      .replace(/\s*\(SC\)\s*$/i, "")
      .trim(),
    geometry: f.geometry,
    bbox: computeGeoBbox(f.geometry)
  }));
} catch (err) {
  console.error("Failed to load bbmp_225_wards.geojson:", err.message);
}

function computeGeoBbox(geometry) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  function walk(coords) {
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      const [lng, lat] = coords;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      return;
    }
    for (const c of coords) walk(c);
  }
  walk(geometry.coordinates);
  return { minLat, maxLat, minLng, maxLng };
}

function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygon(lng, lat, rings) {
  if (!rings.length || !pointInRing(lng, lat, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lng, lat, rings[i])) return false;
  }
  return true;
}

function findWardByCoordinates(lat, lng) {
  for (const ward of wardFeatures) {
    const b = ward.bbox;
    if (lat < b.minLat || lat > b.maxLat || lng < b.minLng || lng > b.maxLng) continue;
    const geom = ward.geometry;
    if (geom.type === "Polygon" && pointInPolygon(lng, lat, geom.coordinates)) {
      return ward;
    }
    if (geom.type === "MultiPolygon") {
      for (const poly of geom.coordinates) {
        if (pointInPolygon(lng, lat, poly)) return ward;
      }
    }
  }
  return null;
}


async function readComplaints() {
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    throw new Error("Supabase configuration is missing.");
  }

  const response = await fetch(`${SUPABASE_URL}/rest/v1/complaints?select=id,complaint`, {
    headers: {
      apikey: SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${SUPABASE_SECRET_KEY}`
    }
  });

  if (!response.ok) {
    throw new Error(`Supabase read failed: ${response.status} ${await response.text()}`);
  }

  const rows = await response.json();
  return rows.map((row) => row.complaint);
}

async function writeComplaints(list) {
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    throw new Error("Supabase configuration is missing.");
  }
  if (!Array.isArray(list)) throw new Error("Invalid complaints list.");
  if (list.length === 0) return;

  const response = await fetch(`${SUPABASE_URL}/rest/v1/complaints?on_conflict=id`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${SUPABASE_SECRET_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal"
    },
    body: JSON.stringify(list.map((complaint) => ({ id: complaint.id, complaint })))
  });

  if (!response.ok) {
    throw new Error(`Supabase write failed: ${response.status} ${await response.text()}`);
  }
}

async function deleteComplaintsByIds(ids) {
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    throw new Error("Supabase configuration is missing.");
  }
  if (!Array.isArray(ids) || ids.length === 0) return;
  const filter = ids.map((id) => `"${String(id).replace(/[^A-Z0-9_-]/gi, "")}"`).join(",");
  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/complaints?id=in.(${encodeURIComponent(filter)})`,
    {
      method: "DELETE",
      headers: {
        apikey: SUPABASE_SECRET_KEY,
        Authorization: `Bearer ${SUPABASE_SECRET_KEY}`
      }
    }
  );
  if (!response.ok) {
    throw new Error(`Supabase delete failed: ${response.status} ${await response.text()}`);
  }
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

function normalizeText(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function generateTrackingId(existingList) {
  const existing = new Set(existingList.map((c) => c.id));
  let candidate = "";
  do {
    const rand = crypto.randomInt(1000, 9999);
    candidate = `NEER-BLR-${rand}`;
  } while (existing.has(candidate));
  return candidate;
}

async function savePhotoFromDataUrl(trackingId, photoDataUrl, suffix = "") {
  if (!photoDataUrl || typeof photoDataUrl !== "string") {
    return { photoUrl: null, photoHash: null, photoStoragePath: null };
  }
  const match = photoDataUrl.match(/^data:(image\/(png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) throw new Error("Unsupported image format. Use PNG, JPG, or WebP.");
  const mimeType = match[1].toLowerCase();
  const ext = match[2].toLowerCase() === "jpeg" ? "jpg" : match[2].toLowerCase();
  const buffer = Buffer.from(match[3], "base64");
  if (!buffer.length || buffer.length > 6 * 1024 * 1024) {
    throw new Error("Image must be between 1 byte and 6MB.");
  }
  const photoHash = crypto.createHash("sha256").update(buffer).digest("hex");
  const safeName = `${trackingId.replace(/[^A-Z0-9-]/gi, "")}${suffix}.${ext}`;

  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    fs.writeFileSync(path.join(UPLOADS_DIR, safeName), buffer);
    return { photoUrl: `data/uploads/${safeName}`, photoHash, photoStoragePath: null };
  }

  const photoStoragePath = `complaints/${safeName}`;
  const encodedPath = photoStoragePath.split("/").map(encodeURIComponent).join("/");
  const uploadResponse = await fetch(`${SUPABASE_URL}/storage/v1/object/photos/${encodedPath}`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${SUPABASE_SECRET_KEY}`,
      "Content-Type": mimeType,
      "x-upsert": "true"
    },
    body: buffer
  });
  if (!uploadResponse.ok) {
    throw new Error(`Photo upload failed: ${uploadResponse.status} ${await uploadResponse.text()}`);
  }
  return { photoUrl: null, photoHash, photoStoragePath };
}

async function signPhotoUrl(photoStoragePath) {
  if (!photoStoragePath || !SUPABASE_URL || !SUPABASE_SECRET_KEY) return null;
  const encodedPath = photoStoragePath.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`${SUPABASE_URL}/storage/v1/object/sign/photos/${encodedPath}`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${SUPABASE_SECRET_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ expiresIn: 3600 })
  });
  if (!response.ok) {
    console.error("Could not create signed photo URL:", response.status);
    return null;
  }
  const data = await response.json();
  const signed = data.signedURL || data.signedUrl;
  if (!signed) return null;
  return signed.startsWith("http")
    ? signed
    : `${SUPABASE_URL}/storage/v1${signed.startsWith("/") ? "" : "/"}${signed}`;
}

async function addSignedPhotoUrls(complaint) {
  const result = { ...complaint };
  if (result.photoStoragePath) result.photoUrl = await signPhotoUrl(result.photoStoragePath);
  if (result.resolutionPhotoStoragePath) {
    result.resolutionPhotoUrl = await signPhotoUrl(result.resolutionPhotoStoragePath);
  }
  return result;
}

async function addSignedPhotoUrlsToList(complaints) {
  return Promise.all(complaints.map(addSignedPhotoUrls));
}

function areComplaintsNearbyOrSameSpot(a, b) {
  if (
    a.coordinates &&
    typeof a.coordinates.lat === "number" &&
    typeof a.coordinates.lng === "number" &&
    b.coordinates &&
    typeof b.coordinates.lat === "number" &&
    typeof b.coordinates.lng === "number"
  ) {
    const dist = haversineMeters(
      a.coordinates.lat,
      a.coordinates.lng,
      b.coordinates.lat,
      b.coordinates.lng
    );
    if (dist <= 200) return true;
  }
  const lmA = normalizeText(a.landmark);
  const lmB = normalizeText(b.landmark);
  return a.wardLabel === b.wardLabel && lmA.length >= 5 && (lmA === lmB || lmA.includes(lmB) || lmB.includes(lmA));
}

function countIndependentVerifiedReports(list, target) {
  const uniqueReporters = new Set();
  for (const c of list) {
    if (c.officerVerification !== "Verified by Officer") continue;
    if (!areComplaintsNearbyOrSameSpot(c, target)) continue;
    const key = normalizeText(c.reporterKey || c.id) || c.id;
    uniqueReporters.add(key);
  }
  return uniqueReporters.size;
}

function computeRepeatWatch(existingList, candidateObj) {
  const nearby = existingList.filter((c) => areComplaintsNearbyOrSameSpot(c, candidateObj));

  // Match against previously Resolved complaints at/near this spot (most recent resolved first)
  const resolvedMatches = nearby
    .filter((c) => c.status === "Resolved")
    .sort((a, b) => (b.resolvedAt || b.createdAt) - (a.resolvedAt || a.createdAt));

  const matchedResolved = resolvedMatches[0] || null;
  const independentVerifiedCount = countIndependentVerifiedReports(existingList, candidateObj);

  return {
    repeatWatchCount: nearby.length + 1,
    isRepeatLocation: nearby.length > 0,
    relatedComplaintIds: nearby.map((m) => m.id),
    matchedResolvedId: matchedResolved ? matchedResolved.id : null,
    repeatWatchStatus: matchedResolved ? "Candidate Match" : "None",
    independentVerifiedCount
  };
}

async function analyzeWithGemini(imageBase64, mimeType, description, existingComplaints) {
  const buffer = Buffer.from(imageBase64, "base64");
  const photoHash = crypto.createHash("sha256").update(buffer).digest("hex");
  const duplicateMatch = existingComplaints.find((c) => c.photoHash === photoHash);

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return {
      configured: false,
      status: "Unavailable",
      label: "Gemini AI Unavailable – Manual Verification Required",
      reason:
        "Gemini Vision API key is not configured on the backend server. Your photo can still be submitted and will be manually verified by a BBMP officer.",
      duplicateImageMatch: duplicateMatch ? duplicateMatch.id : null,
      photoHash
    };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemPrompt = [
    "You are an image verification assistant for NEER, a Bengaluru stormwater drainage reporting platform.",
    "Inspect the uploaded photograph carefully and decide whether it shows a real outdoor drainage/waterlogging issue.",
    "Check specifically for: (1) blocked drainage system or storm drain grate, (2) accumulated stagnant water, (3) garbage or debris blocking a drain, (4) overflowing drainage or flood risk.",
    "Also check if the photo is a screenshot, meme, indoor photo, blank image, AI-generated/tampered artifact, or unrelated scene.",
    "Return ONLY valid JSON matching this schema:",
    '{"classification":"Genuine|Suspicious|Not Relevant","confidence":0.0,"detectedIssues":["..."],"reason":"One concise factual sentence explaining what is visible in the photo."}',
    "Rules:",
    '- Use "Genuine" if the photo clearly shows a drain, gutter, stormwater grate, stagnant waterlogging, or drain debris.',
    '- Use "Suspicious" if the image is blurry, ambiguous, possibly a screenshot/re-photo of a screen, or uncertain.',
    '- Use "Not Relevant" if the image clearly does not show any drainage, waterlogging, or street water issue.'
  ].join("\n");

  const body = {
    contents: [
      {
        parts: [
          {
            text: `${systemPrompt}\n\nCitizen description context: ${
              description ? description.slice(0, 300) : "(none provided)"
            }`
          },
          {
            inline_data: {
              mime_type: mimeType,
              data: imageBase64
            }
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json"
    }
  };

  const modelsToTry = [GEMINI_MODEL, "gemini-2.0-flash"].filter(
    (v, i, arr) => v && arr.indexOf(v) === i
  );

  try {
    let response = null;
    for (const modelName of modelsToTry) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelName
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;
      response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      if (response.status !== 404) break;
    }

    if (!response.ok) {
      const errText = await response.text();
      console.error("Gemini API error:", response.status, errText.slice(0, 300));
      return {
        configured: true,
        status: "Error",
        label: "Manual Verification Fallback",
        reason: `Gemini Vision returned HTTP ${response.status}. Photo queued for manual BBMP officer review.`,
        duplicateImageMatch: duplicateMatch ? duplicateMatch.id : null,
        photoHash
      };
    }

    const data = await response.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    const cleanedJson = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
    const parsed = JSON.parse(cleanedJson);

    let classification = parsed.classification;
    if (!["Genuine", "Suspicious", "Not Relevant"].includes(classification)) {
      classification = "Suspicious";
    }

    let reason = String(parsed.reason || "").trim() || "Visual check completed.";
    if (duplicateMatch && classification === "Genuine") {
      classification = "Suspicious";
      reason = `Exact photograph matches earlier complaint ${duplicateMatch.id}. Marked for manual officer review. (${reason})`;
    } else if (duplicateMatch) {
      reason = `Matches earlier photo on ${duplicateMatch.id}. ${reason}`;
    }

    const labels = {
      Genuine: "Genuine – Relevant drainage photograph.",
      Suspicious: "Suspicious – Requires manual verification.",
      "Not Relevant": "Not Relevant – Does not appear to show a drainage issue."
    };

    return {
      configured: true,
      status: classification,
      label: labels[classification],
      confidence: typeof parsed.confidence === "number" ? parsed.confidence : null,
      detectedIssues: Array.isArray(parsed.detectedIssues) ? parsed.detectedIssues.slice(0, 5) : [],
      reason,
      duplicateImageMatch: duplicateMatch ? duplicateMatch.id : null,
      photoHash,
      analyzedAt: Date.now()
    };
  } catch (err) {
    console.error("Gemini verification failed:", err.message);
    return {
      configured: true,
      status: "Error",
      label: "Manual Verification Fallback",
      reason: "Could not reach Gemini Vision service. Photo queued for manual BBMP officer review.",
      duplicateImageMatch: duplicateMatch ? duplicateMatch.id : null,
      photoHash
    };
  }
}

function makeAdminToken() {
  const payload = Buffer.from(JSON.stringify({ expiresAt: Date.now() + 8 * 60 * 60 * 1000 })).toString("base64url");
  const signature = crypto.createHmac("sha256", ADMIN_TOKEN_SECRET).update(payload).digest("base64url");
  return payload + "." + signature;
}

function isAdminRequest(req) {
  if (!ADMIN_TOKEN_SECRET) return false;
  const match = String(req.headers.authorization || "").match(/^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
  if (!match) return false;
  const expected = crypto.createHmac("sha256", ADMIN_TOKEN_SECRET).update(match[1]).digest();
  const supplied = Buffer.from(match[2], "base64url");
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return false;
  try {
    const data = JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"));
    return Number.isFinite(data.expiresAt) && data.expiresAt > Date.now();
  } catch { return false; }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request payload too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("Invalid JSON body."));
      }
    });
    req.on("error", reject);
  });
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml"
};

function serveStaticFile(res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    sendJson(res, 404, { error: "Not found" });
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=300"
  });
  fs.createReadStream(filePath).pipe(res);
}

function buildDemoRecords() {
  const now = Date.now();
  return [
    {
      id: "NEER-DEMO-101",
      wardId: 179,
      wardName: "Madivala",
      wardLabel: "Ward 179 – Madivala",
      landmark: "Silk Board Junction",
      issueCategory: "Blocked Storm Drain",
      severity: "Critical",
      description:
        "[DEMO DATA] Heavy silt and plastic buildup blocking main storm drain near flyover ramp.",
      status: "Submitted",
      officerVerification: "Pending Review",
      officerNote: "",
      coordinates: { lat: 12.9177, lng: 77.6238, accuracy: 25 },
      detectedAddress: "Silk Board Junction, Outer Ring Road, Bengaluru",
      photoUrl: null,
      photoHash: null,
      resolutionPhotoUrl: null,
      resolvedAt: null,
      aiVerification: null,
      reporterKey: "demo-citizen-1",
      repeatWatchCount: 1,
      isRepeatLocation: false,
      repeatWatchStatus: "None",
      matchedResolvedId: null,
      independentVerifiedCount: 0,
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
      issueCategory: "Waterlogging / Flooding",
      severity: "Critical",
      description:
        "[DEMO DATA] Water pooling across left lane due to clogged shoulder grate.",
      status: "In Progress",
      officerVerification: "Verified by Officer",
      officerNote: "Drainage jetting crew dispatched to Hebbal ramp.",
      coordinates: { lat: 13.0358, lng: 77.597, accuracy: 20 },
      detectedAddress: "Hebbal Flyover Service Road, Bengaluru",
      photoUrl: null,
      photoHash: null,
      resolutionPhotoUrl: null,
      resolvedAt: null,
      aiVerification: null,
      reporterKey: "demo-citizen-2",
      repeatWatchCount: 1,
      isRepeatLocation: false,
      repeatWatchStatus: "None",
      matchedResolvedId: null,
      independentVerifiedCount: 1,
      relatedComplaintIds: [],
      isDemo: true,
      createdAt: now - 35 * 60 * 1000,
      history: [
        { status: "Submitted", timestamp: now - 35 * 60 * 1000, note: "Demo incident logged." },
        {
          status: "Verified",
          timestamp: now - 28 * 60 * 1000,
          note: "Verified by BBMP Officer."
        },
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
      issueCategory: "Garbage / Silt Buildup",
      severity: "Medium",
      description: "[DEMO DATA] Dry leaves and construction debris covering drain inlet.",
      status: "Verified",
      officerVerification: "Verified by Officer",
      officerNote: "Scheduled for ward sweeper clearance.",
      coordinates: { lat: 12.9784, lng: 77.6408, accuracy: 30 },
      detectedAddress: "100 Feet Road, Indiranagar, Bengaluru",
      photoUrl: null,
      photoHash: null,
      resolutionPhotoUrl: null,
      resolvedAt: null,
      aiVerification: null,
      reporterKey: "demo-citizen-3",
      repeatWatchCount: 1,
      isRepeatLocation: false,
      repeatWatchStatus: "None",
      matchedResolvedId: null,
      independentVerifiedCount: 1,
      relatedComplaintIds: [],
      isDemo: true,
      createdAt: now - 60 * 60 * 1000,
      history: [
        { status: "Submitted", timestamp: now - 60 * 60 * 1000, note: "Demo incident logged." },
        {
          status: "Verified",
          timestamp: now - 45 * 60 * 1000,
          note: "Verified by BBMP Officer."
        }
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
      photoHash: null,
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
        {
          status: "Verified",
          timestamp: now - 150 * 60 * 1000,
          note: "Verified by BBMP Officer."
        },
        {
          status: "In Progress",
          timestamp: now - 110 * 60 * 1000,
          note: "Maintenance crew on site."
        },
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
      photoHash: null,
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

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = reqUrl.pathname;

  try {
    // API Routes
    if (pathname === "/api/admin/login" && req.method === "POST") {
      if (!ADMIN_PASSWORD || !ADMIN_TOKEN_SECRET) {
        return sendJson(res, 503, { error: "Officer login is not configured." });
      }
      const body = await readJsonBody(req, 16 * 1024);
      const supplied = Buffer.from(String(body.password || ""));
      const expected = Buffer.from(ADMIN_PASSWORD);
      if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
        return sendJson(res, 401, { error: "Incorrect officer password." });
      }
      return sendJson(res, 200, { token: makeAdminToken() });
    }

    if (pathname === "/api/health" && req.method === "GET") {
      const complaints = await readComplaints();
      return sendJson(res, 200, {
        ok: true,
        geminiConfigured: Boolean(getGeminiApiKey()),
        wardCount: wardsPayload.wards.length,
        complaintCount: complaints.length
      });
    }

    if (pathname === "/api/wards" && req.method === "GET") {
      return sendJson(res, 200, wardsPayload);
    }

    if (pathname === "/api/reverse-geocode" && req.method === "GET") {
      const lat = Number(reqUrl.searchParams.get("lat"));
      const lng = Number(reqUrl.searchParams.get("lng"));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return sendJson(res, 400, { error: "Invalid latitude or longitude." });
      }

      const matchedWard = findWardByCoordinates(lat, lng);
      let addressText = "";
      let landmarkSuggestion = "";
      let reverseStatus = "ok";

      try {
        const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
          lat
        )}&lon=${encodeURIComponent(lng)}&addressdetails=1`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const nomRes = await fetch(nomUrl, {
          headers: {
            "User-Agent": "NeerBengaluruCivicTech/1.0 (hackathon-prototype)",
            "Accept-Language": "en"
          },
          signal: controller.signal
        });
        clearTimeout(timer);

        if (nomRes.ok) {
          const nom = await nomRes.json();
          addressText = nom.display_name || "";
          const addr = nom.address || {};
          const parts = [
            addr.amenity || addr.building || addr.shop || "",
            addr.road || addr.residential || addr.pedestrian || "",
            addr.suburb || addr.neighbourhood || addr.city_district || ""
          ].filter(Boolean);
          landmarkSuggestion = parts.join(", ") || addressText.split(",").slice(0, 2).join(", ");
        } else {
          reverseStatus = "unavailable";
        }
      } catch {
        reverseStatus = "unavailable";
      }

      return sendJson(res, 200, {
        lat,
        lng,
        ward: matchedWard
          ? {
              id: matchedWard.id,
              nameEn: matchedWard.nameEn,
              nameKa: matchedWard.nameKa,
              constituency: matchedWard.constituency,
              label: `Ward ${matchedWard.id} – ${matchedWard.nameEn}`
            }
          : null,
        addressText,
        landmarkSuggestion,
        reverseStatus
      });
    }

    if (pathname === "/api/verify-photo" && req.method === "POST") {
      const body = await readJsonBody(req);
      const { imageBase64, mimeType, description } = body || {};
      if (!imageBase64 || typeof imageBase64 !== "string" || !mimeType) {
        return sendJson(res, 400, { error: "Missing imageBase64 or mimeType." });
      }
      const existing = await readComplaints();
      const result = await analyzeWithGemini(imageBase64, mimeType, description, existing);
      return sendJson(res, 200, result);
    }

    if (pathname === "/api/complaints" && req.method === "GET") {
      const complaints = (await readComplaints()).sort((a, b) => b.createdAt - a.createdAt);
      return sendJson(res, 200, { complaints: await addSignedPhotoUrlsToList(complaints) });
    }

    if (pathname.startsWith("/api/complaints/") && req.method === "GET") {
      const id = decodeURIComponent(pathname.slice("/api/complaints/".length)).trim().toUpperCase();
      const complaints = await readComplaints();
      const found = complaints.find((c) => c.id.toUpperCase() === id);
      if (!found) {
        return sendJson(res, 404, { error: "Complaint not found." });
      }
      return sendJson(res, 200, { complaint: await addSignedPhotoUrls(found) });
    }

    if (pathname === "/api/complaints" && req.method === "POST") {
      const body = await readJsonBody(req);
      const wardId = body.wardId ? Number(body.wardId) : null;
      const wardLabel = String(body.wardLabel || "").trim();
      const wardName = String(body.wardName || "").trim();
      const landmark = String(body.landmark || "").trim();
      const issueCategory = String(body.issueCategory || "Blocked Storm Drain").trim() || "Blocked Storm Drain";
      const severity = String(body.severity || "").trim();
      const description = String(body.description || "").trim();
      const detectedAddress = String(body.detectedAddress || "").trim();
      const reporterKey = String(body.reporterKey || "").trim();

      if (!wardLabel || !landmark || !VALID_SEVERITIES.has(severity) || !description) {
        return sendJson(res, 400, {
          error: "Ward, landmark, valid severity, and description are required."
        });
      }

      let coordinates = null;
      if (
        body.coordinates &&
        typeof body.coordinates.lat === "number" &&
        typeof body.coordinates.lng === "number" &&
        Number.isFinite(body.coordinates.lat) &&
        Number.isFinite(body.coordinates.lng)
      ) {
        coordinates = {
          lat: Number(body.coordinates.lat.toFixed(6)),
          lng: Number(body.coordinates.lng.toFixed(6)),
          accuracy:
            typeof body.coordinates.accuracy === "number"
              ? Math.round(body.coordinates.accuracy)
              : null
        };
      }

      const complaints = await readComplaints();
      const trackingId = generateTrackingId(complaints);

      let photoUrl = null;
      let photoHash = null;
      let photoStoragePath = null;
      if (body.photoDataUrl) {
        const savedPhoto = await savePhotoFromDataUrl(trackingId, body.photoDataUrl);
        photoUrl = savedPhoto.photoUrl;
        photoHash = savedPhoto.photoHash;
        photoStoragePath = savedPhoto.photoStoragePath;
      }

      const aiVerification =
        body.aiVerification && typeof body.aiVerification === "object" ? body.aiVerification : null;

      let officerVerification = "Pending Review";

      const repeatInfo = computeRepeatWatch(complaints, {
        wardLabel,
        landmark,
        coordinates,
        issueCategory,
        reporterKey: reporterKey || trackingId
      });
      const now = Date.now();

      const newComplaint = {
        id: trackingId,
        wardId,
        wardName,
        wardLabel,
        landmark,
        issueCategory,
        severity,
        description,
        status: "Submitted",
        officerVerification,
        officerNote: "",
        coordinates,
        detectedAddress,
        photoUrl,
        photoHash,
        photoStoragePath,
        resolutionPhotoUrl: null,
        resolutionPhotoStoragePath: null,
        resolvedAt: null,
        aiVerification,
        reporterKey: reporterKey || trackingId,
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

      const updated = [newComplaint, ...complaints];
      await writeComplaints(updated);
      return sendJson(res, 201, { complaint: await addSignedPhotoUrls(newComplaint) });
    }

    if (pathname.startsWith("/api/complaints/") && req.method === "PATCH") {
      if (!isAdminRequest(req)) return sendJson(res, 401, { error: "Officer authentication required." });
      const id = decodeURIComponent(pathname.slice("/api/complaints/".length)).trim().toUpperCase();
      const body = await readJsonBody(req);
      const complaints = await readComplaints();
      const target = complaints.find((c) => c.id.toUpperCase() === id);
      if (!target) {
        return sendJson(res, 404, { error: "Complaint not found." });
      }

      const now = Date.now();
      const historyNotes = [];

      if (body.resolutionPhotoDataUrl) {
        const savedResPhoto = await savePhotoFromDataUrl(
          target.id,
          body.resolutionPhotoDataUrl,
          "-resolved"
        );
        if (savedResPhoto.photoUrl || savedResPhoto.photoStoragePath) {
          target.resolutionPhotoUrl = savedResPhoto.photoUrl ? `${savedResPhoto.photoUrl}?v=${now}` : null;
          target.resolutionPhotoStoragePath = savedResPhoto.photoStoragePath || null;
          historyNotes.push({
            status: target.status,
            timestamp: now,
            note: "After-repair completion photograph uploaded by BBMP Officer."
          });
        }
      }

      if (body.status && VALID_STATUSES.has(body.status) && body.status !== target.status) {
        target.status = body.status;
        if (body.status === "Verified" && target.officerVerification === "Pending Review") {
          target.officerVerification = "Verified by Officer";
        }
        if (body.status === "Resolved") {
          target.resolvedAt = now;
        }
        historyNotes.push({
          status: body.status,
          timestamp: now,
          note:
            String(body.officerNote || "").trim() ||
            `Status updated to ${body.status} by BBMP Officer.`
        });
      }

      if (
        body.officerVerification &&
        VALID_OFFICER_REVIEWS.has(body.officerVerification) &&
        body.officerVerification !== target.officerVerification
      ) {
        target.officerVerification = body.officerVerification;
        if (body.officerVerification === "Verified by Officer" && target.status === "Submitted") {
          target.status = "Verified";
          historyNotes.push({
            status: "Verified",
            timestamp: now,
            note: "Photograph & report manually verified by BBMP Officer."
          });
        } else {
          historyNotes.push({
            status: target.status,
            timestamp: now,
            note: `Officer review marked: ${body.officerVerification}.`
          });
        }
      }

      if (body.repeatWatchAction === "confirm") {
        if (target.officerVerification !== "Verified by Officer") {
          return sendJson(res, 400, {
            error: "Only administrator-verified complaints can be confirmed as a Recurring Issue."
          });
        }
        target.repeatWatchStatus = "Confirmed Recurring Issue";
        target.independentVerifiedCount = countIndependentVerifiedReports(complaints, target);
        historyNotes.push({
          status: target.status,
          timestamp: now,
          note: `Confirmed as Recurring Issue by BBMP Officer (matched ${
            target.matchedResolvedId || "previous resolved report"
          }). Re-inspection recommended.`
        });
      } else if (body.repeatWatchAction === "reject") {
        target.repeatWatchStatus = "Not Related";
        historyNotes.push({
          status: target.status,
          timestamp: now,
          note: "RepeatWatch candidate match rejected by BBMP Officer as unrelated."
        });
      }

      // Keep independent verified count fresh whenever verification changes
      target.independentVerifiedCount = countIndependentVerifiedReports(complaints, target);

      if (typeof body.officerNote === "string") {
        target.officerNote = body.officerNote.trim().slice(0, 400);
      }

      if (historyNotes.length > 0) {
        target.history = Array.isArray(target.history) ? target.history : [];
        target.history.push(...historyNotes);
      }

      await writeComplaints(complaints);
      return sendJson(res, 200, { complaint: await addSignedPhotoUrls(target) });
    }

    if (pathname === "/api/demo/seed" && req.method === "POST") {
      if (!isAdminRequest(req)) return sendJson(res, 401, { error: "Officer authentication required." });
      const existing = await readComplaints();
      const existingIds = new Set(existing.map((c) => c.id));
      const demos = buildDemoRecords().filter((d) => !existingIds.has(d.id));
      const updated = [...existing, ...demos];
      await writeComplaints(updated);
      return sendJson(res, 200, { added: demos.length, complaints: updated });
    }

    if (pathname === "/api/demo/clear" && req.method === "DELETE") {
      if (!isAdminRequest(req)) return sendJson(res, 401, { error: "Officer authentication required." });
      const existing = await readComplaints();
      const kept = existing.filter((c) => !c.isDemo);
      const removedIds = existing.filter((c) => c.isDemo).map((c) => c.id);
      await deleteComplaintsByIds(removedIds);
      return sendJson(res, 200, { complaints: await addSignedPhotoUrlsToList(kept) });
    }

    // Serve uploaded images safely (supports both /uploads/... and /data/uploads/...)
    if ((pathname.startsWith("/uploads/") || pathname.startsWith("/data/uploads/")) && req.method === "GET") {
      const safeFile = path.basename(pathname);
      return serveStaticFile(res, path.join(UPLOADS_DIR, safeFile));
    }

    // Serve Leaflet vendor files safely
    if (pathname.startsWith("/vendor/leaflet/") && req.method === "GET") {
      const rel = pathname.slice("/vendor/leaflet/".length);
      if (!rel.includes("..")) {
        return serveStaticFile(res, path.join(ROOT_DIR, "vendor", "leaflet", rel));
      }
    }

    // Serve only allowed public static assets
    const PUBLIC_FILES = new Set([
  "/",
  "/index.html",
  "/styles.css",
  "/neer-client.js",
  "/i18n.js",
  "/data/wards.js",
  "/vendor/leaflet.css",
  "/vendor/leaflet.js",
  "/vendor/images/marker-icon.png",
  "/vendor/images/marker-icon-2x.png",
  "/vendor/images/marker-shadow.png"
]);
    if (req.method === "GET" && PUBLIC_FILES.has(pathname)) {
      const target = pathname === "/" ? "index.html" : pathname.slice(1);
      return serveStaticFile(res, path.join(ROOT_DIR, target));
    }

    sendJson(res, 404, { error: "Endpoint not found." });
  } catch (err) {
    console.error("Server error:", err);
    sendJson(res, 500, { error: err.message || "Internal server error" });
  }
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Neer Bengaluru server running at http://localhost:${PORT}`);
    console.log(
      `Gemini Vision integration: ${
        getGeminiApiKey() ? "CONFIGURED" : "NOT CONFIGURED (manual review fallback active)"
      }`
    );
  });
}

module.exports = { server, findWardByCoordinates };
