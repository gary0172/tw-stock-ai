// 本地 AI 介接：支援 OpenAI 相容 API（Ollama /v1、LM Studio、vLLM、llama.cpp server、Open WebUI 等）
import { store } from './store.js';
import { NativeBridge, isNative } from './native.js';

export function normalizeBase(u) {
  u = (u || '').trim().replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = 'http://' + u;
  return u;
}

// App 內走原生 NativeBridge（可信任自簽 HTTPS），瀏覽器預覽時走 fetch
let reqSeq = 0;
async function rawRequest(url, { method, headers, body, timeout, insecure, ctl }) {
  const id = `r${Date.now()}_${++reqSeq}`;
  if (isNative) {
    const cancel = () => NativeBridge.cancelRequest({ id }).catch(() => {});
    ctl?.cancelers.add(cancel);
    try {
      const r = await NativeBridge.request({ url, method, headers, body, timeout, insecure: !!insecure, id });
      return { status: r.status, text: r.data || '' };
    } finally { ctl?.cancelers.delete(cancel); }
  }
  const ac = new AbortController();
  const cancel = () => ac.abort();
  ctl?.cancelers.add(cancel);
  const t = setTimeout(() => ac.abort(), timeout);
  try {
    const r = await fetch(url, { method, headers, body, signal: ac.signal });
    return { status: r.status, text: await r.text() };
  } finally { clearTimeout(t); ctl?.cancelers.delete(cancel); }
}

function explain(raw) {
  if (/packet header|plaintext|WRONG_VERSION|wrong version|SSLProtocol|Unrecognized SSL/i.test(raw)) return `伺服器不是 HTTPS（llama-server 預設為 HTTP），請改用 http:// 或在伺服器啟用 SSL`;
  if (/CertPath|Trust anchor|certificate|Hostname .* not verified|SSLHandshake|SSLPeerUnverified/i.test(raw)) return `HTTPS 憑證不被信任：自架伺服器請開啟下方「信任自簽憑證」`;
  if (/Cleartext|CLEARTEXT/i.test(raw)) return '系統封鎖 HTTP 連線，請更新 App';
  if (/SocketTimeout|timed? ?out|timeout|AbortError/i.test(raw)) return '連線逾時：Port 未開放、防火牆阻擋或路由器未轉發';
  if (/refused|ECONNREFUSED/i.test(raw)) return '連線被拒：該 Port 沒有服務在監聽（llama-server 需加 --host 0.0.0.0）';
  if (/UnknownHost|Unable to resolve/i.test(raw)) return '找不到主機：請確認網址拼字';
  if (/NoRouteToHost|unreachable/i.test(raw)) return '無法連到主機：在家請用區網 IP，外出才用公網 IP';
  return '無法連線';
}

