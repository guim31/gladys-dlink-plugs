# D-Link Wi-Fi plugs for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration for the
D-Link Wi-Fi smart plugs of the mydlink Home range (DSP-W215, DSP-W110 and
the other HNAP plugs), controlled on the local network through their HNAP API:
no mydlink account, no cloud. The Gladys counterpart of Home Assistant's
[`dlink`](https://www.home-assistant.io/integrations/dlink/) integration.

> **Developed without the hardware: feedback welcome.** Tested against a
> simulated plug that checks the HMAC signatures like a real one and answers
> with responses recorded from a DSP-W215. Please report how it works with
> yours: https://github.com/guim31/gladys-dlink-plugs/issues

## Features

- Plugs found automatically (mDNS `_dhnap._tcp`, relayed by Gladys), or by IP
  address.
- One PIN code field for all the plugs: the integration finds which code opens
  which plug.
- **On/off** for every plug; **power** (W), **energy** (kWh) and **plug
  temperature** (°C) for the models that measure them (DSP-W215), read from
  each plug's own module list.
- Each plug is known by its MAC address: a new DHCP address is followed.
- Dashboard widget **D-Link plugs**: state and power of every plug, **All off**
  button.
- Scene triggers **A D-Link plug stops answering** / **answers again**, scene
  action **Toggle a D-Link plug**.
- Four languages: English, French, German, Spanish.

## Requirements

- Gladys 5.1 or later.
- D-Link HNAP plugs set up with the mydlink Home app, on the network of Gladys.
- The PIN code printed under each plug.
- Not supported: DSP-W115 and DSP-W118 with a recent firmware (WebSocket
  protocol instead of HNAP).

## Installation

In Gladys: **Integrations → Install from GitHub**, with
`https://github.com/guim31/gladys-dlink-plugs`. Type the PIN codes in the
configuration, then open the **Discovery** tab and add your plugs. Full guide:
[English](docs/en.md), [français](docs/fr.md), [Deutsch](docs/de.md),
[español](docs/es.md).

## How it works

HNAP is SOAP over HTTP on `http://<plug>/HNAP1/`, signed with HMAC-MD5:

| Action                                    | Use                                       |
| ----------------------------------------- | ----------------------------------------- |
| `Login` (request, then login)             | challenge, then session with the PIN      |
| `GetDeviceSettings`                       | MAC address, model, name, firmware        |
| `GetModuleSOAPActions`                    | what the plug offers (meter, thermometer) |
| `GetSocketSettings` / `SetSocketSettings` | the socket (module 1)                     |
| `GetCurrentPowerConsumption`              | power in W (module 2)                     |
| `GetPMWarningThreshold`                   | energy counter in kWh (module 2)          |
| `GetCurrentTemperature`                   | temperature in °C (module 3)              |

The session is kept and opened again when the plug drops it (HTTP 403).
Requests to one plug are sent one at a time. The plugs are published with
`should_poll: false`: the container's own clock reads every added plug at the
configured interval (30 s by default), publishes only the changes, reports a
plug as not answering after two missed readings, and looks for it again over
mDNS every 10 minutes.

## Checked, and what was not

Checked: the test suite drives the integration against the SDK's fake Gladys
and fake plugs (`tools/fake-hnap.mjs`, real HTTP servers implementing the
two-step login and checking `LoginPassword` and `HNAP_AUTH` like a plug,
answering with the DSP-W215 responses recorded by ioBroker.mydlink): login
keys against values computed independently with Python, wrong PIN, session
dropped, hung plug, plug unplugged and back, address change, unsupported
DSP-W115, commands, widget, scene action and triggers, and the conformity of
every published device with the Gladys core. The Docker image was run under
the Gladys sandbox constraints against a fake plug in another container.

Not checked: real plugs (none at hand), a real Gladys instance, old DSP-W215
firmwares (1.x, Home Assistant's "legacy protocol"), the DSP-W110 responses
(derived from the DSP-W215 ones: same socket module, no meter), and whether
the energy counter of a given firmware restarts each period.

## Limitations

- Local network only; the mydlink cloud is never used.
- States are read, not pushed: a change made on the plug reaches Gladys at the
  next reading.
- Schedules and the other settings stay in the mydlink app.
- No power reading on the 1.x firmwares of the DSP-W215 (they serve it on
  another page, `my_cgi.cgi`); update the plug.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
node tools/fake-hnap.mjs --model DSP-W215 --pin 123456 --port 8080   # a fake plug
```

See [CLAUDE.md](CLAUDE.md) for the project rules.

## Credits

- [pyW215](https://github.com/LinuxChristian/pyW215) (MIT, © Christian
  Brædstrup) and Home Assistant's
  [`dlink`](https://github.com/home-assistant/core/tree/dev/homeassistant/components/dlink)
  integration (Apache 2.0): the HNAP actions and the login algorithm.
- [bikerp/dsp-w215-hnap](https://github.com/bikerp/dsp-w215-hnap) (MIT, ©
  bikerp): the original reverse engineering and its wiki.
- [ioBroker.mydlink](https://github.com/iobroker-community-adapters/ioBroker.mydlink)
  (MIT, © iobroker-community-adapters): the mDNS service and TXT keys, the
  session handling, and the recorded DSP-W215 responses used as test fixtures
  (`test/fixtures/hnap`, MAC address and name replaced).
- Cover: the D-Link wordmark from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:D-Link_wordmark.svg)
  (public domain, trademark of D-Link Corporation).
- Built from the official
  [JavaScript integration template](https://github.com/GladysAssistant/integration-template-js).

## Disclaimer

D-Link and mydlink are trademarks of D-Link Corporation. This project is not
affiliated with or endorsed by D-Link.

## License

[Apache-2.0](LICENSE)
