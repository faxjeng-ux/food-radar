# 即期美食雷達 (food-radar)

專為手機單手操作設計的 **7-ELEVEN（i珍食）** 與 **全家便利商店（友善食光）** 即期鮮食雷達單頁網頁應用程式（SPA）。

---

## ✨ 功能特色

* **極簡高密度卡片流與底部導覽列**：將「列表 / 地圖 / 最愛 / 設定」固定於螢幕底部拇指熱區，觸控按鈕高度 ≥ 44px，適合單手操作。
* **台灣時間即時折扣狀態列**：自動依據 `Asia/Taipei` 時間顯示 i珍食（65 折 / 8 折）與友善食光（7 折）當下是否開放。
* **2 公里互動地圖與距離排序**：整合 **Leaflet.js** + OpenStreetMap 圖資，透過 Haversine 公式即時計算距離、調整搜尋半徑（0.5 – 3.0 km）、支援品牌與分類篩選，以及地圖 Bottom Sheet 預覽與一鍵 Google 地圖導航。
* **最愛食物關鍵字通知**：
  * 支援新增/刪除最愛關鍵字（例如「飯糰」、「便當」），資料保存於 `localStorage`。
  * 整合瀏覽器 **Notification API** 與頁面內 Toast 提醒，內建 **30 分鐘同門市同品項去重冷卻機制**，避免重複洗版。
* **無縫切換代理 API**：預設提供高雄市路竹區 9 間真實門市的展示資料，可於「設定」分頁一鍵切換為自訂 **Netlify Functions** 代理網址。

---

## 📁 專案目錄結構

```text
food-radar/
├── index.html                  # 單頁前端應用程式（含 CSS/JS、Leaflet、最愛通知）
├── netlify.toml                # Netlify 部署與 Functions 路徑設定
├── netlify/
│   └── functions/
│       └── food.js             # 後端代理 API 骨架（解決 CORS 與隱藏 Token）
└── README.md                   # 本說明文件
```

---

## 🚀 部署方式（GitHub → Netlify）

### 1. 設定 `netlify.toml`
```toml
[build]
  publish = "."
  functions = "netlify/functions"

[[headers]]
  for = "/*"
  [headers.values]
    X-Frame-Options = "DENY"
    X-Content-Type-Options = "nosniff"
```

### 2. 建立後端代理骨架 `netlify/functions/food.js`
```javascript
export async function handler(event) {
  const { lat, lng, radius = 2000 } = event.queryStringParameters || {};
  if (!lat || !lng) {
    return {
      statusCode: 400,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ error: "Missing lat/lng" })
    };
  }

  // TODO: 未來替換成抓包確認的 7-ELEVEN / 全家 API 請求
  return {
    statusCode: 200,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=180"
    },
    body: JSON.stringify({
      updatedAt: new Date().toISOString(),
      center: { lat: Number(lat), lng: Number(lng), radius: Number(radius) },
      stores: []
    })
  };
}
```

### 3. 推送到 GitHub 並連結 Netlify
1. 建立 Repository：`https://github.com/faxjeng-ux/food-radar`
2. 執行推送指令：
   ```bash
   git init
   git add .
   git commit -m "feat: initial release food-radar"
   git branch -M main
   git remote add origin https://github.com/faxjeng-ux/food-radar.git
   git push -u origin main
   ```
3. 登入 Netlify → **Add new site** → **Import an existing project** → 選擇 `food-radar`。
   * Build command：留空
   * Publish directory：`.`
   * 點擊 **Deploy site**（務必使用 `https://` 網址，手機端才允許 GPS 定位與通知權限）。

---

## 💻 本機單機測試

在專案資料夾開啟終端機並啟動本機伺服器（避免 `file://` 擋住定位與通知）：

```bash
# Python
python -m http.server 8080

# 或 Node.js
npx serve . -l 8080
```

瀏覽器開啟 `http://localhost:8080` 即可測試。

---

## 🔌 未來串接即時超商 API 指引

1. 使用 `mitmproxy`、`Reqable` 或參考 GitHub 開源專案，確認超商 App 查詢附近即期品的 Endpoint 與 Header / Token。
2. 將請求邏輯寫入 `netlify/functions/food.js`，並將敏感 Token 存放在 Netlify 後台的 **Environment variables**。
3. 回傳 JSON 格式需包含 `stores` 陣列（含 `id`、`brand`、`name`、`address`、`lat`、`lng`、`items`）。
4. 開啟網頁 → 底部切換到「**設定**」→ 選擇「**自訂代理 API**」→ 填入 `/.netlify/functions/food` 並套用。