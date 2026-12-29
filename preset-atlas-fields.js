// The Atlas subjects: eighty drawing rules, one for each collection. A rule turns
// a point into vec2(height, tone): height is 0 on the ground and 1 on the crest of
// the drawing, tone is a steady number for the part it belongs to. preset-atlas.js
// joins one rule with a space (how the picture plane is bent) and a finish (how it
// is painted). `shape` is the subject's own control, t the travelled time.
const f = (slug, title, noun, description, tags, zoom, code) => ({ slug, title, noun, description, tags, zoom, code });
// Subjects drawn round one centre, and how far they reach. Mirrored copies fill the
// rest of the plane, so a space that travels for ever never runs off the drawing.
export const REACH = {'seahorse-valley': 1.5, 'julia-drift': 1.5, 'burning-ship': 1.4, 'newton-basins': 2.2, 'star-nest': 1.6, 'folded-boxes': 2.2, 'quartic-petals': 1.3, 'logistic-swallows': 1.3, 'winter-branches': 1.1, 'fraser-cord': 2.6, 'hypnotic-spiral': 2.6, 'moire-rings': 3.0, 'pond-interference': 2.5, 'sunflower-heads': 1.4, 'warp-stars': 1.2, 'orrery': 1.9, 'galaxy-arms': 1.6, 'storm-front': 2.0, 'laser-fans': 1.3, 'spectrum-rings': 2.0, 'radial-equaliser': 1.3, 'tesla-arcs': 1.5, 'firefly-swarm': 1.5, 'star-wheels': 3.0, 'lotus-mandala': 2.6};

