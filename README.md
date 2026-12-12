# 台股 AI（tw-stock-ai）

台股分析、持股紀錄與本地 AI 投資建議的 Android App，針對 Samsung Galaxy S26 Ultra（412×915 dp）設計。

## 功能
- **市場**：加權／櫃買指數即時報價與分時走勢、自選股、盤後排行（成交值／漲幅／跌幅／成交量）
- **個股**：即時報價（15 秒刷新）、K 線 1D/5D/1M/3M/6M/1Y/5Y、MA5/20/60、成交量、MACD／KD／RSI 副圖、52 週高低
- **技術訊號**：均線排列、MACD/KD 交叉、RSI、量價關係的規則式評分（-100～+100）
- **持股**：買賣交易紀錄（自動估算手續費／交易稅）、移動平均成本、未實現／已實現／今日損益、配置圓餅圖、個股停利停損
- **AI 顧問**：依短期／中期／長期、風險承受度、期望報酬、資金，從自選＋持股＋成交值前 40 名＋主流 ETF 初篩後交給本地 AI 推薦；持股賣出時機分析；歷史紀錄
- **設定**：本地 AI 網址／API Key／模型（**驗證連線＋測試回應成功才能套用**）、深淺主題（跟隨系統）、手續費折數、資料匯出／匯入
- 台股慣例紅漲綠跌；所有資料只存在手機本機

## 安裝與更新
到 [Releases](../../releases/latest) 下載最新 `tw-stock-ai-vX.Y.apk` 安裝。App 啟動時會自動檢查新版，也可在「設定 → App 更新」手動檢查，一鍵下載安裝。

## 發版流程（每次 +0.1）
1. 修改 `package.json` 的 `appVersion`（例如 `1.2`）與 `release-notes.md`
2. 推送後打標籤：`git tag v1.2 && git push origin v1.2`
3. GitHub Actions 以固定 keystore 簽署並發布 Release（versionCode = 主版號×100+次版號）

需要的 Actions secrets：`KEYSTORE_B64`、`KEYSTORE_PASS`。keystore 遺失將無法覆蓋更新，請妥善備份。

## 本地 AI 設定
支援 OpenAI 相容 API：
| 服務 | 網址範例 | 備註 |
|---|---|---|
| llama.cpp | `http(s)://IP:Port/v1` | `--host 0.0.0.0`；HTTPS 需 `--ssl-key-file/--ssl-cert-file`，自簽憑證請開「信任自簽憑證」 |
| Ollama | `http://192.168.1.10:11434/v1` | 主機需設 `OLLAMA_HOST=0.0.0.0` |
| LM Studio | `http://192.168.1.10:1234/v1` | 開啟 Serve on Local Network |
| vLLM / llama.cpp / Open WebUI | 對應 `/v1` 端點 | 需要時填 API Key |

手機與主機需在同一網路（或透過 Tailscale 等 VPN）。建議 7B 以上、具中文能力的模型（如 Qwen 系列）。

## 開發
```bash
npm install
npm run dev            # 瀏覽器預覽；網址加 ?demo 使用模擬資料（瀏覽器有 CORS 限制）
npm run build
npx cap add android && npx cap sync android   # 本機編譯 Android 需 Android Studio / JDK 17
```

## 資料來源
TWSE OpenAPI、TPEx OpenAPI、TWSE MIS 即時報價、Yahoo Finance（K 線）。非官方介接，可能因來源變更而失效。

## 免責聲明
本 App 的技術分析與 AI 建議僅供參考，不構成投資建議。投資有風險，請自行判斷。
