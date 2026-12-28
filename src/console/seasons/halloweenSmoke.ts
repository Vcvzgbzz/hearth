/**
 * Halloween in the smoke: a small bat flutters across now and then all week,
 * sometimes with a second behind it, and on the evening of the day the smoke
 * gathers into a ghost for a few seconds.
 */
import type { SmokeArt } from "./smokes.js";
import { sprite } from "./sprite.js";

// The bat, the same whichever way it flies: wings up, then wings down.
export const BAT_UP = ["\\\\^.^//", " \\#M#/ "];
export const BAT_DOWN = ["  ^.^  ", "/##M##\\"];
const BAT = "\\/^.#M";
// The ghost is made of the smoke's own characters, least ink first; the blank is its eyes and mouth.
const HAZE = " ·:;+*";

/** Dusk violet, greyer than a peer's spark. */
export const BAT_TONE = { dark: "#a99fc4", light: "#4d4368" };

const plain = (rows: string[]) => sprite(rows, rows.map((r) => " ".repeat(r.length)), "", BAT);
const RISE = plain(BAT_UP), FALL = plain(BAT_DOWN);
const WIDE = RISE.wide;

// Every BAT_EVERY seconds a bat crosses at mid-height, from either side, starting up to BAT_LATE into
// its turn so the gaps differ. The first comes after 90 to 300 seconds, or soon after a preview came
// up. It bobs on two slow waves and a quick one in time with its wings.
const FLIGHT = `
const float BAT_EVERY=300.0; const float BAT_LATE=120.0; const float BAT_PACE=8.0;
const int BW=${WIDE};
const int B0[BW]=${RISE.rows[0]};
const int B1[BW]=${RISE.rows[1]};
const int B2[BW]=${FALL.rows[0]};
const int B3[BW]=${FALL.rows[1]};
void bat(vec2 c,float t,inout float b,inout float age,inout float kind){
  float at=uPreviewAt>-1e5?t-uPreviewAt-10.0-uSeed.x*4.0:t-90.0-uSeed.x*210.0;
  if(at<0.0) return;
  float turn=floor(at/BAT_EVERY);
  float h=roll(turn,0.0,1u), h2=roll(turn,0.0,2u), side=roll(turn,0.0,5u);
  float on=at-turn*BAT_EVERY-(turn>0.0?h*BAT_LATE:0.0);
  for(int i=0;i<2;i++){
    if(i==1&&h2>0.35) break;
    float k=float(i), ago=on-k*(1.6+h);
    if(ago<0.0) break;
    float gone=floor(ago*BAT_PACE+1.5*sin(ago*1.1+k*2.0))-float(BW);
    if(gone>uGrid.x) continue;
    float left=side<0.5?gone:uGrid.x-float(BW)-gone;
    float beat=fract(ago*2.6+k*0.4);
    float bob=1.6*sin(ago*1.3+h*6.28+k*2.4)+0.9*sin(ago*3.1+k)+(beat<0.5?0.2:-0.2);
    float top=floor(uGrid.y*(0.46+0.14*fract(h2*7.0))+bob);
    int col=int(floor(c.x)-left), row=int(floor(c.y)-top);
    if(col<0||col>=BW||row<0||row>1) continue;
    int code=beat<0.5?(row==0?B0[col]:B1[col]):(row==0?B2[col]:B3[col]);
    if(code>10){b=0.9;age=(float(code-11)+0.5)/${[...BAT].length}.0;kind=5.0;}
  }
}`;

// A dome over a ragged hem. Each cell joins once the gathering passes its own thickness and leaves
// when it falls back below, so the ghost condenses from the middle and goes the same way. Its clock
// runs from the start of the day or of the preview, when the page was open to see it.
const GHOST = `
const float GHOST_EVERY=300.0; const float GHOST_LATE=120.0; const float GHOST_LIFE=12.0;
void ghost(vec2 c,float t,inout float b,inout float age,inout float kind){
  float at=uPreviewAt>-1e5?t-uPreviewAt-16.0-uSeed.y*4.0:t-max(uDayAt,0.0)-90.0-uSeed.y*210.0;
  if(at<0.0||uGrid.x<18.0) return;
  float turn=floor(at/GHOST_EVERY);
  float h=roll(turn,0.0,3u), h2=roll(turn,0.0,4u);
  float on=at-turn*GHOST_EVERY-(turn>0.0?h2*GHOST_LATE:0.0);
  if(on<0.0||on>GHOST_LIFE) return;
  // By the hour it began: one that would be cut into by six o'clock or by midnight does not come at all.
  float began=uHour-on/3600.0;
  if(began<18.0||began>24.0-GHOST_LIFE/3600.0) return;
  float here=smoothstep(0.0,0.4,on/GHOST_LIFE)*(1.0-smoothstep(0.6,1.0,on/GHOST_LIFE));
  // Measured from between its eyes, in whole cells, so the face never smears as it drifts up.
  vec2 d=floor(c)-vec2(floor(mix(8.0,uGrid.x-9.0,h)),floor(uGrid.y*(0.54+0.06*h2))-floor(on*0.35));
  if(abs(d.x)>9.0||d.y<-4.0||d.y>8.0) return;
  float hem=6.6+1.1*sin(d.x*1.6+turn);
  float inner=d.y<0.0?1.0-length(vec2(d.x/6.4,d.y/3.6)):min(1.0-abs(d.x)/6.4,(hem-d.y)/5.0);
  float lit=smoothstep(0.0,0.4,inner)*(0.83+0.17*snoise(vec3(d.x*0.3,d.y*0.4,turn*7.0)))-(1.0-here);
  if(lit<=0.04) return;
  // What stirs only picks the glyph: whether a cell is drawn turns on the gathering alone, so none blinks.
  float wave=smoothstep(2.0,6.0,d.y)*(0.5+0.5*sin(d.x*1.2+d.y*0.6-t*1.1));
  lit=clamp(lit*(1.08+0.17*snoise(vec3(d.x*0.3,d.y*0.4+t*0.35,t*0.12)))*(1.0-0.4*wave),0.0,0.99);
  bool face=((abs(d.x)==2.0||abs(d.x)==3.0)&&(d.y==0.0||d.y==1.0))||(d.x==0.0&&(d.y==3.0||d.y==4.0));
  kind=6.0;
  if(face){b=0.02;age=0.0;}
  else{b=0.35+0.5*lit;age=(1.5+floor(lit*${[...HAZE].length - 1}.0))/${[...HAZE].length}.0;}
}`;

const GLSL = `${FLIGHT}${GHOST}
void season(vec2 c,float t,inout float b,inout float age,inout float kind){
  if(uStill>0.5) return;
  if(uDay>0.5) ghost(c,t,b,age,kind);
  bat(c,t,b,age,kind);
}`;

export const halloweenSmoke: SmokeArt = {
  glyphs: BAT + HAZE,
  kinds: [
    { from: 0, count: [...BAT].length, tone: 0 },
    { from: [...BAT].length, count: [...HAZE].length, tone: 1 },
  ],
  // The second is a pale bone that is a slate on the light page.
  tones: [BAT_TONE, { dark: "#e4e8e6", light: "#5d6672" }],
  glsl: GLSL,
};
