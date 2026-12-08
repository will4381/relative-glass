// Original WebGL 2 renderer. Coordinates and optical distances are in CSS pixels.
const vs = `#version 300 es
void main(){
  vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(v*2.-1.,0.,1.);
}`;
const fs = `#version 300 es
precision highp float;
uniform sampler2D image;
uniform vec2 origin, extent, pixel, light, contact;
uniform vec4 mapping, boxes[16], inverseShape[16], tint;
uniform vec4 bounds[16]; // half extents, regular fraction, optical size
uniform vec4 appearance[16];
uniform float radii[16], joinWidth, depth, bend, blur, dispersion, shine, press, darkness, scale, zoom;
uniform int count,railCount;
uniform float railOpacity;
uniform vec4 rails[2],knobs[2];
uniform vec4 accents[2];
out vec4 frag;
// (outward unit normal, signed distance). Carry the gradient through the union
// so lighting follows the fluid neck without four extra distance evaluations.
vec3 rounded(vec2 p,int i){
  vec4 b=boxes[i]; float r=radii[i]; mat2 m=mat2(inverseShape[i].xy,inverseShape[i].zw);
  vec2 v=m*(p-b.xy), q=abs(v)-b.zw+r, outside=max(q,0.);
  float l=length(outside);
  vec2 n=l>0.0001?outside/l:(q.x>q.y?vec2(1,0):vec2(0,1));
  vec2 grad=m*(n*sign(v)); float inv=1./max(.45,length(grad));
  return vec3(grad*inv,(l+min(max(q.x,q.y),0.)-r)*inv);
}
vec3 field(vec2 p,out vec4 nearest,out vec4 finish,out float frost,out float opticalSize){
  opticalSize=bounds[0].w;
  frost=bounds[0].z;
  finish=appearance[0];
  nearest=boxes[0];
  vec3 a=rounded(p,0);
  vec3 envelope=vec3(bounds[0].xy,radii[0]);
  for(int i=1;i<16;i++){
    if(i>=count)break;
    // The distance to the enclosing box is a lower bound. Outside the
    // blend band this shape cannot change the winning surface or shadow.
    vec2 gap=abs(p-boxes[i].xy)-bounds[i].xy;
    if(max(gap.x,gap.y)>max(0.,a.z)+joinWidth)continue;
    vec3 b=rounded(p,i);
    // Test the gap between the rounded silhouettes. Fade the blend out
    // before separated neighbors develop points along their facing edges.
    vec3 other=vec3(bounds[i].xy,radii[i]);
    float radius=envelope.z+other.z;
    vec2 delta=abs(nearest.xy-boxes[i].xy)-envelope.xy-other.xy+radius;
    float separation=length(max(delta,0.))+min(max(delta.x,delta.y),0.)-radius;
    float size=min(min(nearest.z,nearest.w),min(boxes[i].z,boxes[i].w));
    float reach=max(.001,min(joinWidth,size*1.65));
    // At the midpoint a smooth union fills k/4 pixels on either side.
    // Roll that contribution off over the final fraction of the gap.
    // The default 4px blend connects only at subpixel separation.
    float gate=1.-smoothstep(0.,.32*reach,separation);
    float k=max(.001,reach*gate);
    float h=clamp(.5+.5*(b.z-a.z)/k,0.,1.);
    envelope=mix(other,envelope,h);
    nearest=mix(boxes[i],nearest,h);
    finish=mix(appearance[i],finish,h);
    frost=mix(bounds[i].z,frost,h);
    opticalSize=mix(bounds[i].w,opticalSize,h);
    a=mix(b,a,h); a.z-=k*h*(1.-h);
  }
  return a;
}
float arc(float t){float u=clamp(1.-t,0.,1.);return 1.-sqrt(max(0.,1.-u*u));}
float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec3 tap(vec2 p,float lod){return textureLod(image,(p-mapping.xy)*mapping.zw,lod).rgb;}
// Approximate a Gaussian footprint over the mip pyramid. One coarse
// bilinear lookup gives a different transfer as the ray crosses texels.
// Symmetric taps preserve the sample center on either side of a fold.
vec3 filtered(vec2 p,float sigma,vec2 axis){
  // Spread the fine footprint across adjacent mip levels. A narrow
  // level with widely spaced taps can reproduce a repeating stripe.
  float fineBand=smoothstep(.65,1.2,sigma)*(1.-smoothstep(2.,4.,sigma));
  float lod=log2(max(1.,mix(.94,1.18,fineBand)*sigma*scale));
  if(sigma*scale<.75)return tap(p,0.);
  vec2 d=axis*(mix(1.31,1.17,fineBand)*sigma),v=vec2(-d.y,d.x);
  vec3 center=tap(p,lod);
  vec3 sides=tap(p+d,lod)+tap(p-d,lod)+tap(p+v,lod)+tap(p-v,lod);
  vec3 corners=tap(p+d+v,lod)+tap(p-d-v,lod)
              +tap(p+d-v,lod)+tap(p-d+v,lod);
  return .3136*center+.1232*sides+.0484*corners;
}
vec3 sampleRay(vec2 uv,float radius,vec2 split){
  vec3 c=filtered(uv,radius,vec2(1.,0.));
  if(dot(split,split)>.0001){
    c.r=filtered(uv+split,radius,vec2(1.,0.)).r;
    c.b=filtered(uv-split,radius,vec2(1.,0.)).b;
  }
  return c;
}
// The raised thumb uses a separate outer ray near the silhouette.
// Widen its transition just enough to integrate a low-resolution pixel.
float outerWeight(float edge,float aa){
  float halfBand=max(.25,aa*.56);
  return clamp(.5+(.75-edge)/max(.001,2.*halfBand),0.,1.);
}
float capsule(vec2 p,vec2 halfSize){
  p.x-=clamp(p.x,halfSize.y-halfSize.x,halfSize.x-halfSize.y);
  return length(p)-halfSize.y;
}
// Measured material constants in CSS pixels and normalized color units.
const vec3 orangeGainLight=vec3(0.27820066,0.271840326,0.184544421);
const vec3 orangeBiasLight=vec3(0.721799314,0.281100869,-0.0276816636);
const vec3 maskStops=vec3(-1.,0.,10.);
const vec4 maskCurve=vec4(0.609380007,0.00663000019,0.471240014,0.991150022);
const vec3 orangeGainDark=vec3(0.253840804,0.28095283,0.221453259);
const vec3 orangeBiasDark=vec3(0.746159196,0.291596204,-0.0332179889);
const vec4 clearRay=vec4(-44.2,20.,13.6,8.5);
const vec4 regularRay=vec4(-34.,17.,17.,16.);
const vec4 toolbarRay=vec4(-22.,11.,16.,16.);
const vec3 faceLevels=vec3(0.125,1.08000004,1.05999994);
const float backdropScale=0.5;
const vec3 blurRadii=vec3(0.75,5.,8.);
const vec3 lipRange=vec3(-1.,0.,0.600000024);
const vec4 ring=vec4(8.,4.,5.,0.0599999987);
const vec4 shadowStrength=vec4(0.0549999997,0.0633333325,0.0399999991,0.0399999991);
const vec4 shadowGeometry=vec4(4.83333333,4.,8.,8.);
const vec4 keyFill=vec4(1.,1.3962634,0.5,0.5);
const vec4 diffuseLight=vec4(8.,0.649999976,0.150000006,0.75);
const vec3 edgeLight=vec3(0.533333333,-0.533333333,0.4);
const vec3 lightSpread=vec3(1.30899694,1.85004901,1.30899694);

// The mask is opaque through the interior. Positive SDF distance is outside.
// Solve the measured cubic timing function only in the narrow covered fringe.
float tintMask(float distance){
  if(distance<=maskStops.y)return 1.;
  if(distance>=maskStops.z)return 0.;
  float x=(distance-maskStops.y)/(maskStops.z-maskStops.y);
  float t=x;
  for(int j=0;j<3;j++){
    float u=1.-t;
    float p=3.*u*t*(u*maskCurve.x+t*maskCurve.z)+t*t*t;
    float slope=3.*(u*u*maskCurve.x+2.*u*t*(maskCurve.z-maskCurve.x)+t*t*(1.-maskCurve.z));
    t=clamp(t-(p-x)/max(.01,slope),0.,1.);
  }
  return 1.-(3.*(1.-t)*t*((1.-t)*maskCurve.y+t*maskCurve.w)+t*t*t);
}

// The measured orange transform acts on the already shaded face. For custom
// colors, interpolate each channel through the three measured dye levels.
// Preserve black and white endpoints without applying an orange bias to gray.
vec3 dyeCurve(vec3 color,vec3 knots,float black){
  vec3 a=vec3(38.,133.,255.)/255.;
  vec3 v=mix(vec3(black),vec3(knots.b),clamp(color/a.x,0.,1.));
  v=mix(v,vec3(knots.g),clamp((color-a.x)/(a.y-a.x),0.,1.));
  return mix(v,vec3(knots.r),clamp((color-a.y)/(1.-a.y),0.,1.));
}
vec3 coloredFace(vec3 face,float dark){
  float y=luma(clamp(face,0.,1.));
  vec3 channels=mix(orangeBiasLight,orangeBiasDark,dark)
               +y*mix(orangeGainLight,orangeGainDark,dark);
  return clamp(dyeCurve(clamp(tint.rgb,0.,1.),channels,.12*y-.05),0.,1.);
}

// Surface size controls the optical recipe, independently of the current
// stretch transform. The main capsule and slider share the same recipe.
vec4 rays(float size,float frost,float compact){
  float a=size/68.;
  vec4 clear=vec4(max(-60.,clearRay.x*a),min(clearRay.y,25.*a),
                  min(18.,clearRay.z*a),min(16.,clearRay.w*a));
  vec4 regular=vec4(max(-60.,regularRay.x*a),min(20.,regularRay.y*a),
                    max(16.,regularRay.z*a),regularRay.w);
  regular=mix(regular,toolbarRay,compact*(1.-smoothstep(0.,12.,abs(size-44.))));
  return mix(clear,regular,frost);
}

// Two opposing lobes illuminate the contour. The wider diffuse response
// reaches farther into the face. Both are evaluated after the dye mask.
vec2 lighting(vec2 n,vec2 local,float edge,float aa,float frost,float dark){
  vec2 L=normalize(light+vec2(1e-6)-vec2((1.-diffuseLight.w)*.4*local.x,0.));
  float cosine=dot(n,L);
  float spread=mix(lightSpread.x,mix(lightSpread.y,lightSpread.z,dark),frost);
  float direct=smoothstep(cos(keyFill.y),1.,abs(cosine))*abs(cosine);
  float broad=smoothstep(cos(spread*diffuseLight.y),1.,abs(cosine));
  float power=2.*(cosine>=0.?keyFill.z:keyFill.w);
  float sigma=.73*edgeLight.x*keyFill.x;
  float width=max(sigma,aa);
  float u=(edge+edgeLight.y*.59)/width;
  float core=exp(-.5*u*u)*(sigma/width);
  float halo=exp(-edge*6.5/(keyFill.x*diffuseLight.x));
  return shine*power*vec2(direct*core,broad*halo*diffuseLight.z);
}

vec3 material(vec2 p,vec4 nearest,vec4 finish,float frost,vec2 n,float d,float aa,float localPress,float compact,float size){
  vec4 profile=rays(size,frost,compact);
  float edge=max(0.,d),height=max(.01,depth/21.),amount=bend/42.;
  float curve=arc(edge/max(.5,profile.y*height));
  vec2 originUV=p+(nearest.xy-p)*(1.-1./max(.1,finish.x));
  vec2 split=n*dispersion*curve;
  vec2 inner=originUV+n*(profile.x*amount*curve);
  float strength=clamp(tint.a*finish.w,0.,1.);
  // Match the reduced backdrop footprint with the mip pyramid. Preserve
  // the full source for the sharp component and keep the silhouette at DPR.
  float nominal=blurRadii.x/backdropScale;
  float radius=mix(.93*nominal*finish.y/2.1,min(.46,.22*finish.y),frost);
  float h=max(.5,profile.y*height);
  float shoulder=smoothstep(0.,.35*h,edge)*(1.-smoothstep(.86*h,1.70*h,edge));
  float fine=(.035+.15*shoulder)*(1.-frost)*(1.-smoothstep(2.1,5.,finish.y));
  vec3 c=sampleRay(inner,radius,split);
  if(fine>.001)c=mix(c,tap(inner,0.),fine);
  vec3 saturated=mix(vec3(luma(c)),c,faceLevels.z);
  vec3 face=faceLevels.x+(faceLevels.y-faceLevels.x)*saturated;
  if(frost>.001){
    float dark=finish.z,large=smoothstep(68.,120.,size);
    float diffusion=max(finish.y,(blurRadii.y+blurRadii.z*mix(.15625,.275,dark))/backdropScale);
    // The outer ray has its own curvature and amplitude. Mix its color
    // with the inner ray only inside the one-point transition at the lip.
    float outerTravel=profile.z*amount*arc(edge/max(.5,profile.w*height));
    float border=mix(.41,.47,smoothstep(60.,68.,size))*(lipRange.y-lipRange.x);
    float band=max(mix(.78,.54,large),aa);
    float outside=1.-smoothstep(border-band,border+band,edge);
    // Diffuse light also turns out at the rim. Its shift decays faster
    // on a thick panel, where the sharp and diffuse paths separate.
    float thin=outerTravel*(1.-lipRange.z)*outside*mix(.80,1.,smoothstep(60.,68.,size));
    float thick=profile.z*amount*.88*exp(-1.82*edge)*(1.-smoothstep(.15,1.48,edge));
    float lipShift=mix(thin,thick,large);
    vec3 diffuse=filtered(originUV+n*lipShift,diffusion,vec2(.894427,.447214));
    vec3 sharp=c;
    if(outside>0.){
      vec3 outer=sampleRay(originUV+n*outerTravel,radius,-split);
      sharp=mix(c,outer,outside);
    }
    // The native compositor mixes several blurred layers. These RGB
    // coefficients approximate their combined transfer on an SDR canvas.
    vec3 sharpY=vec3(luma(sharp)),diffuseY=vec3(luma(diffuse));
    vec3 lightBody=.568+.060*sharp+.058*sharpY+.550*diffuse-.258*diffuseY;
    vec3 darkBody=.202+.225*sharp-.062*sharpY+.855*diffuse-.430*diffuseY;
    darkBody=mix(darkBody,.295+.10*sharp+.34*diffuse,large);
    vec3 body=mix(lightBody,darkBody,dark);
    vec3 base=mix(diffuse,sharp,mix(.14,.295,dark));
    vec3 toolbar=mix(vec3(luma(base)),base,mix(1.08,1.28,dark));
    toolbar=mix(toolbar,vec3(.995,.987,.975),.47*(1.-dark));
    toolbar=mix(toolbar,vec3(.19,.20,.34),.22*dark)+vec3(.010,.009,.016);
    toolbar+=mix(vec3(-.010,-.010,-.018),vec3(.056,.052,.092),dark);
    face=mix(face,mix(body,toolbar,compact),frost);
  }
  face=mix(face,vec3(.94,.97,1.),compact*.055*finish.z);
  float dye=0.;
  if(strength>0.){
    dye=min(1.,(1.-pow(1.-strength,4.))/(1.-pow(.35,4.)))*tintMask(-d);
    face=mix(face,coloredFace(face,finish.z),dye);
  }
  vec2 local=(p-nearest.xy)/max(nearest.zw,vec2(1.));
  vec2 spec=lighting(n,local,edge,aa,frost,finish.z);
  vec3 transmitted=mix(vec3(.45)+.55*face,.38*face+.065,frost);
  vec3 highlight=mix(transmitted,vec3(.25,.28,.19)+.30*tint.rgb,dye);
  float key=mix(mix(edgeLight.z,.50,frost),.72,dye);
  face+=(spec.x*key+spec.y*mix(.92,1.45,dye))*highlight;
  vec2 delta=(p-contact)/92.;
  face+=localPress*(.035+.22*exp(-dot(delta,delta)));
  return clamp(face,0.,1.);
}
// Trace through the already shaded parent at the bent coordinate. This is
// evaluated only inside a lifted thumb. It needs no framebuffer copy and
// preserves dye, diffusion, joins and the parent's own refraction.
vec3 beneath(vec2 q,int i,float aa){
  if(i==1)return tap(q,2.); // the switch sits directly on the wallpaper
  vec4 nearest,finish;float frost,opticalSize;
  vec3 f=field(q,nearest,finish,frost,opticalSize);
  float coverage=1.-smoothstep(-aa,aa,f.z);
  if(coverage<=0.)return tap(q,2.);
  vec2 n=f.xy/max(.25,length(f.xy));
  float glow=press*exp(-dot(q-contact,q-contact)/22000.);
  float compact=1.-smoothstep(23.,35.,max(nearest.z,nearest.w));
  vec3 surface=material(q,nearest,finish,frost,n,-f.z,aa,glow,compact,opticalSize);
  return coverage>=1.?surface:mix(tap(q,2.),surface,coverage);
}
vec3 switchColor(vec3 base,vec4 accent){
  vec3 off=mix(base,vec3(.58,.59,.62),.43);
  return mix(off,accent.rgb,accent.a);
}
vec3 railColor(vec2 p,vec3 base,int i,float aa){
  vec4 r=rails[i],k=knobs[i],a=accents[i];
  float mask=1.-smoothstep(-aa,aa,capsule(p-r.xy,r.zw));
  if(i==1)return mix(base,switchColor(base,a),mask);
  float end=length(vec2(max(0.,p.x-k.x+r.w),p.y-r.y))-r.w;
  float filled=1.-smoothstep(-aa,aa,end);
  vec3 inactive=mix(base,vec3(darkness),.10);
  return mix(base,mix(inactive,a.rgb,filled),mask);
}
// Each thumb is a second lens over a procedural track. Re-evaluate the track
// at the displaced coordinate so its fill actually bends through the thumb.
vec4 decorate(vec2 p,vec4 under,float aa){
  vec4 original=under;
  for(int i=0;i<2;i++){
    if(i>=railCount)break;
    vec4 r=rails[i],k=knobs[i];
    if(abs(p.y-r.y)>36.||abs(p.x-r.x)>r.z+32.)continue;
    if(i==0){
      if(capsule(p-r.xy,r.zw)<aa){
        vec3 base=under.a>=1.?under.rgb:under.rgb+tap(p,1.)*(1.-under.a);
        under=vec4(railColor(p,base,i,aa),1.);
      }
    }
    float lift=clamp(k.z,0.,1.06);
    vec2 halfSize=mix(vec2(18.5,12.),vec2(29.,19.166667),lift);
    if(i==0)halfSize*=vec2(r.w/3.,1.+.059*lift);
    halfSize.y-=min(2.,k.w*.3);
    halfSize.x+=k.w;
    vec2 v=p-k.xy;
    v.x-=clamp(v.x,halfSize.y-halfSize.x,halfSize.x-halfSize.y);
    float d=halfSize.y-length(v);
    vec2 n=v/max(.001,length(v));
    float mask=1.-smoothstep(-aa,aa,-d);
    float shadowDistance=max(0.,-d-(1.+lift*1.6)*n.y);
    // At rest UIKit leaves the switch well flat. The slider casts a
    // broader soft shadow, and a lifted lens gains contact occlusion.
    float resting=i==1?0.:.086*exp(-shadowDistance*.14);
    float raised=.205*exp(-shadowDistance*.18)+.05*exp(-shadowDistance*1.8);
    float shade=mix(resting,raised,min(lift,1.));
    under=vec4(under.rgb*(1.-shade),under.a+(1.-under.a)*shade);
    if(mask<.001)continue;
    float edge=max(0.,d),rim=arc(edge/8.);
    vec3 milk=vec3(1.);
    if(lift<.005){under=mix(under,vec4(milk,1.),mask);continue;}
    float h=halfSize.y*.25;
    float sag=h*arc(edge/h);
    // At full lift the 28 pt switch well spans 21.3 pt inside
    // the lens. The slider retains its full track thickness.
    float ratio=i==1?mix(1.,1.3125,lift):.96;
    vec2 center=k.xy+(p-k.xy)*ratio;
    vec2 q=center-n*((i==1?3.6:2.)*sag);
    vec3 transmitted=railColor(q,beneath(q,i,aa),i,aa);
    float exterior=outerWeight(edge,aa);
    if(exterior>0.){
      q=i==1?center-n*(4.4*sag):center+n*sag;
      transmitted=mix(transmitted,railColor(q,beneath(q,i,aa),i,aa),exterior);
    }
    float glint=pow(abs(n.y),4.);
    // The shadow belongs to the lifted thumb. In UIKit it is strongest
    // under the upper shoulder and the track remains visible through it.
    float lip=1.-smoothstep(.36-aa*.5,.74+aa*.5,edge);
    float shoulder=exp(-((edge-5.)*(edge-5.)*.0324))*max(0.,-n.y);
    vec3 clear=transmitted*(1.-.21*shoulder-(i==1?.57:.43)*lip);
    clear=mix(clear,vec3(1.),.023+.028*rim+.15*glint*lip);
    under=mix(under,vec4(mix(milk,clear,smoothstep(.09,.83,lift)),1.),mask);
  }
  return mix(original,under,railOpacity);
}
void main(){
  vec2 p=origin+vec2(gl_FragCoord.x*pixel.x,extent.y-gl_FragCoord.y*pixel.y);
  vec4 nearest,finish;float frost,opticalSize;vec3 f=field(p,nearest,finish,frost,opticalSize);
  float d=-f.z, aa=max(pixel.x,pixel.y)*.64;
  float coverage=smoothstep(-aa,aa,d);
  if(d < -52.){frag=vec4(0.);return;}
  vec2 n=f.xy/max(.25,length(f.xy));
  float localPress=press*exp(-dot(p-contact,p-contact)/22000.);
  float compact=1.-smoothstep(23.,35.,max(nearest.z,nearest.w));
  // Offset the shadow along the normal. Integrate a blurred annulus
  // analytically, keeping the regular ring independent of the silhouette AA.
  float radius=mix(shadowGeometry.x,shadowGeometry.y,compact);
  float shift=mix(shadowGeometry.z,shadowGeometry.w,compact)+2.*localPress;
  float opacity=mix(mix(shadowStrength.x,shadowStrength.y,finish.z),
                    mix(shadowStrength.z,shadowStrength.w,finish.z),compact);
  float sd=max(0.,-d-shift*n.y);
  float shadow=frost*opacity*.48*exp(-.5*sd*sd/(radius*radius));
  float r=(-d-ring.x*n.y+.5*ring.y)/ring.z;
  shadow+=frost*ring.w*.399*ring.y/ring.z*exp(-.5*r*r);
  // A very narrow contact shadow is visible on the unlit sides. Keep it
  // subpixel when zoomed out and never draw a second hard outline.
  float side=1.-n.y*n.y;
  float fringe=max(.25,.75*aa);
  float outer=(d+.25)/fringe;
  float contactShadow=shine*mix(.065,mix(.36,.66,finish.z),side)*exp(-.5*outer*outer)*(.25/fringe);
  float dyed=smoothstep(.05,.62,tint.a*finish.w);
  shadow+=max(frost,finish.z)*contactShadow;
  float skirt=dyed*(1.-finish.z)*(1.-smoothstep(.53-aa,.53+aa,-d));
  vec3 skirtColor=vec3(0.);
  if(skirt>0.){
    skirt*=tintMask(-d);
    skirtColor=coloredFace(tap(p,0.),finish.z);
  }
  vec4 back=vec4(skirtColor*skirt,skirt+(1.-skirt)*shadow);
  if(coverage<=0.){frag=decorate(p,back,aa);return;}
  vec3 c=material(p,nearest,finish,frost,n,d,aa,localPress,compact,opticalSize);
  // Paint the switch well inside the same antialiased contour as its
  // shared field. A second overlapping edge produces a dark double bezel.
  if(railCount>1){
    vec4 well=rails[1];
    float dist=capsule(p-well.xy,well.zw);
    if(dist<1.)c=mix(c,switchColor(tap(p,3.),accents[1]),railOpacity*(1.-smoothstep(0.,1.,dist)));
  }
  frag=decorate(p,mix(back,vec4(clamp(c,0.,1.),1.),coverage),aa);
}`;

