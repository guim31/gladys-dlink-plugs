// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+).
//
// Turning a plug on or off is already a core scene action on its feature;
// this adds what the core cannot do: invert the socket whatever it is now
// (a button that flips a lamp), reading the plug first, and say whether it is
// on afterwards.
// -----------------------------------------------------------------------------

export const SCENE_ACTIONS = {
  async toggle(hub, { fields }) {
    return { on: await hub.toggle(fields.device) };
  },
};
