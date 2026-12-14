const fs = require("fs");
const path = require("path");

const geojsonPath = path.join(__dirname, "..", "data", "bbmp_225_wards.geojson");
const outPath = path.join(__dirname, "..", "data", "wards.json");
const outJsPath = path.join(__dirname, "..", "data", "wards.js");

const NEIGHBOURHOOD_ALIASES = {
  4: ["Yelahanka New Town"],
  63: ["Hebbal Flyover", "Hebbal"],
  97: ["Whitefield", "ITPL", "Hope Farm"],
  101: ["Doddanekkundi", "Brookefield", "Kundalahalli"],
  102: ["Brookefield", "AECS Layout", "ITPL"],
  103: ["Whitefield", "ITPL", "Kadugodi"],
  106: ["Marathahalli Bridge", "HAL", "Outer Ring Road"],
  107: ["Bellandur", "EcoSpace", "Outer Ring Road"],
  113: ["Indiranagar", "100 Feet Road", "CMH Road", "HAL 2nd Stage"],
  114: ["Indiranagar", "Jeevan Bima Nagar", "HAL 3rd Stage"],
  121: ["Halasuru", "MG Road", "Trinity"],
  123: ["Majestic", "Gandhi Nagar", "Kempegowda Bus Stand"],
  124: ["Majestic", "KSR Bengaluru Railway Station", "Subhash Nagar"],
  128: ["Chickpet", "KR Market", "Avenue Road"],
  130: ["Rajajinagar", "Navrang"],
  131: ["Rajajinagar", "Bashyam Circle"],
  132: ["Rajajinagar", "Shivanagar"],
  133: ["Basaveshwaranagar", "Rajajinagar"],
  145: ["Vijayanagar Metro Station", "Vijayanagar"],
  171: ["Domlur Flyover", "EGL", "Indiranagar"],
  174: ["Koramangala 4th Block", "Koramangala 80 Feet Road", "Sony World"],
  179: ["Silk Board", "Madiwala", "St. John's"],
  181: ["Silk Board Junction", "BTM Layout", "Udupi Garden"],
  184: ["Jayanagar", "Jayanagar 4th Block"],
  186: ["Jayanagar", "Banashankari", "JP Nagar"],
  187: ["JP Nagar", "Sarakki", "Jayanagar"],
  221: ["HSR Layout", "Agara", "Silk Board"]
};

function cleanConstituency(raw) {
  return String(raw || "")
    .replace(/^\d+-/, "")
    .replace(/\s*\(SC\)\s*$/i, "")
    .trim();
}

function computeCentroid(geometry) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  function visit(coords) {
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      const [lng, lat] = coords;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      return;
    }
    for (const child of coords) visit(child);
  }

  visit(geometry.coordinates);
  return {
    lat: Number(((minLat + maxLat) / 2).toFixed(6)),
    lng: Number(((minLng + maxLng) / 2).toFixed(6))
  };
}

const raw = JSON.parse(fs.readFileSync(geojsonPath, "utf8"));
const wards = raw.features
  .map((feature) => {
    const p = feature.properties;
    const id = Number(p.id);
    const nameEn = String(p.name_en || "").trim();
    const nameKa = String(p.name_ka || "").trim();
    const constituency = cleanConstituency(p.assembly_constituency_name_en);
    const aliases = NEIGHBOURHOOD_ALIASES[id] || [];
    const centroid = computeCentroid(feature.geometry);

    return {
      id,
      nameEn,
      nameKa,
      constituency,
      label: `Ward ${id} – ${nameEn}`,
      aliases,
      centroid
    };
  })
  .sort((a, b) => a.id - b.id);

const payload = {
  source: "BBMP 225 Ward Delimitation (2023) - Official Gazette Boundaries",
  wardCount: wards.length,
  wards
};

fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
fs.writeFileSync(outJsPath, `window.NEER_WARDS_PAYLOAD = ${JSON.stringify(payload)};\n`);
console.log(`Generated ${wards.length} wards into ${outPath} and ${outJsPath}`);
