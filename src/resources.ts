import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Curated excerpts aligned with https://doc.chart-img.com — not a full mirror. */
const QUICK_REFERENCE = `# CHART-IMG — agent quick reference

Canonical documentation: [CHART-IMG API](https://doc.chart-img.com/#introduction)

## Base URL

\`https://api.chart-img.com\`

## Authentication (this MCP sets headers for you)

| API | Header |
|-----|--------|
| v1 | \`Authorization: Bearer <key>\` |
| v2 / v3 | \`x-api-key: <key>\` |

## Resolution limits (chart width × height)

From [Request limit → Resolution limit](https://doc.chart-img.com/#resolution-limit):

| Plan | Max width | Max height |
|------|-----------|------------|
| BASIC | 800 | 600 |
| PRO | 1920 | 1080 |
| MEGA | 1920 | 1600 |
| ULTRA / ENTERPRISE | 2048 | 1920 |

This MCP defaults \`CHART_IMG_MAX_WIDTH\` / \`CHART_IMG_MAX_HEIGHT\` to **800 × 600** so BASIC plans avoid \`403 Exceed Max Usage Resolution\`. Raise env vars if your plan allows larger snapshots.

## Storage TTL (hosted PNG URLs)

See [Storage limit](https://doc.chart-img.com/#storage-limit) — e.g. BASIC ~14 days; higher tiers longer.

## TradingView symbols

Format: \`EXCHANGE:SYMBOL\`. Examples:

- Binance spot (doc table): \`BINANCE:BTCUSDT\`
- Many perpetual / swap venues use a \`.P\` suffix on TradingView (e.g. \`BINANCE:BTCUSDT.P\` for USDT-M perp — verify in TradingView if a snapshot looks like the wrong market)

Prefer tool **\`chartimg_snapshot\`** when you only need symbol + interval + optional volume.

## API v3 exchange symbols

[TradingView Snapshot v3](https://doc.chart-img.com/#tradingview-snapshot-v3) notes v3 is still evolving. **\`payload\` may be null or empty**; do not rely on it for symbol discovery. Use TradingView / the symbol tables in the official doc when v3 returns no rows.

## Common errors

- \`Exceed Max Usage Resolution Limit\` → reduce width/height or increase \`CHART_IMG_MAX_*\` to match your plan.
- \`Exceed Max Usage Parameter Limit (N)\` → fewer \`studies[]\` / \`drawings[]\` (limit depends on plan — [Parameter limit](https://doc.chart-img.com/#parameter-limit)).
- \`Invalid Symbol\` / \`must be a valid tradingview EXCHANGE:SYMBOL\` → fix \`symbol\` format.

## v2 advanced chart body (minimal)

\`\`\`json
{
  "symbol": "BINANCE:BTCUSDT.P",
  "interval": "5m",
  "theme": "dark",
  "studies": [{ "name": "Volume" }]
}
\`\`\`

Intervals include \`1m\`, \`2m\`, \`3m\`, \`5m\`, \`15m\`, \`30m\`, \`45m\`, \`1h\`, \`2h\`, \`3h\`, \`4h\`, \`6h\`, \`8h\`, \`12h\`, \`1D\`, \`2D\`, \`3D\`, \`1W\`, \`1M\`, … (exchange-dependent; see v2 docs).
`;

export function registerChartImgResources(server: McpServer): void {
  const uri = "chart-img://docs/quick-reference";
  server.resource(
    "chart_img_docs_quick_reference",
    uri,
    {
      description:
        "Curated CHART-IMG notes for AI agents: auth, resolution/storage limits, symbols, v3 caveats, common errors. Full manual: https://doc.chart-img.com/#introduction",
      mimeType: "text/markdown",
    },
    async (url) => ({
      contents: [
        {
          uri: url.href,
          mimeType: "text/markdown",
          text: QUICK_REFERENCE,
        },
      ],
    }),
  );
}
