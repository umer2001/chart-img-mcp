import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { ChartImgMcpConfig } from "./config.js";
import {
  chartImgV1GetJson,
  chartImgV2PostImage,
  chartImgV2PostJson,
  chartImgV3GetJson,
  type SessionHeaders,
} from "./http.js";

/** CHART-IMG v2 minimums (see doc.chart-img.com). */
const MIN_CHART_WIDTH = 400;
const MIN_CHART_HEIGHT = 300;

type DimensionClamp = { dimension: "width" | "height"; from: number; to: number };

/**
 * Clamps width/height so requests stay within plan limits (avoids HTTP 403 "Exceed Max Usage Resolution").
 * Mutates a shallow copy of `body`.
 */
function clampV2ChartBody(
  body: Record<string, unknown> | undefined,
  limits: { maxWidth: number; maxHeight: number },
): { body: Record<string, unknown> | undefined; clamps: DimensionClamp[] } {
  if (!body || typeof body !== "object") {
    return { body, clamps: [] };
  }
  const out: Record<string, unknown> = { ...body };
  const clamps: DimensionClamp[] = [];

  const w = out.width;
  if (typeof w === "number" && Number.isFinite(w)) {
    const to = Math.min(limits.maxWidth, Math.max(MIN_CHART_WIDTH, Math.round(w)));
    if (to !== w) {
      clamps.push({ dimension: "width", from: w, to });
    }
    out.width = to;
  }

  const h = out.height;
  if (typeof h === "number" && Number.isFinite(h)) {
    const to = Math.min(limits.maxHeight, Math.max(MIN_CHART_HEIGHT, Math.round(h)));
    if (to !== h) {
      clamps.push({ dimension: "height", from: h, to });
    }
    out.height = to;
  }

  return { body: out, clamps };
}

/** Adds `_chartimgMcp.dimensionClamps` when width/height were adjusted (helps agents debug 403s). */
function mergeClampMeta(data: unknown, clamps: DimensionClamp[]): unknown {
  if (clamps.length === 0) return data;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return { ...(data as Record<string, unknown>), _chartimgMcp: { dimensionClamps: clamps } };
  }
  return { value: data, _chartimgMcp: { dimensionClamps: clamps } };
}

function ok(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function err(message: string) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify({ ok: false, error: message }) }],
    isError: true as const,
  };
}

function wrap<T>(fn: () => Promise<T>): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
  return fn()
    .then((data) => ok(data))
    .catch((e: unknown) => err(e instanceof Error ? e.message : String(e)));
}

const sessionFields = {
  tradingviewSessionId: z
    .string()
    .optional()
    .describe("Optional TradingView cookie `sessionid` for subscription data (v2)."),
  tradingviewSessionIdSign: z
    .string()
    .optional()
    .describe("Optional TradingView cookie `sessionid_sign` — use with tradingviewSessionId."),
};

function sessionFromInput(input: {
  tradingviewSessionId?: string;
  tradingviewSessionIdSign?: string;
}): SessionHeaders | undefined {
  if (!input.tradingviewSessionId?.trim() && !input.tradingviewSessionIdSign?.trim()) {
    return undefined;
  }
  return {
    tradingviewSessionId: input.tradingviewSessionId,
    tradingviewSessionIdSign: input.tradingviewSessionIdSign,
  };
}

const v1MiniStorageSchema = z.object({
  symbol: z.string().optional().describe("TradingView symbol, e.g. BINANCE:BTCUSDT"),
  interval: z.string().optional().describe("Mini chart intervals: 1D, 1M, 3M, 1Y, 5Y, ALL"),
  theme: z.enum(["light", "dark"]).optional(),
  width: z.number().int().optional(),
  height: z.number().int().optional(),
  format: z.enum(["png", "jpeg"]).optional(),
  watermark: z.string().optional(),
  watermarkSize: z.number().int().optional(),
  watermarkOpacity: z.number().optional(),
});

