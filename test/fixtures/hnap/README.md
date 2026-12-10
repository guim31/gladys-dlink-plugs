# HNAP fixtures

Responses of a DSP-W215 recorded by
[ioBroker.mydlink](https://github.com/iobroker-community-adapters/ioBroker.mydlink)
(MIT, © iobroker-community-adapters, `test/*.xml`), served by the fake plug
(`tools/fake-hnap.mjs`):

| File                           | Source                             |
| ------------------------------ | ---------------------------------- |
| `login-challenge.xml`          | `loginResult.xml`                  |
| `w215-device-settings.xml`     | `dspW215DeviceSettings.xml`        |
| `w215-module-soap-actions.xml` | `dspW215GetModuleSOAPActions.xml`  |
| `w215-socket-settings.xml`     | `dspW215StateTrue.xml`             |
| `w215-power.xml`               | `dspW215PowerConsumption.xml`      |
| `w215-total-consumption.xml`   | `dspW215TotalPowerConsumption.xml` |
| `w215-temperature.xml`         | `dspW215Temperature.xml`           |
| `w115-login-fault.xml`         | `dspW115LoginFault.xml`            |

Anonymized: the MAC address is one of the documentation range
(`00:00:5E:00:53:xx`, RFC 7042) and the device name is invented.

The two `w110-*` files are derived from the DSP-W215 ones (no DSP-W110
recording was found): same socket module, no meter nor thermometer module,
model and firmware changed.
