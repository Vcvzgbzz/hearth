/**
 * Christmas in the smoke: slow snow all week, and on the day a small sleigh
 * that crosses near the top once in a long while.
 */
import type { SmokeArt } from "./smokes.js";
import { sprite } from "./sprite.js";

// The sleigh, drawn as it flies, left to right: sparkles trailing, the sleigh with its driver, the
// reins, two deer. INK marks the cells in the second colour: the sleigh, and the lead deer's nose.
const ART = [
  " ˙   ·     _o_           \\/    \\/",
  "·  ˙ * ·  |##_\\-------~=='>-~=='*",
  "  ·   ˙   \\___/       /| |\\ /| |\\",
];
const INK = [
  "          rrrrr                  ",
  "          rrrrr                 r",
  "          rrrrr                  ",
];
// The deer's legs mid-stride: the bottom row's other frame.
const STRIDE = "  ·   ˙   \\___/       |\\ /| |\\ /|";
// How many cells from the left are sparkles, which twinkle.
const TRAIL = 10;

/** Snow white; on the light page a cool grey-blue, so it holds against the pale background. */
export const SNOW_TONE = { dark: "#f4f6fa", light: "#54697f" };

const SNOW = "*·˙";
const RED = "_o|#\\/*";
const WHITE = "-~='>\\/|·˙*";

const FLY = sprite(ART, INK, RED, WHITE), STEP = sprite([STRIDE], [INK[2]!], RED, WHITE);
const WIDE = FLY.wide;

// Most lanes let one flake go each cycle. It melts to a speck, then nothing, at a depth it keeps, and
// a slow breeze of its own leans the whole fall. On a day that began while the page was open the sleigh
// first passes twenty seconds after; on one it was opened in, 90 to 390 seconds in, by the node.
const GLSL = `
const float SNOW_LANE=3.0; const float SNOW_CYCLE=14.0;
const float SLEIGH_EVERY=900.0; const float SLEIGH_PACE=7.0;
const int SW=${WIDE};
const int S0[SW]=${FLY.rows[0]};
const int S1[SW]=${FLY.rows[1]};
const int S2[SW]=${FLY.rows[2]};
const int S3[SW]=${STEP.rows[0]};
void season(vec2 c,float t,inout float b,inout float age,inout float kind){
  float lean=(0.6*sin(t*0.05+uSeed.w*6.28)+0.4*sin(t*0.013+uSeed.z*4.0))*3.0*c.y/uGrid.y;
  float cx=c.x-lean;
  float lane0=floor(cx/SNOW_LANE);
  for(int i=-1;i<=1;i++){
    float lane=lane0+float(i);
    float tt=t+roll(lane,0.0,1u)*SNOW_CYCLE;
    for(int g=0;g<3;g++){
      float cyc=floor(tt/SNOW_CYCLE)-float(g);
      float born=tt-cyc*SNOW_CYCLE;
      if(roll(lane,cyc,2u)>0.8) continue;
      float h=roll(lane,cyc,3u);
      float fy=born*uGrid.y*(0.035+0.03*h)-1.0;
      float melt=uGrid.y*(0.80+0.12*fract(h*29.0));
      if(fy>melt) continue;
      float fx=(lane+h)*SNOW_LANE+sin(born*0.8+h*6.28)*1.4;
      if(floor(fx)!=floor(cx)||floor(fy)!=floor(c.y)) continue;
      float near=smoothstep(melt-5.0,melt,fy);
      float far=step(0.5,fract(h*7.0))*0.45;
      float bb=(0.55+0.35*fract(h*13.0))*(1.0-0.6*near);
      if(bb>b){b=bb;age=max(far,near);kind=5.0;}
    }
  }
  if(uDay>0.5){
    float ph=mod(uDayAt>-1e5?t-uDayAt+SLEIGH_EVERY-20.0:t+SLEIGH_EVERY-90.0-floor(uSeed.x*300.0),SLEIGH_EVERY);
    float left=floor(ph*SLEIGH_PACE)-float(SW);
    float top=floor(uGrid.y*0.55+sin(ph*0.7)*1.5);
    int col=int(floor(c.x)-left), row=int(floor(c.y)-top);
    if(col>=0&&col<SW&&row>=0&&row<3&&left<uGrid.x){
      int code=row==0?S0[col]:row==1?S1[col]:(fract(t*3.0)<0.5?S2[col]:S3[col]);
      if(code>10){
        kind=7.0;age=(float(code-11)+0.5)/${[...WHITE].length}.0;
        b=col<${TRAIL}?0.25+0.65*roll(float(col)+mod(floor(t*5.0),4096.0)*37.0,float(row),4u):0.85;
      } else if(code>0){kind=6.0;age=(float(code-1)+0.5)/${[...RED].length}.0;b=0.95;}
    }
  }
}`;

export const christmasSmoke: SmokeArt = {
  glyphs: SNOW + RED + WHITE,
  kinds: [
    { from: 0, count: [...SNOW].length, tone: 0 },
    { from: [...SNOW].length, count: [...RED].length, tone: 1 },
    { from: [...SNOW].length + [...RED].length, count: [...WHITE].length, tone: 0 },
  ],
  tones: [SNOW_TONE, { dark: "#e5604d", light: "#b23a2b" }],
  glsl: GLSL,
};