async function request(url, { method = 'GET', body, apiKey, timeout = 20000, insecure = false, ctl = null } = {}) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  let res;
  try {
    if (ctl?.aborted) throw new Error('已中止');
    res = await rawRequest(url, { method, headers, body: body ? JSON.stringify(body) : undefined, timeout, insecure, ctl });
  } catch (e) {
    if (ctl?.aborted) throw new Error('已中止');
    const raw = String(e?.message || e);
    throw new Error(`${explain(raw)}｜${raw.slice(0, 140)}`);
  }
  let data; try { data = JSON.parse(res.text); } catch { data = null; }
  if (res.status < 200 || res.status >= 300) {
    const msg = data?.error?.message || data?.error || data?.detail || res.text.slice(0, 160) || `HTTP ${res.status}`;
    const e = new Error(res.status === 401 || res.status === 403 ? `API Key 驗證失敗（${res.status}）` : `${res.status}：${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
    e.status = res.status; throw e;
  }
  if (!data) throw new Error('回應不是 JSON，請確認網址是否為 API 端點');
  return data;
}

// 第一步：探測 /models，自動嘗試補上 /v1
export async function probeModels(baseUrl, apiKey, insecure = false) {
  const base = normalizeBase(baseUrl);
  if (!base) throw new Error('請輸入網址');
  const candidates = /\/v1$/.test(base) ? [base] : [base, base + '/v1'];
  let lastErr;
  for (const b of candidates) {
    try {
      const j = await request(`${b}/models`, { apiKey, timeout: 10000, insecure });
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
export async function testChat(base, apiKey, model, insecure = false) {
  const t0 = performance.now();
  const j = await request(`${base}/chat/completions`, {
    method: 'POST', apiKey, timeout: 90000, insecure,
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

// 推理模型（Nemotron、Qwen3、DeepSeek-R1…）會先輸出思考內容，思考過長時會吃光 max_tokens 導致正式回答為空
// 處理：放寬上限；回答為空時自動關閉思考重試一次；仍為空則改顯示思考內容並說明原因
function extract(j) {
  const ch = j.choices?.[0] || {};
  const msg = ch.message || {};
  const raw = typeof msg.content === 'string' ? msg.content : '';
  let content = stripThink(raw);
  if (/<think>/i.test(content)) content = ''; // 思考未結束就被截斷
  const reasoning = msg.reasoning_content || msg.reasoning || (raw.match(/<think>([\s\S]*?)(<\/think>|$)/i)?.[1] ?? '');
  return { content, reasoning: String(reasoning).trim(), finish: ch.finish_reason };
}

export async function chat(messages, opts = {}) {
  const a = store.get().ai;
  const maxTokens = opts.maxTokens || Number(a.maxTokens) || 32768;
  if (!aiReady()) throw new Error('尚未設定本地 AI，請到「設定」完成驗證');
  const call = (noThink, tokens) => request(`${a.baseUrl}/chat/completions`, {
    method: 'POST', apiKey: a.apiKey, timeout: 600000, insecure: !!a.insecure, ctl: opts.signal,
    body: {
      model: a.model, messages, stream: false, max_tokens: tokens,
      temperature: Number.isFinite(Number(a.temperature)) ? Number(a.temperature) : 0.2,
      // llama.cpp / vLLM 支援以 chat template 參數關閉思考；不支援的伺服器會忽略
      ...(noThink ? { chat_template_kwargs: { enable_thinking: false, thinking: false } } : {}),
    },
  });
  const noThink = !!a.noThink;
  // 連線被系統中斷（休眠、切換網路）時，等 App 回到前景後自動重送一次
  const retryable = (e) => /SocketException|connection abort|Connection reset|EOFException|unexpected end|SocketTimeout|逾時|無法連線|Failed to fetch/i.test(e?.message || '');
  const waitVisible = () => (document.hidden ? new Promise((ok) => {
    const h = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', h); ok(); } };
    document.addEventListener('visibilitychange', h);
  }) : Promise.resolve());
  const callRetry = async (nt, tokens) => {
    try { return await call(nt, tokens); } catch (e) {
      if (!retryable(e) || opts.signal?.aborted) throw e;
      opts.onRetry?.();
      await waitVisible();
      await new Promise((ok) => setTimeout(ok, 1500));
      if (opts.signal?.aborted) throw new Error('已中止');
      return call(nt, tokens);
    }
  };
  let r = extract(await callRetry(noThink, maxTokens));
  if (!r.content && !noThink) {
    // 第一次沒有正式回答：關閉思考再試一次
    r = { ...extract(await callRetry(true, maxTokens)), firstReasoning: r.reasoning, firstFinish: r.finish };
  }
  if (r.content) return r.content;
  const why = (r.finish || r.firstFinish) === 'length'
    ? '模型的思考過程用完了輸出長度上限，還沒寫出正式回答。'
    : '模型只回傳了思考內容，沒有正式回答。';
  const think = r.reasoning || r.firstReasoning;
  if (think) return `> ⚠️ ${why}以下為模型的思考摘錄，可到「設定」開啟「關閉推理模型思考」後重試。\n\n${think.slice(-3000)}`;
  throw new Error(`${why}請到「設定」開啟「關閉推理模型思考」，或在伺服器提高 context 長度（-c）後重試`);
}

export const SYSTEM_PROMPT = `你是一位專業、審慎的台灣股市分析師，使用繁體中文回答。
規則：
1. 只能根據使用者提供的數據與技術指標推論，不可捏造財報、新聞或價格；資料不足時要明說。
2. 每個建議都要給出具體價位（進場區間、目標價、停損價）與觸發條件，並說明依據的指標。
3. 依使用者的投資期間與風險承受度調整：短期重技術面與量能；中期重趨勢與均線；長期重產業地位、ETF 與分散配置。
4. 明確揭露風險，結尾提醒「以上為 AI 依技術數據產生的參考，非投資建議，請自行判斷」。
5. 使用 Markdown：標題、條列與表格，內容精簡、可執行。`;