const v1AdvancedStorageSchema = z.object({
  symbol: z.string().optional(),
  interval: z.string().optional().describe("e.g. 1m, 5m, 1h, 4h, 1D — exchange dependent"),
  theme: z.enum(["light", "dark"]).optional(),
  studies: z.array(z.string()).optional().describe('Indicators, e.g. ["RSI","MACD","EMA:12"]'),
  timezone: z.string().optional(),
  width: z.number().int().optional(),
  height: z.number().int().optional(),
  format: z.enum(["png", "jpeg"]).optional(),
  style: z
    .enum(["bar", "candle", "line", "area", "heikinAshi", "hollowCandle"])
    .optional(),
  range: z.string().optional().describe("Overrides interval: 1D, 5D, 1M, ..."),
  logo: z.boolean().optional(),
  watermark: z.string().optional(),
  watermarkSize: z.number().int().optional(),
  watermarkOpacity: z.number().optional(),
});

const v2BodySchema = z.object({
  body: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      "JSON body for POST /v2/tradingview/advanced-chart. Doc: https://doc.chart-img.com — Example (Binance USDT perp + volume): {\"symbol\":\"BINANCE:BTCUSDT.P\",\"interval\":\"5m\",\"studies\":[{\"name\":\"Volume\"}]}. Width/height are **auto-clamped** to CHART_IMG_MAX_WIDTH/HEIGHT (default 800×600) to avoid HTTP 403.",
    ),
  ...sessionFields,
});

const v2LayoutSchema = z.object({
  layoutId: z.string().describe("TradingView shared layout id from the chart URL."),
  body: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      "Optional overrides: symbol, interval, width, height, format, etc. Width/height are auto-clamped like other v2 chart tools.",
    ),
  ...sessionFields,
});

const v3ExchangeSymbolsSchema = z.object({
  exchangeId: z
    .string()
    .describe("Lowercase exchange id in the URL path, e.g. binance → GET .../exchange/binance"),
  symbol: z.string().optional().describe("Filter by symbol substring"),
  type: z.string().optional().describe("Filter: spot, swap, futures, index, ..."),
});

const snapshotSchema = z.object({
  symbol: z
    .string()
    .min(1)
    .describe(
      "Full TradingView symbol. Examples: BINANCE:BTCUSDT.P (Binance USDT-M perpetual), BINANCE:BTCUSDT (spot), BYBIT:BTCUSDT.P.",
    ),
  interval: z.string().optional().default("5m").describe("e.g. 1m, 5m, 15m, 1h, 4h, 1D"),
  theme: z.enum(["light", "dark"]).optional().default("dark"),
  style: z
    .enum(["bar", "candle", "line", "area", "heikinAshi", "hollowCandle", "baseline", "hiLo", "column"])
    .optional()
    .default("candle"),
  format: z.enum(["png", "jpeg"]).optional().default("png"),
  includeVolume: z.boolean().optional().default(true),
  width: z.number().int().optional().describe("Image width; defaults to max allowed (see CHART_IMG_MAX_WIDTH)"),
  height: z.number().int().optional().describe("Image height; defaults to max allowed (see CHART_IMG_MAX_HEIGHT)"),
  extraStudies: z
    .array(z.record(z.string(), z.unknown()))
    .optional()
    .describe('Extra v2 study objects after Volume, e.g. {"name":"MACD"}'),
  ...sessionFields,
});

function buildV1Query(
  parsed: z.infer<typeof v1MiniStorageSchema> | z.infer<typeof v1AdvancedStorageSchema>,
): Record<string, string | number | boolean | string[] | undefined> {
  const out: Record<string, string | number | boolean | string[] | undefined> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (v === undefined) continue;
    out[k] = v;
  }
  return out;
}

