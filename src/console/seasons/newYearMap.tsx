/**
 * New Year's on the map: the odd firework all week, more often on the day, and a
 * few together the first time the map is open on the day, at any hour, once for
 * each time the page is loaded. The smoke's volley is tied to midnight instead.
 */
import { mapFireworks } from "./mapFireworks.js";
import { NEW_YEAR_TONES } from "./newYearSmoke.js";

export const NewYearMap = mapFireworks({ tones: NEW_YEAR_TONES, first: 60, week: 150, day: 75, volley: [1.2, 2.7, 3.6, 5.4] });
