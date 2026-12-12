// 本地 AI 介接：支援 OpenAI 相容 API（Ollama /v1、LM Studio、vLLM、llama.cpp server、Open WebUI 等）
import { store } from './store.js';

export function normalizeBase(u) {
  u = (u || '').trim().replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = 'http://' + u;
  return u;
}

async function request(url, { method = 'GET', body, apiKey, timeout = 20000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
    const txt = await r.text();
    let data; try { data = JSON.parse(txt); } catch { data = null; }
    if (!r.ok) {
      const msg = data?.error?.message || data?.error || data?.detail || txt.slice(0, 160) || `HTTP ${r.status}`;
      const e = new Error(r.status === 401 || r.status === 403 ? `API Key 驗證失敗（${r.status}）` : `${r.status}：${msg}`);
      e.status = r.status; throw e;
    }
    if (!data) throw new Error('回應不是 JSON，請確認網址是否為 API 端點');
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('連線逾時');
    const raw = String(e.message || e);
    if (/SSLHandshake|CertPath|certificate|Trust anchor|SSL/i.test(raw)) throw new Error(`HTTPS 憑證不被信任（自簽憑證需先安裝到手機，或改用有效網域憑證）｜${raw.slice(0, 120)}`);
    if (/plaintext|Cleartext|CLEARTEXT/i.test(raw)) throw new Error(`伺服器可能是 HTTP，請把網址改成 http://｜${raw.slice(0, 120)}`);
    if (/timed? ?out|timeout/i.test(raw)) throw new Error(`連線逾時：Port 未開放或路由器未轉發｜${raw.slice(0, 120)}`);
    if (/refused|ECONNREFUSED/i.test(raw)) throw new Error(`連線被拒：該 Port 沒有服務在監聽（llama-server 需加 --host 0.0.0.0）｜${raw.slice(0, 120)}`);
    if (/Failed to fetch|NetworkError|Unable to resolve|connect|IOException/i.test(raw)) throw new Error(`無法連線，請確認網址與 Port｜${raw.slice(0, 160)}`);
    throw e;
  } finally { clearTimeout(t); }
}

// 第一步：探測 /models，自動嘗試補上 /v1
export async function probeModels(baseUrl, apiKey) {
  const base = normalizeBase(baseUrl);
  if (!base) throw new Error('請輸入網址');
  const candidates = /\/v1$/.test(base) ? [base] : [base, base + '/v1'];
  let lastErr;
  for (const b of candidates) {
    try {
      const j = await request(`${b}/models`, { apiKey, timeout: 10000 });
      const models = (j.data || j.models || []).map((m) => m.id || m.name || m.model).filter(Boolean);
      return { base: b, models };
    } catch (e) {
      lastErr = e;
      if (e.status === 401 || e.status === 403) throw e;
    }
  }
  throw lastErr;
}

// 第二步：實際送一次 chat completion，確認模型可用
export async function testChat(base, apiKey, model) {
  const t0 = performance.now();
  const j = await request(`${base}/chat/completions`, {
    method: 'POST', apiKey, timeout: 90000,
    body: { model, messages: [{ role: 'user', content: '請只回覆「OK」' }], max_tokens: 16, temperature: 0, stream: false },
  });
  const content = j.choices?.[0]?.message?.content ?? '';
  if (typeof content !== 'string') throw new Error('模型回應格式不符 OpenAI 相容格式');
  return { ms: Math.round(performance.now() - t0), reply: stripThink(content).slice(0, 40) };
}

const stripThink = (s) => s.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^[\s\S]*?<\/think>/i, '').trim();

export const aiReady = () => {
  const a = store.get().ai;
  return !!(a.baseUrl && a.model && a.verifiedAt);
};

export async function chat(messages, { maxTokens = 2500 } = {}) {
  const a = store.get().ai;
  if (!aiReady()) throw new Error('尚未設定本地 AI，請到「設定」完成驗證');
  const j = await request(`${a.baseUrl}/chat/completions`, {
    method: 'POST', apiKey: a.apiKey, timeout: 300000,
    body: { model: a.model, messages, temperature: Number(a.temperature) || 0.4, max_tokens: maxTokens, stream: false },
  });
  return stripThink(j.choices?.[0]?.message?.content || '（模型沒有回應內容）');
}

export const SYSTEM_PROMPT = `你是一位專業、審慎的台灣股市分析師，使用繁體中文回答。
規則：
1. 只能根據使用者提供的數據與技術指標推論，不可捏造財報、新聞或價格；資料不足時要明說。
2. 每個建議都要給出具體價位（進場區間、目標價、停損價）與觸發條件，並說明依據的指標。
3. 依使用者的投資期間與風險承受度調整：短期重技術面與量能；中期重趨勢與均線；長期重產業地位、ETF 與分散配置。
4. 明確揭露風險，結尾提醒「以上為 AI 依技術數據產生的參考，非投資建議，請自行判斷」。
5. 使用 Markdown：標題、條列與表格，內容精簡、可執行。`;
