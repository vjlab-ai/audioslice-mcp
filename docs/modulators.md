# Realtime musical outputs (modulators)

Finally, the fun part: the things the AudioSlice engine can output to your visuals.

The engine updates once every 11ms, and runs light as a feather: no GPU usage, and around 2-3% of CPU generally (300-600 MB of RAM). Less than a Chrome tab.

Here's a quick reference of the availiable signals:

| Source | Loudness | Onsets | Pan | Spread | Pitch | Accuracy |
| :-- | :--: | :--: | :--: | :--: | :--: | :--: |
| **All drums** | 🔵 | — | — | — | — | High |
| &nbsp;&nbsp;&nbsp;&nbsp;**Kick** | 🔵 | 🔴 | — | — | — | High |
| &nbsp;&nbsp;&nbsp;&nbsp;**Snare** | 🔵 | 🔴 | 🟡 | 🟣 | — | High |
| &nbsp;&nbsp;&nbsp;&nbsp;**Hi-hat** | 🔵 | 🔴 | 🟡 | 🟣 | — | High |
| &nbsp;&nbsp;&nbsp;&nbsp;**Tom** | 🔵 | 🔴 | 🟡 | 🟣 | — | Moderate |
| &nbsp;&nbsp;&nbsp;&nbsp;**Percussion** | 🔵 | 🔴 | 🟡 | 🟣 | — | Low |
| **Entire Mix** | 🔵 | 🔴 | — | — | — | High |
| **Vocals** | 🔵 | — | 🟡 | 🟣 | 🟢 | High |
| **Bass** | 🔵 | — | — | — | 🟢 | High |
| **Other** *(everything else)* | 🔵 | — | 🟡 | 🟣 | — | Moderate |
| **Beat / downbeat** | — | 🔴 | — | — | — | High |
| **Is music?** | 🔵 | — | — | — | — | High |

The magic of AudioSlice is that the neural net at the heart of the engine adapts to almost any genre, BPM, or style you can throw at it.

🏆 **This differs significantly from most FFT-based trigger systems, which simply use FFT-magnitude (highly weighted towards low frequencies), and require constant fiddling with thresholds and filter cutoffs as genres, BPMs, and songs change.**

## Creating a new modulator

Expand the `Output group` and click **Add a new modulator** at the bottom of the group.

Then from there, you can select the modulator's `stem` and `type`. 

