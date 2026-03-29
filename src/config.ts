import "dotenv/config";

/** CHART-IMG enforces per-plan max resolution; many plans cap at 800×600 (403 if exceeded). */
const DEFAULT_MAX_WIDTH = 800;
const DEFAULT_MAX_HEIGHT = 600;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw == null || raw.trim() === "") return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export type ChartImgMcpConfig = {
  apiKey: string | undefined;
  hasApiKey: boolean;
  /** Upper bound for chart width/height before POST (avoids Exceed Max Usage Resolution). */
  maxChartWidth: number;
  maxChartHeight: number;
};

export function loadConfig(): ChartImgMcpConfig {
  const apiKey = process.env.CHART_IMG_API_KEY?.trim();
  return {
    apiKey,
    hasApiKey: Boolean(apiKey),
    maxChartWidth: parsePositiveInt(process.env.CHART_IMG_MAX_WIDTH, DEFAULT_MAX_WIDTH),
    maxChartHeight: parsePositiveInt(process.env.CHART_IMG_MAX_HEIGHT, DEFAULT_MAX_HEIGHT),
  };
}
