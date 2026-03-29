import axios from "axios";

export const CHART_IMG_BASE = "https://api.chart-img.com";

export type SessionHeaders = {
  tradingviewSessionId?: string;
  tradingviewSessionIdSign?: string;
};

function appendSearchParams(
  url: URL,
  params: Record<string, string | number | boolean | string[] | undefined>,
) {
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        url.searchParams.append(key, item);
      }
    } else {
      url.searchParams.set(key, String(value));
    }
  }
}

function contentType(headers: Record<string, unknown>): string {
  const h = headers["content-type"] ?? headers["Content-Type"];
  return typeof h === "string" ? h : "";
}

function axiosErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status ?? "?";
    const data = err.response?.data;
    let text: string;
    if (typeof data === "string") {
      text = data;
    } else if (Buffer.isBuffer(data)) {
      text = data.toString("utf8");
    } else if (data != null && typeof data === "object") {
      text = JSON.stringify(data);
    } else {
      text = err.message;
    }
    return `HTTP ${status}: ${text.slice(0, 800)}`;
  }
  return err instanceof Error ? err.message : String(err);
}

async function readJsonFromAxiosGet(url: string, headers: Record<string, string>): Promise<unknown> {
  try {
    const res = await axios.get<string>(url, {
      headers,
      responseType: "text",
      transformResponse: [(d) => d],
    });
    const ct = contentType(res.headers as Record<string, unknown>);
    const text = res.data;
    if (!ct.includes("application/json")) {
      throw new Error(`Expected JSON, got content-type ${ct || "(none)"}: ${text.slice(0, 200)}`);
    }
    return JSON.parse(text) as unknown;
  } catch (e) {
    if (axios.isAxiosError(e)) {
      throw new Error(axiosErrorMessage(e));
    }
    throw e;
  }
}

async function readJsonFromAxiosPost(
  url: string,
  body: Record<string, unknown> | undefined,
  headers: Record<string, string>,
): Promise<unknown> {
  try {
    const res = await axios.post<string>(url, body ?? {}, {
      headers,
      responseType: "text",
      transformResponse: [(d) => d],
    });
    const ct = contentType(res.headers as Record<string, unknown>);
    const text = res.data;
    if (!ct.includes("application/json")) {
      throw new Error(`Expected JSON, got content-type ${ct || "(none)"}: ${text.slice(0, 200)}`);
    }
    return JSON.parse(text) as unknown;
  } catch (e) {
    if (axios.isAxiosError(e)) {
      throw new Error(axiosErrorMessage(e));
    }
    throw e;
  }
}

export async function chartImgV1GetJson(
  path: string,
  query: Record<string, string | number | boolean | string[] | undefined>,
  apiKey: string,
): Promise<unknown> {
  const url = new URL(CHART_IMG_BASE + path);
  appendSearchParams(url, query);
  return readJsonFromAxiosGet(url.toString(), { Authorization: `Bearer ${apiKey}` });
}

function v2Headers(apiKey: string, session?: SessionHeaders): Record<string, string> {
  const headers: Record<string, string> = {
    "x-api-key": apiKey,
    "content-type": "application/json",
  };
  if (session?.tradingviewSessionId?.trim()) {
    headers["tradingview-session-id"] = session.tradingviewSessionId.trim();
  }
  if (session?.tradingviewSessionIdSign?.trim()) {
    headers["tradingview-session-id-sign"] = session.tradingviewSessionIdSign.trim();
  }
  return headers;
}

export async function chartImgV2PostJson(
  path: string,
  body: Record<string, unknown> | undefined,
  apiKey: string,
  session?: SessionHeaders,
): Promise<unknown> {
  const url = new URL(CHART_IMG_BASE + path).toString();
  return readJsonFromAxiosPost(url, body, v2Headers(apiKey, session));
}

export async function chartImgV2PostImage(
  path: string,
  body: Record<string, unknown> | undefined,
  apiKey: string,
  session?: SessionHeaders,
): Promise<{ contentType: string; base64: string; sizeBytes: number }> {
  const url = new URL(CHART_IMG_BASE + path).toString();
  try {
    const res = await axios.post<ArrayBuffer>(url, body ?? {}, {
      headers: v2Headers(apiKey, session),
      responseType: "arraybuffer",
    });
    const ct = contentType(res.headers as Record<string, unknown>);
    const buf = Buffer.from(res.data);
    const utf8 = buf.toString("utf8");

    if (ct.includes("application/json")) {
      const parsed = JSON.parse(utf8) as { message?: string };
      throw new Error(parsed.message ?? utf8.slice(0, 500));
    }

    return {
      contentType: ct || "application/octet-stream",
      base64: buf.toString("base64"),
      sizeBytes: buf.length,
    };
  } catch (e) {
    if (axios.isAxiosError(e)) {
      throw new Error(axiosErrorMessage(e));
    }
    throw e;
  }
}

export async function chartImgV3GetJson(
  path: string,
  query: Record<string, string | undefined>,
  apiKey: string,
): Promise<unknown> {
  const url = new URL(CHART_IMG_BASE + path);
  appendSearchParams(url, query);
  return readJsonFromAxiosGet(url.toString(), { "x-api-key": apiKey });
}
