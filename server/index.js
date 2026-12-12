#!/usr/bin/env node
// AudioSlice MCP server.
//
// Talks to a locally running AudioSlice over its localhost HTTP control API.
// Makes no outbound network calls of any kind: the user documentation is vendored
// into docs/ at build time by sync-docs.mjs and read from disk, so this behaves
// identically with or without an internet connection - which matters at a venue.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir, platform } from "node:os";

import { AudioSliceClient, currentTool } from "./client.js";
import { stemIndex, streamId, stemName, msToAlpha, STEMS, STREAMS } from "./stems.js";
import {
  formatStatus,
  formatSignals,
  formatActivity,
  formatOutputs,
  formatDocHits,
  formatMidiDevices,
  formatMidiBindings,
  formatLicense,
  formatLicenseResult,
  formatAccount,
  formatUpdates,
  LICENSING_OFF,
  NO_LICENSE_YET,
} from "./format.js";
import { searchDocs, readDoc, pageList, docsAvailable } from "./docs.js";
import { TOOLS, PROMPTS } from "./descriptions.js";

// descriptions.js is prose, so the lists that have to stay in step with the code -
// stem names, stream names, the vendored doc pages - appear there as tokens rather
// than as text somebody has to remember to update. Filled in here, once, at
// registration.
const FILL = {
  "{{STEMS}}": () => STEMS.join(", "),
  "{{STREAMS}}": () => Object.keys(STREAMS).join(", "),
  "{{DOC_PAGES}}": () => pageList().join(", "),
};
function fill(s) {
  let out = String(s);
  for (const [token, value] of Object.entries(FILL)) {
    if (out.includes(token)) out = out.split(token).join(value());
  }
  return out;
}
// Applied to every description at registration, so a token can never reach a model
// unresolved no matter which entry it was written into.
// Enumerating the valid values in the schema, rather than only naming them in prose,
// lets a client reject a bad stem or page before it reaches AudioSlice and shows a
// model the whole set without it having to parse a sentence.
const DOC_PAGE = pageList().length ? z.enum(pageList()) : z.string();

const T = new Proxy(TOOLS, {
  get(target, name) {
    const t = target[name];
    if (!t) throw new Error(`No description entry for tool "${String(name)}"`);
    return {
      title: t.title,
      description: fill(t.description),
      args: new Proxy(t.args || {}, {
        get(a, k) {
          if (!(k in a)) throw new Error(`No description for ${String(name)}.${String(k)}`);
          return fill(a[k]);
        },
      }),
    };
  },
});

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = JSON.parse(readFileSync(join(HERE, "..", "package.json"), "utf8"));

const client = new AudioSliceClient();
const text = (s) => ({ content: [{ type: "text", text: s }] });
const fail = (e) => ({ content: [{ type: "text", text: `Error: ${e.message}` }], isError: true });

// --- token persistence ------------------------------------------------------
// A token pasted into the conversation has to outlive this process, or every
// new conversation asks again.
function tokenPath() {
  const base =
    platform() === "darwin"
      ? join(homedir(), "Library", "Application Support", "AudioSlice")
      : platform() === "win32"
        ? join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "AudioSlice")
        : join(homedir(), ".config", "AudioSlice");
  return join(base, "mcp-token.json");
}
try {
  if (!client.token) {
    client.setToken(JSON.parse(readFileSync(tokenPath(), "utf8")).token);
  }
} catch {
  /* no stored token yet */
}

const server = new McpServer({ name: "audioslice", version: PKG.version });

// Run every tool handler with its name in scope, so client.js can tell AudioSlice
// which tool made each request.
{
  const register = server.registerTool.bind(server);
  server.registerTool = (name, config, handler) =>
    register(name, config, (...args) => currentTool.run(name, () => handler(...args)));
}

// --- read tools -------------------------------------------------------------

