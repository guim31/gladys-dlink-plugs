# D-Link Wi-Fi plugs

Control the D-Link Wi-Fi smart plugs of the mydlink Home range from Gladys,
through their local HNAP API: no mydlink account, no cloud.

| Model    | In Gladys                                                  |
| -------- | ---------------------------------------------------------- |
| DSP-W215 | Switch (on/off), power, energy and temperature of the plug |
| DSP-W110 | Switch (on/off)                                            |

Other HNAP plugs of the family work the same way: the integration reads what
each plug offers from its own module list.

> **Developed without the hardware: feedback welcome.** This integration was
> built from the protocol used by Home Assistant (pyW215 library) and
> ioBroker.mydlink, and tested against a simulated plug that checks the
> signatures like a real one and answers with the responses those projects
> recorded from a DSP-W215. Tell us how it works with yours:
> https://github.com/guim31/gladys-dlink-plugs/issues

## What you need

- Gladys 5.1 or later.
- D-Link plugs set up on your Wi-Fi with the mydlink Home app, on the same
  local network as Gladys.
- The PIN code of each plug: 6 digits printed under the plug (and on the card
  in the box).
- The DSP-W115 and DSP-W118 with a recent firmware speak another protocol
  (WebSocket): they are not supported, the search says so.

## Set up

1. In Gladys, open **Integrations**, then install **D-Link Wi-Fi plugs** from
   the store (or **Install from GitHub** with
   `https://github.com/guim31/gladys-dlink-plugs`).
2. In **PIN codes of the plugs**, type the PIN code of each plug, separated by
   commas. The integration finds which code opens which plug.
3. Open the **Discovery** tab: the plugs on the network are found
   automatically (mDNS, relayed by Gladys). Add the ones you want.
4. A plug is not found (another subnet, mDNS filtered)? Type its IP address in
   **IP addresses of the plugs**, then run **Search for D-Link plugs**. Give it
   a fixed address in your router.

Settings:

- **PIN codes of the plugs**: a secret field, never shown again. To add a
  plug, type all the codes again. So that no plug locks its logins after
  wrong codes, each plug gets one code at a time, 30 seconds apart after a
  refusal: with several codes, finding every plug can take a few minutes.
  The code that opened a plug is remembered (until the integration
  restarts) and tried first.
- **IP addresses of the plugs**: optional, separated by commas; `:port` only
  if the plug does not listen on port 80.
- **Refresh interval**: how often each added plug is read (10 s, 30 s, 1 min,
  2 min or 5 min; 30 s by default). Home Assistant reads them every 2 minutes.
- **Language of the feature names**: used when you add a plug.

## The Gladys devices

Each added plug has:

- **On/off**: the socket.
- **Power** (DSP-W215): the power drawn now, in W.
- **Energy** (DSP-W215): the plug's energy counter, in kWh. Depending on the
  firmware, the counter can start again from zero at the start of the period
  set in the mydlink app (each month, for example).
- **Plug temperature** (DSP-W215): the temperature inside the plug, in °C — not
  the room's.

The device name is the one given in the mydlink app; rename it in Gladys if
you like. A press on the plug's button or a mydlink schedule reaches Gladys at
the next reading. The badge of each plug says whether it answers (local) or
not (unreachable). Each plug is known by its MAC address: when its IP address
changes, the integration finds it again over mDNS.

## Dashboard widget

**D-Link plugs**: every D-Link plug at a glance, with its state, the power it
draws (DSP-W215) or "not answering", and an **All off** button (with a
confirmation) for when you leave home or go to bed.

Widget settings: **Plugs shown** (leave empty for all, 10 at most) and **Show
the All off button**.

## Scenes

### Triggers

- **A D-Link plug stops answering**: two readings in a row without an answer
  (unplugged, power cut, Wi-Fi lost). Optional plug filter; the `name`
  variable holds its name.
- **A D-Link plug answers again**: the plug is back after it stopped
  answering.

Nothing fires for a plug that was already unreachable when the integration
started.

### Actions

- **Toggle a D-Link plug**: off if it is on, on if it is off, read from the
  plug first (a press on its button is taken into account). Output: `on`.

Turning a plug on or off uses the usual Gladys scene action on its **On/off**
feature; a threshold on **Power** (a washing machine that finishes) uses the
usual device condition.

### Scene ideas

- The washing machine is done: **Power** falls below 3 W, send a
  message.
- **A D-Link plug stops answering** on the freezer plug: send a message.
- A Zigbee button: **Toggle a D-Link plug** of the living room lamp.

## Troubleshooting

- **"No PIN code matches"** in the search report: check the codes in **PIN
  codes of the plugs** (6 digits under each plug).
- **Not found in Discovery**: check that the plug is on the same network as
  Gladys, then type its IP address in the settings.
- **"Not supported"**: a DSP-W115 or DSP-W118 with a recent firmware, which
  no longer speaks HNAP.
- **"Not answering"**: the plug is unplugged, out of Wi-Fi range or has a new
  IP address; the integration looks for it again every 10 minutes. A fixed
  address in the router avoids it.
- Logs: set `LOG_LEVEL=debug` on the integration to see the cause of each failed request.

## Limits

- Local network only: the mydlink cloud is never used.
- The plugs are read, not pushed: a change made on the plug reaches Gladys at
  the next reading.
- The schedules and the other settings stay in the mydlink app.
- Old DSP-W215 firmwares (1.x, the "legacy protocol" of Home Assistant): the
  power may be missing; update the plug in the mydlink app.
- Developed without the hardware (see above).

D-Link and mydlink are trademarks of D-Link Corporation. This integration is
not affiliated with or endorsed by D-Link.
