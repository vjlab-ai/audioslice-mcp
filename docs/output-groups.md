# Output groups

> Configure the `host:port` to send a group of modulators' output to.

AudioSlice doesn't draw your visuals. It produces control signals (OSC messages) which can control programs that draw your visuals like:

- TouchDesigner
- Resolume
- Synesthesia
- VDMX
- Unreal Engine

... or anything else that takes OSC. 

::: info
AudioSlice outputs OSC only.
:::

## Creating a new output group

An `Output group` holds modulators (kick, snare, beat ramps, etc), which send OSC to different OSC paths, but the same `host:port` combination. 

You can also name groups something useful. Here I've named the top group `Resolume`, since it sends to my Resolume Arena app over port 7000. 

To create a new `Output group`, click on `Outputs`, and click the button to create one:

![](/output_groups/annotated.webp)

## Editing an existing output group

Want to change your output group to a new port, or update the send rate?

![](/output_groups/edit_delete_close.webp)

If you click on the pencil icon, you can edit its properties:

![](/output_groups/edit_annotated.webp)

You can adjust various things like:

* `Host and port`: use `127.0.0.1` for `localhost`, and port numbers must be integers
* `Protocol` (OSC)
* `Send Every`: how often OSC packets are sent. 11ms is the fastest, but if your application doesn't handle that rate well, you can increase the update ms
* `Paths for beat/tempo messages`: this is usually done better via modulators which can send beat ramps or onset events, but if you need the numeric tempo as a FLOAT or INT (and don't want to use Ableton Link!), you can set these paths

Remember, each output group can have totally different settings -- so your TouchDesigner output group can send at a different rate vs your Resolume, vs your MaxMSP, etc. 

## Reordering output groups and modulators

You can organize the Outputs list by dragging either an output group or an individual modulator. Hover over a row to reveal the six-dot grip on its far left, then drag the grip or another non-interactive part of the row, such as a graph. Buttons, text fields, dropdowns and sliders still do their usual jobs.

- **Move a group:** drag its header. The group moves together with all of its modulators. Drop on the top half of another group's header to place it before that group, or on its bottom half to place it after the whole group.
- **Move a modulator:** drag it above or below another modulator, either in the same group or in another group using the same protocol. In an expanded group, drop on the header to put it first, or on the footer to put it last. Dropping on a collapsed group appends it.

The blue line shows where the item will land. Hold the pointer near the top or bottom of the list to scroll while dragging. Dropping outside the list cancels the move; it doesn't delete anything.

Moving a modulator to another group sends it to that group's `host:port`; its OSC path stays the same. The order is saved with your configuration. OSC transmission pauses briefly when a drop is committed, not while you're dragging.

Let's move on to modulators, the actual things that output data for your visuals!
