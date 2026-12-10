# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-10

### Added

- D-Link Wi-Fi smart plugs (DSP-W215, DSP-W110 and the other HNAP plugs),
  controlled on the local network through their HNAP API, without the mydlink
  cloud.
- Plugs found automatically over mDNS (relayed by Gladys) or by IP address;
  one PIN code field for all the plugs, the integration finds which code opens
  which plug; each plug followed by its MAC address when its IP address
  changes.
- Features: on/off for every plug; power (W), energy (kWh) and plug
  temperature (°C) for the models that measure them (DSP-W215).
- Refresh interval from 10 seconds to 5 minutes (30 seconds by default).
- Wrong PIN codes are never tried in a burst: one code per plug at a time,
  30 seconds apart after a refusal; the code that opened a plug is tried
  first.
- Dashboard widget "D-Link plugs": state and power of every plug, All off
  button.
- Scene triggers "A D-Link plug stops answering" and "A D-Link plug answers
  again", scene action "Toggle a D-Link plug".
- Interface, messages and documentation in English, French, German and
  Spanish.

[Unreleased]: https://github.com/guim31/gladys-dlink-plugs/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-dlink-plugs/releases/tag/v1.0.0
