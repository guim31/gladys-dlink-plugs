// -----------------------------------------------------------------------------
// Scene triggers: a plug stops answering, or answers again.
//
// Gladys does not know whether a plug is reachable: a plug unplugged keeps
// its last state forever. The hub reads every added plug on its clock: two
// readings missed in a row make it unreachable, the first answer after that
// makes it reachable again. Nothing fires on the first verdict after a start:
// a plug already unplugged when the integration starts is a state, not a
// change.
// -----------------------------------------------------------------------------

export const TRIGGERS = {
  OFFLINE: 'device_offline',
  ONLINE: 'device_online',
};
