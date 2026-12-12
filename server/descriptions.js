// Every word this server says to a model, in one place.
//
// Tool and prompt wording is the whole interface: a model picks a tool, and
// decides what to pass it, from these strings and nothing else. They are kept out
// of index.js so they can be read and revised as prose, without picking through
// registration code to find them.
//
// Much of the guidance here is drawn from the user documentation vendored in
// docs/ - the same text search_docs serves. Where a description says "the docs
// recommend", that is a real recommendation from those pages, not a guess. If you
// change what the docs say, revisit the matching description here.

export const TOOLS = {
  get_status: {
    title: "AudioSlice status",
    description:
      "Check whether AudioSlice is running, hearing audio, tracking tempo, keeping up with " +
      "inference, and successfully transmitting OSC. Call this FIRST for any question about " +
      "something not working - it distinguishes the four failure modes that look identical from " +
      "the outside: not running, not hearing audio, not sending, or sending fine but the " +
      "receiver is not listening. Also call it before configuring anything, so you know the " +
      "tempo and whether there is signal to work with. It also reports the license in one line " +
      "(get_license_status has the details), and the WebSocket mirror's address, connected " +
      "pages and refused connections when any output is mirrored to web pages " +
      "(set_websocket_mirror, set_websocket_settings). " +
      "Without a valid license - no email and trial or " +
      "serial entered yet, a trial that has ended, a serial that was revoked or refunded - all " +
      "output is disabled, which looks exactly like not sending. " +
      "\n\n" +
      "Raise a performance concern only when this says FALLING BEHIND, which is measured. Nothing " +
      "here reports CPU or memory. AudioSlice runs entirely on the CPU and does not use the GPU; " +
      "if someone asks what it is costing them, say that and point them at Activity Monitor on " +
      "macOS, Task Manager on Windows or a system monitor on Linux, which measures it properly. " +
      "Docs note: AudioSlice needs clean audio from an application or an interface - microphone " +
      "input is explicitly not supported yet, so \"hearing nothing\" on a mic is expected rather " +
      "than broken. On macOS routing system audio needs a virtual device (BlackHole or " +
      "Loopback) plus a Multi-Output Device so the user can still hear it; on Windows nothing " +
      "extra is needed, as AudioSlice detects the output device by loopback itself; on Linux " +
      "likewise, it lists each output as \"Listen to: <output>\". read_doc " +
      "audio-input for the full walkthrough before talking anyone through cables.",
  },
  analyze_audio: {
    title: "Analyze what is in the audio",
    description:
      "Summarise what the model is actually extracting from the audio right now, per stem, over " +
      "a recent window: how loud each stem is, how much it moves, how many times it hits, and " +
      "which data streams it carries. Call this before creating modulators, to choose a stem " +
      "that has usable signal, and whenever the user asks what they could drive with a track. " +
      "This reads the RAW model output - it is not affected by any modulator's settings, so it " +
      "tells you about the music rather than about someone's existing configuration. Use " +
      "describe_modulator instead to check whether a configured modulator is working. " +
      "\n\n" +
      "This reports what each stem is doing in the current track. What a stem can carry at all, " +
      "and how reliably, is in the documentation - search_docs for \"signals\" to get the " +
      "source-by-signal matrix, which also rates extraction accuracy per stem (tom and 'other' " +
      "are moderate, percussion low).",
    args: {
      window_ms:
        "How far back to summarise, in milliseconds. Defaults to the full ~5900ms retained.",
    },
  },
  list_outputs: {
    title: "List OSC outputs and modulators",
    description:
      "List every configured OSC destination and the modulators on it, with each modulator's " +
      "OSC path, source stem and shaping settings. Call this to see the current configuration " +
      "before changing anything, and to find the output and modulator ids that the other tools " +
      "need. Modulators with no OSC path are flagged - they process audio but transmit nothing, " +
      "and AudioSlice reports no error for that.",
  },
  describe_modulator: {
    title: "Check whether a modulator is working",
    description:
      "Report what one modulator is actually emitting over a recent window: how many times it " +
      "fired, its peak and average, and its instantaneous value. Call this to verify a " +
      "modulator after creating or changing it, or when the user says a specific thing is not " +
      "working. For beat and onset sources, judge by how many times it fired, NOT by the " +
      "instantaneous value - those signals are non-zero for roughly one frame in 86, so an " +
      "instantaneous read is almost always zero even when the modulator is working perfectly.",
    args: {
      output_id:
        "Output id, from list_outputs.",
      modulator_id:
        "Modulator id, from list_outputs.",
      window_ms:
        "Window in ms; defaults to ~5900.",
    },
  },
  search_docs: {
    title: "Search AudioSlice documentation",
    description:
      "Search the AudioSlice user documentation - how the engine works, what each control does, " +
      "and how to set it up with Resolume, TouchDesigner or Synesthesia. Call this before " +
      "answering any 'how do I' or 'what does X do' question, rather than answering from " +
      "memory: these docs ship with the installed version and are specific to it. For what is " +
      "currently configured, use the other tools instead - the docs describe behaviour, not " +
      "live state. Pages: {{DOC_PAGES}}.",
    args: {
      query:
        "What to look for, e.g. \"onset threshold\" or \"resolume setup\".",
      max_results:
        "How many passages to return. Defaults to 5.",
    },
  },
  read_doc: {
    title: "Read an AudioSlice documentation page",
    description:
      "Read one documentation page in full. Use it after search_docs when a passage looks right " +
      "but you need the surrounding steps - setup guides in particular lose their meaning when " +
      "quoted a section at a time. Pages: {{DOC_PAGES}}.",
    args: {
      page:
        "Page slug. One of: {{DOC_PAGES}}.",
    },
  },
  get_api_schema: {
    title: "AudioSlice field reference",
    description:
      "Fetch AudioSlice's own field-by-field reference for outputs, modulators, settings and " +
      "tempo, straight from the running app. Call this when you need the exact meaning, units " +
      "or valid range of a field before setting it, or when a setting did not behave as " +
      "expected. It is authoritative for the installed version, so prefer it over assumptions. " +
      "\n\n" +
      "This covers what a field means. For how a feature behaves, or how to set something up, " +
      "search_docs the bundled user documentation instead.",
    args: {
      section:
        "Which field group to return. Defaults to modulator, the one most often needed.",
    },
  },
  create_osc_output: {
    title: "Create an OSC destination",
    description:
      "Create a new OSC destination (an IP and port to send to). Do this before creating " +
      "modulators, since every modulator belongs to an output. Returns the new output's id. " +
      "Note that changing configuration briefly interrupts OSC transmission, so avoid " +
      "reconfiguring during a live performance. " +
      "\n\n" +
      "Docs note: an output group is a host:port plus a send rate, and holds modulators that " +
      "all send there. Groups are independent, so a TouchDesigner group can send at a different " +
      "rate than a Resolume one. 11ms is the fastest rate and the default; raise it if the " +
      "receiving application cannot keep up with that. The beat and tempo paths on the group " +
      "are a fallback - the docs recommend beat ramps or onset modulators instead unless a " +
      "numeric BPM is specifically wanted. read_doc output-groups for the detail.",
    args: {
      name:
        "Display name, e.g. \"Resolume\" or \"stage left rig\".",
      ip:
        "Destination IP address.",
      port:
        "Destination UDP port.",
      send_interval_ms:
        "How often to transmit, in ms. Defaults to 11 (one engine frame, ~86/sec).",
      ws_mirror:
        "Also stream this output's OSC messages to web pages over AudioSlice's WebSocket " +
        "mirror (see set_websocket_mirror). Defaults to false. UDP sending is the same either way.",
    },
  },
  set_websocket_mirror: {
    title: "Mirror an output to WebSocket",
    description:
      "Turn an OSC output's \"Mirror to WebSocket\" on or off. While on, the exact OSC bundles " +
      "the output sends over UDP are also streamed, as binary WebSocket frames, to web pages on " +
      "this computer - browsers cannot receive UDP, so this is how a browser visual gets live " +
      "values. UDP sending is not affected at all. Every mirrored output shares one address, " +
      "ws://127.0.0.1:<wsPort> (8723 by default; get_status shows the URL and how many pages are " +
      "connected), so give each mirrored output distinct OSC paths. A page that connects first " +
      "receives every mirrored modulator's current value, then only values that change. The " +
      "server runs only while at least one output is mirrored. Pages must be served from an " +
      "allowed origin: by default http://localhost and http://127.0.0.1 on any port, and " +
      "https://vibes.vjlab.ai (VJLab's gallery of browser visuals). Use set_websocket_settings " +
      "to allow another site or to move the mirror to another port.",
    args: {
      output_id:
        "Which output, from list_outputs.",
      enabled:
        "true to mirror this output to the WebSocket, false to stop mirroring it.",
    },
  },
  set_websocket_settings: {
    title: "Set the WebSocket mirror's port and allowed sites",
    description:
      "Change the port the WebSocket mirror listens on, or which web pages may connect to it. " +
      "Use it when get_status says the mirror is NOT LISTENING (another program has the port: " +
      "move to a free one), or when a web page cannot connect because its site is not allowed " +
      "(get_status counts refused connections). Use set_websocket_mirror instead to choose " +
      "which outputs are mirrored. Called with no arguments it changes nothing and reports the " +
      "current port and list. " +
      "Only browsers are checked: native apps and scripts (TouchDesigner, Python, Node) connect " +
      "without an origin and are always allowed, so they never need an entry. An origin is the " +
      "scheme, host and port of the page's address, with no path: https://example.com, " +
      "http://localhost:5173. An entry is an exact origin, scheme://host:* for any port, or has * " +
      "for one DNS label (https://*.github.io). The default list is http://localhost:*, " +
      "http://127.0.0.1:* and https://vibes.vjlab.ai (VJLab's gallery of browser visuals). The " +
      "same list decides which pages may read AudioSlice's state over HTTP from a browser. " +
      "Changing the port moves a running mirror at once, so open pages must reconnect to the new " +
      "address. Like any settings change it briefly interrupts OSC transmission, so avoid it " +
      "during a live performance.",
    args: {
      port:
        "New port for the mirror on 127.0.0.1, 1024-65535 (8723 by default). Pages then connect " +
        "to ws://127.0.0.1:<port>.",
      add_origins:
        "Origins to allow, added to the current list, e.g. [\"https://myname.github.io\"]. " +
        "Origins already on the list are left as they are.",
      remove_origins:
        "Origins to stop allowing, removed from the current list. Use the entries as listed: this " +
        "tool's reply shows the list.",
    },
  },
  create_modulator: {
    title: "Create a modulator",
    description:
      "Add a modulator to an output: it takes one data stream from one stem (or evaluates an " +
      "AudioSlice expression) and sends it to an OSC address. Provide exactly one of stem or " +
      "expression. Expression mode reads raw signals each frame and bypasses smoothing, " +
      "threshold, envelope, inversion and range mapping; only output_type applies. Invalid " +
      "expressions are rejected with a diagnostic span. The osc_path is what determines where " +
      "data goes - a modulator without one " +
      "processes audio and transmits nothing, silently. Check analyze_audio first to pick a " +
      "stem that has signal and carries the stream you want; asking for a stream a stem does " +
      "not have produces silence with no error. For expressions, use functions abs, ceil, floor, " +
      "round, frac, sqrt, min, max, pow, log, log10, exp, sin, cos, tan, clamp, random, sign and " +
      "time and beatInBar; constants are uppercase E, PI and TAU. Operators follow C precedence and support " +
      "short-circuit &&, || and ?: . Verify the result with describe_modulator afterwards. " +
      "\n\n" +
      "The documentation carries a source-by-signal matrix and per-stream guidance - " +
      "search_docs for \"modulators\" before guessing which stem and stream suit what the user is " +
      "building. Two things from it that are easy to get wrong: onsets exist only for the " +
      "individual drums (kick, snare, hi-hat, tom, percussion), the whole mix, and " +
      "beat/downbeat - not for the combined drums stem, and not for vocals or bass, which carry " +
      "pitch instead. And for pitch modulators the docs suggest a threshold around 0.1-0.2 with " +
      "20-50ms of smoothing, with silence mapping to the range minimum rather than to zero.",
    args: {
      threshold:
        "Level below which the modulator sends 0. On the onset stream this is the onset " +
        "sensitivity: onset values carry how loud the hit was, so a higher threshold keeps only " +
        "the harder hits. Omit it on an onset modulator to get that stem's tuned default - kick " +
        "and snare 0.15, hihat and percussion 0.20, tom 0.10. search_docs \"onset threshold\" for " +
        "when adjusting it is worthwhile: the documented case is two hihat modulators, a high " +
        "threshold for the main offbeat hats and a low one for the sixteenths underneath.",
      output_id:
        "Which output to add it to, from list_outputs.",
      osc_path:
        "OSC address to send to, e.g. \"/composition/layers/1/video/opacity\".",
      stem:
        "Source stem. One of: {{STEMS}}.",
      stream:
        "Which data stream: {{STREAMS}}. Defaults to energy.",
      name:
        "Display label only - has no effect on output.",
      expression:
        "Expression source (max 511 UTF-8 bytes). Supplying this selects expression mode instead " +
        "of a stem. Supports float arithmetic, comparisons, &&, ||, ?:, built-in math functions, " +
        "E/PI/TAU and raw signals such as vocals.energy, kick.onset and beat. Only valid " +
        "stem.variable combinations compile; an invalid expression is rejected with byte offsets. " +
        "Available signals: vocals and bass: energy/pan/spread/pitch; other and drums: " +
        "energy/pan/spread; kick: energy/onset; snare, hihat, perc and tom: energy/pan/spread/onset; " +
        "audio: energy/onset; beat.onset, beat_ramp.energy, downbeat.onset and is_music.energy " +
        "also accept the bare stem name. time() is seconds since app start. beatInBar() returns " +
        "the current 1-based beat number within the bar as a float, or 0 when no clock source " +
        "is set; it is a beat counter, not an impulse. Empty expressions and " +
        "non-finite final results output zero.",
      output_type:
        "OSC value type: float (default) or integer. This is the only output transform applied " +
        "to expression results.",
      range_min:
        "Value sent when the stem level is 0. Default 0.",
      range_max:
        "Value sent when the stem level is 1. Default 1.",
      smoothing_ms:
        "Smoothing time in ms. 0 or omitted means none. Higher is smoother but laggier.",
      fire_every_beats:
        "For beat sources: fire only every nth beat. 4 = once a bar in 4/4.",
      fire_first:
        "For beat sources with fire_every_beats > 1: whether the cycle fires on the first beat " +
        "then skips (true, \"Fire first\", default) or skips the first beat then fires (false, " +
        "\"Skip first\"). For example, with fire_every_beats=2, true fires on beats 1 and 3, " +
        "while false fires on beats 2 and 4.",
      beat_offset_frames:
        "Delay this modulator's beat event by n frames (~11.6ms each) without changing which " +
        "beats it fires on. Use it to stagger several modulators that share the same " +
        "fire_every_beats so their packets leave separately rather than all at once.",
      switch_mode:
        "Send a single integer 1 per event instead of a continuous level. For Resolume-style " +
        "triggers.",
    },
  },
  update_modulator: {
    title: "Change a modulator",
    description:
      "Change settings on an existing modulator. Only the fields you pass are altered. Prefer " +
      "one call that changes several fields over several calls changing one each - every change " +
      "briefly interrupts OSC transmission, so a rapid series of edits is disruptive during a " +
      "performance. Re-check with describe_modulator afterwards rather than assuming the change " +
      "took effect, since the user may be editing the same modulator in the UI. " +
      "\n\n" +
      "Docs note: search_docs before changing stream or stem - the documentation carries a " +
      "source-by-signal matrix saying which stems carry which streams and how reliably each " +
      "extracts. Set expression to compile and use an AudioSlice expression; this selects " +
      "expression mode. Invalid expressions are rejected with a diagnostic byte span.",
    args: {
      threshold:
        "Level below which the modulator sends 0. On the onset stream this is the onset " +
        "sensitivity - raise it to keep only the harder hits, lower it to let quieter ones " +
        "through. Changing stem, or switching to the onset stream, re-seeds this with that stem's " +
        "tuned default unless you set it in the same call.",
      output_id:
        "Which output the modulator belongs to, from list_outputs.",
      modulator_id:
        "Which modulator to change, from list_outputs.",
      enabled:
        "Whether this modulator transmits at all. Disabling keeps its configuration, so it is the " +
        "reversible way to silence one - prefer it to deleting.",
      expression:
        "Expression source (max 511 UTF-8 bytes). Providing this selects expression mode. Invalid " +
        "syntax or unavailable stem variables are rejected, leaving the previous program active; " +
        "the diagnostic includes error_start_col and error_end_col byte offsets. Expressions " +
        "read raw signals and bypass all shaping except output_type.",
      output_type:
        "OSC value type: float (default) or integer. This is the only output transform applied " +
        "to expression results.",
      range_min:
        "Value sent when the stem level is 0.",
      range_max:
        "Value sent when the stem level is 1.",
      smoothing_ms:
        "Smoothing time in ms. 0 means none. Higher is smoother but laggier, and on an onset or " +
        "beat stream it smears the impulse away rather than shaping it.",
      fire_every_beats:
        "For beat sources: fire only every nth beat. 4 = once a bar in 4/4.",
      fire_first:
        "For beat sources with fire_every_beats > 1: whether the cycle fires on the first beat " +
        "then skips (true, \"Fire first\", default) or skips the first beat then fires (false, " +
        "\"Skip first\"). For example, with fire_every_beats=2, true fires on beats 1 and 3, " +
        "while false fires on beats 2 and 4.",
      beat_offset_frames:
        "Delay this modulator's beat event by n frames (~11.6ms each) without changing which " +
        "beats it fires on. Use it to stagger modulators that share a fire_every_beats so their " +
        "packets leave separately.",
      switch_mode:
        "Send a single integer 1 per event instead of a continuous level. For Resolume-style " +
        "triggers.",
      invert:
        "Send 1 minus the value. On is_music this turns 'music started' into 'music stopped'; on " +
        "a beat ramp it makes the ramp fall rather than rise.",
      osc_path:
        "New OSC address.",
      stem:
        "New source stem: {{STEMS}}.",
      stream:
        "New stream: {{STREAMS}}.",
    },
  },
  delete_modulator: {
    title: "Delete a modulator",
    description:
      "Permanently remove a modulator from an output. This cannot be undone and the modulator " +
      "stops transmitting immediately. Confirm with the user before calling it, and prefer " +
      "setting enabled=false via update_modulator if they may want it back.",
    args: {
      output_id:
        "Which output the modulator belongs to, from list_outputs.",
      modulator_id:
        "Which modulator to delete, from list_outputs.",
    },
  },
  delete_output: {
    title: "Delete an OSC output",
    description:
      "Permanently remove an OSC destination AND every modulator on it. This cannot be undone. " +
      "Always confirm with the user first, and list_outputs beforehand so they know exactly " +
      "what will be lost.",
    args: {
      output_id:
        "Which output to delete, from list_outputs. Its modulators go with it.",
    },
  },
  set_tempo: {
    title: "Set the tempo source",
    description:
      "Change how AudioSlice determines tempo: track the incoming audio, run a fixed metronome, " +
      "or sync to Ableton Link. Use the real-time tracker for live audio, and the metronome " +
      "when there is no reliable beat to track. If tracker confidence from get_status is low, " +
      "tempo_bias can steer it away from half-time or double-time readings. " +
      "For other time signatures with the tracker, set disable_downbeat_detection=true and " +
      "beats_per_bar=2..8: tempo still follows the audio, but bars are counted manually. " +
      "With tracker downbeat detection enabled (the default), beats_per_bar is forced to 4. " +
      "\n\n" +
      "Docs note: the docs recommend leaving these alone. AudioSlice tracks tempo from the " +
      "audio with no tapping, click track or timecode, and follows changes live. Give it a bar " +
      "or two to settle on a new track - sparse intros and ambient passages have less to lock " +
      "onto than a four-on-the-floor groove, so a wrong reading during an intro is not " +
      "necessarily a fault. AudioSlice usually picks half or double time right by genre; " +
      "tempo_bias is for when the user prefers the other feel, like the app's 1 and 2 keys: 1 " +
      "halves the tempo when it's 160 BPM or faster (174 → 87); 2 doubles it when it's 90 BPM " +
      "or slower (87 → 174). Ableton Link works in both directions and negotiates " +
      "automatically, so AudioSlice can drive Live or follow it. read_doc tempo for the detail.",
    args: {
      clock:
        "Where tempo comes from. \"tracker\" follows the audio and is the default; \"metronome\" runs " +
        "a fixed BPM; \"ableton_link\" negotiates with other Link apps on the network; \"osc\" " +
        "follows incoming OSC beats; \"none\" stops tempo entirely.",
      beats_per_bar:
        "Beats per measure, 2..8. Forced to 4 when clock=tracker and downbeat detection is enabled. " +
        "To use another count with the tracker, also set disable_downbeat_detection=true. " +
        "Other clock sources allow any count regardless of that toggle.",
      disable_downbeat_detection:
        "Default false: use the real-time tracker's downbeats and beat numbering (4/4 only). " +
        "True: ignore them and count bars using beats_per_bar, like the metronome. " +
        "Only affects the tracker clock source; does not disable beat or tempo tracking. " +
        "Setting false under the tracker forces beats_per_bar back to 4.",
      metronome_bpm:
        "Fixed BPM, when clock=metronome.",
      tempo_bias:
        "Nudge the tracker when it locks to half or double the intended tempo, like the 1 and 2 " +
        "keys in the app. prefer_slower halves the tempo when it's 160 BPM or faster (174 → 87); " +
        "prefer_faster doubles it when it's 90 BPM or slower (87 → 174). Between those, neither " +
        "changes anything.",
      responsiveness:
        "How quickly the beat grid follows a tempo change, 0 to 1. 0 rides steadily through " +
        "breaks and suits live performance; 1 adopts a new tempo within a few seconds and suits " +
        "auditioning tracks at unrelated tempos. Affects the tracker and OSC clock sources only.",
    },
  },
  list_audio_devices: {
    title: "List audio input devices",
    description:
      "List the audio input devices available on this machine and which one AudioSlice " +
      "currently has open, with its sample rate and buffer size. Call this when AudioSlice " +
      "reports it is not hearing audio, so you can offer the user the actual device names to " +
      "try. Pair it with get_status: switch a device, then check whether the input level comes " +
      "up. " +
      "\n\n" +
      "Docs note: on macOS the device wanted here is usually a virtual one (BlackHole or " +
      "Loopback) fed by a Multi-Output Device, not a physical input. On Windows AudioSlice " +
      "detects the outputting device by loopback on its own, and the docs are emphatic that " +
      "VB-Audio Cable and Voicemeeter are not needed; on Linux it likewise lists each output as " +
      "\"Listen to: <output>\". read_doc audio-input before recommending " +
      "any extra software.",
  },
  select_audio_device: {
    title: "Switch the audio input device",
    description:
      "Switch AudioSlice to a different audio input. Use the exact name from " +
      "list_audio_devices. This briefly interrupts audio and OSC output while the device is " +
      "reopened, so do not do it during a performance without asking. After switching, call " +
      "get_status to confirm the input level actually came up - opening a device successfully " +
      "does not mean sound is arriving on it. " +
      "\n\n" +
      "Docs note: if the newly selected device hears nothing on macOS, the usual cause is the " +
      "routing rather than the choice - audio has to be sent to the virtual device, and a " +
      "Multi-Output Device is what keeps it audible at the same time. read_doc audio-input.",
    args: {
      name:
        "Exact device name from list_audio_devices.",
      type:
        "Driver type, e.g. CoreAudio. Usually unnecessary.",
    },
  },
  tap_tempo: {
    title: "Restart the beat grid",
    description:
      "Restart the beat cycle at this instant, exactly like the app's \"Tap\" button. Every " +
      "modulator set to fire every n beats re-anchors here, so a group that has drifted out of " +
      "phase with the music lines up again. Use it when beat-driven output is landing on the " +
      "wrong beat rather than not firing at all - if it is not firing, describe_modulator will " +
      "show that. " +
      "\n\n" +
      "Docs note: this also restarts the beat-modulo cycle for every modulator counting beats, " +
      "so modulators set to fire every n beats begin their cycle from the tap.",
  },
  reset_model: {
    title: "Reset the beat tracker",
    description:
      "Clear what AudioSlice has learned from the audio so far, exactly like pressing 0 in the " +
      "app, so tracking re-locks from the music that follows. Use it when the tracked tempo or " +
      "phase is wrong and stays wrong, for example right after a hard cut to a track at a very " +
      "different tempo. If the tempo is right but beat-driven output lands on the wrong beat, " +
      "use tap_tempo instead; if the tracker keeps choosing half or double time, set_tempo " +
      "tempo_bias is the fix, not a reset. " +
      "\n\n" +
      "Docs note: the docs describe this as the 0 key on the Tempo page. read_doc tempo.",
  },
  play_file: {
    title: "Play an audio file into AudioSlice",
    description:
      "Make AudioSlice analyse an audio file instead of its live input: the file plays in real " +
      "time through the computer's default output (or silently with mute) and every stem, beat " +
      "and modulator responds as if it were arriving live. The input device is ignored until the " +
      "file ends or stop_file is called, then live input resumes. Use it to test tracking or a " +
      "modulator against a known recording, or to compare settings on the same music; to change " +
      "which live input AudioSlice listens to, use select_audio_device instead. It replaces " +
      "whatever is playing into AudioSlice, so do not use it during a performance without asking.",
    args: {
      path: "Full path to a WAV, AIFF or FLAC file on this computer.",
      mute: "Analyse without sound: the output device plays silence. Default false.",
      start_s: "Where in the file to start, in seconds. Default 0.",
      end_s: "Where to stop, in seconds. Default: the end of the file.",
    },
  },
  stop_file: {
    title: "Stop playing a file into AudioSlice",
    description:
      "Stop a file started with play_file and go back to the live audio input. Fails if no file " +
      "is playing.",
  },
  list_patches: {
    title: "List saved patches",
    description:
      "List the saved AudioSlice configurations by name. Call this before load_patch so you can " +
      "offer real names, and before save_patch so you do not silently overwrite one.",
  },
  save_patch: {
    title: "Save the current configuration",
    description:
      "Save the entire current configuration - every output and modulator - under a name, so it " +
      "can be restored later. Worth doing before any substantial reconfiguration, so there is a " +
      "way back. Saving over an existing name replaces it, so check list_patches first.",
    args: {
      name:
        "A name using letters, numbers, spaces, hyphens and underscores only (max 64).",
    },
  },
  load_patch: {
    title: "Load a saved configuration",
    description:
      "DESTRUCTIVE: replace the ENTIRE current configuration with a saved patch. Every existing " +
      "output and modulator is torn down and rebuilt, and anything not saved is lost. Always " +
      "confirm with the user first, and offer to save_patch the current state before " +
      "proceeding. Never call this during a live performance without explicit agreement - it " +
      "interrupts all output while the rebuild happens.",
    args: {
      name:
        "Patch name from list_patches.",
    },
  },
  get_blackout: {
    title: "Get blackout state",
    description:
      "Check whether output blackout is currently active. When blackout is on, all OSC output " +
      "is silenced without stopping audio analysis or inference.",
  },
  set_blackout: {
    title: "Set blackout state",
    description:
      "Turn blackout on or off to silence or resume all OSC output. " +
      "Unlike the UI keyboard shortcut which toggles, this sets the blackout state explicitly.",
    args: {
      enabled:
        "true to silence all outputs, false to resume normal output transmission.",
    },
  },
  set_midi_enabled: {
    title: "Enable or disable MIDI control",
    description:
      "Turn AudioSlice's external MIDI input control on or off. When enabled, a connected MIDI " +
      "controller can trigger AudioSlice functions mapped via set_midi_binding (such as Reset " +
      "Detector, Blackout, Tempo Faster/Slower/Neutral, and Tap Tempo). Note: you do not need " +
      "MIDI control to trigger those actions yourself - call tap_tempo, reset_model, set_blackout " +
      "or set_tempo directly. Use this tool only when configuring a hardware or virtual MIDI " +
      "controller for the user.",
    args: {
      enabled:
        "true to enable MIDI input control and open the selected MIDI device, false to disable it.",
    },
  },
  list_midi_devices: {
    title: "List MIDI input devices",
    description:
      "List the MIDI input interfaces currently available on this machine, whether MIDI control " +
      "is enabled and listening, and which MIDI device is selected. Call this before " +
      "select_midi_device so you can pass an exact device name or identifier.",
  },
  select_midi_device: {
    title: "Select the active MIDI input device",
    description:
      "Choose which MIDI input interface AudioSlice listens to for external MIDI control. Call " +
      "list_midi_devices first to see the connected devices and their exact names and " +
      "identifiers. Supply either name or identifier (or both). If MIDI control is not yet " +
      "enabled, call set_midi_enabled(true) so AudioSlice begins listening on the selected device.",
    args: {
      name:
        "Display name of the MIDI input device, from list_midi_devices.",
      identifier:
        "Platform device identifier, from list_midi_devices. Optional if name is given.",
    },
  },
  get_midi_bindings: {
    title: "List MIDI function bindings",
    description:
      "List every AudioSlice function that can be controlled via MIDI, along with its function " +
      "key, display name, and current MIDI channel and Note or CC assignment. Call this before " +
      "set_midi_binding to discover the exact function keys supported by the running version of " +
      "AudioSlice and to inspect existing mappings.",
  },
  set_midi_binding: {
    title: "Set or clear a MIDI function binding",
    description:
      "Assign a MIDI channel and either a MIDI Note (by number 0-127 or note name like \"C4\" or " +
      "\"F#3\", where C4 = 60) or a MIDI CC controller number (0-127) to a controllable " +
      "AudioSlice function, or clear an existing binding with clear=true. Call get_midi_bindings " +
      "first to see the available function keys (currently resetDetector, blackout, tempoFaster, " +
      "tempoSlower, tempoNeutral, tapTempo, plus any added in newer builds). Each Note or CC on " +
      "a channel can only be bound to one function at a time; assigning a combination already " +
      "used by another function automatically unassigns the previous one. A blackout binding is " +
      "momentary: blackout is on only while the note or CC is held.",
    args: {
      function:
        "Function key from get_midi_bindings (e.g. \"resetDetector\", \"blackout\", " +
        "\"tempoFaster\", \"tempoSlower\", \"tempoNeutral\", \"tapTempo\").",
      channel:
        "MIDI channel, 1..16. Defaults to 1 (or preserves the function's existing channel).",
      note:
        "MIDI note to bind: either a note number (0..127) or a note name such as \"C4\", " +
        "\"F#3\", or \"Bb2\" (middle C is C4 = 60). Mutually exclusive with cc and clear.",
      cc:
        "MIDI CC controller number to bind (0..127). Mutually exclusive with note and clear.",
      clear:
        "Set true to remove the MIDI binding from this function.",
    },
  },
  set_audioslice_token: {
    title: "Save the AudioSlice API token",
    description:
      "Store the API token so this extension can talk to AudioSlice. Only needed if AudioSlice " +
      "has a token configured - by default it does not, and everything works with no setup. " +
      "Call this when a tool reports a 401, after asking the user to copy the token from " +
      "AudioSlice's Advanced settings. It is saved locally and reused in future conversations.",
    args: {
      token:
        "The token from AudioSlice > Advanced settings.",
    },
  },
  get_license_status: {
    title: "Get this copy's license",
    description:
      "This copy of AudioSlice's license, as AudioSlice holds it (no internet needed): free " +
      "trial with days left, activated with a serial, not set up yet, or not valid and why; " +
      "whether output is allowed; the email and serial; and until when new versions are " +
      "included. Call it when asked about the license, the trial or the serial, or when " +
      "get_status says output is off because of the license. It does not ask VJ Lab - use " +
      "refresh_license for that, and get_account for every serial and computer on the email. " +
      "Licenses are entered and changed in AudioSlice (Help > License...), not through these tools.",
  },
  get_account: {
    title: "Get the VJ Lab account",
    description:
      "Every serial registered to this license's email, from VJ Lab (AudioSlice asks over the " +
      "internet): each serial's product and status, which computers it is active on and when " +
      "each was last seen, until when new versions are included, and download links for the " +
      "newest versions it covers. Use it for questions like \"which computers is my license on\" " +
      "or \"where do I download\". It changes nothing: to free a computer's seat, renew, or have " +
      "the serials emailed again, send the user to the account page it names.",
  },
  check_for_updates: {
    title: "Check for a newer AudioSlice",
    description:
      "Whether a newer version of AudioSlice than the one running is available for this " +
      "computer's platform and covered by this license, with its download link, and whether " +
      "newer releases exist that need a renewal. AudioSlice asks VJ Lab over the internet. It " +
      "installs nothing.",
  },
  refresh_license: {
    title: "Refresh the license",
    description:
      "Ask VJ Lab about this copy's license now instead of waiting for AudioSlice's own check. " +
      "A purchase, a renewal or a restored serial takes effect at once. Anything that would " +
      "reduce access (a refund, a revoked serial, a computer removed on the account page) is " +
      "kept and only applies the next time AudioSlice starts, so output never stops in the " +
      "middle of a show. Use it after the user buys or renews, or when the license looks out " +
      "of date.",
  },
};

export const PROMPTS = {
  what_can_i_do: {
    title: "What can I do with this track?",
    description:
      "Analyse what is playing and suggest what to drive with it.",
  },
  setup_beat_lighting: {
    title: "Set up beat-synced lighting",
    description:
      "Create beat-driven OSC triggers, staggered so they do not collide.",
  },
  debug_no_output: {
    title: "Why isn't my OSC arriving?",
    description:
      "Work through why a receiver is showing nothing.",
  },
  review_setup: {
    title: "Review my current setup",
    description:
      "Audit the existing configuration for problems.",
  },
  connect_visuals_app: {
    title: "Connect me to Resolume / TouchDesigner / Synesthesia",
    description:
      "Set up OSC output for a specific visuals application, using its own guide.",
  },
};
