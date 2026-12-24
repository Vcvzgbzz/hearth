/**
 * Thanksgiving in the smoke: a few slow leaves all week, swinging as they
 * fall, and on the day a small pile of them that gathers at the fire's edge,
 * one landing at a time.
 */
import type { Fallbacks, SmokeArt } from "./smokes.js";
import { sprite } from "./sprite.js";

// A leaf is a small filled blade, a wisp of stem behind it. The blank beside a triangle keeps it,
// wider than its cell, out of its neighbour in the atlas.
const GLYPHS = " ◢ ◤ ◥ ◣ ◄►~'";
/**
 * The leaf in half blocks where no font has its triangles: still filled, two cells wide and leaning the
 * same way. Blocks, not strokes, so that it cannot be read as smoke; the plainest monospace fonts have them.
 */
export const LEAF_PAIRS: Fallbacks = { "◢": "▄", "◤": "▀", "◥": "▀", "◣": "▄", "◄": "▄", "►": "▄" };

/**
 * The leaf as it is drawn, here and on the map. `turn` is its eight poses through a swing, from the
 * middle going right; the blade is two cells wide in all of them, so a turn never blinks. `lying` is
 * how it can rest in a pile.
 */
export const LEAF = {
  turn: ["~◄► ", "~◢◤ ", " ◢◤ ", " ◢◤'", " ◄►~", " ◥◣~", " ◥◣ ", "'◥◣ "],
  lying: [" ◢◤ ", " ◥◣ ", " ◄► ", " ◄►~", " ◥◣~"],
} as const;
/** A muted olive gold and a brown, both duller than the fire; darker on the light page. */
export const LEAF_TONES = [{ dark: "#b3a552", light: "#6f671c" }, { dark: "#a67c55", light: "#7a4f2c" }] as const;

// Where each leaf of the pile lies, in the order they land: cells from the pile's middle, row up from
// the bottom, which of `lying`. Each has another or the ground under it.
const PILE = [[-2, 0, 2], [0, 0, 0], [-4, 0, 1], [-1, 1, 4], [-3, 1, 0], [2, 0, 3], [-7, 0, 2], [-2, 2, 2]] as const;
// Once it is whole, the odd leaf still lands on one of these, lies a while and is gone.
const LATE = [[0, 2, 1], [2, 1, 0], [-5, 1, 1]] as const;

// The poses side by side as one long picture, so a pose is an offset along it.
const WIDE = LEAF.turn[0].length;
const strip = [...LEAF.turn, ...LEAF.lying].join("");
const POSES = sprite([strip], [" ".repeat(strip.length)], "", GLYPHS);
const spots = (list: readonly (readonly [number, number, number])[]) =>
  `ivec3[${list.length}](${list.map(([x, y, how]) => `ivec3(${x},${y},${LEAF.turn.length + how})`).join(",")})`;