function program(gl) {
  const p = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(p);
  return p;
}
function checkLink(gl, p) {
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const logs = gl
      .getAttachedShaders(p)
      .map((s) => gl.getShaderInfoLog(s))
      .join('\n');
    throw Error(logs + ' ' + gl.getProgramInfoLog(p));
  }
}
export const defaults = {
  depth: 21,
  bend: 42,
  blur: 2.1,
  dispersion: 0,
  shine: 1,
  joinWidth: 4,
  regular: 0,
  darkness: 1,
  zoom: 1,
  press: 0,
  tint: [0, 0, 0, 0],
  light: [0, -1],
  contact: [-500, -500],
  dpr: 2,
};
export function cover(w, h, iw, ih) {
  const k = Math.max(w / iw, h / ih);
  return [(w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k];
}
export class Glass {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.options = { ...defaults, ...options };
    this.appearance = new Float32Array(64);
    this.bounds = new Float32Array(64);
    this.inverseShape = new Float32Array(64);
    this.boxes = new Float32Array(64);
    this.radii = new Float32Array(16);
    this.draws = 0;
    this.pixels = 0;
    this.retained = null;
    this.uploads = 0;
    this.ready = false;
    this.gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: !!options.retain,
    });
    if (!this.gl) throw Error('WebGL 2 unavailable');
    this.retain =
      !!options.retain &&
      !!this.gl.getContextAttributes()?.preserveDrawingBuffer;
    this.lost = (e) => {
      e.preventDefault();
      this.cancelCompile();
      this.ready = false;
      this.onstate?.(false);
    };
    this.restore = () => {
      try {
        this.init(true);
      } catch (e) {
        console.warn(e);
        this.onstate?.(false);
      }
    };
    this.init();
    canvas.addEventListener('webglcontextlost', this.lost);
    canvas.addEventListener('webglcontextrestored', this.restore);
  }
  cancelCompile() {
    if (this.compileFrame) cancelAnimationFrame(this.compileFrame);
    this.compileFrame = 0;
  }
  init(restoring = false) {
    const g = this.gl;
    this.p = program(g);
    const parallel =
      this.options.deferCompile &&
      g.getExtension('KHR_parallel_shader_compile');
    if (
      parallel &&
      !g.getProgramParameter(this.p, parallel.COMPLETION_STATUS_KHR)
    ) {
      // Leave the CSS controls live. Only the latest decoded source needs uploading.
      const poll = () => {
        this.compileFrame = 0;
        if (g.isContextLost()) return;
        if (!g.getProgramParameter(this.p, parallel.COMPLETION_STATUS_KHR)) {
          this.compileFrame = requestAnimationFrame(poll);
          return;
        }
        try {
          this.finish(true);
        } catch (e) {
          this.ready = false;
          console.warn(e);
          this.onstate?.(false);
        }
      };
      this.compileFrame = requestAnimationFrame(poll);
      return;
    }
    this.finish(restoring);
  }
  finish(notify) {
    const g = this.gl;
    checkLink(g, this.p);
    this.retained = null;
    this.sent = Object.create(null);
    g.useProgram(this.p);
    this.u = {};
    for (let i = 0; i < g.getProgramParameter(this.p, g.ACTIVE_UNIFORMS); i++) {
      const { name } = g.getActiveUniform(this.p, i);
      this.u[name.split('[')[0]] = g.getUniformLocation(this.p, name);
    }
    this.tex = g.createTexture();
    g.bindTexture(g.TEXTURE_2D, this.tex);
    for (const axis of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T])
      g.texParameteri(g.TEXTURE_2D, axis, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    this.ready = true;
    if (this.source) this.upload(this.source);
    if (notify) this.onstate?.(true);
  }
  // Uniforms belong to the linked program. Compare values, including in-place
  // edits to caller arrays, and send only the occupied prefix of shape buffers.
  scalar(name, value, integer = false) {
    const loc = this.u[name];
    if (loc == null || this.sent[name] === value) return;
    if (integer) this.gl.uniform1i(loc, value);
    else this.gl.uniform1f(loc, value);
    this.sent[name] = value;
  }
  vector(name, width, values, length = values.length) {
    const loc = this.u[name];
    if (loc == null) return;
    let prev = this.sent[name];
    if (prev && prev.length === length) {
      let i = 0;
      while (i < length && prev[i] === values[i]) i++;
      if (i === length) return;
    } else this.sent[name] = prev = new Float64Array(length);
    for (let i = 0; i < length; i++) prev[i] = values[i];
    this.gl['uniform' + width + 'fv'](loc, values, 0, length);
  }
  // Upload once per source change. No framebuffer readback or DOM capture on drag.
  upload(source) {
    const g = this.gl;
    this.source = source;
    this.iw = source.videoWidth || source.naturalWidth || source.width;
    this.ih = source.videoHeight || source.naturalHeight || source.height;
    if (!this.iw || !this.ih) throw Error('Wait for a decoded source');
    if (!this.ready) return;
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, source);
    g.generateMipmap(g.TEXTURE_2D);
    this.retained = null;
    this.uploads++;
  }
  // Shapes are [centerX,centerY,width,height,radius]. Mapping is the displayed
  // source rectangle [left,top,width,height] in the same coordinate space.
  draw(shapes, mapping, viewport = null) {
    const g = this.gl,
      o = this.options,
      c = this.canvas;
    if (!viewport?.[3]) this.retained = null;
    if (!this.ready || !this.source) return;
    if (shapes.length > 16)
      throw RangeError('Use at most sixteen shapes per group');
    if (c.hidden !== !shapes.length) c.hidden = !shapes.length;
    if (!shapes.length) return;
    let l = Infinity,
      t = Infinity,
      r = -Infinity,
      b = -Infinity;
    for (let i = 0; i < shapes.length; i++) {
      const [x, y, w, h, rad, xx = 1, xy = 0, yy = 1] = shapes[i],
        a = w / 2,
        z = h / 2;
      const det = xx * yy - xy * xy;
      if (!(det > 0 && xx > 0 && w > 0 && h > 0))
        throw RangeError('Invalid shape or deformation');
      this.appearance.set(
        shapes[i][8] || [o.zoom, o.blur, o.darkness, 1],
        4 * i,
      );
      this.inverseShape.set([yy / det, -xy / det, -xy / det, xx / det], i * 4);
      this.boxes.set([x, y, a, z], i * 4);
      this.radii[i] = Math.max(0, Math.min(rad, a, z));
      const ex = a * Math.abs(xx) + z * Math.abs(xy),
        ey = z * Math.abs(yy) + a * Math.abs(xy);
      this.bounds[4 * i] = ex;
      this.bounds[4 * i + 1] = ey;
      this.bounds[4 * i + 2] = shapes[i][9] ?? o.regular;
      this.bounds[4 * i + 3] = shapes[i][10] ?? Math.min(w, h);
      l = Math.min(l, x - ex);
      t = Math.min(t, y - ey);
      r = Math.max(r, x + ex);
      b = Math.max(b, y + ey);
    }
    // Quantize backing dimensions, not shape positions. Translation alone never
    // reallocates a buffer. Pad for the penumbra and the smooth union.
    const pad = 48 + (shapes.length > 1 ? Math.ceil(o.joinWidth * 0.35) : 0);
    // Retain a little headroom through spring motion to prevent repeated GPU allocations.
    const fit = (need, old) =>
      old && need <= old && need > old * 0.64
        ? old
        : Math.ceil((need + 32) / 64) * 64;
    const w = viewport ? viewport[0] : fit(r - l + 2 * pad, this.w),
      h = viewport ? viewport[1] : fit(b - t + 2 * pad, this.h);
    const crop =
      viewport?.[3]?.box ??
      (viewport ? [l - 46, t - 46, r + 46, b + 46] : [l, t, r, b]);
    l = Math.floor((l + r - w) / 2);
    t = Math.floor((t + b - h) / 2);
    if (viewport) {
      l = 0;
      t = 0;
    }
    const ratio = Math.min(
      devicePixelRatio || 1,
      o.dpr,
      Math.sqrt((viewport ? 7000000 : 1500000) / (w * h)),
    );
    const W = Math.max(1, Math.round(w * ratio)),
      H = Math.max(1, Math.round(h * ratio));
    if (c.width !== W) c.width = W;
    if (c.height !== H) c.height = H;
    if (this.w !== w || this.h !== h) {
      c.style.width = w + 'px';
      c.style.height = h + 'px';
      this.w = w;
      this.h = h;
    }
    if (this.left !== l || this.top !== t) {
      c.style.transform = 'translate3d(' + l + 'px,' + t + 'px,0)';
      this.left = l;
      this.top = t;
    }
    // A local canvas keeps allocation headroom through a spring. Avoid
    // running the shader over that transparent padding. For one axis-aligned
    // shape, the ratio of the two scales bounds the distance correction.
    // Outside 52 corrected points the shader always returns transparent.
    let localClip = false;
    if (
      !viewport &&
      shapes.length === 1 &&
      !shapes[0][6] &&
      !this.tracks?.length
    ) {
      const sx = shapes[0][5] ?? 1,
        sy = shapes[0][7] ?? 1;
      const margin =
        Math.ceil((52 * Math.max(sx, sy)) / Math.min(sx, sy, 1 / 0.45)) + 1;
      crop[0] -= l + margin;
      crop[1] -= t + margin;
      crop[2] += margin - l;
      crop[3] += margin - t;
      localClip = (crop[2] - crop[0]) * (crop[3] - crop[1]) < 0.85 * w * h;
    }
    if (viewport || localClip) {
      if (localClip || viewport[2]) {
        g.disable(g.SCISSOR_TEST);
        g.clearColor(0, 0, 0, 0);
        g.clear(g.COLOR_BUFFER_BIT);
      }
      g.enable(g.SCISSOR_TEST);
      if (viewport) {
        g.enable(g.BLEND);
        g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
      } else g.disable(g.BLEND);
      const tile = viewport?.[3]?.tile;
      if (tile) {
        const [left, top, right, bottom] = tile;
        g.scissor(left, H - bottom, right - left, bottom - top);
        this.pixels += (right - left) * (bottom - top);
      } else {
        const x = Math.floor((crop[0] * W) / w),
          y = Math.floor(H - (crop[3] * H) / h);
        this.pixels +=
          Math.max(
            0,
            Math.min(W, Math.ceil((crop[2] * W) / w)) - Math.max(0, x),
          ) *
          Math.max(
            0,
            Math.min(H, Math.ceil(H - (crop[1] * H) / h)) - Math.max(0, y),
          );
        g.scissor(
          x,
          y,
          Math.ceil((crop[2] * W) / w) - x,
          Math.ceil(H - (crop[1] * H) / h) - y,
        );
      }
    } else {
      this.pixels += W * H;
      g.disable(g.SCISSOR_TEST);
      g.disable(g.BLEND);
    }
    g.viewport(0, 0, W, H);
    const n = shapes.length;
    this.vector('origin', 2, [l, t]);
    this.vector('extent', 2, [w, h]);
    this.vector('pixel', 2, [w / W, h / H]);
    this.vector('mapping', 4, [
      mapping[0],
      mapping[1],
      1 / mapping[2],
      1 / mapping[3],
    ]);
    this.scalar('scale', this.iw / mapping[2]);
    this.scalar('count', n, true);
    this.vector('appearance', 4, this.appearance, 4 * n);
    this.vector('bounds', 4, this.bounds, 4 * n);
    this.vector('inverseShape', 4, this.inverseShape, 4 * n);
    this.vector('boxes', 4, this.boxes, 4 * n);
    this.vector('radii', 1, this.radii, n);
    for (const k of [
      'depth',
      'bend',
      'dispersion',
      'shine',
      'joinWidth',
      'press',
      'darkness',
    ])
      this.scalar(k, o[k]);
    this.vector('tint', 4, o.tint);
    this.vector('light', 2, o.light);
    this.vector('contact', 2, o.contact);
    const tracks = viewport?.[3]?.tracks ?? this.tracks ?? [];
    this.scalar('railCount', tracks.length, true);
    this.scalar('railOpacity', this.railOpacity ?? 1);
    if (tracks.length) {
      const buf = (this.trackBuffer ??= new Float32Array(8));
      for (const [name, key] of [
        ['rails', 'rail'],
        ['knobs', 'knob'],
        ['accents', 'color'],
      ]) {
        for (let i = 0; i < tracks.length; i++) buf.set(tracks[i][key], 4 * i);
        this.vector(name, 4, buf, tracks.length * 4);
      }
    }
    g.drawArrays(g.TRIANGLES, 0, 3);
    this.draws++;
  }
  // All surfaces are eligible to join. Only connected neighborhoods pay
  // the cost of evaluating multiple distance fields at each fragment.
  drawScene(shapes, mapping, width, height) {
    if (!shapes.length) {
      this.canvas.hidden = true;
      this.retained = null;
      return;
    }
    if (!this.ready || !this.source || !width || !height) return;
    const o = this.options,
      g = this.gl;
    if (this.canvas.hidden) this.canvas.hidden = false;
    const previous = this.retained;
    const view = [width, height, devicePixelRatio, o.dpr, ...mapping].join(',');
    const reset =
      !previous ||
      previous.view !== view ||
      previous.w !== this.canvas.width ||
      previous.h !== this.canvas.height;
    const common = [
      o.depth,
      o.bend,
      o.dispersion,
      o.shine,
      o.joinWidth,
      ...o.light,
    ];
    const next = neighborhoods(shapes, o.joinWidth).map((group) => {
      const box = region(group, o.joinWidth);
      const tracks = (this.tracks || []).some(
        ({ rail: [x, y] }) =>
          x >= box[0] && y >= box[1] && x <= box[2] && y <= box[3],
      )
        ? this.tracks
        : [];
      // A stretched switch can reach beyond the ordinary shadow bounds.
      for (const {
        knob: [kx, ky, lift, strain],
      } of tracks) {
        const dx = 32 + 17 * lift + strain,
          dy = 26 + 10 * lift;
        box[0] = Math.min(box[0], kx - dx);
        box[1] = Math.min(box[1], ky - dy);
        box[2] = Math.max(box[2], kx + dx);
        box[3] = Math.max(box[3], ky + dy);
      }
      // A contact more than 480 points away contributes less than a
      // channel rounding step. Independent toolbar materials ignore dye.
      const [x, y] = o.contact;
      const lit =
        o.press &&
        x > box[0] - 480 &&
        x < box[2] + 480 &&
        y > box[1] - 480 &&
        y < box[3] + 480;
      const custom = group.every((s) => s[8]?.[3] === 0 && s[9] != null);
      const key = this.retain
        ? JSON.stringify([
            group,
            common,
            custom ? null : [o.zoom, o.blur, o.darkness, o.tint, o.regular],
            lit ? [o.press, x, y] : null,
            tracks.length ? [tracks, this.railOpacity, o.darkness] : null,
          ])
        : '';
      return { group, box, tracks, key, dirty: reset };
    });
    if (!reset) {
      // Invalidate both old and new footprints. Also repaint any unchanged
      // neighbors whose shadow pixels intersect a cleared rectangle.
      const damage = [],
        erase = [];
      for (const old of previous.groups)
        if (!next.some((n) => n.key === old.key)) {
          damage.push(old.box);
          erase.push(old.box);
        }
      for (const n of next)
        if (!previous.groups.some((old) => n.key === old.key)) {
          n.dirty = true;
          damage.push(n.box);
        }
      for (const box of damage)
        for (const n of next)
          if (!n.dirty && intersects(box, n.box)) {
            n.dirty = true;
            damage.push(n.box);
            erase.push(n.box);
          }
      if (!damage.length) return;
      g.enable(g.SCISSOR_TEST);
      g.clearColor(0, 0, 0, 0);
      const sx = this.canvas.width / width,
        sy = this.canvas.height / height;
      // Newly occupied pixels were already transparent. Clear old footprints
      // and any unchanged neighbors we will composite a second time.
      for (const [l, t, r, b] of erase) {
        const left = Math.floor(l * sx),
          bottom = Math.floor((height - b) * sy);
        g.scissor(
          left,
          bottom,
          Math.ceil(r * sx) - left,
          Math.ceil((height - t) * sy) - bottom,
        );
        g.clear(g.COLOR_BUFFER_BIT);
      }
    }
    let clear = reset;
    for (const n of next)
      if (n.dirty) {
        if (n.group.length <= 16) {
          this.draw(n.group, mapping, [width, height, clear, n]);
          clear = false;
        } else {
          // Split pixels, never the material. Each tile sees neighbors across
          // its boundaries, including the shadow and any joining surfaces.
          for (const part of tiles(n, width, height, o)) {
            this.draw(part.group, mapping, [width, height, clear, part]);
            clear = false;
          }
        }
      }
    this.retained = this.retain
      ? { groups: next, view, w: this.canvas.width, h: this.canvas.height }
      : null;
  }
  destroy() {
    const g = this.gl;
    this.cancelCompile();
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.canvas.removeEventListener('webglcontextrestored', this.restore);
    if (this.tex) g.deleteTexture(this.tex);
    g.deleteProgram(this.p);
    this.source = null;
    this.ready = false;
  }
}

