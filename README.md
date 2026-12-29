# 即期美食雷達 (food-radar)

專為手機單手操作設計的 **7-ELEVEN（i珍食）**、**全家便利商店（友善食光）** 與 **全聯（惜食地圖）**、**萊爾富（惜福食堂）** 與 **OKmart（午後6折惜食光）** 即期鮮食雷達單頁網頁應用程式（SPA）。

線上版：https://faxjeng-food-radar.netlify.app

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

## 🔌 即時 API 串接狀態（2026-12-29）

`netlify/functions/food.js` 已串接，頁面預設使用即時 API 模式，失敗時自動退回展示資料：

| 通路 | 狀態 | 說明 |
| --- | --- | --- |
| 全家 友善食光 | ✅ 即時 | `POST stamp.family.com.tw/api/maps/MapProductInfo`，免 Token，回傳附近門市＋品項庫存 |
| 7-ELEVEN i珍食 | 📍 門市靜態版（即時庫存待憑證） | 門市位置由 OpenStreetMap 即時查詢（`sources.seven=static_osm`），庫存請開 OPENPOINT；i珍食即時串接需 `MID_V`， `lovefood.openpoint.com.tw/LoveFood/api/`，需 `MID_V` 換 Token。把 MID_V 設在 Netlify 環境變數 `MID_V`（Site settings → Environment variables）即可啟用，程式已寫好；切勿把 MID_V 寫進程式碼或公開倉庫。MID_V 會隨官方更新失效，需重新取得 |
| 全聯 惜食地圖 | 📱 App 限定 | 僅在 PX Pay App 內（每日 18:00–22:00、6 折/8 折、六大生鮮類），無公開 Web API。頁面已加入全聯品牌、篩選、時段狀態與 OSM 門市位置，庫存請開 PX Pay 查詢；`sources.pxmart` 回傳 `app_only` |
| 萊爾富 惜福食堂 | 🏪 門市貼標 | 每日 17:00–24:00、7 折，無即時庫存 API／地圖。頁面已加入品牌、篩選、時段狀態與 OSM 門市位置；`sources.hilife` 回傳 `in_store_only` |
| OKmart 午後6折惜食光 | 🏪 門市貼標 | 每日 16:30–23:00、6 折，無即時庫存 API／地圖。頁面已加入品牌、篩選、時段狀態與 OSM 門市位置；`sources.okmart` 回傳 `in_store_only` |

回傳格式：`{ updatedAt, center, sources: { family, seven, pxmart }, stores: [...] }`，
stores 與前端一致（`brand`: `7-ELEVEN` / `FamilyMart` / `PXMart` / `HiLife` / `OKmart`）。

> 以上皆為非官方公開介面，可能隨官方更新而失效；請勿高頻查詢，庫存以門市現場為準。