// Nothing about a leaf depends on the node's load, and its breeze is bounded, so it falls smoothly and
// stays within its lane's reach. A pile whose day began before the page was opened is whole at once; a
// narrow smoke gets the middle of it.
const GLSL = `
const float LEAF_LANE=14.0; const float LEAF_CYCLE=19.0;
const float PILE_FIRST=6.0; const float PILE_EACH=16.0; const float LATE_EVERY=70.0;
const float LIGHT=0.75; const float SWAY=4.0; const float PACE=1.1;
const int POSES[${POSES.wide}]=${POSES.rows[0]};
const ivec3 PILE[${PILE.length}]=${spots(PILE)};
const ivec3 LATE[${LATE.length}]=${spots(LATE)};
void leaf(vec2 c,vec2 at,int pose,float bright,float tone,inout float b,inout float age,inout float kind){
  int col=int(floor(c.x)-floor(at.x));
  // At the same light the later leaf lies on top.
  if(col<0||col>=${WIDE}||floor(c.y)!=floor(at.y)||bright<b) return;
  int code=POSES[pose*${WIDE}+col];
  if(code==0) return;
  b=bright;age=(float(code-11)+0.5)/${GLYPHS.length}.0;kind=tone<0.5?5.0:6.0;
}
// A leaf is placed eight times a second, each on its own beat, so that one that only just reaches a cell
// at the end of a swing does not hop there and back within a frame.
const float BEAT=0.125;
// How far a leaf dips through the middle of its swing: never so far that it climbs at the ends.
float dip(float fall,float pace){return min(0.9,0.8*fall/pace);}
int poseOf(float swing){return int(mod(floor(swing/0.7854+0.5),8.0));}
bool fits(ivec3 s){return float(abs(s.x)+s.y)<=uGrid.x*0.21;}
void landing(vec2 c,vec2 base,ivec3 s,float left,float h,float bright,float tone,inout float b,inout float age,inout float kind){
  left=ceil(left/BEAT)*BEAT;
  vec2 rest=base+vec2(float(s.x)+0.5,-float(s.y));
  float pace=PACE*(1.0+0.2*h), fall=uGrid.y*0.024;
  float swing=h*6.28-left*pace, wide=smoothstep(0.0,5.0,left), sn=sin(swing);
  vec2 at=rest+vec2(SWAY*sn*wide,-left*fall-dip(fall,pace)*sn*sn*wide);
  leaf(c,at,left<0.7?s.z:poseOf(swing),bright,tone,b,age,kind);
}
float breezeAt(float t){return (0.6*sin(t*0.05+uSeed.w*6.28)+0.4*sin(t*0.013+uSeed.z*4.0))*3.0/uGrid.y;}
void season(vec2 c,float t,inout float b,inout float age,inout float kind){
  float lane0=floor((c.x-breezeAt(t)*c.y)/LEAF_LANE);
  for(int i=-1;i<=1;i++){
    float lane=lane0+float(i);
    float tt=t+roll(lane,0.0,1u)*LEAF_CYCLE;
    for(int g=0;g<3;g++){
      float cyc=floor(tt/LEAF_CYCLE)-float(g);
      float past=mod(tt,BEAT), born=tt-cyc*LEAF_CYCLE-past;
      if(roll(lane,cyc,2u)>0.5) continue;
      float h=roll(lane,cyc,3u);
      float h2=fract(h*17.0), h3=fract(h*53.0);
      float pace=PACE*(0.85+0.3*h2), fall=uGrid.y*(0.018+0.008*h2);
      float swing=born*pace+h*6.28, sn=sin(swing);
      vec2 at=vec2((lane+0.25+0.5*h)*LEAF_LANE+SWAY*(0.8+0.4*h3)*sn,born*fall-1.0-dip(fall,pace)*sn*sn);
      float low=uGrid.y*(0.74+0.12*fract(h*29.0));
      if(at.y>low) continue;
      at.x+=breezeAt(t-past)*at.y;
      leaf(c,at,poseOf(swing),LIGHT*(0.85+0.2*h3)*(1.0-smoothstep(low-6.0,low,at.y)),h2,b,age,kind);
    }
  }
  if(uDay<0.5) return;
  vec2 base=vec2(min(floor(uGrid.x*(0.75+0.08*uSeed.z)),uGrid.x-4.0),uGrid.y-1.5);
  if(abs(c.x-base.x)>16.0) return;
  float since=t-uDayAt, seen=LIGHT*smoothstep(0.0,2.0,since);
  for(int k=0;k<${PILE.length};k++){
    float left=PILE_FIRST+PILE_EACH*float(k)-since;
    if(fits(PILE[k])&&left<45.0) landing(c,base,PILE[k],max(left,0.0),roll(float(k),0.0,4u),seen,mod(float(k),3.0),b,age,kind);
  }
  float late=since-PILE_FIRST-PILE_EACH*${PILE.length}.0;
  for(int g=0;g<2;g++){
    float n=floor(late/LATE_EVERY)+float(g);
    if(n<1.0) continue;
    ivec3 s=LATE[int(mod(n,${LATE.length}.0))];
    float left=n*LATE_EVERY-late;
    if(fits(s)&&left<45.0) landing(c,base,s,max(left,0.0),roll(n,0.0,5u),seen*smoothstep(-0.8,-0.7,left/LATE_EVERY),mod(n,2.0),b,age,kind);
  }
}`;

export const thanksgivingSmoke: SmokeArt = {
  glyphs: GLYPHS,
  fallbacks: LEAF_PAIRS,
  kinds: [{ from: 0, count: GLYPHS.length, tone: 0 }, { from: 0, count: GLYPHS.length, tone: 1 }],
  tones: LEAF_TONES,
  glsl: GLSL,
};
