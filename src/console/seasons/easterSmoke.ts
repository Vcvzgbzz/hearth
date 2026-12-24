/**
 * Easter in the smoke: once in a long while a small rabbit hops through low
 * down, stopping halfway to look about. On the day a few painted eggs lie near
 * the coals, in places of the node's own; a click on one pops it for as long as
 * the page is open.
 */
import { nest } from "./nest.js";
import type { SmokeArt } from "./smokes.js";
import { sprite } from "./sprite.js";

// The rabbit, facing the way it goes: sitting, stretched in a leap, and for its pause a face turned
// to the page and an ear that drops now and then.
const SIT = [
  "     (\\(\\ ",
  " .---( ·_)",
  "*(_)_)_)  ",
];
const LEAP = [
  "   ==\\\\   ",
  " .---( ·_)",
  "*/_/--'\\\\ ",
];
const FACE = " .---(·.·)";
const FLICK = "     (\\(_ ";
const RABBIT = "\\/_.-'·)(*=";

// An egg: its shell in one of the two colours, EGG_INK marking the painted band in the other, which is a
// wave on some eggs and dots on others.
export const EGG = [
  "  _  ",
  " / \\ ",
  "(~~~)",
  " `-' ",
];
export const EGG_INK = [
  "     ",
  "     ",
  " bbb ",
  "     ",
];
export const DOTTED = "(·:·)";
/** Blush and mint, each a deep shade of itself on the light page. */
export const EASTER_TONES = [{ dark: "#f4b6c9", light: "#a04a68" }, { dark: "#93dab6", light: "#2f7a58" }] as const;
const PAINT = "~·:*";
const SHELL = "_/\\()`-'";
const EGG_GLYPHS = [...PAINT + SHELL].length;

const plain = (rows: string[]) => sprite(rows, rows.map((r) => " ".repeat([...r].length)), "", RABBIT);
const SITS = plain(SIT), LEAPS = plain(LEAP), LOOKS = plain([FLICK, FACE]);
const WAVE = sprite(EGG, EGG_INK, PAINT, SHELL), DOTS = sprite([DOTTED], [EGG_INK[2]!], PAINT, SHELL);

// Every RABBIT_EVERY seconds, up to RABBIT_LATE into its turn so the gaps differ, the rabbit comes out
// of the smoke, makes HOPS hops with a pause halfway, and goes back into it. Where the smoke is too
// narrow for the whole run it comes in past the edge and stops in the middle.
const HOPPER = `
const float RABBIT_EVERY=240.0; const float RABBIT_LATE=120.0;
const float HOP=0.85; const float HOPS=6.0; const float LOOK=2.2; const float STRIDE=8.0;
const int RW=${SITS.wide};
const int R0[RW]=${SITS.rows[0]};
const int R1[RW]=${SITS.rows[1]};
const int R2[RW]=${SITS.rows[2]};
const int R3[RW]=${LEAPS.rows[0]};
const int R4[RW]=${LEAPS.rows[1]};
const int R5[RW]=${LEAPS.rows[2]};
const int R6[RW]=${LOOKS.rows[0]};
const int R7[RW]=${LOOKS.rows[1]};
void rabbit(vec2 c,float t,inout float b,inout float age,inout float kind){
  if(uStill>0.5) return;
  // The first run: soon in a preview, else one and a half to five minutes after the page opened.
  float at=uPreviewAt>-1e5?t-uPreviewAt-12.0-uSeed.x*6.0:t-90.0-uSeed.x*210.0;
  if(at<0.0) return;
  float turn=floor(at/RABBIT_EVERY);
  float h=roll(turn,0.0,1u), h2=roll(turn,0.0,2u);
  float on=at-turn*RABBIT_EVERY-(turn>0.0?h2*RABBIT_LATE:0.0);
  float mid=HOPS*0.5*HOP, life=HOPS*HOP+LOOK;
  if(on<0.0||on>life) return;
  bool looking=on>=mid&&on<mid+LOOK;
  float run=looking?mid:on<mid?on:on-LOOK;
  // Each hop is a crouch, then a leap that covers the whole stride.
  float hop=floor(run/HOP+0.001), air=clamp((run/HOP-hop-0.3)/0.7,0.0,1.0);
  float room=uGrid.x-HOPS*STRIDE-float(RW);
  float left=(room>0.0?floor(h*room):floor(room*0.5))+floor((hop+air)*STRIDE+0.5);
  float top=floor(uGrid.y*0.72)-3.0-floor(sin(air*3.14159)*2.6+0.5);
  int col=int(floor(c.x)-left), row=int(floor(c.y)-top);
  if(col<0||col>=RW||row<0||row>2) return;
  bool leap=air>0.0;
  bool face=looking&&on-mid>0.5&&on-mid<LOOK-0.4, flick=face&&fract((on-mid)*1.3)>0.75;
  int code=row==0?(leap?R3[col]:flick?R6[col]:R0[col]):row==1?(leap?R4[col]:face?R7[col]:R1[col]):(leap?R5[col]:R2[col]);
  float here=min(on,life-on)/0.7;
  if(code>10&&roll(float(col),float(row),3u)<here){b=0.8;age=(float(code-11)+0.5)/${[...RABBIT].length}.0;kind=7.0;}
}`;

