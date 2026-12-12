// Full-chain functional test: drives the MCP server exactly as a client would,
// builds a real modulator from what it finds in the audio, and verifies OSC
// packets actually arrive at a listening socket. Cleans up after itself.
//
// It plays tests/model_test.wav (muted) through play_file, so no music is needed,
// and mirrors the output to the WebSocket: a browser-style client (Node 22's
// global WebSocket) must get the output's state first and then live frames, each
// byte-identical to a UDP datagram the listener received.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import dgram from "node:dgram";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = 9987;
const TEST_WAV = join(HERE, "..", "tests", "model_test.wav");

// --- minimal OSC reader: enough to pull addresses and float args out of a bundle
function readOsc(buf) {
  const out = [];
  const readStr = (o) => {
    let e = o; while (e < buf.length && buf[e] !== 0) e++;
    return [buf.toString("ascii", o, e), o + (Math.floor((e - o) / 4) + 1) * 4];
  };
  const readMsg = (o, end) => {
    let addr, tags;
    [addr, o] = readStr(o);
    if (o >= end) return;
    [tags, o] = readStr(o);
    const args = [];
    for (const t of tags.slice(1)) {
      if (t === "f") { args.push(+buf.readFloatBE(o).toFixed(3)); o += 4; }
      else if (t === "i") { args.push(buf.readInt32BE(o)); o += 4; }
    }
    out.push({ addr, args });
  };
  if (buf.toString("ascii", 0, 7) === "#bundle") {
    let o = 16;
    while (o + 4 <= buf.length) {
      const size = buf.readInt32BE(o); o += 4;
      if (size <= 0 || o + size > buf.length) break;
      readMsg(o, o + size); o += size;
    }
  } else readMsg(0, buf.length);
  return out;
}

const sock = dgram.createSocket("udp4");
const received = [];
const udpPackets = new Set(); // hex of every non-empty datagram
sock.on("message", (m) => {
  if (m.length > 16) udpPackets.add(m.toString("hex"));
  for (const x of readOsc(m)) received.push(x);
});
await new Promise((r) => sock.bind(PORT, "127.0.0.1", r));
console.log(`OSC listener up on 127.0.0.1:${PORT}\n`);

const transport = new StdioClientTransport({
  command: process.execPath, args: [join(HERE, "server", "index.js")],
});
const client = new Client({ name: "workflow", version: "0" });
await client.connect(transport);

const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const body = r.content.map((c) => c.text).join("\n");
  if (r.isError) throw new Error(`${name} failed: ${body}`);
  return body;
};

