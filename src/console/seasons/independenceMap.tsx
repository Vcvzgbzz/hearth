/** Independence Day on the map: the odd firework all week, and more of them on the evening of the day, some of them willows. */
import { RING, WILLOW } from "./burst.js";
import { INDEPENDENCE_TONES, SHOW_FROM } from "./independenceSmoke.js";
import { mapFireworks } from "./mapFireworks.js";

export const IndependenceMap = mapFireworks({
  tones: INDEPENDENCE_TONES, first: 60, week: 150, day: 75, volley: [], dayForms: [RING, RING, WILLOW], dayFrom: SHOW_FROM,
});
