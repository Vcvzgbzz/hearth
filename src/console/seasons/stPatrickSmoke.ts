/**
 * St. Patrick's Day in the smoke: all week a small three-leaf clover drifts up
 * now and then, rocking as it goes, and on the day a low rainbow fades in
 * through the smoke from one foot to the other, holds a few seconds and goes.
 */
import type { SmokeArt } from "./smokes.js";
import { sprite } from "./sprite.js";

/** Clover green, deeper on the light page. */
export const CLOVER_TONE = { dark: "#6cc070", light: "#2f7d3a" };

// The clover as it rocks: tipped left, upright, tipped right. The stem swings against the leaves.
const TIPS = [
  ["()  ", "()()", "  \\ "],
  [" () ", "()()", " /  "],
  ["  ()", "()()", " /  "],
];
const CLOVER = "()/\\";
const FRAMES = TIPS.map((rows) => sprite(rows, rows.map((r) => " ".repeat(r.length)), "", CLOVER));
const WIDE = FRAMES[0]!.wide;
const CELLS = FRAMES.flatMap((f) => f.rows.map((r) => r.slice(r.indexOf("(") + 1, -1))).join(",");

// The rainbow's glyphs, thin and full.
const BOW = "·:";

// Seconds. Time runs in turns: each lets its clovers go up to CLOVER_LATE into it, and at BOW_AT, when
// all have gone, has room for a rainbow. The week starts with a clover, the day with a rainbow.
export const TURN = 240, CLOVER_LATE = 200, CLOVER_LIFE = 22, BOW_LIFE = 16;
export const BOW_AT = CLOVER_LATE + CLOVER_LIFE + 0.5;
/** How long the first of them waits: in the week and on the day, from when the page opens or the day begins; in a preview, from when it comes up. */
export const WEEK_FIRST = 60, BOW_FIRST = 120, SOON = 10;
/** How far on the first clover of the week and the first rainbow of the day are where nothing moves. */
export const STILL_CLOVER = 15, STILL_BOW = 10;

/** A number as GLSL writes a float. */
const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

const CLOCK = `
const float TURN=${f(TURN)}; const float CLOVER_LATE=${f(CLOVER_LATE)}; const float CLOVER_LIFE=${f(CLOVER_LIFE)}; const float BOW_LIFE=${f(BOW_LIFE)};
// Seconds since the first thing the holiday shows began, below 0 until it does.
float since(float t){
  if(uStill>0.5) return uDay>0.5?${f(STILL_BOW)}:${f(STILL_CLOVER)};
  if(uPreviewAt>-1e5) return t-uPreviewAt-${f(SOON)};
  return uDay>0.5?t-(uDayAt>-1e5?uDayAt:0.0)-${f(BOW_FIRST)}:t-${f(WEEK_FIRST)};
}
float turns(float t){return since(t)-(uDay>0.5?${f(TURN - BOW_AT)}:0.0);}`;

// Clovers: every CLOVER_ROOM cells of width is a place of its own, and each lets one go a turn. It
// moves by whole cells, so the picture never shears; it starts clear of the coals and has faded well
// before the header. A place too narrow for the picture, its margin and its sway has none.
const CLOVERS = `
const float CLOVER_ROOM=70.0;
const int CW=${WIDE};
const int CLOVER[CW*9]=int[CW*9](${CELLS});
bool cloverFits(float room){return room>=float(CW)+6.0;}
float cloverLeft(float from,float room,float lot,float sway){return floor(from+3.0+lot*(room-float(CW)-6.0)+1.6*sway);}
void clover(vec2 c,float t,inout float b,inout float age,inout float kind){
  float rooms=max(1.0,floor(uGrid.x/CLOVER_ROOM)), room=uGrid.x/rooms;
  if(!cloverFits(room)) return;
  float i=min(floor(c.x/room),rooms-1.0);
  float at=turns(t);
  if(at<0.0) return;
  float turn=floor(at/TURN);
  float h=roll(turn,i,1u), h2=roll(turn,i,2u);
  float on=at-turn*TURN-(turn+i>0.0?h*CLOVER_LATE:0.0);
  if(on<0.0||on>CLOVER_LIFE) return;
  float u=on/CLOVER_LIFE;
  float left=cloverLeft(i*room,room,h2,sin(on*0.45+h*6.28));
  float top=floor(uGrid.y*mix(0.8,0.36,u));
  int col=int(floor(c.x)-left), row=int(floor(c.y)-top);
  if(col<0||col>=CW||row<0||row>2) return;
  float rock=sin(on*1.1+h2*6.28);
  int code=CLOVER[((rock<-0.45?0:rock<0.45?1:2)*3+row)*CW+col];
  if(code>10){b=0.95*smoothstep(0.0,0.12,u)*(1.0-smoothstep(0.6,1.0,u));age=(float(code-11)+0.5)/${CLOVER.length}.0;kind=5.0;}
}`;

