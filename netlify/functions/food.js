// 即期美食雷達後端代理（Netlify Functions）
//
// 資料來源（皆為非官方公開介面，可能隨官方更新而失效）：
// - 全家 友善食光：POST https://stamp.family.com.tw/api/maps/MapProductInfo
//   免 Token，一次回傳附近門市＋即時庫存（分類與品項數量）。
// - 7-ELEVEN i珍食：https://lovefood.openpoint.com.tw/LoveFood/api/
//   需要 MID_V 憑證換 Access Token。MID_V 只從 Netlify 環境變數讀取
//   （Site settings → Environment variables → MID_V），絕不寫進程式碼。
//   未設定 MID_V 時只回全家資料，並在 sources.seven 標示 not_configured。
//
// 請求：GET /.netlify/functions/food?lat=22.8573&lng=120.2629&radius=2000
// 回傳：{ updatedAt, center, sources: { family, seven }, stores: [...] }
// stores 格式與前端 index.html 一致：
//   { id, brand: "7-ELEVEN"|"FamilyMart", name, address, hours, lat, lng,
//     items: [{ name, category, count, price, orig, label }] }
// price/orig 為 null 時前端只顯示折扣標籤（價格以門市為準）。
// - 全聯 惜食地圖：僅在 PX Pay App 內（每日 18:00–22:00），無公開 Web API，
//   sources.pxmart 標示 app_only；前端顯示品牌入口與時段，庫存需在 App 查詢。
//   未來若取得授權或抓包確認 endpoint，再在此新增 fetchPxStores 並改狀態。
// - 萊爾富 惜福食堂（17:00–24:00、7折）與 OKmart 午後6折惜食光
//   （16:30–23:00、6折）：皆無即時庫存 API／地圖，門市貼標為主，
//   sources 標示 in_store_only；前端顯示品牌入口與時段。
// - 靜態門市位置（7-ELEVEN／全聯／萊爾富／OKmart）：OpenStreetMap
//   Overpass API 依座標查詢附近門市（名稱、地址、座標），無庫存品項，
//   以 note 標示查詢方式。7-ELEVEN 設定 MID_V 後改用即時庫存，
//   靜態門市自動退場；即時失敗時以靜態門市 fallback。

const CORS_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

const FAMILY_URL = "https://stamp.family.com.tw/api/maps/MapProductInfo";
const SEVEN_BASE = "https://lovefood.openpoint.com.tw/LoveFood/api/";

async function fetchJson(url, options = {}, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36",
        ...(options.headers || {}),
      },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* ---------------- 全家 友善食光 ---------------- */
async function fetchFamilyStores(lat, lng, radius) {
  const data = await fetchJson(FAMILY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://stamp.family.com.tw",
      Referer: "https://stamp.family.com.tw/",
    },
    body: JSON.stringify({
      ProjectCode: "202106302",
      OldPKeys: [],
      PostInfo: "",
      Latitude: lat,
      Longitude: lng,
    }),
  });
  if (!data || data.code !== 1 || !Array.isArray(data.data)) {
    throw new Error(`全家 API 回應異常: ${data && data.message}`);
  }
  return data.data
    .map((store) => {
      const sLat = parseFloat(store.latitude);
      const sLng = parseFloat(store.longitude);
      const distM =
        typeof store.distance === "number"
          ? store.distance
          : haversineMeters(lat, lng, sLat, sLng);
      const items = [];
      for (const cat of store.info || []) {
        for (const sub of cat.categories || []) {
          for (const p of sub.products || []) {
            if ((p.qty || 0) <= 0) continue;
            const orig = Number(p.price ?? p.Price ?? p.originalPrice) || null;
            items.push({
              name: p.name,
              category: cat.name || sub.name || "鮮食",
              count: p.qty || 0,
              price: orig ? Math.round(orig * 0.7) : null,
              orig,
              label: "7折",
            });
          }
        }
        // 分類有庫存但沒有品項明細時，用分類名稱代表
        if ((cat.qty || 0) > 0 && !(cat.categories || []).some((s) => (s.products || []).length)) {
          items.push({
            name: cat.name,
            category: cat.name,
            count: cat.qty || 0,
            price: null,
            orig: null,
            label: "7折",
          });
        }
      }
      return {
        id: `fm-${store.oldPKey}`,
        brand: "FamilyMart",
        name: store.name,
        address: store.address || "",
        hours: "24H",
        lat: sLat,
        lng: sLng,
        distM: Math.round(distM),
        items,
      };
    })
    .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng) && s.distM <= radius);
}

