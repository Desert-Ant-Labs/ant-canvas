#!/usr/bin/env node
/**
 * Lightweight zero-dependency MCP stdio server for @desert-ant/ant-canvas.
 * Exposes `validate_canvas` and `render_report` so Swarm, Claude Code, Codex,
 * and other MCP clients can validate charts and compile offline HTML reports.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { compileDocument, validateViz } from "../dist/ant-canvas.esm.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = resolve(ROOT, "dist");
const CSS_TEXT = readFileSync(resolve(DIST, "ant-canvas.css"), "utf8");
const RUNTIME_JS = readFileSync(resolve(DIST, "ant-canvas.runtime.iife.js"), "utf8");

const SERVER_INFO = {
  name: "ant-canvas",
  version: "0.2.0",
};

const TOOLS = [
  {
    name: "validate_canvas",
    description:
      "Validate a fenced ant-canvas block (kpi, bar, column, line, area, scatter, donut, stack, table, callout, grid) and return line-numbered diagnostics.",
    inputSchema: {
      type: "object",
      properties: {
        source: {
          type: "string",
          description: "Inner body of a ```canvas block (without the triple backticks).",
        },
      },
      required: ["source"],
    },
  },
  {
    name: "render_report",
    description:
      "Validate all ```canvas blocks in a Markdown document and compile it into a single standalone offline HTML report with zero external CDN dependencies.",
    inputSchema: {
      type: "object",
      properties: {
        markdown: {
          type: "string",
          description: "Markdown document with optional YAML frontmatter and ```canvas blocks.",
        },
        output_path: {
          type: "string",
          description: "Optional file path to write the compiled .html file.",
        },
        theme: {
          type: "object",
          description: "Optional theme override (preset, accent, font, mono, bg, surface, ink, radius, footer).",
        },
      },
      required: ["markdown"],
    },
  },
];

function extractFencedCanvasBlocks(markdown) {
  const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;
  let isCanvas = false;
  let startLine = 0;
  let buf = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!inFence) {
      const m = trimmed.match(/^(`{3,}|~{3,})\s*([a-zA-Z0-9_-]*)/);
      if (m) {
        inFence = true;
        fenceChar = m[1][0];
        fenceLen = m[1].length;
        const lang = m[2].toLowerCase();
        isCanvas = lang === "canvas" || lang === "viz" || lang === "chart";
        startLine = i + 2;
        buf = [];
      }
    } else if (trimmed.length >= fenceLen && [...trimmed].every((c) => c === fenceChar)) {
      if (isCanvas) blocks.push({ startLine, source: buf.join("\n") });
      inFence = false;
      isCanvas = false;
      buf = [];
    } else if (isCanvas) {
      buf.push(lines[i]);
    }
  }
  return blocks;
}

function send(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function handleCall(name, args = {}) {
  if (name === "validate_canvas") {
    const res = validateViz(String(args.source ?? ""));
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            res.valid
              ? {
                  valid: true,
                  type: res.spec.type,
                  title: res.spec.title,
                  rows: res.spec.rows.length,
                  issues: res.issues,
                }
              : { valid: false, issues: res.issues },
            null,
            2
          ),
        },
      ],
      isError: !res.valid,
    };
  }

  if (name === "render_report") {
    const md = String(args.markdown ?? "");
    const blocks = extractFencedCanvasBlocks(md);
    const errors = [];
    for (let i = 0; i < blocks.length; i++) {
      const res = validateViz(blocks[i].source);
      if (!res.valid) {
        for (const issue of res.issues) {
          errors.push({
            block: i + 1,
            line: blocks[i].startLine + Math.max(0, (issue.line || 1) - 1),
            severity: issue.severity,
            message: issue.message,
          });
        }
      }
    }
    if (errors.length > 0) {
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: false, errors }, null, 2) }],
        isError: true,
      };
    }

    const html = compileDocument(md, {
      cssText: CSS_TEXT,
      runtimeJs: RUNTIME_JS,
      themeCascade: args.theme && typeof args.theme === "object" ? [args.theme] : [],
    });

    const bytes = Buffer.byteLength(html, "utf8");
    if (typeof args.output_path === "string" && args.output_path.trim()) {
      const outPath = resolve(args.output_path.trim());
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, html, "utf8");
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ ok: true, output_path: outPath, bytes, canvas_blocks: blocks.length }, null, 2),
          },
        ],
      };
    }

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ ok: true, bytes, canvas_blocks: blocks.length, html }, null, 2),
        },
      ],
    };
  }

  return {
    content: [{ type: "text", text: `Unknown tool: ${name}` }],
    isError: true,
  };
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = req;
  if (method === "notifications/initialized" || id === undefined) return;

  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    });
  } else if (method === "tools/list") {
    send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
  } else if (method === "tools/call") {
    const result = handleCall(params?.name, params?.arguments);
    send({ jsonrpc: "2.0", id, result });
  } else {
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
});
