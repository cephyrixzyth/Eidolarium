// Editable ISF sources for the Hive collections: honeycomb cells, organic swarms
// and stage light. Each draws in one pass with no history, so a preset looks the
// same from its first frame and fits any output, wide LED strips included.
// Palettes, structure and controls are ordinary shader inputs, as in Flow and form.
import { flowShader } from './preset-flow-shaders.js';

const scalar = (NAME, LABEL, MIN, MAX, DEFAULT) => ({ NAME, LABEL, TYPE: 'float', MIN, MAX, DEFAULT });

export const HIVE_INPUTS = {
  cells: [
    scalar('density', 'Cells across', 3, 18, 8),
    scalar('rush', 'Rush', 0, 2, 0.6),
    scalar('edge', 'Edge sharpness', 0.05, 1, 0.6),
    scalar('lift', 'Audio lift', 0, 1.5, 0.7),
    scalar('glow', 'Glow', 0, 1.5, 0.6),
    scalar('travel', 'Travel speed', 0.05, 2.5, 0.6),
  ],
  swarm: [
    scalar('count', 'Count', 2, 8, 5),
    scalar('size', 'Size', 0.2, 1.5, 0.7),
    scalar('wobble', 'Wobble', 0, 1.5, 0.6),
    scalar('lift', 'Audio lift', 0, 1.5, 0.7),
    scalar('glow', 'Glow', 0, 1.5, 0.6),
    scalar('travel', 'Travel speed', 0.05, 2.5, 0.6),
  ],
  beams: [
    scalar('count', 'Count', 2, 8, 4),
    scalar('spread', 'Spread', 0.1, 1.5, 0.7),
    scalar('sharp', 'Sharpness', 0.05, 1, 0.6),
    scalar('lift', 'Audio lift', 0, 1.5, 0.7),
    scalar('glow', 'Glow', 0, 1.5, 0.6),
    scalar('travel', 'Travel speed', 0.05, 2.5, 0.6),
  ],
};

const helpers = `
float hash1(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec2 hash2(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}
// The hexagonal cell holding p, on a lattice with unit spacing across flats:
// xy is p relative to the cell's centre, zw identifies the cell.
vec4 hexCell(vec2 p){
  const vec2 s=vec2(1.0,1.7320508);
  vec4 c=floor(vec4(p,p-vec2(0.5,0.8660254))/s.xyxy)+0.5;
  vec4 h=vec4(p-c.xy*s,p-(c.zw*s+vec2(0.5,0.8660254)));
  return dot(h.xy,h.xy)<dot(h.zw,h.zw)?vec4(h.xy,c.xy):vec4(h.zw,c.zw+0.5);
}
// 0 at the centre of a cell, 0.5 on its edges.
float hexDist(vec2 p){p=abs(p);return max(dot(p,vec2(0.5,0.8660254)),p.x);}
vec3 finish(vec2 p,float v,float line,float hi,float mid){
  v=clamp(v,0.0,1.0);
  vec3 col=mix(paper(p),ramp(0.2+0.75*v),smoothstep(0.03,0.45,v));
  col=mix(col,ramp(0.78+0.22*hi),clamp(line,0.0,1.0));
  col+=highlight.rgb*glow*0.35*pow(v,3.0)*(0.5+mid);
  return col;
}
`;

// Honeycomb: a hex tunnel, a strip of hex frames lit by the spectrum, dots on a
// hex lattice that ripple from the centre, and cells that flash on the bass.
export const cells = flowShader(
  HIVE_INPUTS.cells,
  'Honeycomb cells: a hex tunnel, a spectrum-lit strip of hex frames, a rippling hex dot lattice and flashing cells. Bass lights the cells.',
  null,
  `
void main(){
  vec2 uv=isf_FragNormCoord;
  vec2 p=(uv-0.5)*vec2(RENDERSIZE.x/RENDERSIZE.y,1.0);
  float t=TIME*travel;
  float bass=energy(0.06),mid=energy(0.3),hi=energy(0.7);
  float w=0.015+0.09*(1.0-edge);
  float v=0.0,line=0.0;
  if(form==0){
    // Tunnel: hex cells laid on the inside of a tube, rushing towards the viewer.
    float r=max(length(p),0.002);
    float around=floor(density);
    vec2 q=vec2(atan(p.y,p.x)/TAU*around,0.35*around/r+t*(0.4+2.0*rush));
    vec4 c=hexCell(q);
    float d=hexDist(c.xy);
    float lit=step(0.82-0.45*lift*bass,hash1(c.zw+floor(t*1.5)));
    float fog=smoothstep(0.0,0.55,r);
    line=(1.0-smoothstep(w,w+0.05,0.5-d))*fog;
    v=(0.12+0.75*lit*(1.0-d))*fog;
  }else if(form==1){
    // Strip: a band of hex frames sliding sideways; each column follows its band.
    vec2 q=p*density+vec2(t*(0.3+rush),0.0);
    vec4 c=hexCell(q);
    float d=hexDist(c.xy);
    float band=1.0-smoothstep(0.18,0.34,abs(p.y));
    float e=energy(fract(abs(c.z)*0.071));
    line=(1.0-smoothstep(w,w+0.04,0.5-d))*band*(0.35+0.65*e);
    v=band*(0.18+0.8*e*lift)*(1.0-2.0*d);
  }else if(form==2){
    // Ripple: dots on a hex lattice swell as rings travel out from the centre.
    vec2 q=p*density;
    vec4 c=hexCell(q);
    float rr=length(c.zw*vec2(1.0,1.7320508))/density;
    float wave=0.5+0.5*sin(rr*14.0-t*(2.0+4.0*rush));
    float radius=0.06+0.34*wave*(0.55+0.6*lift*bass);
    float dot_=1.0-smoothstep(radius-0.02-0.08*(1.0-edge),radius,length(c.xy));
    v=dot_*(0.35+0.65*wave);
    line=dot_*wave*hi;
  }else{
    // Pulse: each cell flashes on its own beat and fades; bass brings more of them in.
    vec2 q=p*density+vec2(0.0,t*0.15);
    vec4 c=hexCell(q);
    float d=hexDist(c.xy);
    float h=hash1(c.zw);
    float phase=fract(h*7.0+t*(0.25+0.6*rush)+h);
    float on=pow(1.0-phase,3.0)*(0.4+lift*bass)*step(0.35-0.3*lift*bass,h);
    float fill=1.0-smoothstep(0.5-w-0.05,0.5-w,d);
    v=on*fill;
    line=(1.0-smoothstep(w*0.5,w*0.5+0.03,0.5-d))*0.35;
  }
  gl_FragColor=vec4(finish(p,v+lift*bass*v*v*0.4,line*(0.4+0.6*edge),hi,mid),1.0);
}
`,
  helpers,
);