function tiles(scene, width, height, options) {
  // Use exactly the same integer backing grid as draw(). Adjacent scissors
  // must share a boundary even at fractional zoom, or a seam gets blended twice.
  const ratio = Math.min(
    devicePixelRatio || 1,
    options.dpr,
    Math.sqrt(7000000 / (width * height)),
  );
  const sx = Math.max(1, Math.round(width * ratio)) / width;
  const sy = Math.max(1, Math.round(height * ratio)) / height;
  const [l, t, r, b] = scene.box;
  const root = [
    Math.floor(l * sx),
    Math.floor(t * sy),
    Math.ceil(r * sx),
    Math.ceil(b * sy),
  ];
  const entries = scene.group.map((shape) => {
    const [x, y, w, h, , xx = 1, xy = 0, yy = 1] = shape;
    const ex = (Math.abs(xx) * w + Math.abs(xy) * h) / 2;
    const ey = (Math.abs(yy) * h + Math.abs(xy) * w) / 2;
    const mid = (xx + yy) / 2,
      spread = Math.hypot((xx - yy) / 2, xy);
    const stretch =
      (mid + spread) / Math.max(0.01, Math.min(mid - spread, 1 / 0.45));
    const pad =
      (52 + Math.max(0, options.joinWidth) + (scene.tracks.length ? 48 : 0)) *
      Math.max(1, stretch);
    return {
      shape,
      box: [
        (x - ex - pad) * sx,
        (y - ey - pad) * sy,
        (x + ex + pad) * sx,
        (y + ey + pad) * sy,
      ],
    };
  });
  const parts = [];
  function split(tile, candidates) {
    const nearby = candidates.filter((e) => intersects(e.box, tile));
    if (!nearby.length) return;
    if (nearby.length <= 16) {
      parts.push({
        tile,
        tracks: scene.tracks,
        group: nearby.map((e) => e.shape),
      });
      return;
    }
    const axis = tile[2] - tile[0] >= tile[3] - tile[1] ? 0 : 1;
    const cut = Math.floor((tile[axis] + tile[axis + 2]) / 2);
    if (cut === tile[axis])
      throw RangeError('More than 16 glass surfaces influence a single pixel');
    const a = tile.slice(),
      b = tile.slice();
    a[axis + 2] = b[axis] = cut;
    split(a, nearby);
    split(b, nearby);
  }
  split(root, entries);
  return parts;
}