const sacred = [
  f('flower-of-life', 'Flower of Life', 'Flower of Life', 'Interlocking circles on a hexagonal lattice.', ['sacred geometry', 'circles'], [2.2, 4.5], `
  vec2 s=vec2(1.0,1.7320508);float d=9.0,R=0.62+0.4*shape+0.06*sin(t*0.7);
  for(int k=0;k<2;k++){vec2 o=float(k)*0.5*s;vec2 c=floor((p-o)/s+0.5)*s+o;
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++)d=min(d,abs(length(p-c-vec2(float(i),float(j))*s)-R));}
  return vec2(1.0-min(d*4.0,1.0),h1(hexc(p).zw));`),
  f('star-wheels', 'Star Wheels', 'Star Wheel', 'Nested star polygons, each ring turning against the next.', ['sacred geometry', 'star', 'mandala'], [2.0, 4.0], `
  float r=length(p),k=floor(r*3.0),n=5.0+mod(k,4.0)*2.0;
  float a=atan(p.y,p.x)+t*0.35*(mod(k,2.0)*2.0-1.0);
  float w=abs(mod(a*n/TAU,1.0)-0.5)*2.0;
  return vec2(clamp(1.0-abs(fract(r*3.0)-0.15-w*(0.3+0.5*shape))*3.2,0.0,1.0),fract(k*0.381));`),
  f('girih-lines', 'Girih Lines', 'Girih', 'Strapwork stars drawn by families of crossing lines.', ['sacred geometry', 'islamic', 'tiling'], [2.5, 5.0], `
  float d=9.0;vec2 c=mod(p,2.0)-1.0;
  for(int i=0;i<4;i++){vec2 q=turn(c,float(i)*TAU/8.0);d=min(d,abs(abs(q.x)-(0.38+0.3*shape+0.05*sin(t*0.6))));}
  return vec2(1.0-min(d*5.0,1.0),h1(floor(p*0.5)+floor(atan(c.y,c.x)*1.2732)));`),
  f('quasicrystal', 'Quasicrystal', 'Quasicrystal', 'Plane waves crossing at angles that never repeat.', ['sacred geometry', 'waves', 'penrose'], [5.0, 12.0], `
  float s=0.0,n=5.0+2.0*floor(shape*2.99);
  for(int i=0;i<9;i++){if(float(i)>=n)break;float a=float(i)*3.14159265/n;s+=cos(dot(p,vec2(cos(a),sin(a)))*2.0+t*(0.5+0.1*float(i)));}
  s/=n;return vec2(0.5+0.62*s,0.5+0.5*sin(s*5.0));`),
  f('truchet-arcs', 'Truchet Arcs', 'Truchet Maze', 'Quarter circles on turned tiles that join into endless loops.', ['maze', 'tiling', 'loops'], [3.0, 6.5], `
  vec2 c=floor(p),q=fract(p)-0.5;float h=h1(c);if(h>0.5)q.x=-q.x;
  float a=abs(length(q-0.5)-0.5),b=abs(length(q+0.5)-0.5),d=min(a,b);
  float pulse=0.5+0.5*sin(t*1.5+h*TAU);
  return vec2(1.0-min(d*(2.2+2.5*shape),1.0),fract(h*3.0+0.2*pulse));`),
  f('turning-squares', 'Turning Squares', 'Square Gyre', 'Squares inside squares, each a little further round.', ['optical', 'recursion', 'squares'], [1.6, 3.0], `
  float k=0.0,s=1.0;vec2 q=mod(p+1.0,2.0)-1.0;
  for(int i=0;i<10;i++){if(max(abs(q.x),abs(q.y))>0.94)break;q=turn(q,0.12+0.3*shape+0.05*sin(t*0.5))*1.24;k+=1.0;}
  float m=max(abs(q.x),abs(q.y));
  return vec2(mix(0.15,1.0,mod(k,2.0))*(1.0-0.45*abs(m-0.9)),fract(k*0.17));`),
  f('hexaflexagon', 'Hexaflexagon', 'Hexaflexagon', 'Hexagons split into six folding triangles.', ['hexagon', 'folding', 'tiling'], [2.0, 4.5], `
  vec4 h=hexc(p);float a=atan(h.y,h.x)+t*0.4*(h1(h.zw)-0.5)*4.0;
  float k=floor(a/TAU*6.0),w=abs(fract(a/TAU*6.0)-0.5)*2.0,r=length(h.xy)*2.0;
  return vec2(clamp(mix(r,1.0-r,mod(k,2.0))*(0.6+0.6*shape)+0.3*w*(1.0-r),0.0,1.0),h1(h.zw+mod(k,6.0)));`),
  f('yantra', 'Yantra', 'Yantra', 'Upward and downward triangles laced through each other.', ['sacred geometry', 'triangles', 'mandala'], [1.3, 2.4], `
  float n=0.0,d=9.0;vec2 q=mod(p+1.1,2.2)-1.1;
  for(int i=0;i<9;i++){float fi=float(i),s=mod(fi,2.0)*2.0-1.0;vec2 u=vec2(q.x,q.y*s+0.05*sin(fi*2.0+t*0.6));
    float e=max(abs(u.x)*0.866+u.y*0.5,-u.y)-(0.1+0.055*fi*(0.7+0.6*shape));n+=step(e,0.0);d=min(d,abs(e));}
  return vec2(clamp(0.18+0.55*mod(n,2.0)+0.6*(1.0-min(d*16.0,1.0)),0.0,1.0),fract(n*0.137));`),
  f('sierpinski', 'Sierpinski', 'Sierpinski Gasket', 'Triangles folded into triangles without end.', ['fractal', 'triangles'], [1.2, 2.4], `
  vec2 q=(p+0.25*shape*sin(p.yx*1.6+t*0.4))*exp2(-fract(t*0.08));vec2 u=vec2(q.x-q.y*0.57735,q.y*1.1547);float k=0.0;
  for(int i=0;i<7;i++){vec2 a=mod(floor(u*exp2(float(i)+1.0)),2.0);if(a.x*a.y>0.5)break;k+=1.0;}
  return vec2(0.02+k*0.139,fract(k*0.29+0.3*h1(floor(u))));`),
  f('lotus-mandala', 'Lotus Mandala', 'Lotus Mandala', 'Rings of petals opening one behind another.', ['mandala', 'petals', 'flower'], [2.0, 3.6], `
  float r=length(p)*2.4-t*0.12,k=floor(r),n=8.0+4.0*mod(k,3.0),a=atan(p.y,p.x)+k*0.39;
  float u=abs(fract(a*n/TAU)-0.5)*2.0,e=fract(r)-(1.0-pow(u,1.4+2.0*shape))*0.85;
  return vec2(clamp(1.0-abs(e)*2.4,0.0,1.0),fract(k*0.23+step(e,0.0)*0.4));`),
];
const liquid = [
  f('marbled-paper', 'Marbled Paper', 'Marbling', 'Ink combed across water into feathers and swirls.', ['liquid', 'marble', 'ink'], [1.4, 3.0], `
  vec2 q=p;for(int i=0;i<4;i++){float k=float(i)+1.0;q+=0.42*vec2(sin(q.y*1.7*k*0.7+t*0.3+k),cos(q.x*1.5*k*0.7-t*0.25+k*2.0))/k*(0.6+shape);}
  float v=0.5+0.5*sin(q.x*5.0+fbm(q*1.5)*5.0);return vec2(v,vn(q*1.3));`),
  f('oil-on-water', 'Oil on Water', 'Oil Slick', 'Slow folded currents like petrol on a puddle.', ['liquid', 'oil', 'slick'], [1.0, 2.2], `
  vec2 q=p*1.4;for(int i=1;i<7;i++){float k=float(i);q.x+=0.6/k*sin(k*q.y+t*0.4+0.3*k)+shape;q.y+=0.6/k*cos(k*q.x+t*0.35+0.7*k);}
  return vec2(0.5+0.5*sin(q.x+q.y),0.5+0.5*sin(q.x*1.3-q.y));`),
  f('lava-lamp', 'Lava Lamp', 'Lava Lamp', 'Warm blobs that rise, touch and part.', ['liquid', 'metaballs', 'retro'], [1.6, 3.0], `
  float s=0.0,m=0.0,id=0.0;vec2 c=floor(p),q=fract(p);
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=vec2(float(i),float(j)),h=h2(c+g),o=g+0.5+0.4*sin(t*(0.4+0.5*h)+TAU*h.yx)-q;
    float w=pow(max(1.0-dot(o,o)/1.15,0.0),3.0)*(0.55+0.5*shape+0.4*h.x);s+=w;if(w>m){m=w;id=h.x;}}
  return vec2(smoothstep(0.3,0.62,s)*(0.55+0.45*min(s*0.8,1.0)),id);`),
  f('pool-caustics', 'Pool Caustics', 'Caustic Web', 'Sunlight netted on the floor of a pool.', ['liquid', 'water', 'light'], [2.5, 5.0], `
  vec2 q=mod(p*1.3,TAU)-250.0,i=q;float c=1.0,k=0.004+0.003*shape;
  for(int n=0;n<5;n++){float s=t*0.7*(1.0-3.5/float(n+1));i=q+vec2(cos(s-i.x)+sin(s+i.y),sin(s-i.y)+cos(s+i.x));c+=1.0/length(vec2(q.x/(sin(i.x+s)/k),q.y/(cos(i.y+s)/k)));}
  c=1.17-pow(c/5.0,1.4);return vec2(clamp(pow(abs(c),7.0)*1.1,0.0,1.0),vn(p*0.8));`),
  f('ink-plumes', 'Ink Plumes', 'Ink Plume', 'Drops of ink unfolding in still water.', ['liquid', 'ink', 'smoke'], [1.4, 2.8], `
  vec2 q=p*vec2(1.6,0.9)-vec2(0.0,t*0.2);float a=fbm(q+vec2(0.0,t*0.1)),b=fbm(q*1.7+a*(1.5+2.5*shape)+7.0);
  return vec2(clamp(1.0-abs(b-0.5)*4.5,0.0,1.0),a);`),
  f('agate', 'Agate', 'Agate Slice', 'Mineral bands grown inward from uneven stone.', ['mineral', 'stone', 'bands'], [1.2, 2.4], `
  vec3 c=vor(p+0.35*vec2(fbm(p*2.0),fbm(p*2.0+9.0)),0.3*t);float d=c.x+0.18*fbm(p*3.0);
  return vec2(0.5+0.5*sin(d*(16.0+18.0*shape)-t*0.6)*(1.0-0.45*d),c.z);`),
  f('smoke-ribbons', 'Smoke Ribbons', 'Smoke Ribbon', 'Thin sheets of smoke seen edge on.', ['smoke', 'silk', 'soft'], [1.2, 2.6], `
  p.y=abs(mod(p.y+0.65,2.6)-1.3)-0.65;float v=0.0,b=0.0;for(int i=0;i<6;i++){float k=float(i);float y=0.32*sin(p.x*(1.1+0.3*k)+t*(0.3+0.07*k)+k*1.7)+0.25*(fbm(vec2(p.x*0.8+k*3.1,t*0.12+k))-0.5)*(1.0+2.0*shape);
    float w=exp(-abs(p.y-y+0.18*(k-2.5))*(7.0+3.0*k));if(w>v)b=k/6.0;v=max(v,w)+0.12*w;}
  return vec2(clamp(v,0.0,1.0),b);`),
  f('labyrinth-stripes', 'Labyrinth Stripes', 'Labyrinth', 'Animal stripes that wander, split and rejoin.', ['turing', 'stripes', 'organic'], [1.5, 3.2], `
  float a=fbm(p*0.7+t*0.04)*TAU*(1.0+1.6*shape);vec2 q=p+0.35*vec2(cos(a),sin(a));
  float v=sin(q.x*9.0+3.5*fbm(p*1.6))*0.5+sin(q.y*9.0+3.5*fbm(p*1.6+5.0))*0.5;
  return vec2(smoothstep(-0.55,0.55,v),fbm(p*0.9+3.0));`),
  f('soap-foam', 'Soap Foam', 'Foam', 'Bubbles packed wall to wall at three sizes.', ['bubbles', 'foam', 'cells'], [1.6, 3.4], `
  vec3 a=vor(p,t*0.5),b=vor(p*2.3+4.0,t*0.6),c=vor(p*5.1+9.0,t*0.7);
  float w=min(a.y,min(b.y*(0.6+0.5*shape)+0.05,c.y*0.8+0.16));
  return vec2(1.0-smoothstep(0.0,0.3,w)+0.25*(1.0-a.x)*step(0.3,w),fract(a.z+b.z*0.3));`),
  f('poured-paint', 'Poured Paint', 'Paint Pour', 'Cells opening through layers of poured acrylic.', ['liquid', 'paint', 'cells'], [1.3, 2.8], `
  vec2 q=p+0.45*vec2(fbm(p*0.9+t*0.07),fbm(p*0.9+4.0-t*0.06));q.x*=0.6+0.8*shape;vec3 a=vor(q*1.6,t*0.35),b=vor(q*4.0,t*0.5);
  float lace=smoothstep(0.02,0.24,a.y)*(1.0-0.55*smoothstep(0.1,0.0,b.y));
  return vec2(clamp(lace*(0.45+0.55*a.z),0.0,1.0),fract(a.z*2.0+0.2*b.z));`),
];
const fractal = [
  f('seahorse-valley', 'Seahorse Valley', 'Seahorse Valley', 'The crowded edge of the Mandelbrot set.', ['fractal', 'mandelbrot', 'zoom'], [0.8, 1.6], `
  float s=0.012+0.05*shape;vec2 c=vec2(-0.7453,0.1127)+turn(p,t*0.05)*s*(1.0+0.35*sin(t*0.2)),z=vec2(0.0);float n=0.0;
  for(int i=0;i<140;i++){z=cmul(z,z)+c;if(dot(z,z)>40.0)break;n+=1.0;}
  if(n>139.0)return vec2(0.0,0.1);
  n-=log2(log2(dot(z,z)))-1.0;return vec2(0.5+0.5*sin(n*0.32-t*0.5),fract(n*0.021));`),
  f('julia-drift', 'Julia Drift', 'Julia Set', 'A Julia set whose seed walks round the Mandelbrot shore.', ['fractal', 'julia'], [1.1, 2.0], `
  float a=t*0.13+shape*TAU;vec2 c=0.7885*vec2(cos(a),sin(a)),z=p*1.1;float n=0.0,m=9.0;
  for(int i=0;i<70;i++){z=cmul(z,z)+c;m=min(m,abs(z.x*z.y));if(dot(z,z)>30.0)break;n+=1.0;}
  return vec2(clamp(1.0-sqrt(m)*2.2+0.012*n,0.0,1.0),fract(n*0.057));`),
  f('burning-ship', 'Burning Ship', 'Burning Ship', 'Masts and rigging hidden in a folded iteration.', ['fractal', 'burning ship'], [0.8, 1.5], `
  vec2 c=vec2(-1.755+0.012*sin(t*0.2),-0.03)+vec2(p.x,-p.y)*(0.05+0.09*shape),z=vec2(0.0);float n=0.0;
  for(int i=0;i<90;i++){z=abs(z);z=cmul(z,z)+c;if(dot(z,z)>50.0)break;n+=1.0;}
  if(n>89.0)return vec2(0.03,0.0);n-=log2(log2(dot(z,z)))-1.0;
  return vec2(0.5+0.5*sin(n*0.55-t*0.4),fract(n*0.04));`),
  f('newton-basins', 'Newton Basins', 'Newton Basin', 'Three roots fighting over every point of the plane.', ['fractal', 'newton', 'basins'], [1.2, 2.6], `
  vec2 z=p;float n=0.0,r=1.0+0.55*shape+0.12*sin(t*0.3);
  for(int i=0;i<28;i++){vec2 z2=cmul(z,z),d=cdiv(cmul(z2,z)-vec2(1.0,0.0),3.0*z2);z-=r*d;if(dot(d,d)<0.0006)break;n+=1.0;}
  return vec2(clamp(1.0-n/14.0,0.0,1.0)*(0.75+0.25*sin(n*2.0+t)),fract(atan(z.y,z.x)/TAU+0.5));`),
  f('star-nest', 'Star Nest', 'Star Nest', 'Folded inversions that knot into bright nests.', ['fractal', 'kaliset', 'nebula'], [0.8, 1.7], `
  vec2 z=p+vec2(0.1*sin(t*0.13),0.1*cos(t*0.17));float m=9.0,s=0.0,l=0.0;
  for(int i=0;i<14;i++){z=abs(z)/max(dot(z,z),0.02)-vec2(0.62+0.22*shape,0.55);float r=length(z);s+=exp(-3.0*abs(r-l));l=r;m=min(m,r);}
  return vec2(clamp(s/9.0,0.0,1.0),fract(m*1.7));`),
  f('folded-boxes', 'Folded Boxes', 'Box Fold', 'Boxes reflected into themselves until they turn to lace.', ['fractal', 'folding', 'boxes'], [1.4, 2.8], `
  vec2 z=p;float s=1.0,d=9.0;for(int i=0;i<7;i++){z=clamp(z,-1.0,1.0)*2.0-z;z=turn(z,0.25+0.7*shape+0.08*sin(t*0.3));z=z*1.45+p*0.3;s*=1.45;d=min(d,min(abs(z.x),abs(z.y))/s*7.0);}
  return vec2(1.0-min(d,1.0),fract(length(z)*0.13));`),
  f('quartic-petals', 'Quartic Petals', 'Quartic Julia', 'A fourth-power Julia set, all petals and dust.', ['fractal', 'julia', 'petals'], [1.0, 1.7], `
  vec2 c=vec2(0.58+0.05*sin(t*0.21),0.1+0.4*shape),z=p;float n=0.0,m=9.0;
  for(int i=0;i<50;i++){z=cmul(z,z);z=cmul(z,z)+c;m=min(m,length(z-vec2(0.4,0.0)));if(dot(z,z)>30.0)break;n+=1.0;}
  return vec2(clamp(0.5+0.5*sin(n*0.7+m*7.0-t*0.6),0.0,1.0),fract(m*1.3+n*0.03));`),
  f('logistic-swallows', 'Logistic Swallows', 'Lyapunov Swallow', 'Order and chaos of a population map, drawn as wings.', ['fractal', 'lyapunov', 'chaos'], [0.6, 1.2], `
  vec2 r=vec2(3.35,3.5)+turn(p,0.6)*0.5+0.05*sin(t*0.2);r=clamp(r,2.2,3.999);float x=0.5,s=0.0;
  for(int i=0;i<48;i++){float k=mod(float(i),5.0)<2.0+floor(shape*2.0)?r.x:r.y;x=k*x*(1.0-x);s+=log2(max(abs(k*(1.0-2.0*x)),1e-4));}
  s/=48.0;return s<0.0?vec2(clamp(1.0+s*0.55,0.05,1.0),0.3+0.3*fract(-s)):vec2(clamp(0.22-s*0.3,0.0,1.0),0.9);`),
  f('circle-inversion', 'Circle Inversion', 'Apollonian Gasket', 'Circles reflected in circles, packed down to dust.', ['fractal', 'circles', 'apollonian'], [1.0, 2.2], `
  vec2 z=p;float s=1.0,m=9.0;for(int i=0;i<7;i++){z=-1.0+2.0*fract(0.5*z+0.5);float k=(1.05+0.28*shape+0.04*sin(t*0.4))/max(dot(z,z),0.03);z*=k;s*=k;m=min(m,abs(length(z)-1.0));}
  float d=abs(z.y)/s;return vec2(clamp(1.0-d*18.0,0.0,1.0)*0.75+0.25*(1.0-min(m*3.0,1.0)),fract(log(s)*0.19));`),
  f('winter-branches', 'Winter Branches', 'Branching Tree', 'One twig copied until it becomes a wood.', ['fractal', 'tree', 'branches'], [0.9, 1.8], `
  vec2 z=vec2(p.x,p.y+0.75);float s=1.0,d=9.0,w=0.07,g=0.0;
  for(int i=0;i<9;i++){float e=seg(z,vec2(0.0),vec2(0.0,0.5))*s-w*s;if(e<d){d=e;g=float(i);}z.y-=0.5;z.x=abs(z.x);z=turn(z,-0.42-0.4*shape-0.05*sin(t*0.8+float(i)));z*=1.38;s/=1.38;}
  return vec2(clamp(1.0-d*14.0,0.0,1.0),g/9.0);`),
];
const optical = [
  f('moire-rings', 'Moiré Rings', 'Moiré Ring', 'Two sets of rings sliding over each other.', ['op art', 'moire', 'rings'], [2.0, 4.0], `
  vec2 o=0.5*vec2(cos(t*0.35),sin(t*0.27))*(0.4+shape);float a=sin(length(p-o)*13.0),b=sin(length(p+o)*13.0);
  return vec2(0.5+0.5*a*b,0.5+0.25*(a+b));`),
  f('moire-screens', 'Moiré Screens', 'Moiré Screen', 'Fine gratings turned a few degrees apart.', ['op art', 'moire', 'lines'], [3.0, 6.0], `
  float s=0.0;for(int i=0;i<3;i++){vec2 q=turn(p,float(i)*(0.12+0.25*shape)+0.06*sin(t*0.3+float(i)));s+=sin(q.x*11.0+0.6*sin(q.y*2.0+t*0.5));}
  return vec2(0.5+s/6.0,0.5+0.5*sin(s*2.0));`),
  f('swollen-checks', 'Swollen Checks', 'Swollen Check', 'A chessboard pushed out into hemispheres.', ['op art', 'vasarely', 'checks'], [1.4, 2.6], `
  vec2 c=floor(p*0.7+0.5),q=p*0.7-c;float r=length(q)*2.0,b=sqrt(max(1.0-r*r,0.0));q=p/(1.0+1.1*b*(0.5+shape));q+=0.12*vec2(sin(t*0.5),cos(t*0.4));
  vec2 g=floor(q*5.0),e=abs(fract(q*5.0)-0.5);float k=mod(g.x+g.y,2.0);
  return vec2(mix(0.12,1.0,k)*(0.55+0.45*b)*(1.0-0.3*max(e.x,e.y)),0.3+0.6*b);`),
  f('fraser-cord', 'Fraser Cord', 'Twisted Cord', 'Tilted cords that seem to spiral and never do.', ['op art', 'illusion', 'cord'], [2.0, 3.6], `
  float r=log(length(p)+0.02)*3.2,a=atan(p.y,p.x)/TAU,k=floor(r);float n=16.0+8.0*floor(shape*3.0);
  float v=sin(TAU*(a*n+fract(r)*0.8*(mod(k,2.0)*2.0-1.0)+t*0.12));return vec2(smoothstep(-0.5,0.5,v)*(1.0-0.5*pow(abs(fract(r)-0.5)*2.0,3.0)),fract(k*0.31));`),
  f('chevron-march', 'Chevron March', 'Chevron', 'Ranks of zigzags marching at different speeds.', ['op art', 'zigzag', 'stripes'], [2.5, 5.0], `
  float k=floor(p.x*0.8),z=abs(fract(p.x*0.8)-0.5)*(1.2+2.4*shape);float y=p.y+z+t*0.25*(h1(vec2(k,3.0))-0.3);
  return vec2(abs(fract(y*1.6)-0.5)*2.0,h1(vec2(floor(y*1.6),k)));`),
  f('pond-interference', 'Pond Interference', 'Interference', 'Circular waves from five stones meeting.', ['waves', 'interference', 'rings'], [1.6, 3.0], `
  float s=0.0;for(int i=0;i<5;i++){float k=float(i);vec2 c=1.1*vec2(sin(k*2.4+t*0.09),cos(k*1.9-t*0.07));s+=sin(length(p-c)*(9.0+8.0*shape)-t*2.0+k);}
  return vec2(0.5+s*0.2,0.5+0.5*sin(s));`),
  f('hypnotic-spiral', 'Hypnotic Spiral', 'Hypno Spiral', 'Arms that wind in as long as you watch.', ['op art', 'spiral', 'hypnosis'], [1.6, 3.0], `
  float r=length(p),a=atan(p.y,p.x),n=2.0+floor(shape*5.0);float v=sin(a*n+6.0*log(r+0.05)-t*1.6+0.5*sin(r*5.0-t));
  return vec2(smoothstep(-0.7,0.7,v),0.5+0.5*sin(r*4.0-t*0.5));`),
  f('tumbling-blocks', 'Tumbling Blocks', 'Tumbling Block', 'Stacked cubes that flip inside out.', ['op art', 'cubes', 'illusion'], [2.0, 4.2], `
  vec4 h=hexc(p);float a=atan(h.x,h.y)+3.14159265;float k=floor(a/TAU*3.0),r=hexd(h.xy);float id=h1(h.zw);
  float pop=step(0.6-0.3*shape,fract(id+t*0.08));float s=mod(k+pop,3.0);
  return vec2(clamp(0.18+0.36*s-0.12*r+0.25*step(0.46,r),0.0,1.0),fract(id*0.4+0.2*s));`),
  f('blinking-grid', 'Blinking Grid', 'Blinking Grid', 'Lattices of dots that swell in travelling waves.', ['op art', 'dots', 'grid'], [3.5, 7.0], `
  vec2 c=floor(p),q=fract(p)-0.5;float w=0.5+0.5*sin(length(c)*0.9-t*1.8);float r=0.12+0.34*w*(0.5+shape*0.6);
  return vec2(clamp((r-length(q))*5.0+0.45,0.0,1.0),w);`),
  f('riley-waves', 'Riley Waves', 'Wave Stripe', 'Stripes that bunch and release like cloth in wind.', ['op art', 'stripes', 'waves'], [1.6, 3.2], `
  float y=p.y+0.2*sin(p.x*3.0+t*0.8)*(0.4+shape)+0.09*sin(p.x*7.0-t*1.1);y+=0.12*sin(y*4.0+t*0.4);
  return vec2(0.5+0.5*sin(y*17.0),0.5+0.5*sin(p.x*3.0+y*2.0));`),
];
const living = [
  f('dragon-scales', 'Dragon Scales', 'Dragon Scale', 'Overlapping scales, each catching its own light.', ['organic', 'scales', 'reptile'], [3.0, 6.0], `
  vec2 q=vec2(p.x,p.y*1.6);float v=0.0,id=0.0,b=floor(q.y);for(int i=1;i>=-1;i--){float row=b+float(i);vec2 u=vec2(q.x+0.5*mod(row,2.0),q.y-row);vec2 c=vec2(floor(u.x)+0.5,0.15);float d=length((u-c)*vec2(1.0,0.72+0.3*shape));
    if(d<0.62){v=1.0-d*1.35+0.1*sin(t+c.x+row);id=h1(vec2(c.x,row));}}
  return vec2(clamp(v+0.12,0.0,1.0),id);`),
  f('plumage', 'Plumage', 'Feather', 'Barbs combed out from rows of quills.', ['organic', 'feathers', 'birds'], [1.8, 3.4], `
  float row=floor(p.y),x=p.x+0.5*mod(row,2.0),c=floor(x);vec2 q=vec2(fract(x)-0.5,fract(p.y));q.x+=0.05*sin(t+q.y*3.0+c);
  float w=0.46*sqrt(max(sin(3.14159*min(q.y*0.92+0.08,1.0)),0.0));float in_=1.0-smoothstep(w-0.03,w,abs(q.x));
  float barb=0.5+0.5*sin((abs(q.x)*2.2+q.y)*(28.0+26.0*shape));float quill=1.0-smoothstep(0.0,0.035,abs(q.x));
  return vec2(clamp(in_*(0.25+0.6*barb*(1.0-abs(q.x)))+quill*in_,0.0,1.0),h1(vec2(c,row)));`),
  f('watching-eyes', 'Watching Eyes', 'Watching Eye', 'A crowd of eyes that look about and blink.', ['organic', 'eyes', 'surreal'], [1.6, 3.4], `
  float row=floor(p.y*1.5);vec2 q=vec2(p.x+0.5*mod(row,2.0),p.y*1.5);vec2 c=floor(q);q=fract(q)-0.5;float h=h1(c);
  float open=0.36*(0.25+0.75*smoothstep(0.02,0.12,abs(fract(t*0.13+h)-0.5)));float lid=open*(1.0-4.0*q.x*q.x);float in_=smoothstep(0.0,0.03,lid-abs(q.y));
  vec2 g=q-0.12*vec2(sin(t*0.5+h*9.0),0.6*cos(t*0.4+h*7.0));float r=length(g*vec2(1.0,0.72));float iris=smoothstep(0.24,0.21,r)*(0.45+0.35*sin(atan(g.y,g.x)*(12.0+14.0*shape)))+0.2;
  float v=in_*(r<0.24?iris*step(0.085,r):0.95)+(1.0-in_)*0.25*(1.0-min(abs(lid-abs(q.y))*9.0,1.0));
  return vec2(clamp(v,0.0,1.0),r<0.24?h:fract(h+0.5));`),
  f('brain-coral', 'Brain Coral', 'Brain Coral', 'Ridges folded like coral or a walnut.', ['organic', 'coral', 'ridges'], [1.5, 3.0], `
  float n=0.0,a=1.0;vec2 q=p*1.6;for(int i=0;i<4;i++){q=turn(q,1.1);q+=0.5*sin(q.yx*1.7+t*0.2*float(i+1));n+=a*sin(q.x*(2.0+2.0*shape))*cos(q.y*2.2);a*=0.72;q*=1.35;}
  return vec2(1.0-min(abs(n)*1.25,1.0),fract(0.5+n*0.3));`),
  f('petri-cells', 'Petri Cells', 'Living Cell', 'Cells with nuclei, dividing walls and drifting grains.', ['organic', 'cells', 'biology'], [1.8, 3.8], `
  vec3 c=vor(p,t*0.6);float wall=1.0-smoothstep(0.02,0.12,c.y),nuc=smoothstep(0.16+0.12*shape,0.1+0.1*shape,c.x);
  return vec2(clamp(wall*0.8+nuc+0.28*smoothstep(0.4,0.8,vn(p*13.0+t*0.4))*(1.0-wall),0.0,1.0),c.z);`),
  f('leaf-veins', 'Leaf Veins', 'Leaf Vein', 'Broad leaves with their veins held to the light.', ['organic', 'leaf', 'botanical'], [1.5, 3.0], `
  vec2 c=floor(p),q=fract(p)-0.5;if(h1(c)>0.5)q=q.yx*vec2(-1.0,1.0);q=turn(q,0.7+0.08*sin(t*0.7+h1(c)*9.0));
  float w=0.34*(1.0-4.0*q.y*q.y);float in_=smoothstep(0.0,0.02,w-abs(q.x));float vein=abs(fract((q.y-abs(q.x)*(0.5+shape))*8.0)-0.5)*2.0;
  float mid_=1.0-smoothstep(0.0,0.025,abs(q.x));return vec2(clamp(in_*max(0.35+0.55*pow(vein,3.0),mid_),0.0,1.0),h1(c+7.0));`),
  f('sunflower-heads', 'Sunflower Heads', 'Sunflower', 'Seeds set at the golden angle, breathing outwards.', ['organic', 'phyllotaxis', 'golden ratio'], [1.0, 1.9], `
  float r=length(p),d=9.0,id=0.0,s=0.052+0.018*shape;float n0=floor((r/s)*(r/s));
  for(int i=-22;i<=22;i++){float n=max(n0+float(i),0.0);float a=n*2.39996+t*0.08;vec2 c=s*sqrt(n+0.5)*vec2(cos(a),sin(a));float e=length(p-c);if(e<d){d=e;id=n;}}
  float w=0.55+0.45*sin(sqrt(id)*0.9-t*1.4);return vec2(clamp(1.0-d/(s*(0.45+0.55*w)),0.0,1.0),fract(id/8.0));`),
  f('jellyfish', 'Jellyfish', 'Jellyfish', 'Bells and trailing threads pulsing upward.', ['organic', 'ocean', 'tentacles'], [1.4, 2.6], `
  float x=p.x+0.5*mod(floor(p.y*0.6+t*0.1),2.0);vec2 c=vec2(floor(x),floor(p.y*0.6+t*0.1)),q=vec2(fract(x)-0.5,(fract(p.y*0.6+t*0.1)-0.62)*1.6);float h=h1(c),b=0.5+0.5*sin(t*2.0+h*9.0);
  float R=0.27+0.04*b;float bell=q.y>-0.02?smoothstep(R,R-0.03,length(q*vec2(1.0,1.15)))*(0.35+1.9*length(q)):0.0;
  float th=0.0;if(q.y<0.02)th=(0.5+0.5*cos((q.x+0.05*sin(q.y*11.0+t*2.0+h*6.0))*(45.0+40.0*shape)))*smoothstep(R,R*0.6,abs(q.x))*smoothstep(-0.9,0.0,q.y);
  return vec2(clamp(bell+pow(th,2.0),0.0,1.0),h);`),
  f('flower-meadow', 'Flower Meadow', 'Meadow Bloom', 'Scattered blossoms with different numbers of petals.', ['organic', 'flowers', 'garden'], [1.8, 3.6], `
  vec2 c=floor(p),q=fract(p);float v=0.0,id=0.0;for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=vec2(float(i),float(j)),h=h2(c+g);vec2 u=q-g-0.25-0.5*h;float r=length(u),a=atan(u.y,u.x)+t*0.3*(h.x-0.5);
    float n=4.0+floor(h.y*5.0),R=(0.34+0.2*h.x)*(0.62+0.38*pow(abs(cos(a*n*0.5)),0.4+shape));float w=r<R?(r<0.08?1.0:0.3+0.65*r/R):0.0;if(w>v){v=w;id=h.y;}}
  return vec2(v,id);`),
  f('peacock-eyes', 'Peacock Eyes', 'Peacock Eye', 'Ringed eyes at the ends of trailing barbs.', ['organic', 'peacock', 'feathers'], [1.6, 3.0], `
  float row=floor(p.y),x=p.x+0.5*mod(row,2.0);vec2 q=vec2(fract(x)-0.5,fract(p.y)-0.55);float h=h1(vec2(floor(x),row));
  q.x*=1.0+0.7*max(-q.y,0.0);float r=length(q*vec2(1.25,1.0+0.5*q.y));float ring=0.5+0.5*cos(r*(24.0+14.0*shape)-t*1.2);
  float barb=0.35+0.35*sin((atan(q.x,-q.y+0.6))*70.0);return vec2(mix(ring,barb,smoothstep(0.36,0.42,r)),fract(floor(r*7.0)*0.21+0.15*h));`),
];
const worlds = [
  f('warp-stars', 'Warp Stars', 'Starfield', 'Layers of stars streaming past the window.', ['space', 'stars', 'warp'], [1.0, 2.0], `
  float v=0.0,id=0.0;for(int i=0;i<5;i++){float z=fract(float(i)*0.2+t*0.12),s=mix(9.0,0.8,z);vec2 q=p*s+float(i)*17.0,c=floor(q),h=h2(c);vec2 u=fract(q)-0.2-0.6*h;float rd=length(p)+0.01;vec2 dir=p/rd;
    float al=dot(u,dir),ac=length(u-dir*al);float w=exp(-ac*(26.0-10.0*shape))*exp(-abs(al)*(9.0-6.0*shape))*smoothstep(0.0,0.3,z)*smoothstep(1.0,0.8,z)*(0.5+h.x);if(w>v){v=w;id=h.y;}}
  return vec2(clamp(v*1.4,0.0,1.0),id);`),
  f('nebula-veil', 'Nebula Veil', 'Nebula', 'Gas and dust lit from within.', ['space', 'nebula', 'clouds'], [1.0, 2.2], `
  vec2 q=p+0.05*t;float a=fbm(q*1.3),b=fbm(q*2.1+a*2.5+shape*3.0),c=fbm(q*4.0-b*2.0);float st=pow(h1(floor(p*60.0)),60.0);
  return vec2(clamp(pow(b*1.25,2.2)+0.5*c*a+st,0.0,1.0),a);`),
  f('night-city', 'Night City', 'City Window', 'Tower blocks with lights going on and off.', ['city', 'windows', 'architecture'], [2.0, 4.0], `
  float v=0.05,id=0.0;for(int i=0;i<3;i++){float k=float(i),s=1.6+0.9*k;vec2 q=vec2(p.x*s+t*0.1*(3.0-k)+k*5.3,p.y*s);float c=floor(q.x),h=h1(vec2(c,k));float top=(h-0.45)*2.2*(0.6+shape)+0.55*(k-1.0);
    if(mod(q.y+20.0,6.0)-3.0<top&&abs(fract(q.x)-0.5)<0.44){vec2 w=vec2(fract(q.x)*5.0,q.y*6.0);vec2 e=abs(fract(w)-0.5);float on=step(0.45,h1(floor(w)+c*13.0+floor(t*0.3+h*8.0)));v=(max(e.x,e.y)<0.32?0.25+0.75*on:0.13+0.04*k);id=fract(h+0.3*h1(floor(w)));break;}}
  return vec2(v,id);`),
  f('mountain-layers', 'Mountain Layers', 'Mountain Range', 'Ridge behind ridge fading into mist.', ['landscape', 'mountains', 'mist'], [1.4, 2.6], `
  float v=0.95,id=0.0;float y=mod(p.y+1.5,3.0)-1.5;for(int i=0;i<8;i++){float k=float(i);float h=1.05-0.32*k+(0.5+0.6*shape)*(fbm(vec2(p.x*(0.6+0.13*k)+k*7.7+t*0.04*(k+1.0),k))-0.5)*1.7;if(y<h){v=0.95-0.11*(k+1.0)+0.35*smoothstep(0.05,0.0,h-y);id=k/8.0;}}
  return vec2(clamp(v,0.0,1.0),id);`),
  f('circuit-board', 'Circuit Board', 'Circuit', 'Traces, pads and pulses of data.', ['technology', 'circuit', 'data'], [3.0, 6.0], `
  vec2 c=floor(p),q=fract(p)-0.5;float h=h1(c),d=9.0;if(h<0.35)d=abs(q.x);else if(h<0.65)d=abs(q.y);else if(h<0.85)d=min(abs(abs(q.x+q.y)-0.5),9.0);else d=min(abs(q.x),abs(q.y));
  float pad=abs(length(q)-0.2);if(h>0.78-0.3*shape&&h<0.93)d=min(d,pad);float go=smoothstep(0.85,1.0,sin((q.x+q.y+c.x+c.y)*1.6-t*3.0+h*3.0));
  return vec2(clamp((1.0-smoothstep(0.05,0.1,d))*(0.55+0.45*go)+0.12*step(length(q),0.13),0.0,1.0),h);`),
  f('gyroid-slices', 'Gyroid Slices', 'Gyroid', 'A saddle surface cut open plane by plane.', ['3D', 'gyroid', 'minimal surface'], [4.0, 9.0], `
  vec3 q=vec3(p,t*0.45);q.yz=turn(q.yz,0.5);q.xz=turn(q.xz,0.4+shape);float g=dot(sin(q),cos(q.yzx)),h=dot(sin(q*2.03+1.0),cos(q.zxy*2.03));
  return vec2(clamp(1.0-abs(g+0.22*h)*0.95,0.0,1.0),0.5+0.33*g);`),
  f('crystal-facets', 'Crystal Facets', 'Crystal', 'Cut gems, each face at its own slant.', ['mineral', 'crystal', 'facets'], [1.6, 3.4], `
  vec3 a=vor(p,t*0.25);vec2 q=p*(1.6+shape)+a.z*20.0;vec3 b=vor(q,t*0.2);float s=0.5+0.5*sin(b.z*TAU+dot(p,vec2(cos(b.z*9.0),sin(b.z*9.0)))*3.0+t*0.4);
  return vec2(clamp(0.12+0.75*s+0.5*(1.0-smoothstep(0.0,0.05,min(a.y,b.y))),0.0,1.0),fract(a.z+0.35*b.z));`),
  f('orrery', 'Orrery', 'Orrery', 'Planets on brass rings, keeping their own years.', ['space', 'planets', 'orbits'], [1.6, 2.8], `
  float w0=0.21*(0.75+0.5*shape),k0=floor(length(p)/w0),r=length(p),v=k0<9.0?0.08+0.2*mod(k0,2.0):0.0,id=fract(k0*0.31);for(int i=1;i<9;i++){float k=float(i),R=0.21*k*(0.75+0.5*shape),a=t*1.6/sqrt(k)+k*2.4;v=max(v,0.42*(1.0-smoothstep(0.01,0.028,abs(r-R))));vec2 c=R*vec2(cos(a),sin(a));float s=0.07+0.09*h1(vec2(k,2.0)),e=length(p-c);
    if(e<s){v=0.5+0.5*sqrt(1.0-e*e/(s*s));id=k/9.0;}float tail=mod(a-atan(p.y,p.x),TAU);v=max(v,(1.0-smoothstep(0.0,0.03,abs(r-R)))*exp(-tail*1.6)*0.9);}
  v=max(v,smoothstep(0.14,0.04,r));return vec2(v,id);`),
  f('galaxy-arms', 'Galaxy Arms', 'Galaxy', 'Spiral arms of dust and young stars.', ['space', 'galaxy', 'spiral'], [1.1, 2.0], `
  float r=length(p),a=atan(p.y,p.x);float n=2.0+floor(shape*3.0);float arm=0.5+0.5*cos(n*(a-2.6*log(r+0.08)-t*0.15));vec2 q=turn(p,-t*0.15-1.6*log(r+0.1))*3.0;float d=fbm(q);
  float st=pow(h1(floor(p*70.0)),40.0);return vec2(clamp(arm*d*1.7*exp(-r*0.9)+0.9*exp(-r*r*18.0)+st*arm,0.0,1.0),fract(d+r*0.3));`),
  f('storm-front', 'Storm Front', 'Storm', 'Weather seen from orbit, turning round its eyes.', ['weather', 'storm', 'clouds'], [1.0, 2.0], `
  vec2 q=p;for(int i=0;i<4;i++){vec2 c=1.1*vec2(sin(float(i)*2.3+t*0.06),cos(float(i)*3.1-t*0.05));vec2 u=q-c;q=c+turn(u,(2.0+3.0*shape)*exp(-dot(u,u)*2.6)*(mod(float(i),2.0)*2.0-1.0));}
  float a=fbm(q*2.2+0.05*t),b=fbm(q*vec2(1.2,5.0));return vec2(clamp(smoothstep(0.28,0.75,0.55*a+0.45*b),0.0,1.0),b);`),
];
const craft = [
  f('seigaiha', 'Seigaiha', 'Seigaiha Wave', 'Overlapping fans from old Japanese cloth.', ['textile', 'japanese', 'waves'], [2.5, 5.0], `
  vec2 q=vec2(p.x,p.y*2.0+0.25*sin(t*0.6));float v=0.0,id=0.0,b=floor(q.y);for(int i=2;i>=-1;i--){float row=b+float(i);float x=q.x+0.5*mod(row,2.0),c=floor(x)+0.5;float d=length(vec2(x-c,(q.y-row)*0.5));if(d<0.5){v=0.5+0.5*cos(d*(25.0+26.0*shape)-t*0.8);id=h1(vec2(c,row));}}
  return vec2(v,id);`),
  f('tartan', 'Tartan', 'Tartan', 'Crossed stripes in a woven sett.', ['textile', 'plaid', 'weave'], [1.5, 3.0], `
  vec2 q=p+0.05*sin(p.yx*3.0+t*0.6);vec2 a=vec2(0.0);for(int i=0;i<4;i++){float k=float(i)+1.0;a+=step(0.62-0.1*shape,abs(fract(q*k*0.5+0.17*k)*2.0-1.0))/k;}
  float w=0.5+0.5*sin((p.x+p.y)*60.0);float s=mix(a.x,a.y,step(0.5,w));return vec2(clamp(s*0.55+0.12*w,0.0,1.0),fract(a.x*0.5+a.y*0.27));`),
  f('paisley', 'Paisley', 'Paisley', 'Curled teardrops filled with rings and dots.', ['textile', 'paisley', 'teardrops'], [1.5, 3.0], `
  float row=floor(p.y);float x=p.x+0.5*mod(row,2.0);vec2 c=vec2(floor(x),row),q=vec2(fract(x)-0.5,fract(p.y)-0.42);if(h1(c)>0.5)q.x=-q.x;q=turn(q,0.25*sin(t*0.5+h1(c)*6.0));
  q.x+=1.6*max(q.y,0.0)*q.y*1.4;float r=length(q*vec2(1.0+1.8*max(q.y+0.05,0.0)*2.2,q.y>0.0?0.72:1.0));
  float ring=0.5+0.5*cos(r*(34.0+18.0*shape)-t);float bead=0.5+0.5*cos(atan(q.y,q.x)*14.0);return vec2(r<0.36?mix(ring,bead,smoothstep(0.24,0.28,r)*smoothstep(0.34,0.31,r)):0.14*vn(p*9.0),r<0.36?h1(c):0.95);`),
  f('houndstooth', 'Houndstooth', 'Houndstooth', 'Broken checks with four sharp corners.', ['textile', 'checks', 'fashion'], [2.5, 5.0], `
  vec2 q=p+0.06*vec2(sin(p.y*2.0+t*0.7),cos(p.x*2.0+t*0.6));vec2 f_=fract(q),c=floor(q);vec2 g=step(0.5,f_);float tw=step(0.5,fract((f_.x-f_.y)*2.0+0.25*floor(shape*3.0)));float k=g.x==g.y?g.x:tw;
  vec2 e=abs(fract(f_*2.0)-0.5);return vec2(mix(0.1,0.95,k)-0.16*max(e.x,e.y),h1(c+k));`),
  f('stepped-diamonds', 'Stepped Diamonds', 'Stepped Diamond', 'Woven diamonds with stairs for edges.', ['textile', 'aztec', 'diamonds'], [1.4, 2.8], `
  vec2 q=floor(p*12.0)/12.0;q=abs(mod(q+vec2(0.0,floor(t*2.0)/24.0),2.0)-1.0);float d=q.x*(0.8+0.6*shape)+q.y;float k=floor(d*7.0);
  return vec2(mod(k,2.0)*0.7+0.25*mod(k,3.0)*0.5,fract(k*0.29));`),
  f('deco-fans', 'Deco Fans', 'Deco Fan', 'Gilded fans and sunbursts from a cinema foyer.', ['art deco', 'fans', 'gold'], [1.5, 3.0], `
  float row=floor(p.y),x=p.x*0.9+0.5*mod(row,2.0);vec2 q=vec2(fract(x)-0.5,fract(p.y)+0.02);float a=atan(q.x,q.y),r=length(q);float n=9.0+8.0*floor(shape*3.0);
  float ray=smoothstep(0.35,0.5,abs(fract(a*n/3.14159)-0.5));float ring=smoothstep(0.05,0.0,abs(fract(r*4.0-t*0.15)-0.5)-0.02);return vec2(clamp(0.15+0.65*ray*step(0.2,r)+ring*0.7,0.0,1.0),fract(floor(r*4.0-t*0.15)*0.27+h1(vec2(floor(x),row))*0.3));`),
  f('celtic-braid', 'Celtic Braid', 'Celtic Knot', 'Bands that pass over and under without a break.', ['knotwork', 'braid', 'celtic'], [2.2, 4.5], `
  vec2 q=turn(p,0.7854)*1.2;vec2 w=0.17*sin(q.yx*3.14159+vec2(0.0,1.5708)+t*0.3)*(0.6+shape);vec2 u=abs(fract(q+w)-0.5),c=floor(q+w);float over=mod(c.x+c.y+step(0.5,fract(q.x))+step(0.5,fract(q.y)),2.0);
  float a=1.0-u.x*3.6,b=1.0-u.y*3.6;float v=over>0.5?(a>0.0?a:b*0.7):(b>0.0?b:a*0.7);return vec2(clamp(0.5*v+0.5*step(0.18,v)*v+0.05,0.0,1.0),a>b?0.3:0.75);`),
  f('lacework', 'Lacework', 'Lace', 'Rosettes, picots and net, like a doily in the light.', ['lace', 'rosette', 'delicate'], [1.3, 2.6], `
  vec4 h=hexc(p);float r=length(h.xy)*2.0,a=atan(h.y,h.x)+t*0.12;float n=12.0+6.0*floor(shape*2.9);float v=0.0;
  for(int i=1;i<5;i++){float k=float(i),R=0.21*k+0.03*cos(a*n);v=max(v,1.0-smoothstep(0.012,0.035,abs(r-R)));}
  float hole=length(vec2(fract(a*n/TAU)-0.5,(fract(r*4.6)-0.5)*1.2));v=max(v,1.0-smoothstep(0.02,0.1,abs(hole-0.33)));v=max(v,smoothstep(0.44,0.49,hexd(h.xy)));return vec2(v,fract(floor(r*4.6)*0.21+0.4*h1(h.zw)));`),
  f('patchwork-quilt', 'Patchwork Quilt', 'Quilt', 'Blocks of circles, triangles and stripes sewn at random.', ['quilt', 'patchwork', 'geometric'], [2.0, 4.0], `
  vec2 c=floor(p),q=fract(p);float h=h1(c),m=h1(c+31.0);if(h>0.5)q=q.yx;if(m>0.5)q.x=1.0-q.x;float k=fract(h*7.0+floor(t*0.12+m*3.0)*0.3),v;
  if(k<0.22)v=step(q.x,q.y);else if(k<0.42)v=step(length(q),0.96)*(0.4+0.6*step(0.5,length(q)));else if(k<0.6)v=step(0.5,fract(q.x*(3.0+floor(shape*3.0))));else if(k<0.8)v=step(length(q-0.5),0.4);else v=step(abs(q.x-0.5)+abs(q.y-0.5),0.5);
  float e=min(min(q.x,1.0-q.x),min(q.y,1.0-q.y));return vec2(clamp(0.18+0.72*v-0.35*smoothstep(0.035,0.0,e),0.0,1.0),fract(m+0.37*v));`),
  f('colour-blocks', 'Colour Blocks', 'Colour Block', 'Rectangles split again and again, with dark bars.', ['abstract', 'rectangles', 'modernist'], [1.0, 2.2], `
  vec2 q=p*0.6+0.03*t,o=floor(q),l=vec2(0.0),s=vec2(1.0);q=fract(q);float h=h1(o);for(int i=0;i<6;i++){float r=h1(o+float(i)*7.0+l*13.0);if(r<0.12&&i>2)break;float cut=0.3+0.4*fract(r*17.0+0.3*shape+0.04*sin(t*0.3+r*9.0));
    if(s.x*1.2>s.y){float m=l.x+s.x*cut;if(q.x<m)s.x*=cut;else{l.x=m;s.x*=1.0-cut;}}else{float m=l.y+s.y*cut;if(q.y<m)s.y*=cut;else{l.y=m;s.y*=1.0-cut;}}}
  vec2 e=min(q-l,l+s-q);float id=h1(l*31.0+o);return vec2(min(e.x,e.y)<0.012?0.0:0.25+0.75*id,fract(id*5.0));`),
];
// The ones that follow the sound also move gently by themselves, so silence is not a black screen.
const light = [
  f('disco-plasma', 'Disco Plasma', 'Plasma', 'The classic demo-scene plasma, slow and thick.', ['plasma', 'retro', 'demoscene'], [2.0, 4.5], `
  float s=sin(p.x*1.7+t)+sin(p.y*2.1-t*0.8)+sin((p.x+p.y)*1.3+t*0.6)+sin(length(p+vec2(sin(t*0.3),cos(t*0.4))*1.5)*(2.0+3.0*shape)-t);
  return vec2(0.5+0.5*sin(s*1.6),0.5+0.125*s);`),
  f('laser-fans', 'Laser Fans', 'Laser Fan', 'Beams swept from fixtures above and below the stage.', ['light', 'laser', 'beams'], [1.0, 1.7], `
  float v=0.0,id=0.0;for(int k=0;k<5;k++){float fk=float(k);vec2 o=vec2((fk-2.0)*0.75,mod(fk,2.0)*2.2-1.1);vec2 u=p-o;float a=atan(u.x,-u.y*sign(o.y+0.01)*-1.0)+0.6*sin(t*0.6+fk*1.7);float n=9.0+floor(shape*10.0);float b=abs(fract(a*n/3.14159)-0.5)*2.0;
    float w=pow(b,14.0)*exp(-0.35*length(u))*(0.5+0.8*max(energy(0.08+0.15*fk),0.4+0.3*sin(t*0.9+fk*1.3)));if(w>v)id=fk/5.0;v=max(v,w)+0.25*w;}
  return vec2(clamp(v,0.0,1.0),id);`),
  f('spectrum-rings', 'Spectrum Rings', 'Spectrum Ring', 'Rings whose thickness is the music, low notes inside.', ['audio', 'spectrum', 'rings'], [1.8, 3.2], `
  float r=length(p)*4.0,k=floor(r),e=energy(fract(k*0.09+0.02));float a=atan(p.y,p.x)+t*0.2*(mod(k,2.0)*2.0-1.0);float cut=smoothstep(-0.2,0.2,sin(a*(2.0+mod(k,5.0)))+1.4*shape-0.3);
  return vec2(clamp((0.18+0.55*e-abs(fract(r)-0.5))*5.0,0.0,1.0)*(0.15+0.85*cut),fract(k*0.17));`),
  f('singing-strings', 'Singing Strings', 'Singing String', 'Plucked strings, each tuned to a band of the sound.', ['audio', 'strings', 'waveform'], [2.0, 4.0], `
  float v=0.0,id=0.0,b=floor(p.y*3.0);for(int i=-2;i<=2;i++){float k=b+float(i),e=energy(fract(abs(k)*0.083));float y=(k+0.5)/3.0+e*(0.22+0.3*shape)*sin(p.x*(2.0+mod(abs(k),5.0))+t*(1.0+0.3*mod(abs(k),4.0)))*sin(p.x*1.1+k);
    float w=exp(-abs(p.y-y)*30.0);if(w>v){v=w;id=fract(k*0.13);}}
  return vec2(v,id);`),
  f('radial-equaliser', 'Radial Equaliser', 'Equaliser', 'Bars of light standing round a circle.', ['audio', 'spectrum', 'bars'], [1.5, 2.6], `
  float r=length(p),n=48.0+24.0*floor(shape*2.9),a=fract(atan(p.y,p.x)/TAU+t*0.02)*n;float k=floor(a),u=abs(k/n*2.0-1.0),e=max(energy(u*0.85),0.32+0.2*sin(u*12.0-t*1.5));float R=0.34+0.05*sin(t);
  float bar=step(abs(fract(a)-0.5),0.34)*step(R,r)*step(r,R+0.75*e)*(0.45+0.55*step(0.25,fract(r*18.0)));float in_=step(R-0.28*e,r)*step(r,R-0.02)*step(abs(fract(a)-0.5),0.2);return vec2(max(bar,in_*0.6),fract(u+0.3*r));`),
  f('data-rain', 'Data Rain', 'Data Rain', 'Columns of falling signs with bright heads.', ['technology', 'rain', 'code'], [3.0, 6.0], `
  vec2 q=vec2(p.x*2.2,p.y*1.6),c=floor(q);float h=h1(vec2(c.x,1.0)),y=q.y+t*(1.0+3.0*h);float s=fract(-(c.y+floor(t*(1.0+3.0*h)))/(9.0+9.0*h)+h);vec2 g=floor(fract(q)*vec2(4.0,5.0));
  float on=step(0.45-0.2*shape,h1(g+c*7.0+floor(t*2.0+h*9.0)*3.0))*step(g.x,2.5)*step(g.y,3.5);return vec2(on*(0.12+0.88*pow(s,3.0)),fract(h+0.3*s));`),
  f('tesla-arcs', 'Tesla Arcs', 'Lightning', 'Branching discharges that jump with the sound.', ['light', 'lightning', 'electric'], [1.2, 2.4], `
  float v=0.0,id=0.0;for(int i=0;i<5;i++){float k=float(i);vec2 q=turn(p,k*1.2566);float s=floor(t*5.0+k*0.4);float y=(fbm(vec2(q.x*2.2+s*3.7,k*9.0+s))-0.5)*(0.7+shape)+(fbm(vec2(q.x*8.0,s+k))-0.5)*0.22;float w=0.018/(abs(q.y-y*smoothstep(0.0,0.5,abs(q.x)))+0.012)*step(0.0,q.x);if(w>v){v=w;id=k/5.0;}}
  return vec2(clamp(v*0.85,0.0,1.0),id);`),
  f('double-helix', 'Double Helix', 'Helix', 'Pairs of strands winding past each other with rungs between.', ['helix', 'dna', 'ribbons'], [1.8, 3.4], `
  float c=floor(p.x),x=fract(p.x)-0.5,a=p.y*(2.2+2.0*shape)+t*0.9+c*1.3;float s=sin(a)*0.33,z=cos(a);float A=smoothstep(0.1,0.03,abs(x-s))*(0.62+0.38*z),B=smoothstep(0.1,0.03,abs(x+s))*(0.62-0.38*z);
  float rung=step(abs(x),abs(s))*step(0.68,abs(fract(a*1.6)-0.5)*2.0)*0.4;return vec2(clamp(max(max(A,B),rung),0.0,1.0),A>B?0.2:(B>rung?0.6:0.9));`),
  f('firefly-swarm', 'Firefly Swarm', 'Firefly', 'Points of light on looping paths, leaving short glows.', ['particles', 'swarm', 'glow'], [1.0, 1.8], `
  float v=0.0,id=0.0,m=0.0;for(int i=0;i<44;i++){float k=float(i),h=fract(k*0.618);vec2 c=vec2(1.5*sin(t*(0.2+0.3*h)+k*1.7),0.9*sin(t*(0.31+0.2*h)+k*2.9));c+=0.18*(0.4+shape)*vec2(sin(t*1.3+k),cos(t*1.1+k*2.0));float w=0.0011*(1.0+2.0*h)/(dot(p-c,p-c)+0.0006);v+=w;if(w>m){m=w;id=h;}}
  return vec2(clamp(v*0.8,0.0,1.0),id);`),
  f('pulse-grid', 'Pulse Grid', 'Pulse Grid', 'A lit floor whose cells answer the spectrum.', ['audio', 'grid', 'dance floor'], [3.0, 6.0], `
  vec2 c=floor(p),q=abs(fract(p)-0.5);float h=h1(c),e=max(energy(h*0.8),0.9*pow(0.5+0.5*sin(h*TAU+t*1.5),2.0));float s=0.2+0.26*e*(0.5+shape);float d=max(q.x,q.y);float on=smoothstep(0.02,0.0,d-s)*(0.25+0.75*e);float ring=smoothstep(0.03,0.0,abs(d-0.46))*(0.35+0.3*sin(length(c)*0.8-t*2.0));
  return vec2(clamp(on+ring,0.0,1.0),fract(h+0.1*floor(t*0.5+h*4.0)));`),
];

export const ATLAS_SECTIONS = [
  { id: 'sacred', name: 'Sacred geometry', fields: sacred },
  { id: 'liquid', name: 'Liquid light', fields: liquid },
  { id: 'fractal', name: 'Fractal journeys', fields: fractal },
  { id: 'optical', name: 'Optical illusions', fields: optical },
  { id: 'living', name: 'Living forms', fields: living },
  { id: 'worlds', name: 'Worlds and skies', fields: worlds },
  { id: 'craft', name: 'Pattern and craft', fields: craft },
  { id: 'light', name: 'Light and signal', fields: light },
];
