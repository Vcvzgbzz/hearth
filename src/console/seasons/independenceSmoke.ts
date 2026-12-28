/**
 * Independence Day in the smoke: the odd firework all week and, on the day from
 * six in the evening, a show: a few shells together, then an empty sky. Two
 * rings may call and answer across it, or a willow open alone and hang there,
 * drooping, or the rings go up on either side of a willow. Held still, there is none.
 */
import { FIREWORK, FIREWORK_GLYPHS } from "./fireworks.js";
import type { SmokeArt } from "./smokes.js";

// A vivid blue and a clean white, with the fire for the red. A peer's spark is a paler or duller blue going purple and
// a provider's a pinkish white, both round. A shell is the blue one, since a provider's spark also goes straight up.
const BLUE = { dark: "#5b7cff", light: "#2f4cf5" };
const WHITE = { dark: "#f7f9ff", light: "#5b6b80" };
export const INDEPENDENCE_TONES = [BLUE, WHITE] as const;

/** The local hour the day's show starts at. */
export const SHOW_FROM = 18;

const N = [...FIREWORK_GLYPHS].length;

// shell() draws firework()'s ring or a willow. Both are streaks drawn at set moments of their path, so
// they share one pair of loops: a second pair would be compiled in full again. The tail's bound is not a
// constant, which a driver would unroll.
const SHELL = `
const float WILLOW_LIFE=6.0; const int WILLOW=9; const float WILLOW_TAIL=2.1;
// The set moments of a willow's streak: close together while it is quick, and never a cell apart until it
// is nearly out, so a cell it passes lights once and fades once.
float wmAt(int m){return 0.35*(exp(0.085*float(m))-1.0);}
void shell(vec2 c,float a,vec2 at,float seed,float two,bool droop,inout float b,inout float age,inout float kind){
  vec2 cell=floor(c); at=floor(at);
  float bb=fwShell(cell,a,at), g=2.0, k=5.0;
  at+=0.5;
  if(a>=FW_RISE){
    float s=a-FW_RISE, squash=uCell.x/uCell.y, wide=fwSpread();
    if(abs(c.x-at.x)>wide+1.0||c.y<at.y-wide*squash-1.0||c.y>at.y+(droop?16.0:wide*squash+6.0)) return;
    if(!droop) wide*=0.8+0.2*roll(seed,0.0,1u);
    int count=droop?WILLOW:FW_RING+FW_HEART;
    int head=droop?int(log(1.0+s/0.35)/0.085):int(s/FW_STEP), last=droop?0:max(0,head-FW_TAIL+1);
    for(int i=0;i<count;i++){
      bool heart=!droop&&i>=FW_RING;
      float h=roll(seed,float(i),droop?1u:2u);
      // A ring's streaks leave all round, a willow's upward and outward.
      float ang=droop?3.1416*(0.06-1.12*(float(i)+0.25+0.5*h)/float(WILLOW))
        :6.2832*(heart?(float(i-FW_RING)+0.6*h)/float(FW_HEART):(float(i)+0.4*h)/float(FW_RING));
      vec2 dir=vec2(cos(ang),sin(ang)*squash)*wide*(droop?0.8+0.2*h:heart?0.45:0.85+0.15*h);
      for(int m=head;m>=last;m--){
        float ago=droop?wmAt(m):float(m)*FW_STEP, shed=(s-ago)/WILLOW_TAIL;
        if(droop&&shed>1.0) break;
        // They lose their speed; a ring then falls away slowly and a willow sinks.
        float slow=exp((droop?-2.4:-3.5)*ago);
        vec2 q=at+dir*(1.0-slow)+vec2(0.0,droop?2.6*(ago-(1.0-slow)/2.4):0.4*ago*ago);
        if(floor(q)!=cell) continue;
        float cool=s+(droop?0.7:0.5)*h, v=1.0;
        if(droop){
          v-=smoothstep(2.6,WILLOW_LIFE-FW_RISE,cool);
          if(m<head) v*=0.9*(1.0-shed);
          if(shed>0.2) v*=0.7+0.3*sin(s*11.0+h*40.0+float(m)*2.0);
        } else {
          v-=smoothstep(1.2,FW_LIFE-FW_RISE,cool);
          if(m<head) v*=0.6*(1.0-float(head-m)/float(FW_TAIL));
          if(cool>1.3) v*=0.75+0.25*sin(s*17.0+h*40.0);
        }
        if(v>bb){
          bb=v; k=5.0+((droop?shed>=0.16:heart)?1.0-two:two);
          // The way it flies, then what it cools to.
          vec2 go=vec2(dir.x*2.4*slow,(dir.y*2.4*slow+2.6*(1.0-slow))/squash);
          g=mod(floor((droop?atan(go.y,go.x):ang)/0.7854+4.5),4.0);
          if(droop) g=shed>0.8?6.0:shed>0.5?5.0:g;
          else g=m<head&&cool>0.6?5.0:cool<0.8?g:cool<1.4?4.0:cool<2.1?5.0:6.0;
        }
        break;
      }
    }
  }
  if(bb>b){b=bb;age=(g+0.5)/${N}.0;kind=k;}
}`;