// The rainbow, on the day only: an arch of three bands, rose outside, clover green inside, and between
// them the two cell by cell, which the eye blends. It fades in and out along its length, and drifting
// noise dims it here and there like mist.
const RAINBOW = `
const float BOW_BAND=12.0;
float bowClock(float t){return turns(t)+${f(TURN - BOW_AT)};}
// The first turn has one, then one turn in every three. The half keeps a rounded third from falling short.
bool bowTurn(float turn,float lot){
  float three=floor((turn+0.5)/3.0);
  return turn-three*3.0==(three>0.0&&lot<0.5?1.0:0.0);
}
void rainbow(vec2 c,float t,inout float b,inout float age,inout float kind){
  float at=bowClock(t);
  float turn=floor(at/TURN), three=floor((turn+0.5)/3.0);
  float on=at-turn*TURN;
  if(turn<0.0||on>BOW_LIFE) return;
  float h=roll(three,0.0,3u), h2=roll(three,0.0,4u);
  if(!bowTurn(turn,h2)) return;
  float reach=min(14.0,floor(uGrid.x*0.42));
  if(reach<8.0) return;
  vec2 foot=vec2(floor(mix(reach+1.0,uGrid.x-reach-1.0,h)),floor(uGrid.y*0.67));
  vec2 d=(floor(c)+0.5-foot)*uCell;
  // Nearly a half circle, of a height that gives the crown a broad top row whatever the width.
  float wide=reach*uCell.x, rise=floor(wide*0.95/uCell.y)*uCell.y-2.0, r=(wide*wide+rise*rise)/(2.0*rise);
  if(d.y>0.0||abs(d.x)>wide) return;
  float band=floor((r-length(vec2(d.x,d.y-r+rise)))/BOW_BAND);
  if(band<0.0||band>2.0) return;
  float across=0.5+0.5*d.x/wide;
  if(h<0.5) across=1.0-across;
  float since=on-across*3.0;
  float lit=smoothstep(0.0,2.5,since)*(1.0-smoothstep(10.0,12.5,since));
  lit*=0.3+0.7*smoothstep(0.0,rise*0.5,-d.y);
  float mist=0.8+0.2*snoise(vec3(d*0.012,t*0.15));
  bool rose=band<0.5||(band<1.5&&mod(floor(c.x)+floor(c.y),2.0)<0.5);
  b=0.75*lit*mist;age=lit<0.35?0.25:0.75;kind=rose?7.0:6.0;
}`;

const GLSL = `${CLOCK}${CLOVERS}${RAINBOW}
void season(vec2 c,float t,inout float b,inout float age,inout float kind){
  if(uDay>0.5) rainbow(c,t,b,age,kind);
  clover(c,t,b,age,kind);
}`;

export const stPatrickSmoke: SmokeArt = {
  glyphs: CLOVER + BOW,
  kinds: [
    { from: 0, count: CLOVER.length, tone: 0 },
    { from: CLOVER.length, count: BOW.length, tone: 0 },
    { from: CLOVER.length, count: BOW.length, tone: 1 },
  ],
  // The green, and the rose of a rainbow's outer edge, paler than the coals and deeper on the light page.
  tones: [CLOVER_TONE, { dark: "#e58a8f", light: "#b8424f" }],
  glsl: GLSL,
};