You can also select `expression` as the stem to combine signals in a formula. See [Expressions](#expressions) below.

### Select modulator `stem`

The `stem` is the kind of instrument or "thing", here are some example choices:

![](/modulators/select_stem.webp)

Largely, they are grouped into three categories:

* Melodic: harmonic 
* Percussive: atonal, "hits"
* Special: is music, beats, beat ramps, etc

### Select modulator `type`

Once you have selected your `stem`, you can select the `type`:

![](/modulators/select_type.webp)

The `type` is conditional on the stem. For instance, `vocals` doesn't have onsets, nor do `hihat`s have `pitch`! 

Mostly, these choices reflect musical realities, but sometimes it reflects what we were capaable of training into the network. We didn't want to give anyone signals that were not accurate or useful. 

## Output types 

### Energy (loudness)

A continuous signal representing the k-weighted loudness of this element in the mix, scaled to the `0-1` range. 

> Every frame, a value is sent, unless the value didn't change

Energy outputs are best used for modulating things that should vary instantaeously: size, speed, brightness, and so on.

![](/modulators/kick_loudness.webp)

You can adjust:

* `Threshold`: acts as a gate. You can filter out lower-loudness hits. We recommend keeping this value at the default, though
* `Smoothing`: a weighted moving average, applied to the signal, expressed in milliseconds update time. This is more useful for melodic elements like `bass`, `other`, or `vocals`, but don't let us yuck your yum!
* `Range`: defaults to `0-1` where silence is `0` and loudest so far is `1`, but if you'd like silence to be `100` and loudest possible to be `69`, you can do that!
* `Type`: FLOAT will output the value, INT will round to 0 or 1

For shaping the signal based on musical lengths using ADSR-like shapes, you can enable the Envelope Creator on the bottom. See [Envelope Creator](/audioslice/envelope-creator) to learn more.

### Onsets

A discrete event: did this hit or event happen? And if quantifiable, how "strong" was the event?

![](/modulators/hihat_onsets_switch.webp)

Onsets traditionally should be used with `Switch` enabled `ON`, as this means they emit single messages per "hit". This is great for triggering new clips, changing scenes, or generally events in your visuals that require discrete events rather than a continuous stream of values. 

Onsets have the following parameters:

- `path`: OSC path
- `type`: FLOAT for the floating point "strength" of each hit `0-1`, INT for `1` on hits
- `threshold`: only emit hits above this level on `0-1` scale. It's not good practice to constantly twiddle with this, the entire point of AudioSlice is that it is quite intelligent about detecting hits and you don't need to babysit it. However, some users like being able to have different settings, ie: one hihat for offbeat "main" hihats (higher threshold), and another for the 16th note straight hats underneath it (lower threshold)
- `range`: emit values from `min` to `max`. `min` can be greater than `max` or vice versa

Finally envelope creator can be used on onset types as well, see [Envelope Creator](/audioslice/envelope-creator) to learn more. 

### Beats

AudioSlice understands not only beats, but downbeats as well and is able to know "where the 1 is". 

This is an embarassingly difficult task across every genre for a model of our size and speed, and we think you'll find it a wonderful tool in your live-visuals-busking toolkit. 

> Downbeat detection is 4/4 only. For other meters, turn on **Disable downbeat detection in real-time tracker** in Tempo settings and set **Beats Per Measure** (2-8): AudioSlice still tracks the beat and tempo but counts the bars itself, and `Tap` sets where the 1 falls.

#### Beat onsets

You can set an OSC message to be fired only once (`Switch` mode `ON`), right on beat starts, and fire an INT value of `1`:

![](/modulators/beat_onset_switch.webp)

#### Beat shapes

Or use envelope creator to create shapes, firing FLOAT values in your range, sync'd to the music's BPM, with a decay of quarter notes:

![](/modulators/beat_env_float.webp)

#### Beat triggers every `N` beats

Or perhaps the most useful, trigger single beat events (`Switch` mode `ON` again), every `N` beats. Useful to trigger new scenes or color palettes.

![](/modulators/beat_every_8.webp)

Next to it, **Fire first** (the default) fires on the first beat of each cycle; **Skip first** skips it and fires one beat later. Firing every 2 beats, that's beats 1 and 3 versus 2 and 4.

While AudioSlice can detect downbeats (1 vs 2, 3, 4), if you'd like your `N` beats to "start" at a particular point, you can use the `Tap` button to sync your phrase starts:

![](/modulators/tap_for_one.webp)

Later models will do phrase change detection, but for now this offset is a little manual. 

#### Beat triggers `N` *times* every beat (Beat Divisions)

Kind of the inverse of the above. You can trigger sub-beat firings, for instance to fire on every 16th note, but only every 4 notes:

![](/modulators/beat_divisions.webp)

We got this feature request a lot from laser operators. 

#### Beat offsets: a sneaky feature

A sneaky but important feature is `Offset` which allows you to create events that fire on beat numbers like once every `128` beats, but with a sliiight offset in the nunmber of 11ms frames. This is great for triggering multiple OSC messages to trigger at the same time but ensuring that one comes before another.

As an example, switching the deck in Resolume, but also clicking play on the first column, every 128 beats:

* Every 128 beats, offset 0: trigger change to next deck
* Every 128 beats, offset 1: play column 1

It's a little hacky but works well to send a "packet" of OSC messages while ensuring ordering.

Here's what it looks like to delay a single frame:

![](/modulators/beat_offset.webp)

#### Beat ramps

You can also create "ramps" which go up or down over the course of `N` beats:

![](/modulators/beat_ramp.webp)

While AudioSlice can detect downbeats (1 vs 2, 3, 4), if you'd like your beat ramp to "start" at a particular point, you can use the `spacebar` key to sync your phrase starts:

![](/modulators/tap_for_one.webp)

Later models will do phrase change detection, but for now this offset is a little manual.

### Pitch

For `vocals` and `bass`, AudioSlice traces the extracted pitch contour in realtime. 

While the network is capable of extracting semitones (exact pitch), we only output the `0-1` scaled movement of that element, since in visuals **the relative movement** is what's important.

(Otherwise music in different keys to occupy different visual range than others.)

![](/modulators/vocals_pitch.webp)

Often a threshold in the `0.1-0.2` range with a smoothing in the 20-50ms range tends to look quite good. 

Note also that "silence" for the pitch modulators maps to the `min` of the range, or at default, `0.0`.

### Pan

The position in the stereo field of the stem. The midpoint (`(min+max)/2`, or `0.5` as default) is center, while left and right values deviate from center either towards `min` or `max` of your modulator's range.

![](/modulators/snare_pan.webp)

In general the engine "exagerates" this value to make for more dramatic visuals. Feel free to smooth or threshold it.

### Spread

The wideness of the extracted stem in the stereo field. `min` value is completely mono, while `max` would be as wide as possible. 

![](/modulators/vocals_spread.webp)

Here also, the engine "exagerates" this value to make for more dramatic visuals. Feel free to smooth or threshold it.

## Expressions

Want a visual to respond to more than one signal, or follow a shape of your own? An expression modulator evaluates a formula every engine frame and sends the result as an OSC value.

### Creating an expression modulator

1. Add a modulator to an output group and choose `expression` in its stem selector.
2. Expand the modulator, enter an **OSC Path**, and choose **Float** or **Int** for the output type.
3. Enter a formula in **Expression**, then press Enter or leave the field to apply it. For example:

   ```
   0.5 + 0.5 * sin(beatCount() * TAU)
   ```

   This gives you a wave from 0 to 1 that completes one cycle per beat.

![An expanded expression modulator showing its formula and live output graph](/modulators/expression-modulator.webp)

*Above: another beat-synced expression and its live graph.*

An empty expression is valid and outputs zero. If a formula has an error, AudioSlice highlights the problem and shows a message below the field; the last valid expression stays active. Expressions can be up to 511 UTF-8 bytes long.

The graph autoscales to the values it has seen, including zero. Its range expands as needed and resets when you apply a different expression. This changes the display only, not the OSC value.

::: info
Expressions read the raw signals each frame. They bypass the usual threshold, smoothing, envelope, inversion and range controls: do any scaling or shaping in the formula itself. **Float** sends the result as a float; **Int** rounds it to an integer. As with other modulators, an empty OSC path sends nothing.
:::

### Signal names

Write a signal as `stem.variable`, for example `vocals.energy` or `kick.onset`. `energy` is loudness, and `audio` is the entire mix. Names are case-sensitive.

These are the combinations accepted in expressions (the regular modulator selector has its own available types):

| Stem | Variables |
| :-- | :-- |
| `vocals`, `bass` | `energy`, `pan`, `spread`, `pitch` |
| `other`, `drums` | `energy`, `pan`, `spread` |
| `kick` | `energy`, `onset` |
| `snare`, `hihat`, `perc`, `tom` | `energy`, `pan`, `spread`, `onset` |
| `audio` | `energy`, `onset` |
| `beat`, `downbeat` | `onset` |
| `beat_ramp`, `is_music` | `energy` |

A stem with only one variable can be written on its own: `beat` means `beat.onset`, and `beat_ramp` means `beat_ramp.energy`. A stem with more than one variable, such as `vocals`, needs the variable name.

### Operators

Values are floating-point numbers; literals can include decimals or scientific notation, like `.5` or `1.5e2`. Operators follow C-style precedence, from highest to lowest:

| Precedence | Operators | Meaning |
| :-- | :-- | :-- |
| Highest | `()`, function calls | Grouping and calls |
| | `+`, `-`, `!` | Unary plus, negation, logical NOT |
| | `*`, `/`, `%` | Multiply, divide, floating-point remainder |
| | `+`, `-` | Add, subtract |
| | `<`, `<=`, `>`, `>=` | Comparisons |
| | `==`, `!=` | Equality |
| | `&&` | Logical AND |
| | `\|\|` | Logical OR |
| Lowest | `? :` | Conditional: `condition ? if_true : if_false` |

Comparisons and logical operators return `1` or `0`. Zero and NaN are false; other values are true. `&&` and `||` short-circuit, and only the selected side of `? :` is evaluated. There is no `^` operator; use `pow(x, y)` for powers.

### Functions and constants

| Function | What it does |
| :-- | :-- |
| `abs(x)`, `ceil(x)`, `floor(x)`, `round(x)` | Absolute value and rounding |
| `frac(x)` | Fractional part, `x - floor(x)`; for example, `frac(-0.25)` is `0.75` |
| `sign(x)` | Returns `-1`, `0` or `1` |
| `min(x, y)`, `max(x, y)` | Smaller or larger value |
| `sqrt(x)`, `pow(x, y)` | Square root and power |
| `log(x)`, `log10(x)`, `exp(x)` | Natural log, base-10 log and exponential |
| `sin(x)`, `cos(x)`, `tan(x)` | Trigonometry, with angles in radians |
| `clamp(x, min, max)` | Limits a value to the bounds; reversed bounds are swapped |
| `random(x)` | Draws a uniform value in `[0, 1)` and multiplies it by `x` each time it is evaluated |
| `time()` | Seconds since AudioSlice started |
| `beatInBar()` | Current beat number within the bar, starting at 1 |
| `beatCount()` | Running beat count plus the fractional position within the current beat |

`beatInBar()` and `beatCount()` return `0` when no clock source is set. `beatInBar()` stays at the current beat number throughout that beat; it is not an onset pulse.

The constants `E`, `PI` and `TAU` are uppercase and case-sensitive. `TAU` is a full turn, or `2 * PI`.

### Ideas to try

```
max(kick.energy, vocals.energy)
```

Follow whichever is louder, the kick or the vocals.

```
clamp(vocals.energy * 2, 0, 1)
```

Boost vocal loudness while keeping the result between 0 and 1.

```
beatInBar() == 1 ? vocals.energy : 0
```

Follow vocal loudness during the first beat of each bar; output zero on the other beats.

```
frac(beatCount() / 4)
```

Make a ramp that repeats every four beats.

::: tip
Expressions can return values outside `0-1`. If the final result is NaN or infinite (for example, from division by zero), AudioSlice outputs `0`. Use `clamp()` when your visual expects a bounded range.
:::

## Output stems

A quick taxonomy on what we defined as a particular stem. 

> You may not agree, there are no "correct" choices here. But based on talking to many visual artists about what musical elements they wanted to map visual events to, these are the rough decisions the network is trained on

### Stem taxonomy

* `Kick`: self-explanatory, will trigger unless high-passed significantly
* `Snare`: claps, snares, and rimshots
* `HiHats`: open & closed, shakers, and some other high frequency rhythmic hits. Does NOT include cymbals, or rides. 
* `Toms`: mostly used in drum fills, the kind you'd find on a drum kit
* `Perc`: large misc category, which has lower accuracy. Congas, cowpells, triangles, and a list far too long to enumerate here
* `Vocals`: any leading vocals, or melodic elements in a chorus that substitute for them (ie: guitar solo, sax solo, etc). Background vocals or vocal stutters are binned into `other`
* `Bass`: low frequency, melodic. Includes upper harmonics of bass elements, which can be quite dramatic in some genres like dubstep
* `Other`: the garbage disposer of stems. **Everything** else. Guitar, piano, synths, FX, background vocals, vocal stutters, etc.

Ultimately, no one will quite agree on a perfect taxonomy, so in later versions we will allow for even more granular separation of stems.
