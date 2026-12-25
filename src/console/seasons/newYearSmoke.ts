/**
 * New Year's in the smoke: the odd firework all week, a few more of them on the
 * day, and a volley at the moment the day begins, if the page is open then. Held
 * still, there is none.
 */
import { FIREWORK, FIREWORK_GLYPHS } from "./fireworks.js";
import type { SmokeArt } from "./smokes.js";

// Jade and a pale cool gold: the fire has the reds, oranges and yellow, a peer blue and purple, a provider pink.
const JADE = { dark: "#5fe0a8", light: "#0b7f56" };
const GOLD = { dark: "#f4f0cc", light: "#857000" };
export const NEW_YEAR_TONES = [JADE, GOLD] as const;

// leaves() is the n-th firework, one in every stretch from first(), which comes soon in a preview. The
// week's go up until the day begins and the day's after the HUSH that follows its volley, by when each
// leaves, so one already up finishes. skyAt() spreads the n-th of them over the smoke's middle.
const GLSL = `${FIREWORK}
const float WEEK_EVERY=300.0; const float DAY_EVERY=60.0;
const int SHOTS=9; const float HUSH=45.0;
const float SHOT[SHOTS]=float[SHOTS](0.3,1.9,3.2,5.0,6.1,7.9,9.8,10.2,10.7);
vec2 skyAt(float n){
  float edge=min(fwSpread()+1.0,uGrid.x*0.5);
  return vec2(mix(edge,uGrid.x-edge,fract(n*0.618+uSeed.x)),uGrid.y*(0.42+0.2*fract(n*0.755+uSeed.y)));
}
float first(){return uPreviewAt>-1e5?uPreviewAt+10.0:60.0;}
float leaves(float n,float every){return first()+n*every+(uPreviewAt>-1e5?10.0:20.0)*fract(n*0.382+uSeed.z);}
void season(vec2 c,float t,inout float b,inout float age,inout float kind){
  if(uStill>0.5) return;
  for(int i=uDay>0.5?0:SHOTS;i<SHOTS+2;i++){
    float n=float(i), seed=-1.0-n, go=uDayAt;
    if(i<SHOTS) go+=SHOT[i];
    else {
      bool week=i==SHOTS;
      float every=week?WEEK_EVERY:DAY_EVERY;
      n=floor((t-first())/every); seed=n;
      if(n<0.0) continue;
      go=leaves(n,every);
      if(week?uDay>0.5&&go>=uDayAt:uDay<0.5||go<uDayAt+HUSH) continue;
    }
    if(t<go||t>go+FW_LIFE) continue;
    firework(c,t-go,skyAt(n),seed,mod(n,2.0),b,age,kind);
  }
}`;

const all = { from: 0, count: [...FIREWORK_GLYPHS].length };

export const newYearSmoke: SmokeArt = {
  glyphs: FIREWORK_GLYPHS,
  kinds: [{ ...all, tone: 0 }, { ...all, tone: 1 }],
  tones: NEW_YEAR_TONES,
  glsl: GLSL,
};