/* ---------------- 7-ELEVEN i珍食（需 MID_V） ---------------- */
let sevenTokenCache = { token: null, expiry: 0 };

async function getSevenToken(midV) {
  if (sevenTokenCache.token && Date.now() < sevenTokenCache.expiry) {
    return sevenTokenCache.token;
  }
  const data = await fetchJson(
    `${SEVEN_BASE}Auth/FrontendAuth/AccessToken?mid_v=${encodeURIComponent(midV)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }
  );
  if (!data || !data.isSuccess || !data.element) {
    throw new Error("取得 7-ELEVEN Token 失敗（MID_V 可能已失效）");
  }
  sevenTokenCache = { token: data.element, expiry: Date.now() + 50 * 60 * 1000 };
  return data.element;
}

async function fetchSevenStores(lat, lng, radius, midV) {
  const token = await getSevenToken(midV);
  const nearby = await fetchJson(
    `${SEVEN_BASE}Search/FrontendStoreItemStock/GetNearbyStoreList?token=${encodeURIComponent(token)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        CurrentLocation: { Latitude: lat, Longitude: lng },
        SearchLocation: { Latitude: lat, Longitude: lng },
      }),
    }
  );
  const list =
    nearby && nearby.isSuccess && nearby.element && Array.isArray(nearby.element.StoreStockItemList)
      ? nearby.element.StoreStockItemList
      : [];
  const inRange = list
    .map((s) => ({
      raw: s,
      distM: Math.round(
        typeof s.Distance === "number"
          ? s.Distance
          : haversineMeters(lat, lng, s.Latitude, s.Longitude)
      ),
    }))
    .filter((x) => x.distM <= radius)
    .sort((a, b) => a.distM - b.distM)
    .slice(0, 12); // 控制明細查詢數量，避免 Function 逾時

  // 逐店查品項明細；單店失敗時退回分類庫存
  const stores = await Promise.all(
    inRange.map(async ({ raw: s, distM }) => {
      let items = [];
      try {
        const detail = await fetchJson(
          `${SEVEN_BASE}Search/FrontendStoreItemStock/GetStoreDetail?token=${encodeURIComponent(token)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              storeNo: s.StoreNo,
              CurrentLocation: { Latitude: lat, Longitude: lng },
            }),
          },
          6000
        );
        const cats =
          (detail && detail.element && detail.element.CategoryStockItems) ||
          (detail && detail.CategoryStockItems) ||
          [];
        for (const cat of cats) {
          for (const child of cat.Children || []) {
            for (const item of child.StockItems || []) {
              if ((item.RemainingQty || 0) <= 0) continue;
              const orig = Number(item.Price) || null;
              items.push({
                name: item.ItemName,
                category: cat.Name || child.Name || "鮮食",
                count: item.RemainingQty || 0,
                price: orig ? Math.round(orig * 0.65) : null,
                orig,
                label: "65折",
              });
            }
          }
        }
      } catch (e) {
        items = [];
      }
      if (!items.length) {
        items = (s.CategoryStockItems || [])
          .filter((c) => (c.RemainingQty || 0) > 0)
          .map((c) => ({
            name: c.Name,
            category: c.Name,
            count: c.RemainingQty || 0,
            price: null,
            orig: null,
            label: "65折",
          }));
      }
      return {
        id: `7-${s.StoreNo}`,
        brand: "7-ELEVEN",
        name: s.StoreName,
        address: s.Address || "",
        hours: s.IsOperateTime ? "營業中" : "",
        lat: s.Latitude,
        lng: s.Longitude,
        distM,
        items,
      };
    })
  );
  return stores;
}


/* ---------------- 靜態門市位置（OpenStreetMap） ---------------- */
const STATIC_BRANDS = [
  {
    brand: "7-ELEVEN",
    match: /7-?eleven|統一超商/i,
    label: "65折",
    note: "i珍食 10:00–17:00、20:00–03:00 65折；庫存請開 OPENPOINT i珍食地圖",
  },
  {
    brand: "PXMart",
    match: /全聯|px\s?mart/i,
    label: "6/8折",
    note: "惜食地圖 18:00–22:00；庫存請開 PX Pay 查詢",
  },
  {
    brand: "HiLife",
    match: /萊爾富|hi-?life/i,
    label: "7折",
    note: "惜福食堂 17:00–24:00 7折；庫存請至門市查看貼標",
  },
  {
    brand: "OKmart",
    match: /ok超商|ok\s?mart/i,
    label: "6折",
    note: "午後6折惜食光 16:30–23:00；庫存請至門市查看貼標",
  },
];

let osmCache = { key: "", at: 0, stores: [] };

async function fetchOsmStores(lat, lng, radius) {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)},${radius}`;
  if (osmCache.key === key && Date.now() - osmCache.at < 10 * 60 * 1000) {
    return osmCache.stores;
  }
  const query =
    `[out:json][timeout:15];(` +
    `node["shop"~"convenience|supermarket"](around:${radius},${lat},${lng});` +
    `way["shop"~"convenience|supermarket"](around:${radius},${lat},${lng});` +
    `);out center tags;`;
  const data = await fetchJson(
    "https://overpass-api.de/api/interpreter",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "food-radar/1.0 (personal project)",
      },
      body: "data=" + encodeURIComponent(query),
    },
    12000
  );
  const seen = new Set();
  const stores = [];
  for (const el of data.elements || []) {
    const tags = el.tags || {};
    const text = `${tags.brand || ""} ${tags.name || ""} ${tags.operator || ""}`;
    const conf = STATIC_BRANDS.find((b) => b.match.test(text));
    if (!conf) continue;
    const sLat = el.lat ?? el.center?.lat;
    const sLng = el.lon ?? el.center?.lon;
    if (!Number.isFinite(sLat) || !Number.isFinite(sLng)) continue;
    const dedupe = `${conf.brand}:${sLat.toFixed(4)},${sLng.toFixed(4)}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const address =
      tags["addr:full"] ||
      [tags["addr:city"], tags["addr:district"], tags["addr:street"], tags["addr:housenumber"]]
        .filter(Boolean)
        .join("") ||
      "";
    stores.push({
      id: `osm-${el.type}-${el.id}`,
      brand: conf.brand,
      name: tags.name || conf.brand,
      address,
      hours: tags.opening_hours || "",
      lat: sLat,
      lng: sLng,
      distM: Math.round(haversineMeters(lat, lng, sLat, sLng)),
      items: [],
      note: conf.note,
      label: conf.label,
      static: true,
    });
  }
  stores.sort((a, b) => a.distM - b.distM);
  osmCache = { key, at: Date.now(), stores };
  return stores;
}

/* ---------------- Handler ---------------- */
export async function handler(event) {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: CORS_HEADERS, body: "" };
  }
  if (event.httpMethod !== "GET") {
    return {
      statusCode: 405,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: "Method not allowed" }),
    };
  }

  const { lat, lng, radius = 2000 } = event.queryStringParameters || {};
  const latNum = Number(lat);
  const lngNum = Number(lng);
  const radiusNum = Number(radius);
  if (
    !lat || !lng ||
    !Number.isFinite(latNum) || latNum < -90 || latNum > 90 ||
    !Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180
  ) {
    return {
      statusCode: 400,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: "Missing or invalid lat/lng" }),
    };
  }
  const safeRadius =
    Number.isFinite(radiusNum) && radiusNum > 0 ? Math.min(radiusNum, 10000) : 2000;

  const sources = { family: "ok", seven: "ok", pxmart: "app_only", hilife: "in_store_only", okmart: "in_store_only", static: "osm_ok" };
  const midV = process.env.MID_V;
  const [familyStores, sevenLive, osmStores] = await Promise.all([
    fetchFamilyStores(latNum, lngNum, safeRadius).catch((e) => {
      sources.family = `error: ${e.message}`;
      return [];
    }),
    midV
      ? fetchSevenStores(latNum, lngNum, safeRadius, midV).catch((e) => {
          sources.seven = `error: ${e.message}`;
          return null;
        })
      : Promise.resolve(null),
    fetchOsmStores(latNum, lngNum, safeRadius).catch((e) => {
      sources.static = `error: ${e.message}`;
      return [];
    }),
  ]);

  let sevenStores;
  if (sevenLive && sevenLive.length) {
    sevenStores = sevenLive;
    sources.seven = "ok";
  } else {
    // 未設定 MID_V 或即時查詢失敗：用 OSM 靜態門市（無庫存）
    sevenStores = osmStores.filter((s) => s.brand === "7-ELEVEN");
    sources.seven = midV ? sources.seven : "static_osm";
  }
  const otherStatic = osmStores.filter((s) => s.brand !== "7-ELEVEN");
  const stores = [...sevenStores, ...familyStores, ...otherStatic].sort(
    (a, b) => a.distM - b.distM
  );

  return {
    statusCode: 200,
    headers: { ...CORS_HEADERS, "Cache-Control": "public, max-age=180" },
    body: JSON.stringify({
      updatedAt: new Date().toISOString(),
      center: { lat: latNum, lng: lngNum, radius: safeRadius },
      sources,
      stores,
    }),
  };
}