// Swarm: tube worms winding across the frame, bubbles blooming outward along
// rays, particles rising in columns with colour fringes, and drifting embers.
export const swarm = flowShader(
  HIVE_INPUTS.swarm,
  'Organic swarms: winding worm tubes, bubbles blooming outward, rising particles and drifting embers. Bass swells them.',
  null,
  `
void main(){
  vec2 uv=isf_FragNormCoord;
  float aspect=RENDERSIZE.x/RENDERSIZE.y;
  vec2 p=(uv-0.5)*vec2(aspect,1.0);
  float t=TIME*travel;
  float bass=energy(0.06),mid=energy(0.3),hi=energy(0.7);
  float n=floor(count);
  float v=0.0,line=0.0;
  if(form==0){
    // Worms: shaded tubes with moving segment rings.
    for(int i=0;i<8;i++){
      if(float(i)>=n)break;
      float fi=float(i);
      float y=((fi+0.5)/n-0.5)*0.8;
      y+=wobble*(0.12*sin(p.x*3.0+t*1.3+fi*1.7)+0.04*sin(p.x*7.0-t*2.1+fi*2.3));
      float r=size*0.055*(1.0+0.35*sin(p.x*9.0-t*3.0+fi))*(1.0+0.6*lift*bass);
      float d=abs(p.y-y);
      if(d<r){
        float shade=sqrt(1.0-(d*d)/(r*r));
        float rings=0.5+0.5*sin((p.x+fi)*60.0/(1.0+size)-t*5.0);
        v=max(v,shade*(0.55+0.45*rings));
        line=max(line,smoothstep(0.75*r,r,d)*0.8);
      }
    }
  }else if(form==1){
    // Bubbles: rings in log-polar space, so they grow as they travel out.
    float r=max(length(p),0.002);
    float rays=n*3.0;
    float a=atan(p.y,p.x)/TAU*rays;
    float along=log(r)*rays/TAU*1.2-t*(0.6+0.8*mid);
    vec2 cell=vec2(floor(a),floor(along));
    vec2 f=vec2(fract(a),fract(along))-0.5;
    float h=hash1(cell+vec2(0.0,floor(t*0.1)));
    float rad=size*0.32*(0.45+0.55*h)*(1.0+0.4*lift*bass);
    float k=length(f);
    float show=step(0.3,h)*smoothstep(0.02,0.12,r);
    float ring=1.0-smoothstep(0.0,0.03+0.04*(1.0-wobble*0.5),abs(k-rad));
    line=ring*show;
    v=show*(1.0-smoothstep(rad-0.08,rad,k))*0.35*(0.5+h);
  }else if(form==2){
    // Rising particles in columns; red, green and blue sample slightly apart.
    float cols=n*6.0;
    vec3 rgb=vec3(0.0);
    for(int ch=0;ch<3;ch++){
      vec2 q=vec2(p.x*cols/aspect*1.6,p.y*cols*0.6);
      float column=floor(q.x);
      float speed=0.6+hash1(vec2(column,3.0));
      q.y-=t*speed*(1.5+lift*bass)+float(ch)*0.04*wobble;
      vec2 c=floor(q),f=fract(q)-0.5;
      vec2 o=(hash2(c)-0.5)*0.4*wobble;
      float h=hash1(c+7.0);
      float rad=size*0.22*(0.4+0.6*h);
      rgb[ch]=step(0.45,h)*(1.0-smoothstep(rad*0.6,rad,length(f-o)));
    }
    v=max(max(rgb.r,rgb.g),rgb.b)*0.85;
    line=(rgb.r-rgb.b)*0.5+0.5*abs(rgb.g-rgb.r);
  }else{
    // Embers: three depths of drifting, flickering sparks.
    for(int k=0;k<3;k++){
      float fk=float(k);
      vec2 q=p*(n*1.5)*(1.0+fk*0.8)+vec2(sin(t*0.3+fk)*0.8,-t*(0.4+0.25*fk));
      vec2 c=floor(q),f=fract(q);
      vec2 o=hash2(c+fk*17.0);
      vec2 pos=0.5+0.38*sin(t*(0.5+wobble*1.5)+o*TAU);
      float d=length(f-pos);
      float flicker=0.45+0.55*sin(t*5.0+o.x*40.0);
      float spark=exp(-d*d/(size*size*0.01+0.0008))*flicker*(1.0+lift*bass);
      v+=spark/(1.0+fk);
    }
    v*=0.9;
    line=v*hi*0.5;
  }
  gl_FragColor=vec4(finish(p,v,line,hi,mid),1.0);
}
`,
  helpers,
);

