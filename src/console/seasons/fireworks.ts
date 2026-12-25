/**
 * One firework in the smoke, for any holiday that wants them: a shell goes
 * straight up, quick and slowing, and bursts into a ring of streaks that opens,
 * cools to specks, sinks a little and goes out. The holiday says when and where.
 * An art puts FIREWORK ahead of its own GLSL and may use, from it:
 *
 *   void firework(vec2 c, float a, vec2 at, float seed, float two, inout float b, inout float age, inout float kind);
 *   float fwShell(vec2 cell, float a, vec2 at);
 *   float fwSpread();
 *   FW_RISE, FW_LINGER, FW_LIFE
 *
 * firework() draws all of one. `c` is the cell, `a` the seconds since the shell
 * left (nothing outside 0 to FW_LIFE), `at` the cell it bursts at and `seed` a
 * whole number of its own, by which its spokes are drawn. `two` is 0.0 for a ring
 * of kind 5 around a heart of kind 6 and 1.0 for the reverse; the shell is always
 * kind 5. An art that uses it gives both kinds the whole of FIREWORK_GLYPHS.
 *
 * It bursts at exactly FW_RISE. fwShell() is how bright the shell is in a whole
 * cell, `at` a whole cell too: three cells until then, and after it the two below
 * the burst, fading for FW_LINGER, so that they do not blink before the burst
 * reaches them. A burst of another shape starts from that as firework() does.
 * fwSpread() is a burst's radius in cells across: a share of a narrow strip, held
 * on a wide page.
 *
 * It is the same firework in every frame as long as `a` and `at` are made from
 * whole numbers, constants, `t`, uSeed, uGrid, uDayAt and uPreviewAt alone. Call
 * it from one place, in a loop that picks which one is up: every call is compiled
 * in full.
 */

/** The streaks by their slant, then what they cool to. None is an ember's round spark. */
export const FIREWORK_GLYPHS = "-\\|/+·˙";

const N = [...FIREWORK_GLYPHS].length;

// A spoke is drawn at the last FW_TAIL of the set moments of its path, FW_STEP apart and closer than a
// cell, so a cell it passes lights once and fades once. The tail's loop is bounded by how much of it
// there is yet, not by a constant: a driver unrolls a constant one, and takes seconds to compile it.
export const FIREWORK = `
const float FW_RISE=0.8; const float FW_LINGER=0.2; const float FW_LIFE=3.6;
const int FW_RING=14; const int FW_HEART=5; const int FW_TAIL=16; const float FW_STEP=0.012;
float fwSpread(){return clamp(uGrid.x*0.3,2.5,10.0);}
float fwShell(vec2 cell,float a,vec2 at){
  float left=max(0.0,1.0-a/FW_RISE), over=max(0.0,a-FW_RISE);
  float behind=cell.y-floor(at.y+0.5+0.32*uGrid.y*left*left);
  if(cell.x!=at.x||behind<(a<FW_RISE?0.0:1.0)||behind>2.0||over>FW_LINGER) return 0.0;
  return (0.85-0.3*behind)*smoothstep(0.0,0.25,a)*(1.0-over/FW_LINGER);
}
void firework(vec2 c,float a,vec2 at,float seed,float two,inout float b,inout float age,inout float kind){
  if(a<0.0||a>FW_LIFE) return;
  vec2 cell=floor(c); at=floor(at);
  float bb=fwShell(cell,a,at), g=2.0, k=5.0;
  at+=0.5;
  if(a>=FW_RISE){
    float s=a-FW_RISE, spread=fwSpread()*(0.8+0.2*roll(seed,0.0,1u));
    if(abs(c.x-at.x)>spread+1.0||abs(c.y-at.y)>spread*uCell.x/uCell.y+6.0) return;
    int tail=min(FW_TAIL,int(s/FW_STEP)+1);
    for(int i=0;i<FW_RING+FW_HEART;i++){
      bool heart=i>=FW_RING;
      float h=roll(seed,float(i),2u);
      float ang=6.2832*(heart?(float(i-FW_RING)+0.6*h)/float(FW_HEART):(float(i)+0.4*h)/float(FW_RING));
      float r=spread*(heart?0.45:0.85+0.15*h);
      for(int j=0;j<tail;j++){
        float ago=(floor(s/FW_STEP)-float(j))*FW_STEP;
        vec2 q=at+vec2(cos(ang),sin(ang)*uCell.x/uCell.y)*r*(1.0-exp(-3.5*ago))+vec2(0.0,0.4*ago*ago);
        if(floor(q)!=cell) continue;
        float cool=s+0.5*h;
        float v=(1.0-smoothstep(1.2,FW_LIFE-FW_RISE,cool))*(j==0?1.0:0.6*(1.0-float(j)/float(FW_TAIL)));
        if(cool>1.3) v*=0.75+0.25*sin(s*17.0+h*40.0);
        if(v>bb){
          bb=v; k=5.0+(heart?1.0-two:two);
          g=j>0&&cool>0.6?5.0:cool<0.8?mod(floor(ang/0.7854+0.5),4.0):cool<1.4?4.0:cool<2.1?5.0:6.0;
        }
        break;
      }
    }
  }
  if(bb>b){b=bb;age=(g+0.5)/${N}.0;kind=k;}
}`;
