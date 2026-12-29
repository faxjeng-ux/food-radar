// 即期美食雷達後端代理骨架（Netlify Functions）
// 用途：未來在此呼叫 7-ELEVEN i珍食 / 全家 友善食光 API，
// 解決瀏覽器 CORS 限制，並把 Token 放在 Netlify Environment variables，
// 不暴露在前端。目前先回傳空陣列與更新時間，驗證部署管線。
//
// 請求：GET /.netlify/functions/food?lat=22.8573&lng=120.2629&radius=2000
// 回傳：{ updatedAt, center: { lat, lng, radius }, stores: [] }
// stores 每筆格式：{ id, brand: "seven"|"family", name, address, lat, lng,
//                   items: [{ name, cat, price, expiresAt? }] }

const CORS_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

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
    Number.isFinite(radiusNum) && radiusNum > 0
      ? Math.min(radiusNum, 10000)
      : 2000;

  // TODO: 未來替換成抓包確認的 7-ELEVEN / 全家 API 請求，
  // Token 從 process.env 讀取（Netlify 後台 Environment variables 設定）。
  return {
    statusCode: 200,
    headers: {
      ...CORS_HEADERS,
      "Cache-Control": "public, max-age=180",
    },
    body: JSON.stringify({
      updatedAt: new Date().toISOString(),
      center: { lat: latNum, lng: lngNum, radius: safeRadius },
      stores: [],
    }),
  };
}
