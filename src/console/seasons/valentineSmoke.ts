/**
 * Valentine's Day in the smoke: all week, now and then, a small heart floats up
 * off the coals, swaying, far slower than an ember. On the day, stoking the
 * hearth from the flame in the corner sends up a handful of them at once, a
 * larger one among them; where the smoke is only a few cells wide, a single small
 * one. A heart is always a whole picture several cells wide, so it is never taken
 * for an ember, which is one dot, though on the dark page one from the cloud is as pink.
 */
import type { SmokeArt } from "./smokes.js";
import { sprite } from "./sprite.js";

// Drawn from strokes, not the heart character, which some systems draw from a colour font.
export const SMALL_HEART = [
  "(\\/)",
  " \\/ ",
];
// The inside of the large one is no-break spaces: drawn, and blank, so no smoke shows through it.
const LARGE = [
  " _  _ ",
  "(\u00a0\\/\u00a0)",
  " \\\u00a0\u00a0/ ",
  "  \\/  ",
];
/** Rose: pale on the dark page, and deep enough to hold on the light one. */
export const HEART_TONE = { dark: "#ffa3bf", light: "#b8175c" };

const GLYPHS = "(\\/)_\u00a0";
const N = [...GLYPHS].length;

const plain = (rows: readonly string[]) => sprite(rows, rows.map((r) => " ".repeat(r.length)), "", GLYPHS);
const S = plain(SMALL_HEART), L = plain(LARGE);

/**
 * Seconds a stoke's hearts live, and the most by which one leaves after another. Together no more than
 * three of the gaps the smoke keeps between two stokes, so a handful is over before it, or the stoke
 * it joined, is pushed off the end of uStokeTimes.
 */
export const BURST_LIFE = 5.2, BURST_SPREAD = 0.8;

// heart() draws one with its top left cell at `at`, so the picture always moves whole.
// One loop and one call for them all, the bound not a constant: a compiler that unrolls it takes
// many times as long.
const GLSL = `
const float HEART_EVERY=190.0; const float HEART_FIRST=10.0; const float HEART_LIFE=24.0;
const float BURST_LIFE=${BURST_LIFE.toFixed(2)}; const float BURST_SPREAD=${BURST_SPREAD.toFixed(2)};
const int HS[${S.wide * S.rows.length}]=int[](${codes(S.rows)});
const int HL[${L.wide * L.rows.length}]=int[](${codes(L.rows)});
void heart(vec2 c,vec2 at,bool large,float v,inout float b,inout float age,inout float kind){
  ivec2 q=ivec2(floor(c)-floor(at)), size=large?ivec2(${L.wide},${L.rows.length}):ivec2(${S.wide},${S.rows.length});
  if(v<=0.0||q.x<0||q.y<0||q.x>=size.x||q.y>=size.y) return;
  int code=large?HL[q.y*size.x+q.x]:HS[q.y*size.x+q.x];
  if(code>0&&v>b){b=v;age=(float(code-11)+0.5)/${N}.0;kind=large?6.0:5.0;}
}
void season(vec2 c,float t,inout float b,inout float age,inout float kind){
  // One stretch of the coals for each heart of a handful: three from 24 cells across, nine from 144.
  float n=max(clamp(floor(uGrid.x/8.0),1.0,3.0),min(floor(uGrid.x/16.0),9.0)), wide=uGrid.x/n;
  // The week's rhythm starts with a preview, else at a time in the first round that is the node's own.
  // Held still, it starts where the one frame has a heart in it.
  float from=HEART_FIRST+(uStill>0.5?12.0:uPreviewAt>-1e5?uPreviewAt:floor(roll(0.0,0.0,5u)*HEART_EVERY));
  float cyc=floor((t-from)/HEART_EVERY), lot=roll(cyc,0.0,3u);
  bool lone=n<1.5;
  int each=int(n), all=uDay>0.5?2+4*each:2;
  for(int i=0;i<all;i++){
    bool large=false;
    float x,y,v,w=${S.wide}.0;
    if(i<2){
      // One each HEART_EVERY, at times with another close behind. On the day a stoke fades those that
      // are up, for good: one an earlier stoke put out is not lit again to fade with the next. None
      // sets out until the stoke's own hearts have gone.
      float k=float(i), h=roll(cyc,k,4u);
      float born=from+cyc*HEART_EVERY+8.0*lot+k*3.5, a=t-born;
      if(cyc<0.0||a<0.0||a>HEART_LIFE||(i==1&&h>0.4)) continue;
      bool put=uDay>0.5&&born<uStokeAt+BURST_LIFE+BURST_SPREAD;
      if(put&&born<uStokeTimes.y+BURST_LIFE+BURST_SPREAD) continue;
      x=2.0+lot*(uGrid.x-w-4.0)+k*(lot<0.5?6.0:-6.0)+1.6*sin(a*0.9+h*6.28);
      y=0.9-0.022*a;
      v=0.95*smoothstep(0.0,2.5,a)*(1.0-smoothstep(HEART_LIFE-7.0,HEART_LIFE,a));
      if(put) v*=1.0-smoothstep(0.0,0.4,t-uStokeAt);
    } else {
      int s=(i-2)/each;
      float k=float((i-2)%each), at=uStokeTimes[s], own=floor(at*10.0);
      if(t<at||t-at>BURST_LIFE+BURST_SPREAD) continue;
      float a=t-at-(lone?0.0:BURST_SPREAD*roll(k,own,1u));
      if(a<0.0||a>BURST_LIFE) continue;
      // A stoke while the one before is still up sends fewer, small ones, that stay lower. This turns
      // on that earlier stoke, never on a later one, so nothing in the air changes.
      bool joins=!lone&&s<3&&at-uStokeTimes[min(s+1,3)]<BURST_LIFE+BURST_SPREAD;
      if(joins&&mod(k+floor(at*0.5),2.0)>0.5) continue;
      large=!joins&&!lone&&k==floor(n*0.5);
      if(large) w=${L.wide}.0;
      float h=roll(k,own,2u), up=1.0-(1.0+1.2*a)*exp(-1.2*a);
      // Lone ones all climb alike, so that one does not run into the one before.
      x=k*wide+(lone?0.5*(wide-w):h*max(0.0,wide-w-2.0))+(k+0.5-0.5*n)*1.5*up+0.8*sin(a*1.6+h*6.28);
      y=0.92-(large||lone?0.5:joins?0.14+0.08*h:0.3+0.25*h)*up;
      v=smoothstep(0.0,0.4,a)*(1.0-smoothstep(BURST_LIFE-2.5,BURST_LIFE,a));
    }
    heart(c,vec2(clamp(x,0.0,max(0.0,uGrid.x-w)),y*uGrid.y),large,v,b,age,kind);
  }
}`;

/** A picture's rows as one run of codes. */
function codes(rows: readonly string[]): string {
  return rows.map((r) => r.slice(r.indexOf("(") + 1, -1)).join(",");
}

export const valentineSmoke: SmokeArt = {
  glyphs: GLYPHS,
  kinds: [
    { from: 0, count: N, tone: 0 },
    { from: 0, count: N, tone: 1 },
  ],
  tones: [HEART_TONE, { dark: "#ff7fa8", light: "#c9246b" }],
  glsl: GLSL,
};