// The show is one act in every stretch of ACT_EVERY seconds, up to 10 of them late; every three have each
// act once, in an order of their own. Seeds are whole numbers, for roll().
const GLSL = `${FIREWORK}${SHELL}
const float WEEK_FROM=60.0; const float WEEK_EVERY=300.0;
const float ACT_FROM=13.0; const float ACT_EVERY=28.0; const float ACT_LONG=9.2;
// How long after an act's start each of its shells leaves: up to four rings, or two rings and a willow.
const float LATE[8]=float[8](0.0,2.0,5.2,5.6,0.0,0.5,2.4,0.0);
// When a schedule's first stretch begins: soon after a preview comes up, else at its own time on the page.
float first(float from){return uPreviewAt>-1e5?uPreviewAt+10.0:from;}
vec2 weekAt(float n){
  float edge=min(fwSpread()+1.0,uGrid.x*0.5);
  return vec2(edge+(uGrid.x-2.0*edge)*roll(n,0.0,5u),uGrid.y*(0.42+0.2*roll(n,1.0,5u)));
}
// An act's rings open at different heights, so they stay apart in a narrow strip.
vec2 actAt(float n,int i,bool droop){
  float edge=min(fwSpread()+1.0,uGrid.x*0.5), shift=0.2*roll(n,0.0,4u);
  bool right=i==1||i==3;
  float x=droop?0.4:right?0.72:0.08, y=droop?0.53:(right?0.62:0.5)+0.3*shift-(i>1?0.07:0.0);
  return vec2(edge+(uGrid.x-2.0*edge)*(x+shift),uGrid.y*y);
}
void season(vec2 c,float t,inout float b,inout float age,inout float kind){
  if(uStill>0.5) return;
  // When the show opened, or a moment still to come. What left before it is the week's and finishes; an
  // act goes up only if it starts after it and is over by midnight.
  float opened=uDay>0.5?t-3600.0*(uHour-${SHOW_FROM}.0):t+1.0;
  float w=floor((t-first(WEEK_FROM))/WEEK_EVERY);
  float wGo=first(WEEK_FROM)+w*WEEK_EVERY+(uPreviewAt>-1e5?10.0:20.0)*roll(w,2.0,5u);
  float n=floor((t-first(ACT_FROM))/ACT_EVERY), trio=floor(n/3.0);
  float go=first(ACT_FROM)+n*ACT_EVERY+10.0*roll(n,0.0,2u);
  int act=int(mod(floor(3.0*roll(trio,0.0,3u))+(n-3.0*trio)*(roll(trio,1.0,3u)<0.5?1.0:2.0),3.0));
  bool show=n>=0.0&&go>=opened&&t-go+3600.0*(24.0-uHour)>=ACT_LONG;
  int shells=!show?0:act==0?4:act==1?1:3;
  for(int i=w>=0.0&&wGo<opened?-1:0;i<shells;i++){
    bool week=i<0, droop=!week&&act>0&&i==shells-1, other=!week&&(act==0?i==1||i==2:i==2);
    float up=week?t-wGo:t-go-LATE[act==2?i+4:i];
    if(up<0.0||up>(droop?WILLOW_LIFE:FW_LIFE)) continue;
    float two=mod((week?w:n)+(other?1.0:0.0),2.0), seed=week?w:n*4.0+float(i);
    shell(c,up,week?weekAt(w):actAt(n,i,droop),seed,two,droop,b,age,kind);
  }
}`;

const all = { from: 0, count: N };

export const independenceSmoke: SmokeArt = {
  glyphs: FIREWORK_GLYPHS,
  kinds: [{ ...all, tone: 0 }, { ...all, tone: 1 }],
  tones: INDEPENDENCE_TONES,
  glsl: GLSL,
};