function intersects(a, b) {
  return (
    a[0] <= b[2] + 2 && a[2] + 2 >= b[0] && a[1] <= b[3] + 2 && a[3] + 2 >= b[1]
  );
}
function region(group, spacing) {
  let short = 0;
  let l = Infinity,
    t = Infinity,
    r = -Infinity,
    b = -Infinity;
  for (const [x, y, w, h, , xx = 1, xy = 0, yy = 1] of group) {
    short = Math.max(short, Math.min(w, h));
    const a = (Math.abs(xx) * w + Math.abs(xy) * h) / 2;
    const z = (Math.abs(yy) * h + Math.abs(xy) * w) / 2;
    l = Math.min(l, x - a);
    t = Math.min(t, y - z);
    r = Math.max(r, x + a);
    b = Math.max(b, y + z);
  }
  // Keep the visible shadow and the possible outward reach of the
  // smooth union. Compact buttons have a much shorter penumbra.
  const pad =
    Math.min(46, Math.max(24, Math.ceil(short * 0.28))) +
    (group.length > 1 ? Math.ceil(spacing * 0.25) : 0);
  return [l - pad, t - pad, r + pad, b + pad];
}

export function neighborhoods(shapes, spacing) {
  const boxes = shapes.map(([x, y, w, h, r, xx = 1, xy = 0, yy = 1]) => {
    const a = (Math.abs(xx) * w + Math.abs(xy) * h) / 2,
      b = (Math.abs(yy) * h + Math.abs(xy) * w) / 2;
    return [x - a, y - b, x + a, y + b];
  });
  const unseen = new Set(shapes.keys()),
    groups = [];
  for (const start of unseen) {
    const group = [start];
    unseen.delete(start);
    for (const i of group)
      for (const j of unseen) {
        const a = boxes[i],
          b = boxes[j],
          pad = Math.max(52, spacing) + 2;
        if (
          a[0] <= b[2] + pad &&
          a[2] + pad >= b[0] &&
          a[1] <= b[3] + pad &&
          a[3] + pad >= b[1]
        ) {
          group.push(j);
          unseen.delete(j);
        }
      }
    groups.push(group.map((i) => shapes[i]));
  }
  return groups;
}