export function registerChartImgTools(server: McpServer, config: ChartImgMcpConfig) {
  if (!config.hasApiKey || !config.apiKey) {
    server.registerTool(
      "chartimg_tools_disabled",
      {
        description:
          "CHART-IMG tools are disabled until CHART_IMG_API_KEY is set (see https://doc.chart-img.com/#introduction).",
        inputSchema: {},
      },
      async () =>
        ok({
          ok: true,
          message:
            "Set CHART_IMG_API_KEY in the environment to enable chart-img snapshot and exchange tools.",
        }),
    );
    return;
  }

  const key = config.apiKey;
  const limits = { maxWidth: config.maxChartWidth, maxHeight: config.maxChartHeight };

  server.registerTool(
    "chartimg_v1_mini_chart_storage",
    {
      description:
        "CHART-IMG v1: save a TradingView **mini** chart to public storage; returns JSON with `url` (see GET /v1/tradingview/mini-chart/storage).",
      inputSchema: v1MiniStorageSchema.shape,
    },
    async (raw) =>
      wrap(async () => {
        const parsed = v1MiniStorageSchema.parse(raw);
        return chartImgV1GetJson("/v1/tradingview/mini-chart/storage", buildV1Query(parsed), key);
      }),
  );

  server.registerTool(
    "chartimg_v1_advanced_chart_storage",
    {
      description:
        "CHART-IMG v1: save an **advanced** chart to public storage; returns JSON with `url` (GET /v1/tradingview/advanced-chart/storage).",
      inputSchema: v1AdvancedStorageSchema.shape,
    },
    async (raw) =>
      wrap(async () => {
        const parsed = v1AdvancedStorageSchema.parse(raw);
        return chartImgV1GetJson("/v1/tradingview/advanced-chart/storage", buildV1Query(parsed), key);
      }),
  );

  server.registerTool(
    "chartimg_snapshot",
    {
      description:
        "**Preferred for agents:** one-call TradingView snapshot (v2 advanced → storage). Supply a full `symbol` (e.g. BINANCE:BTCUSDT.P for Binance perp). Defaults: interval 5m, dark theme, candles, Volume on, size = max allowed (800×600 unless CHART_IMG_MAX_* set). Width/height are clamped automatically.",
      inputSchema: snapshotSchema.shape,
    },
    async (raw) =>
      wrap(async () => {
        const parsed = snapshotSchema.parse(raw);
        const studies: Record<string, unknown>[] = [];
        if (parsed.includeVolume) {
          studies.push({ name: "Volume" });
        }
        if (parsed.extraStudies?.length) {
          studies.push(...parsed.extraStudies);
        }
        const body: Record<string, unknown> = {
          symbol: parsed.symbol.trim(),
          interval: parsed.interval,
          theme: parsed.theme,
          style: parsed.style,
          format: parsed.format,
          width: parsed.width ?? limits.maxWidth,
          height: parsed.height ?? limits.maxHeight,
        };
        if (studies.length > 0) {
          body.studies = studies;
        }
        const { body: clampedBody, clamps } = clampV2ChartBody(body, limits);
        const data = await chartImgV2PostJson(
          "/v2/tradingview/advanced-chart/storage",
          clampedBody,
          key,
          sessionFromInput(parsed),
        );
        return mergeClampMeta(data, clamps);
      }),
  );

  server.registerTool(
    "chartimg_v2_advanced_chart_storage",
    {
      description:
        "CHART-IMG v2: POST advanced chart to **storage**; returns JSON with hosted image URL (POST /v2/tradingview/advanced-chart/storage). Prefer `chartimg_snapshot` for common cases. Width/height in `body` are auto-clamped.",
      inputSchema: v2BodySchema.shape,
    },
    async (raw) =>
      wrap(async () => {
        const parsed = v2BodySchema.parse(raw);
        const { body: clampedBody, clamps } = clampV2ChartBody(
          parsed.body as Record<string, unknown> | undefined,
          limits,
        );
        const data = await chartImgV2PostJson(
          "/v2/tradingview/advanced-chart/storage",
          clampedBody,
          key,
          sessionFromInput(parsed),
        );
        return mergeClampMeta(data, clamps);
      }),
  );

  server.registerTool(
    "chartimg_v2_advanced_chart_image",
    {
      description:
        "CHART-IMG v2: POST advanced chart and return **base64** image data (POST /v2/tradingview/advanced-chart). Responses can be large; prefer storage tools. Width/height in `body` are auto-clamped.",
      inputSchema: v2BodySchema.shape,
    },
    async (raw) =>
      wrap(async () => {
        const parsed = v2BodySchema.parse(raw);
        const { body: clampedBody, clamps } = clampV2ChartBody(
          parsed.body as Record<string, unknown> | undefined,
          limits,
        );
        const img = await chartImgV2PostImage(
          "/v2/tradingview/advanced-chart",
          clampedBody,
          key,
          sessionFromInput(parsed),
        );
        return mergeClampMeta(
          {
            contentType: img.contentType,
            sizeBytes: img.sizeBytes,
            base64: img.base64,
          },
          clamps,
        );
      }),
  );

  server.registerTool(
    "chartimg_v2_layout_chart_storage",
    {
      description:
        "CHART-IMG v2: render a **shared** TradingView layout to storage (POST /v2/tradingview/layout-chart/storage/{layoutId}). Layout must be shared unless session cookies are provided. Width/height in `body` are auto-clamped.",
      inputSchema: v2LayoutSchema.shape,
    },
    async (raw) =>
      wrap(async () => {
        const parsed = v2LayoutSchema.parse(raw);
        const id = encodeURIComponent(parsed.layoutId.trim());
        const { body: clampedBody, clamps } = clampV2ChartBody(
          parsed.body as Record<string, unknown> | undefined,
          limits,
        );
        const data = await chartImgV2PostJson(
          `/v2/tradingview/layout-chart/storage/${id}`,
          clampedBody,
          key,
          sessionFromInput(parsed),
        );
        return mergeClampMeta(data, clamps);
      }),
  );

  server.registerTool(
    "chartimg_v2_layout_chart_image",
    {
      description:
        "CHART-IMG v2: POST shared layout chart image as **base64** (POST /v2/tradingview/layout-chart/{layoutId}). Prefer storage variant. Width/height in `body` are auto-clamped.",
      inputSchema: v2LayoutSchema.shape,
    },
    async (raw) =>
      wrap(async () => {
        const parsed = v2LayoutSchema.parse(raw);
        const id = encodeURIComponent(parsed.layoutId.trim());
        const { body: clampedBody, clamps } = clampV2ChartBody(
          parsed.body as Record<string, unknown> | undefined,
          limits,
        );
        const img = await chartImgV2PostImage(
          `/v2/tradingview/layout-chart/${id}`,
          clampedBody,
          key,
          sessionFromInput(parsed),
        );
        return mergeClampMeta(
          {
            contentType: img.contentType,
            sizeBytes: img.sizeBytes,
            base64: img.base64,
          },
          clamps,
        );
      }),
  );

  server.registerTool(
    "chartimg_v3_exchange_list",
    {
      description: "CHART-IMG v3: list TradingView exchange ids (GET /v3/tradingview/exchange/list).",
      inputSchema: {},
    },
    async () => wrap(() => chartImgV3GetJson("/v3/tradingview/exchange/list", {}, key)),
  );

  server.registerTool(
    "chartimg_v3_exchange_symbols",
    {
      description:
        "CHART-IMG v3: symbols for an exchange (GET /v3/tradingview/exchange/{exchangeId}). **Note:** `payload` may be empty (plan or API); do not rely on it to discover symbols — use TradingView / CHART-IMG docs (e.g. BINANCE:BTCUSDT.P for Binance USDT perpetual).",
      inputSchema: v3ExchangeSymbolsSchema.shape,
    },
    async (raw) =>
      wrap(async () => {
        const parsed = v3ExchangeSymbolsSchema.parse(raw);
        const ex = encodeURIComponent(parsed.exchangeId.trim().toLowerCase());
        const query: Record<string, string | undefined> = {};
        if (parsed.symbol?.trim()) query.symbol = parsed.symbol.trim();
        if (parsed.type?.trim()) query.type = parsed.type.trim();
        return chartImgV3GetJson(`/v3/tradingview/exchange/${ex}`, query, key);
      }),
  );
}