// The eggs lie where nest.ts puts them, handed over as uSpot. One that a click has claimed bursts into
// specks of both colours, thrown out to all sides, slowing and sinking as they fade, and is gone.
const HUNT = `
const float POP=1.4; const int SPECKS=14;
const int EW=${WAVE.wide}; const int EH=${EGG.length};
const int E0[EW]=${WAVE.rows[0]};
const int E1[EW]=${WAVE.rows[1]};
const int E2[EW]=${WAVE.rows[2]};
const int E3[EW]=${WAVE.rows[3]};
const int E4[EW]=${DOTS.rows[0]};
void eggs(vec2 c,float t,inout float b,inout float age,inout float kind){
  vec2 at=floor(c);
  for(int i=0;i<8;i++){
    vec4 spot=uSpot[i];
    if(spot.w<0.5) continue;
    vec2 d=at-(spot.xy-0.5*vec2(float(EW),float(EH)));
    if(abs(d.x-2.0)>10.0||abs(d.y-1.5)>10.0) continue;
    float e=float(i), since=t-spot.z;
    if(spot.z<0.0||since<0.0){
      int col=int(d.x), row=int(d.y);
      if(d.x<0.0||col>=EW||d.y<0.0||row>=EH) continue;
      int code=row==0?E0[col]:row==1?E1[col]:row==3?E3[col]:roll(e,0.0,4u)<0.5?E2[col]:E4[col];
      if(code>0){
        bool paint=code<11, swap=mod(e+floor(uSeed.w*2.0),2.0)>0.5;
        b=0.6; kind=paint!=swap?6.0:5.0;
        age=(float(paint?code-1:code-11+${[...PAINT].length})+0.5)/${EGG_GLYPHS}.0;
      }
    } else if(since<POP) for(int k=0;k<SPECKS;k++){
      float f=float(k), hk=roll(f,e,5u);
      float ang=(f+hk)*6.28318/float(SPECKS), far=(3.5+5.0*roll(f,e,6u))*(1.0-exp(-3.0*since));
      vec2 q=spot.xy+vec2(cos(ang),-0.6*sin(ang))*far+vec2(0.0,2.2*since*since);
      if(floor(q.x)!=at.x||floor(q.y)!=at.y) continue;
      float fade=since/POP;
      b=0.95*(1.0-fade*fade); kind=mod(f,2.0)<0.5?5.0:6.0;
      age=(fade+0.3*hk<0.75?3.5:1.5)/${EGG_GLYPHS}.0;
    }
  }
}`;

const GLSL = `${HOPPER}${HUNT}
void season(vec2 c,float t,inout float b,inout float age,inout float kind){
  eggs(c,t,b,age,kind);
  rabbit(c,t,b,age,kind);
}`;

export const easterSmoke: SmokeArt = {
  glyphs: PAINT + SHELL + RABBIT,
  kinds: [
    { from: 0, count: EGG_GLYPHS, tone: 0 },
    { from: 0, count: EGG_GLYPHS, tone: 1 },
    { from: EGG_GLYPHS, count: [...RABBIT].length, tone: 0 },
  ],
  tones: EASTER_TONES,
  glsl: GLSL,
  spots: nest,
};