// Beams: spotlights sweeping from above, scanner bars, a moving colour wash and
// rows of dashes sliding in opposite directions.
export const beams = flowShader(
  HIVE_INPUTS.beams,
  'Stage light: sweeping spot beams, scanner bars, a moving colour wash and offset dash rows. Bass brightens the light.',
  null,
  `
void main(){
  vec2 uv=isf_FragNormCoord;
  float aspect=RENDERSIZE.x/RENDERSIZE.y;
  vec2 p=(uv-0.5)*vec2(aspect,1.0);
  float t=TIME*travel;
  float bass=energy(0.06),mid=energy(0.3),hi=energy(0.7);
  float n=floor(count);
  float v=0.0,line=0.0;
  if(form==0){
    // Spots: one lamp per position along the top, each sweeping its cone.
    float width=0.03+0.25*(1.0-sharp);
    for(int i=0;i<8;i++){
      if(float(i)>=n)break;
      float fi=float(i);
      vec2 src=vec2(((fi+0.5)/n-0.5)*aspect*0.9,0.62);
      float ang=spread*0.7*sin(t*0.8+fi*1.9);
      vec2 dir=vec2(sin(ang),-cos(ang));
      vec2 d=p-src;
      float along=dot(d,dir);
      float off=abs(dot(d,vec2(-dir.y,dir.x)))/max(along,0.001);
      float cone=(1.0-smoothstep(width*0.6,width,off))*step(0.0,along);
      v+=cone*exp(-along*0.9)*(0.55+0.6*lift*bass);
      line+=cone*(1.0-smoothstep(0.0,0.08,abs(off-width*0.8)))*0.3;
    }
  }else if(form==1){
    // Scanners: bars sweep up and down, each with a fading tail.
    float thick=0.004+0.05*(1.0-sharp);
    for(int i=0;i<8;i++){
      if(float(i)>=n)break;
      float fi=float(i);
      float ph=t*(0.6+0.25*fi)+fi*1.3;
      float y=0.46*sin(ph);
      float vel=cos(ph);
      float dy=p.y-y;
      float bar=exp(-dy*dy/(thick*thick));
      float tail=exp(-max(-dy*sign(vel),0.0)*12.0/spread)*step(0.0,-dy*sign(vel))*0.35;
      v+=(bar+tail)*(0.5+0.7*lift*bass);
      line+=bar*0.6;
    }
  }else if(form==2){
    // Wash: broad colour fronts crossing the frame.
    float a=p.x*spread*2.2+t+0.7*sin(p.y*2.0+t*0.6);
    float b=p.y*spread*1.6-t*0.7+0.5*sin(p.x*1.5-t*0.4);
    v=0.5+0.25*sin(a)+0.25*sin(b+n);
    v*=0.7+0.5*lift*bass;
    line=pow(0.5+0.5*sin(a*0.5+b),12.0*sharp+1.0)*0.4;
  }else{
    // Offset rows: dashes on alternate rows run in opposite directions.
    float rows=n*4.0;
    float row=floor((p.y+0.5)*rows);
    float dir=mod(row,2.0)*2.0-1.0;
    float local=fract((p.y+0.5)*rows)-0.5;
    float h=hash1(vec2(row,1.0));
    float seg=fract(p.x*spread*2.0+dir*t*(0.4+h));
    float on=step(seg,0.25+0.5*hash1(vec2(row,2.0)));
    float thick=0.12+0.35*(1.0-sharp);
    float stripe=1.0-smoothstep(thick,thick+0.06,abs(local));
    float e=energy(fract(row/rows*0.9));
    v=on*stripe*(0.3+0.7*e*(0.5+lift));
    line=on*stripe*e*0.4;
  }
  gl_FragColor=vec4(finish(p,v,line,hi,mid),1.0);
}
`,
  helpers,
);
