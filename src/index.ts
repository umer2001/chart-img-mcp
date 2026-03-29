#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { loadConfig } from "./config.js";
import { registerChartImgResources } from "./resources.js";
import { registerChartImgTools } from "./tools.js";

async function main() {
  const config = loadConfig();

  const server = new McpServer({
    name: "chart-img-mcp",
    version: "0.1.0",
  });

  registerChartImgResources(server);
  registerChartImgTools(server, config);

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