let outputId = null;
let ws = null;
let playing = false;
const checks = [];
const check = (label, ok, detail = "") => {
  checks.push(ok);
  console.log(`   ${ok ? "PASS" : "FAIL"}  ${label}${ok || !detail ? "" : ` -- ${detail}`}`);
};
try {
  console.log("0. play_file — a known track, muted, as the input");
  console.log("   " + await call("play_file", { path: TEST_WAV, mute: true, start_s: 10 }));
  playing = true;
  await new Promise((r) => setTimeout(r, 4000));

  console.log("1. analyze_audio — what is actually in the track?");
  const analysis = await call("analyze_audio", { window_ms: 3000 });
  console.log(analysis.split("\n").slice(3, 11).join("\n"));

  // Choose a percussive stem that is actually firing, from the analysis itself.
  const hits = [...analysis.matchAll(/^\s{2}(\w[\w ()]*?)\s{2,}peak [\d.]+, avg [\d.]+, (\d+) hits/gm)]
    .map((m) => ({ stem: m[1].trim(), hits: +m[2] }))
    .filter((x) => ["kick", "snare", "hihat", "perc"].includes(x.stem) && x.hits > 0)
    .sort((a, b) => b.hits - a.hits);
  if (!hits.length) throw new Error("no percussive stem is firing - is music playing?");
  const chosen = hits[0];
  console.log(`\n   -> picking "${chosen.stem}" (${chosen.hits} hits in 3s)\n`);

  console.log("2. create_osc_output, mirrored to WebSocket");
  const made = await call("create_osc_output", {
    name: "mcp workflow test", ip: "127.0.0.1", port: PORT, ws_mirror: true,
  });
  console.log("   " + made);
  outputId = +made.match(/with id (\d+)/)[1];
  const wsUrl = made.match(/ws:\/\/127\.0\.0\.1:\d+/)?.[0];
  check("create_osc_output names the WebSocket URL", Boolean(wsUrl), made);

  console.log("3. create_modulator on that stem (onset -> switch mode)");
  const mod = await call("create_modulator", {
    output_id: outputId, osc_path: "/mcp/test/hit",
    stem: chosen.stem, stream: "onset", switch_mode: true, name: "workflow probe",
  });
  console.log("   " + mod);
  const modId = +mod.match(/modulator (\d+)/)[1];
  // A level as well: switch-mode hits are events, so only a level is in a snapshot.
  console.log("   " + await call("create_modulator", {
    output_id: outputId, osc_path: "/mcp/test/level", stem: "audio", stream: "energy", name: "workflow level",
  }));
  await new Promise((r) => setTimeout(r, 500)); // let it take a value before a page connects

  console.log("\n4. listening for real OSC for 5s, over UDP and over the WebSocket...");
  const wsFrames = []; // { hex, osc }
  udpPackets.clear(); // before connecting, so every frame's datagram is in the set
  if (typeof WebSocket === "function" && wsUrl) {
    ws = new WebSocket(wsUrl);
    ws.binaryType = "arraybuffer";
    ws.onmessage = (e) => {
      const b = Buffer.from(e.data);
      wsFrames.push({ hex: b.toString("hex"), osc: readOsc(b) });
    };
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error(`could not connect to ${wsUrl}`));
    });
  }
  received.length = 0;
  await new Promise((r) => setTimeout(r, 5000));
  const mine = received.filter((m) => m.addr === "/mcp/test/hit");
  console.log(`   packets on /mcp/test/hit: ${mine.length}`);
  console.log(`   sample payloads: ${JSON.stringify(mine.slice(0, 6).map((m) => m.args))}`);

  if (ws) {
    // Only this output's frames: other outputs may be mirrored too.
    const ours = wsFrames.filter((f) => f.osc.some((m) => m.addr.startsWith("/mcp/test/")));
    console.log(`   WebSocket frames for this output: ${ours.length}`);
    const first = ours[0];
    check("the first frame is the output's state (a snapshot with the level)",
      Boolean(first) && first.osc.some((m) => m.addr === "/mcp/test/level"),
      JSON.stringify(first?.osc));
    const live = ours.slice(1);
    const wsHits = live.filter((f) => f.osc.some((m) => m.addr === "/mcp/test/hit")).length;
    check("live frames follow while the file plays", live.length > 10, `${live.length} live frames`);
    check("hits arrive over the WebSocket as over UDP", wsHits > 0 && mine.length > 0, `${wsHits} ws, ${mine.length} udp`);
    const unmatched = live.filter((f) => !udpPackets.has(f.hex)).length;
    check("every live frame is byte-identical to a UDP datagram", unmatched === 0,
      `${unmatched} of ${live.length} frames had no identical datagram`);
  } else {
    check("Node has a global WebSocket (Node 22+)", false, `node ${process.version}`);
  }

  console.log("\n5. describe_modulator — does the MCP agree?");
  console.log(await call("describe_modulator", { output_id: outputId, modulator_id: modId, window_ms: 5000 }));

  console.log("\n=== VERDICT ===");
  const allChecks = checks.every(Boolean);
  console.log(mine.length > 0 && allChecks
    ? `PASS - ${mine.length} OSC messages actually arrived, driven end to end by the MCP, ` +
      `and the WebSocket mirror carried the same bytes.`
    : mine.length === 0
      ? `FAIL - the modulator reports activity but no OSC reached the socket.`
      : `FAIL - see the WebSocket checks above.`);
  process.exitCode = mine.length > 0 && allChecks ? 0 : 1;
} finally {
  if (ws) ws.close();
  if (playing) await call("stop_file").catch(() => {});
  if (outputId !== null) {
    console.log(`\n6. cleanup: delete_output ${outputId}`);
    console.log("   " + await call("delete_output", { output_id: outputId }));
  }
  await client.close();
  sock.close();
}
