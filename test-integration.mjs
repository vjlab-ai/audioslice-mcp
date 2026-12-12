// Integration test: exercises every tool and every declared argument against a
// running AudioSlice, then puts the configuration back.
//
// Run via ./run_build.sh --run-tests, or directly with `node mcp/test-integration.mjs`.
// AUDIOSLICE_MCP_SERVER names the server to test (a server/index.js); run_build.sh
// points it at the bundle the app ships, unpacked. The default is this folder's server.
//
// The argument matrix is derived from the schemas the server actually declares
// rather than hand-listed, so adding an argument without testing it fails this
// suite instead of going unnoticed. That is the whole point: the tools are the
// contract, and an untested argument is an untested contract.
//
// Exit codes:  0 pass   1 failures   2 skipped (AudioSlice not reachable)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { request } from "node:http";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { AudioSliceClient } from "./server/client.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRATCH_PATCH = "integration test backup";
// A short file in the repo, played muted so the test makes no sound.
const TEST_WAV = join(HERE, "..", "tests", "model_test.wav");
const SCRATCH_OSC_PATH = "/integration/test";
const http = new AudioSliceClient();

const SERVER = process.env.AUDIOSLICE_MCP_SERVER || join(HERE, "server", "index.js");
console.log(`MCP server under test: ${SERVER}`);
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [SERVER],
});
const client = new Client({ name: "integration", version: "0" });
await client.connect(transport);

const tools = (await client.listTools()).tools;
const prompts = (await client.listPrompts()).prompts;
const schemaOf = Object.fromEntries(tools.map((t) => [t.name, t.inputSchema?.properties || {}]));

const results = [];
const exercised = new Set(); // "tool.arg" pairs actually sent

function record(label, ok, detail = "") {
  results.push({ label, ok, detail });
  process.stdout.write(`${ok ? "  PASS  " : "  FAIL  "}${label}\n`);
  if (!ok && detail) process.stdout.write(`          ${detail.split("\n")[0]}\n`);
}

/** Call a tool and record the outcome. `expect: "error"` inverts the check. */
async function call(name, args = {}, { expect = "ok", label } = {}) {
  for (const k of Object.keys(args)) exercised.add(`${name}.${k}`);
  const shown = label || `${name}(${Object.keys(args).join(", ") || "-"})`;
  let r, threw = null;
  try {
    r = await client.callTool({ name, arguments: args });
  } catch (e) {
    // A schema rejection surfaces as a thrown protocol error rather than isError.
    threw = e;
  }
  const failed = threw !== null || r?.isError === true;
  const body = threw ? String(threw.message) : r.content.map((c) => c.text).join("\n");
  record(shown, expect === "error" ? failed : !failed, body);
  return body;
}

// ---------------------------------------------------------------------------
// Preflight: a machine with no AudioSlice running is a skip, not a failure.
// ---------------------------------------------------------------------------
const probe = await client.callTool({ name: "get_status", arguments: {} });
if (probe.isError) {
  console.log("\nSKIPPED: AudioSlice is not reachable.");
  console.log(probe.content.map((c) => c.text).join("\n").split("\n")[0]);
  await client.close();
  process.exit(2);
}

console.log(`\nMCP integration test — ${tools.length} tools, ${prompts.length} prompts\n`);

let outputId = null;
let wsOutputId = null;
let modId = null;
let restored = false;
let origBlackout = false;
let origMidi = null;
let origWsSettings = null;

// A WebSocket upgrade with a chosen Origin header, as a browser sends it (Node's global
// WebSocket cannot set one). Resolves to the status: 101 accepted, 403 origin refused, 0 none.
function wsHandshake(url, origin) {
  return new Promise((resolve) => {
    const u = new URL(url.replace(/^ws:/, "http:"));
    const headers = {
      Connection: "Upgrade",
      Upgrade: "websocket",
      "Sec-WebSocket-Version": "13",
      "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
    };
    if (origin) headers.Origin = origin;
    const req = request({ host: u.hostname, port: u.port, path: "/", headers });
    req.setTimeout(3000, () => { req.destroy(); resolve(0); });
    req.on("upgrade", (_res, socket) => { socket.destroy(); resolve(101); });
    req.on("response", (res) => { res.resume(); resolve(res.statusCode); });
    req.on("error", () => resolve(0));
    req.end();
  });
}