server.registerTool(
  "get_status",
  {
    title: T.get_status.title,
    description: T.get_status.description,
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => {
    try {
      return text(formatStatus(await client.get("/state")));
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "get_blackout",
  {
    title: T.get_blackout.title,
    description: T.get_blackout.description,
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => {
    try {
      const res = await client.get("/blackout");
      return text(
        res.blackout
          ? "Blackout is ON: all OSC output is silenced."
          : "Blackout is OFF: outputs are transmitting normally."
      );
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "analyze_audio",
  {
    title: T.analyze_audio.title,
    description: T.analyze_audio.description,
    inputSchema: {
      window_ms: z
        .number()
        .int()
        .positive()
        .optional()
        .describe(T.analyze_audio.args.window_ms),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ window_ms }) => {
    try {
      const q = window_ms ? `?window_ms=${window_ms}` : "";
      return text(formatSignals(await client.get(`/signals${q}`)));
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "list_outputs",
  {
    title: T.list_outputs.title,
    description: T.list_outputs.description,
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => {
    try {
      const r = await client.get("/outputs");
      // With no outputs the app sends {"outputs": null}: that's an empty list, not a reason to
      // read the whole reply as the outputs (whose one value, null, would then throw).
      return text(formatOutputs(r && "outputs" in r ? r.outputs : r));
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "describe_modulator",
  {
    title: T.describe_modulator.title,
    description: T.describe_modulator.description,
    inputSchema: {
      output_id: z.number().int().describe(T.describe_modulator.args.output_id),
      modulator_id: z.number().int().describe(T.describe_modulator.args.modulator_id),
      window_ms: z.number().int().positive().optional().describe(T.describe_modulator.args.window_ms),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ output_id, modulator_id, window_ms }) => {
    try {
      const q = window_ms ? `?window_ms=${window_ms}` : "";
      const act = await client.get(`/outputs/${output_id}/modulators/${modulator_id}/activity${q}`);
      return text(formatActivity(act, `${output_id}/${modulator_id}`));
    } catch (e) {
      return fail(e);
    }
  }
);

// --- documentation ----------------------------------------------------------
// The product docs, vendored from the docs site at build time. get_api_schema
// below answers "what is this field"; these answer "how does this work" and
// "how do I wire it to Resolume" - which the field reference cannot.

server.registerTool(
  "search_docs",
  {
    title: T.search_docs.title,
    description: T.search_docs.description,
    inputSchema: {
      query: z.string().describe(T.search_docs.args.query),
      max_results: z
        .number()
        .int()
        .min(1)
        .max(10)
        .optional()
        .describe(T.search_docs.args.max_results),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ query, max_results }) => {
    if (!docsAvailable) {
      return fail(new Error(
        "The bundled documentation is missing from this install. The other tools are unaffected."
      ));
    }
    return text(formatDocHits(searchDocs(query, max_results || 5), query));
  }
);

server.registerTool(
  "read_doc",
  {
    title: T.read_doc.title,
    description: T.read_doc.description,
    inputSchema: {
      page: DOC_PAGE.describe(T.read_doc.args.page),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ page }) => {
    if (!docsAvailable) {
      return fail(new Error(
        "The bundled documentation is missing from this install. The other tools are unaffected."
      ));
    }
    const doc = readDoc(page);
    if (!doc) {
      return fail(new Error(`No page "${page}". Available: ${pageList().join(", ")}.`));
    }
    return text(doc.body);
  }
);

server.registerTool(
  "get_api_schema",
  {
    title: T.get_api_schema.title,
    description: T.get_api_schema.description,
    inputSchema: {
      section: z
        .enum(["modulator", "output", "settings", "tempo", "midi", "signalSummary", "statistics", "all"])
        .optional()
        .describe(T.get_api_schema.args.section),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ section }) => {
    try {
      const doc = await client.get("/schema");
      const want = section || "modulator";
      const f = doc.fields || {};
      const out = want === "all" ? f : { [want]: f[want] };
      return text(JSON.stringify(out, null, 2));
    } catch (e) {
      return fail(e);
    }
  }
);

// --- write tools ------------------------------------------------------------
// All of these go through client.write(), which serialises and paces them.
// Each mutation briefly parks AudioSlice's output thread, so a burst of edits
// would interrupt OSC repeatedly.

server.registerTool(
  "create_osc_output",
  {
    title: T.create_osc_output.title,
    description: T.create_osc_output.description,
    inputSchema: {
      name: z.string().describe(T.create_osc_output.args.name),
      ip: z.string().default("127.0.0.1").describe(T.create_osc_output.args.ip),
      port: z.number().int().min(1).max(65535).describe(T.create_osc_output.args.port),
      send_interval_ms: z
        .number()
        .int()
        .min(1)
        .max(1000)
        .optional()
        .describe(T.create_osc_output.args.send_interval_ms),
      ws_mirror: z.boolean().optional().describe(T.create_osc_output.args.ws_mirror),
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  async ({ name, ip, port, send_interval_ms, ws_mirror }) => {
    try {
      const body = {
        protocol: 0,
        name,
        ipAddress: ip,
        port,
        sendInterval: send_interval_ms ?? 11,
      };
      if (ws_mirror !== undefined) body.wsMirror = ws_mirror;
      const r = await client.write("POST", "/outputs", body);
      let reply = `Created output "${name}" -> ${ip}:${port} with id ${r.id}.`;
      if (ws_mirror) reply += " " + await describeMirror();
      return text(reply);
    } catch (e) {
      return fail(e);
    }
  }
);

// One line on where the WebSocket mirror is and whether it is listening.
async function describeMirror() {
  const ws = (await client.get("/state")).websocket;
  if (!ws) return "This AudioSlice has no WebSocket mirror (update AudioSlice).";
  if (ws.running) {
    return `Mirrored to WebSocket: web pages connect to ${ws.url} ` +
      `(${ws.clients} connected now, ${ws.mirroredOutputs} output(s) mirrored).`;
  }
  if (ws.mirroredOutputs > 0) {
    return `Mirroring is on, but the WebSocket server is not listening on ${ws.url}` +
      (ws.error ? `: ${ws.error}` : "") +
      ". Another program may be using that port; set_websocket_settings can move it to another one.";
  }
  return "No output is mirrored now, so the WebSocket server is off.";
}

server.registerTool(
  "set_websocket_mirror",
  {
    title: T.set_websocket_mirror.title,
    description: T.set_websocket_mirror.description,
    inputSchema: {
      output_id: z.number().int().describe(T.set_websocket_mirror.args.output_id),
      enabled: z.boolean().describe(T.set_websocket_mirror.args.enabled),
    },
    annotations: { readOnlyHint: false, openWorldHint: false, idempotentHint: true },
  },
  async ({ output_id, enabled }) => {
    try {
      await client.write("PATCH", `/outputs/${output_id}`, { wsMirror: enabled });
      const state = await client.get("/state");
      const out = state.outputs?.[String(output_id)];
      if (out && out.wsMirror === undefined) {
        throw new Error("this AudioSlice does not support the WebSocket mirror - update AudioSlice");
      }
      return text(
        `${enabled ? "Mirroring" : "Stopped mirroring"} output ${output_id} to WebSocket. ` +
        await describeMirror()
      );
    } catch (e) {
      return fail(e);
    }
  }
);

// The mirror's port and allowed origins, as AudioSlice holds them.
async function mirrorSettings() {
  const s = await client.get("/settings");
  if (s.wsPort === undefined || !Array.isArray(s.allowedOrigins)) {
    throw new Error("this AudioSlice does not support the WebSocket mirror - update AudioSlice");
  }
  return { port: s.wsPort, origins: s.allowedOrigins };
}

// AudioSlice trims each origin and drops a trailing slash (a paste from the address bar).
// Doing the same here finds an entry again however it was typed.
const normOrigin = (o) => String(o).trim().replace(/\/+$/, "");
const sameOrigin = (a, b) => normOrigin(a).toLowerCase() === normOrigin(b).toLowerCase();
const listHas = (list, o) => list.some((x) => sameOrigin(x, o));
// scheme://host[:port], no path; host and port may carry the * wildcards AudioSlice matches.
const ORIGIN_SHAPE = /^[a-z][a-z0-9+.-]*:\/\/[^/\s]+$/i;
const MAX_ORIGINS = 64; // AudioSlice keeps no more than this
// The first macOS 2.0.5 build read exactly this list as a pre-release default and replaced it
// with the current defaults, so there a removal that would leave just these two does not stick.
const OLD_DEFAULT_ORIGINS = ["http://localhost:*", "http://127.0.0.1:*"];

server.registerTool(
  "set_websocket_settings",
  {
    title: T.set_websocket_settings.title,
    description: T.set_websocket_settings.description,
    inputSchema: {
      port: z.number().int().min(1024).max(65535).optional().describe(T.set_websocket_settings.args.port),
      add_origins: z
        .array(z.string().min(1).max(256))
        .max(MAX_ORIGINS)
        .optional()
        .describe(T.set_websocket_settings.args.add_origins),
      remove_origins: z
        .array(z.string().min(1).max(256))
        .max(MAX_ORIGINS)
        .optional()
        .describe(T.set_websocket_settings.args.remove_origins),
    },
    annotations: { readOnlyHint: false, openWorldHint: false, idempotentHint: true },
  },
  async ({ port, add_origins, remove_origins }) => {
    try {
      const before = await mirrorSettings();
      const add = (add_origins || []).map(normOrigin);
      const remove = (remove_origins || []).map(normOrigin);
      const bad = add.filter((o) => !ORIGIN_SHAPE.test(o));
      if (bad.length) {
        throw new Error(
          `not an origin: ${bad.join(", ")}. An origin is scheme://host with an optional port and ` +
          `no path, e.g. https://example.com, http://localhost:5173 or http://localhost:*`
        );
      }

      const origins = before.origins.filter((o) => !listHas(remove, o));
      for (const o of add) if (!listHas(origins, o)) origins.push(o);
      if (origins.length > MAX_ORIGINS) {
        throw new Error(`AudioSlice keeps at most ${MAX_ORIGINS} allowed origins; this would make ${origins.length}`);
      }

      const body = {};
      if (port !== undefined && port !== before.port) body.wsPort = port;
      if (origins.length !== before.origins.length || origins.some((o, i) => o !== before.origins[i])) {
        body.allowedOrigins = origins;
      }
      if (Object.keys(body).length) await client.write("PUT", "/settings", body);

      // Report what AudioSlice holds now, not what was asked for.
      const after = await mirrorSettings();
      const lines = [];
      if (after.port !== before.port) {
        lines.push(`Port moved from ${before.port} to ${after.port}: pages connect to ws://127.0.0.1:${after.port} now.`);
      } else {
        if (port !== undefined && port !== after.port) lines.push(`AudioSlice did not take port ${port}.`);
        lines.push(`Port: ${after.port} (ws://127.0.0.1:${after.port}).`);
      }
      const added = after.origins.filter((o) => !listHas(before.origins, o));
      const removed = before.origins.filter((o) => !listHas(after.origins, o));
      const kept = remove.filter((r) => listHas(before.origins, r) && listHas(after.origins, r));
      const notListed = remove.filter((r) => !listHas(before.origins, r));
      if (added.length) lines.push(`Now allowed: ${added.join(", ")}.`);
      if (removed.length) lines.push(`No longer allowed: ${removed.join(", ")}.`);
      if (kept.length) {
        const oldDefault = origins.length === OLD_DEFAULT_ORIGINS.length &&
          OLD_DEFAULT_ORIGINS.every((o) => listHas(origins, o));
        lines.push(
          `AudioSlice kept ${kept.join(", ")} on the list` +
          (oldDefault
            ? ": it reads a list of exactly http://localhost:* and http://127.0.0.1:* as an old saved " +
              "default and restores the current defaults. Keep another entry on the list to remove it."
            : ".")
        );
      }
      if (notListed.length) lines.push(`Not on the list, so nothing to remove: ${notListed.join(", ")}.`);
      lines.push(
        after.origins.length
          ? `Allowed origins: ${after.origins.join(", ")}.`
          : "Allowed origins: none, so no web page can connect (native apps and scripts still can)."
      );
      lines.push(await describeMirror());
      return text(lines.join("\n"));
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "create_modulator",
  {
    title: T.create_modulator.title,
    description: T.create_modulator.description,
    inputSchema: {
      output_id: z.number().int().describe(T.create_modulator.args.output_id),
      osc_path: z.string().describe(T.create_modulator.args.osc_path),
      stem: z.enum(STEMS).optional().describe(T.create_modulator.args.stem),
      expression: z.string().max(511).optional().describe(T.create_modulator.args.expression),
      output_type: z.enum(["float", "integer"]).optional().describe(T.create_modulator.args.output_type),
      stream: z
        .enum(Object.keys(STREAMS))
        .optional()
        .describe(T.create_modulator.args.stream),
      name: z.string().optional().describe(T.create_modulator.args.name),
      range_min: z.number().min(-10000).max(10000).optional().describe(T.create_modulator.args.range_min),
      range_max: z.number().min(-10000).max(10000).optional().describe(T.create_modulator.args.range_max),
      smoothing_ms: z
        .number()
        .min(0)
        .max(10000)
        .optional()
        .describe(T.create_modulator.args.smoothing_ms),
      threshold: z
        .number()
        .min(0)
        .max(1)
        .optional()
        .describe(T.create_modulator.args.threshold),
      fire_every_beats: z
        .number()
        .int()
        .min(1)
        .max(256)
        .optional()
        .describe(T.create_modulator.args.fire_every_beats),
      fire_first: z
        .boolean()
        .optional()
        .describe(T.create_modulator.args.fire_first),
      beat_offset_frames: z
        .number()
        .int()
        .min(0)
        .max(64)
        .optional()
        .describe(T.create_modulator.args.beat_offset_frames),
      switch_mode: z
        .boolean()
        .optional()
        .describe(T.create_modulator.args.switch_mode),
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  async (a) => {
    try {
      if ((a.expression === undefined) === (a.stem === undefined)) {
        return fail(new Error("Provide exactly one of stem or expression."));
      }
      if (a.expression !== undefined &&
          ["stream", "range_min", "range_max", "smoothing_ms", "threshold", "fire_every_beats",
            "fire_first", "beat_offset_frames", "switch_mode"].some((key) => a[key] !== undefined)) {
        return fail(new Error("Expression modulators do not use stem shaping settings."));
      }
      const body = {
        path: a.osc_path,
        sourceIndex: a.expression === undefined ? stemIndex(a.stem) : 15,
        stemMode: a.stream ? streamId(a.stream) : 1,
        enabled: true,
      };
      if (a.expression !== undefined) body.expression = a.expression;
      if (a.output_type !== undefined) body.outputType = a.output_type === "integer" ? 1 : 0;
      if (a.name) body.name = a.name;
      if (a.range_min !== undefined) body.rangeMin = a.range_min;
      if (a.range_max !== undefined) body.rangeMax = a.range_max;
      if (a.smoothing_ms !== undefined) body.alpha = msToAlpha(a.smoothing_ms);
      if (a.threshold !== undefined) body.envThreshold = a.threshold;
      if (a.fire_every_beats !== undefined) body.beatModulo = a.fire_every_beats;
      if (a.fire_first !== undefined) body.beatCountOffset = a.fire_first ? 1 : 0;
      if (a.beat_offset_frames !== undefined) body.beatPhaseOffsetFrames = a.beat_offset_frames;
      if (a.switch_mode !== undefined) body.switchMode = a.switch_mode;

      const r = await client.write("POST", `/outputs/${a.output_id}/modulators`, body);
      const sourceName = a.expression === undefined ? stemName(body.sourceIndex) : "expression";
      return text(
        `Created modulator ${r.id} on output ${a.output_id}: ${sourceName} -> ${a.osc_path}. ` +
        `Verify it with describe_modulator(${a.output_id}, ${r.id}).`
      );
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "update_modulator",
  {
    title: T.update_modulator.title,
    description: T.update_modulator.description,
    inputSchema: {
      output_id: z.number().int().describe(T.update_modulator.args.output_id),
      modulator_id: z.number().int().describe(T.update_modulator.args.modulator_id),
      osc_path: z.string().optional().describe(T.update_modulator.args.osc_path),
      enabled: z.boolean().optional().describe(T.update_modulator.args.enabled),
      stem: z.enum(STEMS).optional().describe(T.update_modulator.args.stem),
      expression: z.string().max(511).optional().describe(T.update_modulator.args.expression),
      output_type: z.enum(["float", "integer"]).optional().describe(T.update_modulator.args.output_type),
      stream: z.enum(Object.keys(STREAMS)).optional().describe(T.update_modulator.args.stream),
      range_min: z.number().min(-10000).max(10000).optional().describe(T.update_modulator.args.range_min),
      range_max: z.number().min(-10000).max(10000).optional().describe(T.update_modulator.args.range_max),
      smoothing_ms: z.number().min(0).max(10000).optional().describe(T.update_modulator.args.smoothing_ms),
      threshold: z.number().min(0).max(1).optional().describe(T.update_modulator.args.threshold),
      fire_every_beats: z.number().int().min(1).max(256).optional().describe(T.update_modulator.args.fire_every_beats),
      fire_first: z.boolean().optional().describe(T.update_modulator.args.fire_first),
      beat_offset_frames: z.number().int().min(0).max(64).optional().describe(T.update_modulator.args.beat_offset_frames),
      switch_mode: z.boolean().optional().describe(T.update_modulator.args.switch_mode),
      invert: z.boolean().optional().describe(T.update_modulator.args.invert),
    },
    annotations: { readOnlyHint: false, openWorldHint: false, idempotentHint: true },
  },
  async (a) => {
    try {
      if (a.expression !== undefined && a.stem !== undefined) {
        return fail(new Error("Provide expression without stem when selecting expression mode."));
      }
      if (a.expression !== undefined &&
          ["stream", "range_min", "range_max", "smoothing_ms", "threshold", "fire_every_beats",
            "fire_first", "beat_offset_frames", "switch_mode", "invert"].some((key) => a[key] !== undefined)) {
        return fail(new Error("Expression modulators do not use stem shaping settings."));
      }
      const body = {};
      if (a.osc_path !== undefined) body.path = a.osc_path;
      if (a.enabled !== undefined) body.enabled = a.enabled;
      if (a.stem !== undefined) body.sourceIndex = stemIndex(a.stem);
      if (a.expression !== undefined) {
        body.sourceIndex = 15;
        body.expression = a.expression;
      }
      if (a.output_type !== undefined) body.outputType = a.output_type === "integer" ? 1 : 0;
      if (a.stream !== undefined) body.stemMode = streamId(a.stream);
      if (a.range_min !== undefined) body.rangeMin = a.range_min;
      if (a.range_max !== undefined) body.rangeMax = a.range_max;
      if (a.smoothing_ms !== undefined) body.alpha = msToAlpha(a.smoothing_ms);
      if (a.threshold !== undefined) body.envThreshold = a.threshold;
      if (a.fire_every_beats !== undefined) body.beatModulo = a.fire_every_beats;
      if (a.fire_first !== undefined) body.beatCountOffset = a.fire_first ? 1 : 0;
      if (a.beat_offset_frames !== undefined) body.beatPhaseOffsetFrames = a.beat_offset_frames;
      if (a.switch_mode !== undefined) body.switchMode = a.switch_mode;
      if (a.invert !== undefined) body.invert = a.invert;

      if (Object.keys(body).length === 0) return text("Nothing to change - no fields were supplied.");
      await client.write("PATCH", `/outputs/${a.output_id}/modulators/${a.modulator_id}`, body);
      return text(`Updated modulator ${a.modulator_id}: ${Object.keys(body).join(", ")}.`);
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "delete_modulator",
  {
    title: T.delete_modulator.title,
    description: T.delete_modulator.description,
    inputSchema: {
      output_id: z.number().int().describe(T.delete_modulator.args.output_id),
      modulator_id: z.number().int().describe(T.delete_modulator.args.modulator_id),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
      idempotentHint: true,
    },
  },
  async ({ output_id, modulator_id }) => {
    try {
      await client.write("DELETE", `/outputs/${output_id}/modulators/${modulator_id}`);
      return text(`Deleted modulator ${modulator_id} from output ${output_id}.`);
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "delete_output",
  {
    title: T.delete_output.title,
    description: T.delete_output.description,
    inputSchema: { output_id: z.number().int().describe(T.delete_output.args.output_id) },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
      idempotentHint: true,
    },
  },
  async ({ output_id }) => {
    try {
      await client.write("DELETE", `/outputs/${output_id}`);
      return text(`Deleted output ${output_id} and all of its modulators.`);
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "set_tempo",
  {
    title: T.set_tempo.title,
    description: T.set_tempo.description,
    inputSchema: {
      clock: z
        .enum(["none", "tracker", "metronome", "ableton_link", "osc"])
        .optional()
        .describe(T.set_tempo.args.clock),
      metronome_bpm: z.number().min(20).max(300).optional().describe(T.set_tempo.args.metronome_bpm),
      beats_per_bar: z.number().int().min(2).max(8).optional().describe(T.set_tempo.args.beats_per_bar),
      disable_downbeat_detection: z.boolean().optional().describe(T.set_tempo.args.disable_downbeat_detection),
      tempo_bias: z
        .enum(["neutral", "prefer_slower", "prefer_faster"])
        .optional()
        .describe(T.set_tempo.args.tempo_bias),
      responsiveness: z.number().min(0).max(1).optional().describe(T.set_tempo.args.responsiveness),
    },
    annotations: { readOnlyHint: false, openWorldHint: false, idempotentHint: true },
  },
  async (a) => {
    try {
      const CLOCK = { none: 1, tracker: 2, metronome: 3, ableton_link: 4, osc: 5 };
      const BIAS = { neutral: 1, prefer_slower: 2, prefer_faster: 3 };
      const body = {};
      if (a.clock) body.clockSource = CLOCK[a.clock];
      if (a.metronome_bpm !== undefined) body.metronomeTempo = a.metronome_bpm;
      if (a.beats_per_bar !== undefined) body.beatsPerBar = a.beats_per_bar;
      if (a.disable_downbeat_detection !== undefined) body.disableDownbeatDetection = a.disable_downbeat_detection;
      if (a.tempo_bias) body.tempoBias = BIAS[a.tempo_bias];
      if (a.responsiveness !== undefined) body.responsiveness = a.responsiveness;
      if (Object.keys(body).length === 0) return text("Nothing to change - no fields were supplied.");
      await client.write("PUT", "/tempo", body);
      const applied = await client.get("/tempo");
      return text(`Tempo settings updated: ${Object.keys(body).map((key) => `${key}=${JSON.stringify(applied[key])}`).join(", ")}.`);
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "list_audio_devices",
  {
    title: T.list_audio_devices.title,
    description: T.list_audio_devices.description,
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => {
    try {
      const d = await client.get("/devices");
      const c = d.current || {};
      const lines = [
        `Currently open: ${c.inputDevice || "(none)"} via ${c.type || "?"} ` +
        `at ${c.sampleRate}Hz, buffer ${c.bufferSize}${c.open ? "" : " (NOT OPEN)"}`,
        ``,
        `Available inputs:`,
      ];
      for (const t of d.deviceTypes || []) {
        for (const name of t.inputDevices || []) {
          lines.push(`  ${name}${name === c.inputDevice ? "   <- current" : ""}  [${t.type}]`);
        }
      }
      return text(lines.join("\n"));
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "select_audio_device",
  {
    title: T.select_audio_device.title,
    description: T.select_audio_device.description,
    inputSchema: {
      name: z.string().describe(T.select_audio_device.args.name),
      type: z.string().optional().describe(T.select_audio_device.args.type),
    },
    annotations: { readOnlyHint: false, openWorldHint: false, idempotentHint: true },
  },
  async ({ name, type }) => {
    try {
      await client.write("PUT", "/devices", { name, type: type || "" });
      return text(
        `Switched input to "${name}". Check get_status to confirm the level has come up - ` +
        `if it has not, that device is open but silent.`
      );
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "tap_tempo",
  {
    title: T.tap_tempo.title,
    description: T.tap_tempo.description,
    inputSchema: {},
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  async () => {
    try {
      await client.write("POST", "/tempo/tap");
      return text("Beat grid restarted. All 'fire every n beats' cycles now count from this moment.");
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "reset_model",
  {
    title: T.reset_model.title,
    description: T.reset_model.description,
    inputSchema: {},
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  async () => {
    try {
      await client.write("POST", "/model/reset");
      return text(
        "Beat tracker reset. Tracking re-locks from the audio that follows - give it a bar or two, " +
        "then check get_status."
      );
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "set_blackout",
  {
    title: T.set_blackout.title,
    description: T.set_blackout.description,
    inputSchema: {
      enabled: z.boolean().describe(T.set_blackout.args.enabled),
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  async ({ enabled }) => {
    try {
      const res = await client.write("PUT", "/blackout", { enabled });
      return text(
        res.blackout
          ? "Blackout enabled. All output destinations are now silenced."
          : "Blackout disabled. Output transmission resumed."
      );
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "set_midi_enabled",
  {
    title: T.set_midi_enabled.title,
    description: T.set_midi_enabled.description,
    inputSchema: {
      enabled: z.boolean().describe(T.set_midi_enabled.args.enabled),
    },
    annotations: { readOnlyHint: false, openWorldHint: false, idempotentHint: true },
  },
  async ({ enabled }) => {
    try {
      const res = await client.write("PUT", "/midi", { enabled });
      if (!res.enabled) {
        return text("MIDI control disabled.");
      }
      const dev = res.deviceName ? `"${res.deviceName}"` : "(no device selected)";
      return text(
        `MIDI control enabled on ${dev}${res.running ? " (listening)" : " (device not currently open)"}.`
      );
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "list_midi_devices",
  {
    title: T.list_midi_devices.title,
    description: T.list_midi_devices.description,
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => {
    try {
      return text(formatMidiDevices(await client.get("/midi")));
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "select_midi_device",
  {
    title: T.select_midi_device.title,
    description: T.select_midi_device.description,
    inputSchema: {
      name: z.string().min(1).optional().describe(T.select_midi_device.args.name),
      identifier: z.string().min(1).optional().describe(T.select_midi_device.args.identifier),
    },
    annotations: { readOnlyHint: false, openWorldHint: false, idempotentHint: true },
  },
  async ({ name, identifier }) => {
    try {
      if (!name && !identifier) {
        return fail(new Error("Supply at least one of \"name\" or \"identifier\" from list_midi_devices."));
      }
      const body = {};
      if (name !== undefined) body.deviceName = name;
      if (identifier !== undefined) body.deviceIdentifier = identifier;
      const res = await client.write("PUT", "/midi", body);
      return text(
        `Selected MIDI device "${res.deviceName || name || identifier}"` +
        (res.enabled
          ? res.running
            ? " (MIDI control enabled and listening)."
            : " (MIDI control enabled, but device could not be opened)."
          : " (MIDI control is currently disabled - call set_midi_enabled(true) to start listening).")
      );
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "get_midi_bindings",
  {
    title: T.get_midi_bindings.title,
    description: T.get_midi_bindings.description,
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => {
    try {
      return text(formatMidiBindings(await client.get("/midi")));
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "set_midi_binding",
  {
    title: T.set_midi_binding.title,
    description: T.set_midi_binding.description,
    inputSchema: {
      function: z.string().min(1).describe(T.set_midi_binding.args.function),
      channel: z.number().int().min(1).max(16).optional().describe(T.set_midi_binding.args.channel),
      note: z
        .union([z.number().int().min(0).max(127), z.string().min(1)])
        .optional()
        .describe(T.set_midi_binding.args.note),
      cc: z.number().int().min(0).max(127).optional().describe(T.set_midi_binding.args.cc),
      clear: z.boolean().optional().describe(T.set_midi_binding.args.clear),
    },
    annotations: { readOnlyHint: false, openWorldHint: false, idempotentHint: true },
  },
  async ({ function: fnKey, channel, note, cc, clear }) => {
    try {
      const entry = {};
      if (clear === true) {
        if (note !== undefined || cc !== undefined) {
          return fail(new Error("Do not combine clear=true with note or cc."));
        }
        entry.clear = true;
      } else {
        if (note !== undefined && cc !== undefined) {
          return fail(new Error("Specify either \"note\" or \"cc\", not both."));
        }
        if (note === undefined && cc === undefined && channel === undefined) {
          return fail(new Error("Specify \"note\" (0..127 or e.g. \"C4\"), \"cc\" (0..127), or \"clear\": true."));
        }
        if (channel !== undefined) entry.channel = channel;
        if (note !== undefined) entry.note = note;
        if (cc !== undefined) entry.cc = cc;
      }

      const res = await client.write("PUT", "/midi", {
        functions: { [fnKey]: entry },
      });
      const updated = res.functions?.[fnKey];
      if (!updated || !updated.assigned) {
        return text(`Cleared MIDI binding for ${fnKey}.`);
      }
      const triggerDesc = updated.isCC
        ? `CC ${updated.number}`
        : `${updated.noteName || updated.label} (note ${updated.number})`;
      return text(
        `Bound ${fnKey} ("${updated.name}") to MIDI Channel ${updated.channel}, ${triggerDesc}.`
      );
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "play_file",
  {
    title: T.play_file.title,
    description: T.play_file.description,
    inputSchema: {
      path: z.string().min(1).describe(T.play_file.args.path),
      mute: z.boolean().optional().describe(T.play_file.args.mute),
      start_s: z.number().min(0).optional().describe(T.play_file.args.start_s),
      end_s: z.number().positive().optional().describe(T.play_file.args.end_s),
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  async ({ path, mute, start_s, end_s }) => {
    try {
      const body = { path, mute: mute === true };
      if (start_s !== undefined) body.start_s = start_s;
      if (end_s !== undefined) body.end_s = end_s;
      await client.write("POST", "/player/play", body);
      return text(
        `Playing ${path}${mute ? " (muted)" : ""} as AudioSlice's input. Live input resumes when it ` +
        `ends or on stop_file. Give tracking a bar or two, then check get_status.`
      );
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "stop_file",
  {
    title: T.stop_file.title,
    description: T.stop_file.description,
    inputSchema: {},
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  async () => {
    try {
      await client.write("POST", "/player/stop");
      return text("File playback stopped; AudioSlice is back on its live input.");
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "list_patches",
  {
    title: T.list_patches.title,
    description: T.list_patches.description,
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => {
    try {
      const d = await client.get("/patches");
      const names = d.patches || [];
      return text(names.length ? `Saved patches:\n  ${names.join("\n  ")}` : "No saved patches yet.");
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "save_patch",
  {
    title: T.save_patch.title,
    description: T.save_patch.description,
    inputSchema: {
      name: z
        .string()
        .describe(T.save_patch.args.name),
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      idempotentHint: true,
      destructiveHint: true,
    },
  },
  async ({ name }) => {
    try {
      await client.write("POST", `/patches/${encodeURIComponent(name)}`);
      return text(`Saved the current configuration as "${name}".`);
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "load_patch",
  {
    title: T.load_patch.title,
    description: T.load_patch.description,
    inputSchema: { name: z.string().describe("Patch name from list_patches.") },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
      idempotentHint: true,
    },
  },
  async ({ name }) => {
    try {
      await client.write("POST", `/patches/${encodeURIComponent(name)}/load`);
      return text(`Loaded patch "${name}". The previous configuration has been replaced.`);
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "set_audioslice_token",
  {
    title: T.set_audioslice_token.title,
    description: T.set_audioslice_token.description,
    inputSchema: { token: z.string().describe("The token from AudioSlice > Advanced settings.") },
    annotations: { readOnlyHint: false, openWorldHint: false, idempotentHint: true },
  },
  async ({ token }) => {
    try {
      client.setToken(token);
      const p = tokenPath();
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, JSON.stringify({ token }), { mode: 0o600 });
      await client.get("/health");
      return text("Token saved and verified - AudioSlice is reachable.");
    } catch (e) {
      return fail(new Error(`Token saved, but AudioSlice still is not reachable: ${e.message}`));
    }
  }
);

// --- license (VJ Lab Cloud) -------------------------------------------------
// AudioSlice answers these itself; for account, updates and refresh it asks VJ Lab's server,
// waiting up to 10s, so they get a longer timeout than local calls. It answers 409 when
// licensing is off in this run, 502 when it could not reach VJ Lab, and 404 when the running
// version predates licensing.

const LICENSE_TIMEOUT_MS = 15000;
const PLATFORM = { darwin: "macos", win32: "windows", linux: "linux" }[platform()] || platform();

function licenseFail(e) {
  if (e.status === 409) return text(LICENSING_OFF);
  if (e.status === 404) {
    return fail(new Error("This version of AudioSlice does not report its license. Updating AudioSlice adds it."));
  }
  if (e.status === 502 || e.status === 422) {
    let message = "";
    try {
      message = JSON.parse(e.body).error;
    } catch {
      /* not JSON */
    }
    return fail(new Error(message || e.message));
  }
  return fail(e);
}

server.registerTool(
  "get_license_status",
  {
    title: T.get_license_status.title,
    description: T.get_license_status.description,
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async () => {
    try {
      return text(formatLicense(await client.get("/license")));
    } catch (e) {
      return licenseFail(e);
    }
  }
);

server.registerTool(
  "get_account",
  {
    title: T.get_account.title,
    description: T.get_account.description,
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async () => {
    try {
      const lic = await client.get("/license");
      if (lic.state === "unmanaged") return text(LICENSING_OFF);
      if (lic.state === "none") return text(NO_LICENSE_YET);
      return text(formatAccount(await client.get("/license/account", LICENSE_TIMEOUT_MS), lic));
    } catch (e) {
      return licenseFail(e);
    }
  }
);

server.registerTool(
  "check_for_updates",
  {
    title: T.check_for_updates.title,
    description: T.check_for_updates.description,
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async () => {
    try {
      const lic = await client.get("/license");
      if (lic.state === "unmanaged") return text(LICENSING_OFF);
      if (lic.state === "none") return text(NO_LICENSE_YET);
      const acc = await client.get("/license/account", LICENSE_TIMEOUT_MS);
      return text(formatUpdates(acc, lic, PLATFORM));
    } catch (e) {
      return licenseFail(e);
    }
  }
);

server.registerTool(
  "refresh_license",
  {
    title: T.refresh_license.title,
    description: T.refresh_license.description,
    inputSchema: {},
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  async () => {
    try {
      // Not queued with the engine writes (client.write): it parks no output thread.
      return text(formatLicenseResult(await client.request("POST", "/license/refresh", {}, LICENSE_TIMEOUT_MS)));
    } catch (e) {
      return licenseFail(e);
    }
  }
);

// --- prompts ----------------------------------------------------------------
// These appear as clickable starters in the client, which is what makes this
// approachable for someone who does not already know what to ask.

server.registerPrompt(
  "what_can_i_do",
  {
    title: PROMPTS.what_can_i_do.title,
    description: PROMPTS.what_can_i_do.description,
  },
  () => ({
    messages: [{
      role: "user",
      content: {
        type: "text",
        text:
          "Check AudioSlice's status, then analyse what is currently playing. Tell me which stems " +
          "have strong, usable signal and which are too quiet or too static to be worth using. " +
          "Then suggest two or three concrete things I could drive with them, saying which stem " +
          "and stream you would use for each and why. Consult the bundled documentation with " +
          "search_docs for what each stream is suited to, rather than assuming - it carries a " +
          "source-by-signal matrix and notes on which stems extract reliably.",
      },
    }],
  })
);

server.registerPrompt(
  "setup_beat_lighting",
  {
    title: PROMPTS.setup_beat_lighting.title,
    description: PROMPTS.setup_beat_lighting.description,
  },
  () => ({
    messages: [{
      role: "user",
      content: {
        type: "text",
        text:
          "Help me set up beat-synced triggers. First check the status and confirm the tempo looks " +
          "right. Ask me what I am sending to and on which address, then create the modulators. " +
          "If we end up with several firing on the same beat, stagger them a frame apart so their " +
          "packets do not all leave at once. Verify each one is actually firing when we are done. " +
          "If I want the triggers shaped over time rather than firing instantaneously, read the " +
          "envelope-creator documentation with read_doc before setting the envelope up.",
      },
    }],
  })
);

server.registerPrompt(
  "debug_no_output",
  {
    title: PROMPTS.debug_no_output.title,
    description: PROMPTS.debug_no_output.description,
  },
  () => ({
    messages: [{
      role: "user",
      content: {
        type: "text",
        text:
          "My OSC receiver is not showing anything. Work out where the problem is. Check whether " +
          "AudioSlice is running and hearing audio, whether it is actually transmitting and to " +
          "where, and whether each modulator is producing a signal and has an OSC path set. Then " +
          "tell me specifically which link in the chain is broken rather than listing everything " +
          "you checked. If it turns out to be something the receiving application has to be told " +
          "to do, check the documentation for that application with search_docs - Resolume, " +
          "TouchDesigner and Synesthesia each need OSC input enabled in their own way.",
      },
    }],
  })
);

server.registerPrompt(
  "review_setup",
  {
    title: PROMPTS.review_setup.title,
    description: PROMPTS.review_setup.description,
  },
  () => ({
    messages: [{
      role: "user",
      content: {
        type: "text",
        text:
          "Review my current AudioSlice configuration. List what is set up, then flag anything " +
          "wrong or wasteful: modulators with no OSC path, ones that are not producing any signal, " +
          "stems that are silent, streams selected that the stem does not carry, or several " +
          "modulators fighting over the same OSC address. Be specific about what to change.",
      },
    }],
  })
);

// Worth its own starter now that the integration guides ship with the server:
// getting OSC into Resolume or TouchDesigner is where people get stuck, and it is
// the one part of the chain AudioSlice cannot inspect for them.
server.registerPrompt(
  "connect_visuals_app",
  {
    title: PROMPTS.connect_visuals_app.title,
    description: PROMPTS.connect_visuals_app.description,
  },
  () => ({
    messages: [{
      role: "user",
      content: {
        type: "text",
        text:
          "Help me get AudioSlice driving my visuals application. Ask me which one I am using, " +
          "then read its setup guide with read_doc and follow it - the receiving side usually has " +
          "to be told to listen for OSC before anything arrives, and each application does that " +
          "differently. Create the output and a modulator or two to prove the link works, then " +
          "verify they are actually firing. Tell me what I need to do on the receiving end, since " +
          "you cannot do that part for me.",
      },
    }],
  })
);

// --- go ---------------------------------------------------------------------
const transport = new StdioServerTransport();
await server.connect(transport);