// A port nothing on this machine is listening on right now.
function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

try {
  // --- read-only ------------------------------------------------------------
  console.log("read-only");
  await call("get_status");
  await call("analyze_audio");
  await call("analyze_audio", { window_ms: 2000 });
  await call("list_outputs");
  await call("list_patches");
  await call("list_audio_devices");
  const blackoutStatus = await call("get_blackout");
  origBlackout = blackoutStatus.includes("Blackout is ON");
  origMidi = await http.get("/midi");
  await call("list_midi_devices");
  await call("get_midi_bindings");

  // Licensing. A Debug build has licensing off (each tool says so); with a license, the last
  // three have AudioSlice ask VJ Lab, so they need the internet.
  const license = await http.get("/license");
  const lic = await call("get_license_status");
  record("get_license_status names the license state",
    license.state === "unmanaged" ? /Licensing is off/.test(lic) : /OSC output:/.test(lic), lic);
  await call("get_account");
  await call("check_for_updates");
  await call("refresh_license");

  // Every documentation page, and every schema section: these are enums, so the
  // cheap thing to do is cover the whole set rather than one representative.
  const pages = schemaOf.read_doc?.page?.enum || [];
  for (const page of pages) await call("read_doc", { page }, { label: `read_doc(${page})` });
  record("read_doc covers every declared page", pages.length >= 12, `saw ${pages.length}`);

  const sections = schemaOf.get_api_schema?.section?.enum || [];
  for (const section of sections) {
    await call("get_api_schema", { section }, { label: `get_api_schema(${section})` });
  }

  await call("search_docs", { query: "onset threshold" });
  await call("search_docs", { query: "resolume", max_results: 1 });
  await call("search_docs", { query: "tempo", max_results: 10 });

  // --- schema rejection -----------------------------------------------------
  console.log("\nschema rejection");
  await call("read_doc", { page: "no-such-page" }, { expect: "error" });
  await call("get_api_schema", { section: "nonsense" }, { expect: "error" });
  await call("search_docs", { query: "x", max_results: 99 }, { expect: "error" });
  await call("create_modulator", { output_id: 0, osc_path: "/x", stem: "not_a_stem" }, { expect: "error" });
  await call("set_tempo", { metronome_bpm: 9999 }, { expect: "error" });
  await call("set_tempo", { responsiveness: 2 }, { expect: "error" });
  await call("set_tempo", { beats_per_bar: 1 }, { expect: "error" });
  await call("set_tempo", { beats_per_bar: 9 }, { expect: "error" });
  await call("set_tempo", { disable_downbeat_detection: "true" }, { expect: "error" });
  await call("play_file", { path: TEST_WAV, start_s: -1 }, { expect: "error" });
  await call("describe_modulator", { output_id: 99999, modulator_id: 1 }, { expect: "error" });
  await call("select_audio_device", { name: "No Such Device" }, { expect: "error" });
  await call("set_blackout", { enabled: "not_a_bool" }, { expect: "error" });
  await call("set_midi_enabled", { enabled: "not_a_bool" }, { expect: "error" });
  await call("select_midi_device", {}, { expect: "error" });
  await call("select_midi_device", { name: "No Such MIDI Device", identifier: "no-such-id" }, { expect: "error" });
  await call("set_midi_binding", { function: "noSuchFunction", note: 60 }, { expect: "error" });
  await call("set_midi_binding", { function: "tapTempo", channel: 17, note: 60 }, { expect: "error" });
  await call("set_midi_binding", { function: "tapTempo", note: 60, cc: 64 }, { expect: "error" });
  await call("set_midi_binding", { function: "tapTempo", note: "NotANote" }, { expect: "error" });

  // --- back up before touching anything -------------------------------------
  console.log("\nbacking up the live configuration");
  await call("save_patch", { name: SCRATCH_PATCH });

  // --- create / update / inspect --------------------------------------------
  console.log("\nmutating (on a throwaway output)");
  const made = await call("create_osc_output", {
    name: "integration test",
    ip: "127.0.0.1",
    port: 9999,
    send_interval_ms: 20,
  });
  // "with id N" - not the first number in the line, which is part of the IP.
  outputId = Number(made.match(/with id (\d+)/)?.[1] ?? NaN);
  record("parsed the new output id", Number.isFinite(outputId), made);

  if (Number.isFinite(outputId)) {
    // Every declared create_modulator argument in one call, so the matrix below
    // sees them all exercised. Values are chosen to be individually valid.
    const createArgs = {
      output_id: outputId,
      osc_path: SCRATCH_OSC_PATH,
      stem: "kick",
      stream: "onset",
      name: "integration",
      range_min: 0,
      range_max: 1,
      smoothing_ms: 0,
      fire_every_beats: 1,
      fire_first: true,
      beat_offset_frames: 0,
      switch_mode: true,
    };
    // threshold exists only where the onset-threshold work has landed; include it
    // when declared so this suite covers it there without failing here.
    if (schemaOf.create_modulator?.threshold) createArgs.threshold = 0.15;
    const mod = await call("create_modulator", createArgs);
    modId = Number(mod.match(/Created modulator (\d+)/)?.[1] ?? NaN);
    record("parsed the new modulator id", Number.isFinite(modId), mod);

    if (Number.isFinite(modId)) {
      await call("describe_modulator", { output_id: outputId, modulator_id: modId, window_ms: 3000 });

      const updateArgs = {
        output_id: outputId,
        modulator_id: modId,
        osc_path: SCRATCH_OSC_PATH + "/2",
        enabled: true,
        stem: "snare",
        stream: "onset",
        range_min: 0,
        range_max: 127,
        smoothing_ms: 20,
        fire_every_beats: 2,
        fire_first: false,
        beat_offset_frames: 1,
        switch_mode: false,
        invert: false,
      };
      if (schemaOf.update_modulator?.threshold) updateArgs.threshold = 0.2;
      await call("update_modulator", updateArgs);

      // GET /outputs keys outputs and modulators by position ("0", "1", ...);
      // the runtime ids are in each entry's `id` field.
      const findModulator = (state) => {
        const output = Object.values(state.outputs ?? {}).find((o) => o.id === outputId);
        return Object.values(output?.modulators ?? {}).find((m) => m.id === modId);
      };

      let updatedMod = findModulator(await http.get("/outputs"));
      record(
        "update_modulator(fire_first=false) sets beatCountOffset=0",
        updatedMod?.beatCountOffset === 0,
        JSON.stringify(updatedMod)
      );
      await call("update_modulator", { output_id: outputId, modulator_id: modId, fire_first: true });
      updatedMod = findModulator(await http.get("/outputs"));
      record(
        "update_modulator(fire_first=true) sets beatCountOffset=1",
        updatedMod?.beatCountOffset === 1,
        JSON.stringify(updatedMod)
      );

      await call("update_modulator", {
        output_id: outputId, modulator_id: modId, expression: "2.5", output_type: "float",
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      updatedMod = findModulator(await http.get("/outputs"));
      record("expression update persists source and mode",
        updatedMod?.sourceIndex === 15 && updatedMod?.expression === "2.5",
        JSON.stringify(updatedMod));
      let activity = await http.get(`/outputs/${outputId}/modulators/${modId}/activity`);
      record("expression evaluates without the prior modulator's shaping",
        activity.current === 2.5, JSON.stringify(activity));

      const bad = await call("update_modulator", {
        output_id: outputId, modulator_id: modId, expression: "vocals.onset",
      }, { expect: "error" });
      record("invalid expression reports its byte span",
        bad.includes('"error_start_col":0') && bad.includes('"error_end_col":12'), bad);
      updatedMod = findModulator(await http.get("/outputs"));
      record("invalid expression leaves source unchanged", updatedMod?.expression === "2.5",
        JSON.stringify(updatedMod));

      const listed = await call("list_outputs");
      record("list_outputs shows expression source without stale shaping",
        listed.includes('expression "2.5"') && !listed.includes("stem stem_15"), listed);

      const expressionMod = await call("create_modulator", {
        output_id: outputId, osc_path: SCRATCH_OSC_PATH + "/expression",
        expression: "1 / 0", output_type: "integer",
      });
      const expressionId = Number(expressionMod.match(/Created modulator (\d+)/)?.[1] ?? NaN);
      record("created expression modulator", Number.isFinite(expressionId), expressionMod);
      if (Number.isFinite(expressionId)) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        activity = await http.get(`/outputs/${outputId}/modulators/${expressionId}/activity`);
        record("non-finite expression result evaluates to zero", activity.current === 0,
          JSON.stringify(activity));
        await call("update_modulator", {
          output_id: outputId, modulator_id: expressionId,
          expression: "beatInBar() == 0 || beatInBar() >= 1",
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
        activity = await http.get(`/outputs/${outputId}/modulators/${expressionId}/activity`);
        record("beatInBar context function is available through MCP", activity.current === 1,
          JSON.stringify(activity));
        await call("update_modulator", {
          output_id: outputId, modulator_id: expressionId, expression: "beatInBar(1)",
        }, { expect: "error" });
        await call("delete_modulator", { output_id: outputId, modulator_id: expressionId });
      }

      for (const [source, start, end] of [
        ["1".repeat(512), 511, 512],
        ["1\0+2", 1, 2],
      ]) {
        try {
          await http.write("PATCH", `/outputs/${outputId}/modulators/${modId}`, { expression: source });
          record("reject invalid expression source bytes", false, JSON.stringify(source));
        } catch (e) {
          const error = JSON.parse(e.body);
          record("reject invalid expression source bytes",
            e.status === 400 && error.error_start_col === start && error.error_end_col === end,
            e.body);
        }
      }

      await call("delete_modulator", { output_id: outputId, modulator_id: modId });
      modId = null;
    }
  }

  // --- WebSocket mirror -------------------------------------------------------
  console.log("\nwebsocket mirror");
  const stateOf = async (id) => {
    const st = await http.get("/state");
    return { ws: st.websocket || {}, out: st.outputs?.[String(id)] || {} };
  };
  const wsMade = await call("create_osc_output", {
    name: "integration ws", ip: "127.0.0.1", port: 9998, ws_mirror: true,
  });
  wsOutputId = Number(wsMade.match(/with id (\d+)/)?.[1] ?? NaN);
  record("parsed the mirrored output id", Number.isFinite(wsOutputId), wsMade);
  if (Number.isFinite(wsOutputId)) {
    let st = await stateOf(wsOutputId);
    record("create_osc_output(ws_mirror) mirrors the output and starts the server",
      st.out.wsMirror === true && st.ws.running === true && /^ws:\/\/127\.0\.0\.1:\d+$/.test(st.ws.url || ""),
      JSON.stringify(st));
    record("create_osc_output reports where pages connect", wsMade.includes(st.ws.url || "ws://"), wsMade);

    // A page-like client gets the handshake (Node 22's global WebSocket).
    if (typeof WebSocket === "function" && st.ws.running) {
      const opened = await new Promise((resolve) => {
        const sock = new WebSocket(st.ws.url);
        const timer = setTimeout(() => { sock.close(); resolve(false); }, 3000);
        sock.onopen = () => { clearTimeout(timer); sock.close(); resolve(true); };
        sock.onerror = () => { clearTimeout(timer); resolve(false); };
      });
      record("a WebSocket client can connect to the mirror", opened);
    }

    const before = st.ws.mirroredOutputs ?? 0;
    const off = await call("set_websocket_mirror", { output_id: wsOutputId, enabled: false });
    st = await stateOf(wsOutputId);
    record("set_websocket_mirror(false) turns it off",
      st.out.wsMirror === false && st.ws.mirroredOutputs === before - 1 &&
        (st.ws.mirroredOutputs > 0 || st.ws.running === false),
      `${off}\n${JSON.stringify(st)}`);
    await call("set_websocket_mirror", { output_id: wsOutputId, enabled: true });
    st = await stateOf(wsOutputId);
    record("set_websocket_mirror(true) turns it back on", st.out.wsMirror === true && st.ws.running === true,
      JSON.stringify(st));
    const listed = await call("list_outputs");
    record("list_outputs marks the mirrored output", listed.includes("mirrored to WebSocket"), listed);
    const status = await call("get_status");
    record("get_status shows the mirror's URL", status.includes(st.ws.url), status);

    // Allowed origins, judged by the mirror itself: the handshake a browser on that site sends.
    const settings = await http.get("/settings");
    origWsSettings = { wsPort: settings.wsPort, allowedOrigins: settings.allowedOrigins };
    const SITE = "https://integration-test.example";
    const shown = await call("set_websocket_settings");
    record("set_websocket_settings() reports the port and allowed origins",
      shown.includes(`Port: ${settings.wsPort}`) && shown.includes("Allowed origins:"), shown);
    record("a page on a site not on the list is refused (403)", await wsHandshake(st.ws.url, SITE) === 403);
    const refused = await call("get_status");
    record("get_status reports refused connections", /connection\(s\) were refused/.test(refused), refused);
    const addReply = await call("set_websocket_settings", { add_origins: [`${SITE}/`] });
    let now = await http.get("/settings");
    record("add_origins adds the site, without the trailing slash, keeping the rest",
      now.allowedOrigins.includes(SITE) &&
        origWsSettings.allowedOrigins.every((o) => now.allowedOrigins.includes(o)) &&
        addReply.includes(`Now allowed: ${SITE}`),
      `${addReply}\n${JSON.stringify(now.allowedOrigins)}`);
    record("...and a page on that site is accepted (101)", await wsHandshake(st.ws.url, SITE) === 101);
    const removeReply = await call("set_websocket_settings", { remove_origins: [SITE, "https://never-listed.example"] });
    now = await http.get("/settings");
    record("remove_origins takes it off again and names what was not listed",
      !now.allowedOrigins.includes(SITE) && removeReply.includes(`No longer allowed: ${SITE}`) &&
        removeReply.includes("Not on the list, so nothing to remove: https://never-listed.example"),
      `${removeReply}\n${JSON.stringify(now.allowedOrigins)}`);
    record("...and a page on that site is refused again (403)", await wsHandshake(st.ws.url, SITE) === 403);
    record("a native client (no Origin) is always accepted (101)", await wsHandshake(st.ws.url, null) === 101);
    // Down to exactly localhost + 127.0.0.1, the list stays as given (AudioSlice once swapped
    // that list for the defaults, so a removal like this one did not stick).
    const LOCAL_ONLY = ["http://localhost:*", "http://127.0.0.1:*"];
    await http.write("PUT", "/settings", { allowedOrigins: [...LOCAL_ONLY, SITE] });
    const localReply = await call("set_websocket_settings", { remove_origins: [SITE] });
    now = await http.get("/settings");
    record("a removal that leaves exactly localhost and 127.0.0.1 sticks",
      JSON.stringify(now.allowedOrigins) === JSON.stringify(LOCAL_ONLY) && !localReply.includes("kept"),
      `${localReply}\n${JSON.stringify(now.allowedOrigins)}`);
    await http.write("PUT", "/settings", { allowedOrigins: origWsSettings.allowedOrigins });

    // Move the mirror to another port, where a client finds it, then back.
    const newPort = await freePort();
    const moved = await call("set_websocket_settings", { port: newPort });
    st = await stateOf(wsOutputId);
    record("port moves the running mirror at once",
      st.ws.port === newPort && st.ws.running === true && st.ws.url === `ws://127.0.0.1:${newPort}` &&
        moved.includes(`Port moved from ${settings.wsPort} to ${newPort}`),
      `${moved}\n${JSON.stringify(st.ws)}`);
    record("...and a client connects on the new port (101)", await wsHandshake(st.ws.url, null) === 101);
    await call("set_websocket_settings", { port: settings.wsPort });
    st = await stateOf(wsOutputId);
    record("...and moves back", st.ws.port === settings.wsPort && st.ws.running === true, JSON.stringify(st.ws));

    await call("delete_output", { output_id: wsOutputId });
    wsOutputId = null;
  }
  await call("set_websocket_mirror", { output_id: 999999, enabled: true }, { expect: "error" });
  const wsBefore = await http.get("/settings");
  await call("set_websocket_settings", { add_origins: ["github.io"] }, { expect: "error", label: "set_websocket_settings refuses a bare host" });
  await call("set_websocket_settings", { add_origins: ["https://example.com/page"] }, { expect: "error", label: "set_websocket_settings refuses a path" });
  await call("set_websocket_settings", { port: 80 }, { expect: "error", label: "set_websocket_settings refuses a port below 1024" });
  const wsAfter = await http.get("/settings");
  record("...and a refused call changes nothing",
    wsAfter.wsPort === wsBefore.wsPort && JSON.stringify(wsAfter.allowedOrigins) === JSON.stringify(wsBefore.allowedOrigins),
    JSON.stringify({ before: [wsBefore.wsPort, wsBefore.allowedOrigins], after: [wsAfter.wsPort, wsAfter.allowedOrigins] }));

  // --- tempo, devices, token ------------------------------------------------
  console.log("\ntempo / devices / token");
  async function checkTempo(label, expected) {
    const actual = await http.get("/tempo");
    record(label, Object.entries(expected).every(([key, value]) => actual[key] === value),
      `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }

  // Read back the engine state: a successful write alone cannot prove that
  // an argument was forwarded or that the tracker enforced its meter limit.
  const clocks = { none: 1, tracker: 2, metronome: 3, ableton_link: 4, osc: 5 };
  for (const [clock, clockSource] of Object.entries(clocks)) {
    for (const disable of [false, true]) {
      for (const beats of [2, 8]) {
        const expected = {
          clockSource,
          disableDownbeatDetection: disable,
          beatsPerBar: clock === "tracker" && !disable ? 4 : beats,
        };
        const reply = await call("set_tempo", {
          clock, disable_downbeat_detection: disable, beats_per_bar: beats,
        });
        await checkTempo(`MCP meter rules (${clock}, disable=${disable}, beats=${beats})`, expected);
        record("set_tempo reports the applied meter", reply.includes(`beatsPerBar=${expected.beatsPerBar}`), reply);
      }
    }
  }
  await call("set_tempo", { clock: "tracker", disable_downbeat_detection: true, beats_per_bar: 3 });
  await call("set_tempo", { beats_per_bar: 7 });
  await checkTempo("meter-only MCP update", { beatsPerBar: 7, disableDownbeatDetection: true });
  await call("set_tempo", { disable_downbeat_detection: false });
  await checkTempo("re-enable tracker downbeats locks meter", { beatsPerBar: 4, disableDownbeatDetection: false });
  await call("set_tempo", { clock: "metronome", beats_per_bar: 3 });
  await call("set_tempo", { clock: "tracker" });
  await checkTempo("selecting tracker locks meter", { clockSource: 2, beatsPerBar: 4 });

  for (const clockSource of Object.values(clocks)) {
    for (const disableDownbeatDetection of [false, true]) {
      await http.write("PUT", "/tempo", { clockSource, disableDownbeatDetection, beatsPerBar: 5 });
      await checkTempo(`HTTP meter rules (${clockSource}, disable=${disableDownbeatDetection})`, {
        clockSource, disableDownbeatDetection,
        beatsPerBar: clockSource === 2 && !disableDownbeatDetection ? 4 : 5,
      });
    }
  }
  await http.write("PUT", "/tempo", { clockSource: 2, disableDownbeatDetection: true, beatsPerBar: 99 });
  await checkTempo("HTTP upper meter limit", { beatsPerBar: 8 });
  await http.write("PUT", "/tempo", { beatsPerBar: 1 });
  await checkTempo("HTTP lower meter limit", { beatsPerBar: 2 });

  const engine = await http.get("/engine");
  await http.write("PUT", "/engine", { ...engine, clockSource: 2, disableDownbeatDetection: true, beatsPerBar: 7 });
  await checkTempo("full-engine endpoint accepts manual tracker meter", { beatsPerBar: 7, disableDownbeatDetection: true });
  await call("save_patch", { name: "integration meter test" });
  await http.write("PUT", "/tempo", { disableDownbeatDetection: false });
  await call("load_patch", { name: "integration meter test" });
  await checkTempo("patch round-trip preserves manual tracker meter", { beatsPerBar: 7, disableDownbeatDetection: true });
  await http.write("PUT", "/engine", { ...engine, clockSource: 2, disableDownbeatDetection: false, beatsPerBar: 7 });
  await checkTempo("full-engine endpoint enforces tracker meter", { beatsPerBar: 4, disableDownbeatDetection: false });

  await call("set_tempo", { clock: "metronome", metronome_bpm: 128, beats_per_bar: 4 });
  await call("set_tempo", { tempo_bias: "prefer_faster", responsiveness: 0.5 });
  await call("set_tempo", { clock: "tracker", tempo_bias: "neutral" });
  await call("tap_tempo");
  await call("reset_model");
  await call("set_blackout", { enabled: true });
  await call("get_blackout");
  await call("set_blackout", { enabled: false });
  await call("get_blackout");

  // MIDI control: test bindings (note name, note number, CC, duplicate reassignment, clear) and enable/device.
  await call("set_midi_binding", { function: "tapTempo", channel: 3, note: "C4" });
  let midiState = await http.get("/midi");
  record(
    "set_midi_binding(C4) maps to note 60 on channel 3",
    midiState.functions?.tapTempo?.assigned === true &&
      midiState.functions?.tapTempo?.isCC === false &&
      midiState.functions?.tapTempo?.channel === 3 &&
      midiState.functions?.tapTempo?.number === 60 &&
      midiState.functions?.tapTempo?.noteName === "C4",
    JSON.stringify(midiState.functions?.tapTempo)
  );
  // Assigning the same channel + note to another function clears the previous function.
  await call("set_midi_binding", { function: "resetDetector", channel: 3, note: 60 });
  midiState = await http.get("/midi");
  record(
    "duplicate MIDI binding moves from tapTempo to resetDetector",
    midiState.functions?.resetDetector?.assigned === true &&
      midiState.functions?.resetDetector?.number === 60 &&
      midiState.functions?.tapTempo?.assigned === false,
    JSON.stringify({ reset: midiState.functions?.resetDetector, tap: midiState.functions?.tapTempo })
  );
  await call("set_midi_binding", { function: "blackout", channel: 2, cc: 64 });
  midiState = await http.get("/midi");
  record(
    "set_midi_binding(cc=64) maps to CC 64 on channel 2",
    midiState.functions?.blackout?.assigned === true &&
      midiState.functions?.blackout?.isCC === true &&
      midiState.functions?.blackout?.channel === 2 &&
      midiState.functions?.blackout?.number === 64,
    JSON.stringify(midiState.functions?.blackout)
  );
  await call("get_midi_bindings");
  await call("set_midi_binding", { function: "resetDetector", clear: true });
  await call("set_midi_binding", { function: "blackout", clear: true });
  midiState = await http.get("/midi");
  record(
    "set_midi_binding(clear=true) unassigns functions",
    midiState.functions?.resetDetector?.assigned === false &&
      midiState.functions?.blackout?.assigned === false,
    JSON.stringify({ reset: midiState.functions?.resetDetector, blackout: midiState.functions?.blackout })
  );
  if (origMidi?.availableDevices?.length) {
    const dev = origMidi.availableDevices[0];
    await call("select_midi_device", { name: dev.name, identifier: dev.identifier });
  }
  await call("set_midi_enabled", { enabled: true });
  await call("set_midi_enabled", { enabled: false });

  // File playback: muted, a few seconds in, then back to live input.
  await call("play_file", { path: TEST_WAV, mute: true, start_s: 2, end_s: 5 });
  await call("stop_file");
  await call("stop_file", {}, { expect: "error" });
  await call("play_file", { path: "/no/such/file.wav", mute: true }, { expect: "error" });

  // Only ever re-select the device that is already open. Switching someone's audio
  // device from a test would be a real change to their machine, not a test fixture.
  const devices = await call("list_audio_devices");
  const currentLine = devices.split("\n").find((l) => l.includes("<- current"));
  const current = currentLine
    ? {
        name: currentLine.replace("<- current", "").replace(/\[[^\]]*\]\s*$/, "").trim(),
        type: currentLine.match(/\[([^\]]+)\]\s*$/)?.[1],
      }
    : null;
  if (current?.name) {
    await call("select_audio_device", { name: current.name });
    if (current.type) await call("select_audio_device", { name: current.name, type: current.type });
  } else {
    record("found the current audio device to re-select", false, devices.split("\n")[0]);
  }

  await call("set_audioslice_token", { token: "integration-dummy" });
  await call("set_audioslice_token", { token: "" });

  // --- prompts --------------------------------------------------------------
  console.log("\nprompts");
  for (const p of prompts) {
    try {
      const got = await client.getPrompt({ name: p.name, arguments: {} });
      record(`prompt ${p.name}`, (got.messages?.length || 0) > 0);
    } catch (e) {
      record(`prompt ${p.name}`, false, e.message);
    }
  }
} catch (e) {
  record("suite aborted", false, e.message);
} finally {
  console.log("\nrestoring");
  try {
    if (outputId !== null) {
      await client.callTool({ name: "delete_output", arguments: { output_id: outputId } });
      exercised.add("delete_output.output_id");
    }
    if (Number.isFinite(wsOutputId)) {
      await client.callTool({ name: "delete_output", arguments: { output_id: wsOutputId } });
    }
    if (origBlackout) {
      await client.callTool({ name: "set_blackout", arguments: { enabled: true } });
    }
    if (origWsSettings) {
      await http.write("PUT", "/settings", origWsSettings);
    }
    if (origMidi) {
      await http.write("PUT", "/midi", {
        enabled: Boolean(origMidi.enabled),
        deviceIdentifier: origMidi.deviceIdentifier || "",
        deviceName: origMidi.deviceName || "",
        functions: Object.fromEntries(
          Object.entries(origMidi.functions || {}).map(([k, v]) => [
            k,
            v.assigned ? { channel: v.channel, isCC: Boolean(v.isCC), number: v.number } : { clear: true },
          ])
        ),
      });
    }
    await client.callTool({ name: "load_patch", arguments: { name: SCRATCH_PATCH } });
    exercised.add("load_patch.name");
    restored = true;
  } catch (e) {
    console.log(`  WARNING: could not restore automatically: ${e.message}`);
    console.log(`  The configuration is saved as the patch "${SCRATCH_PATCH}".`);
  }
  record("configuration restored", restored);
}

// ---------------------------------------------------------------------------
// Coverage: every declared argument must have been sent at least once.
// ---------------------------------------------------------------------------
const declaredArgs = tools.flatMap((t) => Object.keys(schemaOf[t.name]).map((a) => `${t.name}.${a}`));
const untestedArgs = declaredArgs.filter((a) => !exercised.has(a));
const untestedTools = tools.map((t) => t.name).filter((n) => ![...exercised].some((e) => e.startsWith(n + ".")) && Object.keys(schemaOf[n]).length > 0);

console.log("\n" + "=".repeat(64));
const failed = results.filter((r) => !r.ok);
console.log(`checks   ${results.length - failed.length}/${results.length} passed`);
console.log(`arguments ${declaredArgs.length - untestedArgs.length}/${declaredArgs.length} exercised`);
if (untestedArgs.length) console.log(`\nNOT EXERCISED: ${untestedArgs.join(", ")}`);
if (untestedTools.length) console.log(`TOOLS NOT REACHED: ${untestedTools.join(", ")}`);
if (failed.length) {
  console.log(`\nFAILURES:`);
  for (const f of failed) console.log(`  ${f.label}\n    ${f.detail.split("\n")[0]}`);
}
console.log("=".repeat(64));

await client.close();
process.exit(failed.length || untestedArgs.length ? 1 : 0);
