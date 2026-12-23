/* Lavage haute pression en WebGL2, sur les vraies photos avant/après.
 *
 * Deux passes :
 *   1. simulation (basse définition) : saleté partie, mousse, eau, boue, humidité, fraîcheur
 *   2. rendu (définition de l'écran) : relief de l'eau, gouttes, mousse, coulées, lumière
 * Puis le jet et la lance, et les particules (brume, éclaboussures).
 *
 * Script classique (pas de module) pour marcher aussi en ouvrant le fichier sans serveur.
 */
(function () {
  'use strict';

  var BRUIT = [
    'float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}',
    'vec2 h22(vec2 p){float n=h21(p);return vec2(n,h21(p+n+17.1));}',
    'float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);',
    ' return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}',
    'const mat2 ROT=mat2(.8,.6,-.6,.8);',
    'float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=ROT*p*2.03+17.7;a*=.5;}return s;}'
  ].join('\n');

  var VS = '#version 300 es\nin vec2 p;out vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0,1);}';

  /* ---------- 1. simulation ---------- */
  // A = (propre, mousse, eau, boue)   B = (humidité, fraîcheur, -, -)
  // v.y = 0 en haut de la photo : la gravité va vers +y.
  var FS_SIM = '#version 300 es\nprecision highp float;in vec2 v;\n' +
    'layout(location=0) out vec4 oA;layout(location=1) out vec4 oB;\n' +
    'uniform sampler2D uA,uB,uSale,uPropre,uMasque;uniform vec4 uSeg;uniform vec2 uPx,uDir;\n' +
    'uniform float uAsp,uR,uP,uDt,uT,uSalir,uFront;\n' + BRUIT + `
float segd(vec2 p,vec2 a,vec2 b){vec2 e=b-a,w=p-a;float t=clamp(dot(w,e)/max(dot(e,e),1e-7),0.,1.);return length(w-e*t);}
// repère de la buse plate : plus large en travers du jet que dans son axe
vec2 rep(vec2 w){return vec2(dot(w,vec2(-uDir.y,uDir.x))/1.2,dot(w,uDir)/.84);}
void main(){
  vec2 q=vec2(v.x*uAsp,v.y);
  float m=texture(uMasque,v).r;
  vec4 a0=texture(uA,v);vec4 b0=texture(uB,v);
  // rigoles : chaque colonne a sa propre vitesse, elles serpentent un peu
  float cn=vn(vec2(q.x*56.,q.y*2.5+3.));float cn2=vn(vec2(q.x*165.+9.,q.y*5.));
  float rig=smoothstep(.36,.92,cn*.7+cn2*.45);
  float lat=(vn(q*vec2(34.,16.)+4.)-.5)*.42;
  float vit=(.02+.60*smoothstep(.02,.9,a0.b))*(.32+1.25*rig);
  vec4 h=texture(uA,v-vec2(lat*vit*uDt/uAsp,vit*uDt));
  // la mousse est portée par l'eau : elle s'étire vers le bas, puis reste accrochée
  float vm=(.010+.26*smoothstep(.12,.9,a0.b))*(.35+1.1*vn(vec2(q.x*30.,q.y*4.)));
  vec4 hf=texture(uA,v-vec2((vn(q*17.+uT*.1)-.5)*.010*uDt,vm*uDt));
  float cote=(texture(uA,v+vec2(uPx.x,0)).b+texture(uA,v-vec2(uPx.x,0)).b)*.5;
  float propre=a0.r,mousse=hf.g,eau=mix(h.b,cote,.04),boue=h.a;

  vec3 cs=texture(uSale,v).rgb,cp=texture(uPropre,v).rgb;
  float ep=clamp(length(cs-cp)*1.7,.15,1.);                    // épaisseur de crasse
  float gr=vn(q*95.)*.6+vn(q*31.)*.4;                          // adhérence

  vec2 k=vec2(uAsp,1.),s1=uSeg.zw*k;vec2 w=rep(q-s1);
  float d=segd(w,rep(uSeg.xy*k-s1),vec2(0));
  float hach=fbm(q*30.+vec2(uT*6.,-uT*9.));
  float r=uR*(.94+.20*hach);
  float jet=smoothstep(r,r*.32,d)*uP*(.70+.45*vn(vec2(w.x/uR*8.,uT*2.)));
  float cour=smoothstep(uR*2.1,uR*1.05,d)*smoothstep(uR*.5,uR*1.0,d)*uP;
  float ecl=smoothstep(uR*3.4,uR*.9,d)*uP;                     // projections autour de l'impact
  // vague de fin
  float fx=v.x+(fbm(vec2(v.y*5.,uT*.6))-.5)*.16;
  float vague=smoothstep(.085,.0,abs(fx-uFront));
  float trav=smoothstep(.0,.05,uFront-fx)*smoothstep(.34,.06,uFront-fx);
  jet=max(jet,vague);cour=max(cour,trav*.5);

  float av=propre;
  propre+=jet*uDt*mix(32.,19.,ep*gr);
  // les embruns piquent la poussière de points très fins
  propre+=ecl*smoothstep(.80,.90,vn(ROT*q*430.+floor(uT*14.)*vec2(7.3,3.1)))*uDt*5.;
  // l'eau qui coule emporte le film en longues traînées
  float tr=smoothstep(.46,.80,vn(vec2(q.x*92.+vn(q*6.)*1.5,q.y*1.6))*.62+vn(vec2(q.x*260.,q.y*3.))*.38);
  propre+=smoothstep(.05,.55,eau)*(tr*1.9+.10)*uDt*(1.-propre);
  propre+=vague*uDt*30.;
  float reste=1.-clamp(av,0.,1.);
  mousse+=(cour*.75+jet*.30)*(.10+hach*hach*2.)*uDt*(3.4*reste+.22);
  mousse-=jet*uDt*8.*clamp(av*1.3-.1,0.,1.);
  mousse=mousse*exp(-uDt*(.38+.35*smoothstep(.2,.9,eau)))-uDt*.055;
  eau+=(jet*9.+cour*2.1+ecl*.30)*uDt;
  boue+=jet*reste*ep*uDt*24.;
  eau*=exp(-uDt*1.05);boue*=exp(-uDt*(.42+.22*clamp(av,0.,1.)));

  float hum=max(b0.r*exp(-uDt*.07),min(1.,eau*1.8+ecl*.25));
  float frais=max(b0.g*exp(-uDt*.55),step(.6,propre)*step(av,.6));

  // resalir
  propre-=uSalir*uDt*(.35+1.1*vn(q*5.)+.8*gr);
  float z=1.-min(1.,uSalir*uDt*3.);mousse*=z;eau*=z;boue*=z;hum*=z;frais*=z;
  oA=clamp(vec4(propre,mousse,eau,boue),0.,1.2)*vec4(1,m,m,m);oA.g=min(oA.g,.9);
  oA.r=clamp(propre,0.,1.);
  oB=vec4(hum*m,frais*m,0,1);
}`;

  /* ---------- 2. rendu ---------- */
  var FS_VUE = '#version 300 es\nprecision highp float;in vec2 v;out vec4 o;\n' +
    'uniform sampler2D uA,uB,uSale,uPropre,uMasque;uniform vec2 uOff,uEch;uniform float uAsp,uT,uFin,uVoile;\n' + BRUIT + `
const vec3 GRIS=vec3(.3,.59,.11);
// Voronoï : distance au centre le plus proche, épaisseur de paroi, tirage de la cellule
vec3 vor(vec2 p){vec2 i=floor(p),f=fract(p);float a=9.,b=9.,id=0.;
  for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec2 g=vec2(x,y),c=h22(i+g);float d=length(g+c*.92-f);
    if(d<a){b=a;a=d;id=c.x;}else if(d<b)b=d;}
  return vec3(a,b-a,id);}
// Ce qui est découvert. La crasse est un film de poussière : il s'amincit, file vers le bas
// et laisse un voile. Le grain ne joue que dans l'entre-deux, jamais sur le sale ou le propre francs.
float couv(vec2 u){
  float a=texture(uA,u).r;if(a<.004)return 0.;if(a>.996)return 1.;
  vec2 q=vec2(u.x*uAsp,u.y);
  float fin=vn(ROT*q*560.)*.45+vn(ROT*q*290.+3.)*.33+vn(ROT*q*120.+8.)*.22;
  float coul=vn(vec2(q.x*230.+vn(q*12.)*3.,q.y*7.))*.5+vn(vec2(q.x*84.+vn(q*7.)*2.,q.y*3.2))*.5;
  float t=a+4.*a*(1.-a)*((.5-fin)*.34+(.5-coul)*.46+(.47-fbm(q*13.))*.36);
  return smoothstep(.16,.92,t);}
// microgouttes, par amas : la tôle fraîchement rincée perle par endroits seulement
float perles(vec2 q,float n,float hum){
  vec2 g=q*n,i=floor(g),f=fract(g)-.5;vec2 r=h22(i);float s=h21(i+7.3);
  float amas=smoothstep(.42,.75,vn(q*7.)*.6+vn(q*23.+5.)*.4);if(h21(i+11.7)>.18+.62*amas)return 0.;
  vec2 c=(r-.5)*.66;float ray=(.05+.21*s*s*s*s)*smoothstep(s*.75,s*.75+.25,hum);
  if(ray<.02)return 0.;
  vec2 e=(f-c)*vec2(1.,.80);float d=length(e)/ray;
  return d<1.?(1.-d*d)*ray/n*1.0:0.;
}
// gouttes qui glissent par à-coups et laissent une traîne
float glisse(vec2 q,float n,float hum){
  vec2 g=q*vec2(n,n*.17);float col=floor(g.x);float r=h21(vec2(col,3.7));
  g.y-=uT*(.05+.11*r)+r*9.;vec2 i=vec2(col,floor(g.y)),f=fract(g);
  float s=h21(i+1.9);if(s>.34*hum)return 0.;
  float t=fract(uT*.07+s*5.);float y=.18+.64*(t+.05*sin(t*40.));
  float x=.5+(h21(i+5.1)-.5)*.42+.05*sin(q.y*n*1.7+s*20.);
  vec2 e=vec2(f.x-x,(f.y-y)*5.9);
  float tete=length(e*vec2(1.,.62))/(.07+.09*s);
  float h=tete<1.?(1.-tete*tete)*(.07+.09*s):0.;
  float tr=smoothstep(.04,.0,abs(e.x))*step(e.y,0.)*smoothstep(-3.6,0.,e.y)*.020;
  return max(h,tr)/n*1.2;
}
float pel(vec2 u,float e){ // relief de la nappe d'eau qui dévale, d'épaisseur e
  vec2 q=vec2(u.x*uAsp,u.y);
  float a1=vn(vec2(q.x*66.+vn(q*9.)*5.,q.y*9.-uT*6.)),a2=vn(vec2(q.x*175.,q.y*22.-uT*12.)),a3=vn(q*58.-vec2(uT*1.2,uT*10.));
  return e*(.0046*a1*a1+.0011*a2+.0015*a3);
}
float goutt(vec2 u,float hum){vec2 q=vec2(u.x*uAsp,u.y);
  return max(max(perles(q,88.,hum),perles(q+3.1,170.,hum)),glisse(q,34.,hum));}
// mousse : épaisse elle couvre, fine il ne reste que les parois des bulles
vec2 ecume(vec2 u){float F=texture(uA,u).g;if(F<.012)return vec2(0);
  vec2 q=vec2(u.x*uAsp,u.y);vec2 w=q*vec2(1.,.62)+(vec2(vn(q*40.),vn(q*40.+7.))-.5)*.016;
  float gros=fbm(w*42.),fin=vn(w*310.)*.55+vn(w*170.+4.)*.45;
  float M=F+(gros-.47)*.50;
  float al=smoothstep(.08,.50,M)*clamp(.42+.95*fin+smoothstep(.35,.7,F)*.5,0.,1.);
  float mince=smoothstep(.42,.14,F);                            // en fin de vie, elle se perce de bulles
  if(al>.01&&mince>.01)al*=1.-mince*.85*smoothstep(.40,.16,vor(w*120.).x);
  return vec2(al,gros*.45+fin*.35+smoothstep(.2,.7,M)*.25);}
void main(){
  vec2 s=vec2(v.x,1.-v.y);vec2 u=clamp(uOff+s*uEch,.001,.999);
  float yb=v.y,vo=yb<.24?mix(.9,.62,yb/.24):yb<.42?mix(.62,.18,(yb-.24)/.18):yb<.54?mix(.18,0.,(yb-.42)/.12):0.;
  vo*=uVoile;const vec3 BIT=vec3(.082,.094,.102);
  vec2 q=vec2(u.x*uAsp,u.y);float m=texture(uMasque,u).r;
  if(m<.004){o=vec4(mix(texture(uPropre,u).rgb,BIT,vo),1);return;}
  vec4 A=texture(uA,u);vec4 B=texture(uB,u);
  float hum=B.r*m,px=uEch.y*.0011,film=smoothstep(.04,.5,A.b);

  // relief → normale
  float h0=0.,hx=0.,hy=0.;
  if(A.b>.01){float e=min(A.b,1.);h0=pel(u,e);hx=pel(u+vec2(px/uAsp,0),e);hy=pel(u+vec2(0,px),e);}
  float g=hum*smoothstep(.45,.8,A.r)*smoothstep(.42,.10,A.b);
  if(g>.03){h0+=goutt(u,g);hx+=goutt(u+vec2(px/uAsp,0),g);hy+=goutt(u+vec2(0,px),g);}
  vec2 dh=vec2(h0-hx,h0-hy)/px;
  vec3 n=normalize(vec3(dh*1.15,1.));

  // la réfraction décale la photo
  vec2 u2=clamp(u+n.xy*vec2(1./uAsp,1.)*.0105,.001,.999);
  vec3 sale=texture(uSale,u2).rgb,prop=texture(uPropre,u2).rgb;
  float ls=dot(sale,GRIS),mouille=clamp(hum*1.25,0.,1.);
  vec3 smo=mix(vec3(ls),sale,1.35)*.52;                         // crasse mouillée : foncée, saturée
  sale=mix(sale,smo,mouille);
  // la boue détrempée luit sur son propre grain
  if(mouille>.05){vec2 os=vec2(-.5/uAsp,-.85)*px*1.6;float bs=ls-dot(texture(uSale,u2+os).rgb,GRIS);
    sale+=vec3(.95,.97,1.)*smoothstep(.008,.07,bs+.05*(vn(q*170.)-.62))*mouille*(.10+.26*film);}
  prop=mix(prop,prop*prop*(3.-2.*prop),.18*mouille);

  // le film s'efface par transparence ; là où il reste un peu d'eau sale, il fonce avant de partir
  float c=couv(u);
  float lisiere=smoothstep(.0,.30,c)*smoothstep(.75,.30,c);
  vec3 col=mix(sale*(1.-.13*lisiere*(.4+.6*mouille)),prop,c);
  col=mix(col,col*vec3(.93,.90,.85),(1.-c)*smoothstep(.0,.6,A.r)*.35);
  // eau chargée de boue, en filets
  float str=vn(vec2(q.x*120.+vn(q*8.)*4.,q.y*8.-uT*4.2))*.65+vn(vec2(q.x*46.,q.y*3.-uT*1.8))*.35;
  float bo=clamp(A.a*smoothstep(.22,.72,str)*1.5,0.,.90);
  vec3 cb=vec3(.40,.305,.215)*(.50+.80*dot(col,vec3(.33)));
  col=mix(col,cb,bo*(.35+.65*c));

  // lumière : soleil en haut à gauche, comme sur la photo
  vec3 L=normalize(vec3(-.42,-.72,.62));vec3 H=normalize(L+vec3(0,0,1));
  col*=1.+clamp(dot(n,L)-L.z,-.5,.6)*.80;
  // la nappe reflète le ciel
  float inc=1.-n.z;vec3 ciel=mix(vec3(.36,.44,.50),vec3(.94,.97,1.),smoothstep(-.30,.42,-n.y*.9-n.x*.7+.3*(vn(q*4.+n.xy*3.)-.5)));
  col=mix(col,ciel,clamp(film*(.13+2.1*inc),0.,.60));
  float sp=pow(max(dot(n,H),0.),80.)*smoothstep(.03,.16,length(dh));
  col+=sp*vec3(1.,.99,.96)*(.75+.35*film);
  float bas=pow(max(dot(n,normalize(vec3(.3,.75,.55))),0.),7.)*smoothstep(.12,.5,length(dh));
  col+=bas*prop*.20;
  // reflet qui traverse la tôle fraîchement rincée
  float ba=q.x*.75+q.y*.55-uT*.55;float re=pow(.5+.5*sin(ba*5.),14.);
  col+=c*B.g*(.05+.20*re)*vec3(.95,1.,1.);
  col+=c*smoothstep(.05,.0,abs(q.x*.8+q.y*.45-uFin))*.22;

  // mousse
  if(A.g>.008){
    vec2 e=ecume(u),eo=ecume(u+vec2(-.0024/uAsp,-.0036));
    col*=1.-.16*eo.x*(1.-e.x);                                   // elle fait de l'ombre sur la tôle
    if(e.x>.01){
      vec2 dg=vec2(3.5/900.,0.);
      float vol=(texture(uA,u+dg.yx).g-texture(uA,u-dg.yx).g)*1.3+(texture(uA,u+dg.xy).g-texture(uA,u-dg.xy).g)*.7;
      float lum=.58+(e.y-eo.y)*1.1+vol*.5+.50*e.y;
      vec3 cm=mix(vec3(.55,.62,.66),vec3(.985,.99,.985),clamp(lum,0.,1.));
      cm=mix(cm,cm*vec3(.78,.66,.52),clamp(A.a*.9+(1.-c)*.10,0.,.7)); // elle se charge de crasse
      col=mix(col,cm,e.x*mix(.70,.96,smoothstep(.15,.6,A.g)));
    }
  }
  col=mix(texture(uPropre,u).rgb,col,smoothstep(0.,.35,m));
  o=vec4(mix(col,BIT,vo),1);
}`;

  /* ---------- 3. jet + lance ---------- */
  var FS_JET = '#version 300 es\nprecision highp float;in vec2 v;out vec4 o;\n' +
    'uniform sampler2D uTexL;uniform vec4 uPose;uniform vec2 uTaille;\n' +
    'uniform vec2 uRes,uI,uN;uniform float uOn,uJet,uR,uT,uEchL,uLance,uSa,uMur;\n' + BRUIT + `
vec4 sur(vec4 a,vec4 b){return b+a*(1.-b.a);}   // b par-dessus a, prémultiplié
// la lance est un rendu 3D : on la pose buse sur N, dans l'axe du jet
vec2 uvL(vec2 x,vec2 dm){vec2 z=(x-uN)/uEchL;vec2 r=vec2(dot(z,dm),dot(z,vec2(-dm.y,dm.x)));
  return uPose.xy+(uPose.zw*r.x+vec2(-uPose.w,uPose.z)*r.y)/uTaille;}
float dans(vec2 u){return step(0.,u.x)*step(u.x,1.)*step(0.,u.y)*step(u.y,1.);}
void main(){
  vec2 x=vec2(v.x,1.-v.y)*uRes;vec4 c=vec4(0);
  vec2 dn=uI-uN;float L=max(length(dn),1.);dn/=L;vec2 pn=vec2(-dn.y,dn.x);
  if(uLance>.5){ // ombre portée, plus floue et plus décalée côté manche
    float rec=clamp(dot(x-uN,-dn)/uRes.y,0.,1.);
    vec2 us=uvL(x-vec2(14.+52.*rec,18.+66.*rec),-dn);
    float om=0.;for(int i=0;i<5;i++){float f=float(i)-2.;om+=textureLod(uTexL,us+vec2(f*.0018,f*.012)*(1.+2.*rec),4.5+rec).a*dans(us);}
    c=vec4(0,0,0,om*.2*.55*uOn);
  }
  vec3 blanc=vec3(.95,.975,.99),terre=vec3(.56,.44,.32);
  vec2 w=x-uI;vec2 wl=vec2(dot(w,pn)/1.2,dot(w,dn)/.84)/uR;float rr=length(wl);
  if(rr<5.&&uJet>.01&&uMur>.01){
    // l'eau s'écrase et s'étale : deux zooms décalés, fondus l'un dans l'autre
    vec2 wq=wl+(vec2(vn(wl*3.+uT*4.),vn(wl*3.-uT*4.+8.))-.5)*.5;
    float k1=fract(uT*2.6),k2=fract(uT*2.6+.5);
    float m1=fbm(wq*4.6/(.42+k1)+floor(uT*2.6)*4.7),m2=fbm(wq*4.6/(.42+k2)+floor(uT*2.6+.5)*6.1+3.);
    float st=mix(m1,m2,abs(k1*2.-1.));
    float nap=exp(-rr*rr*.85)*smoothstep(.20,.70,st+.22*exp(-rr*1.6));
    // ligne d'impact de la buse plate
    float li=exp(-pow(wl.y*2.6+.5*(vn(vec2(wl.x*4.,uT*20.))-.5),2.))*smoothstep(1.1,.35,abs(wl.x))*(.55+.45*vn(vec2(wl.x*7.,uT*31.)));
    // brume qui rebondit vers la personne qui lave, éclairée par la gauche
    vec2 wb=w+dn*uR*.55+vec2(0.,uR*.35);float rb=length(wb)/uR;
    float p1=fract(uT*1.1),p2=fract(uT*1.1+.5);
    float n1=fbm(wb/uR*1.7/(.5+p1)+floor(uT*1.1)*3.1),n2=fbm(wb/uR*1.7/(.5+p2)+floor(uT*1.1+.5)*5.3+9.);
    float fb=mix(n1,n2,abs(p1*2.-1.));
    float br=smoothstep(3.6,.2,rb);br=br*br*smoothstep(.16,.74,fb+.10);
    float ecl=clamp(.90-.10*dot(wb/uR,normalize(vec2(.6,.8)))*.6,.74,1.);
    vec4 b=vec4(mix(blanc,terre*1.35,uSa*.42)*ecl,1.)*clamp(br*.52,0.,.6)*uJet*uMur;c=sur(c,b);
    float al=clamp(nap*.72+li*.52,0.,.86)*uJet*uMur;
    c=sur(c,vec4(mix(blanc,terre,uSa*(.62*smoothstep(.35,1.5,rr)+.12))*al,al));
  }
  // jet : éventail plat, filets stables, à-coups rapides
  vec2 z=x-uN;float t=dot(z,dn)/L,e=dot(z,pn);float bout=mix(2.1,1.12,uMur);
  if(uJet>.01&&t>-.02&&t<bout){
    float la=mix(4.4*uEchL/.7,uR*1.12,pow(max(t,0.),1.10));float a=abs(e)/la,si=e/la;
    float bd=smoothstep(1.,.80,a);
    float fil=vn(vec2(si*6.+2.,uT*1.4))*.45+vn(vec2(si*17.+5.,uT*2.+t*1.2))*.55;
    float pul=vn(vec2(si*5.+9.,t*5.-uT*38.))*.6+vn(vec2(si*14.,t*13.-uT*61.))*.4;
    float al=bd*(smoothstep(.15,.85,fil)*.50+.40+.12*smoothstep(.60,.93,a))*(.46+.80*pul);
    al*=mix(1.35,.66,smoothstep(0.,.9,t))*smoothstep(-.01,.012,t)*smoothstep(bout,mix(.9,.97,uMur),t)*uJet;
    al=clamp(al,0.,.95);c=sur(c,vec4(mix(blanc,vec3(.78,.87,.92),.55*(1.-fil))*al,al));
    // voile d'embruns autour de l'éventail
    float vo=smoothstep(2.3,.6,a)*smoothstep(.12,.7,t)*smoothstep(1.1,.7,t)*vn(vec2(si*2.,t*3.-uT*13.))*.20*uJet;
    c=sur(c,vec4(blanc*vo,vo));
  }
  if(uLance>.5){
    vec2 ul=uvL(x,-dn);vec4 l=texture(uTexL,ul)*dans(ul);
    // la brume de l'impact éclaire un peu l'embout
    l.rgb+=l.a*vec3(.10,.12,.125)*smoothstep(3.2,.2,length(x-uN)/uR)*uJet;
    c=sur(c,l*smoothstep(0.,.25,uOn));
  }
  o=c;
}`;

  /* ---------- 4. particules ---------- */
  var VS_PT = `#version 300 es
in vec4 a;in vec4 b;uniform vec2 uRes;out vec4 w;
void main(){gl_Position=vec4(a.x/uRes.x*2.-1.,1.-a.y/uRes.y*2.,0,1);gl_PointSize=a.z;w=vec4(a.w,b.xyz);}`;
  var FS_PT = '#version 300 es\nprecision highp float;in vec4 w;out vec4 o;\n' + BRUIT + `
void main(){ // w = (angle, opacité, genre, teinte)   genre : 0 brume, 1 goutte, 2 motte
  vec2 p=gl_PointCoord*2.-1.;float al;vec3 c;
  if(w.z<.5){float d=length(p);float f=fbm(p*1.7+w.x*9.);
    al=smoothstep(1.,.0,d);al*=al*smoothstep(.22,.80,f+.22*(1.-d))*w.y;
    c=mix(vec3(.95,.975,.99)-.10*smoothstep(-.4,.9,p.x*.5+p.y*.8),vec3(.70,.60,.49),w.w*.7);
  }else{float s=sin(w.x),k=cos(w.x);p=vec2(p.x*k+p.y*s,-p.x*s+p.y*k);
    if(w.z<1.5){float e=length(p*vec2(1.05,5.4+2.4*p.x));al=smoothstep(1.,.30,e)*w.y;
      c=mix(vec3(.97,.99,1.),vec3(.40,.31,.22),w.w);c+=.25*smoothstep(.5,.0,e)*(1.-w.w);
    }else{float r=.52+.40*vn(vec2(atan(p.y,p.x)*1.6+w.x*3.,w.x*7.));al=smoothstep(r,r-.22,length(p))*w.y;
      c=vec3(.37,.29,.21)*(1.15-.55*(p.x*.5+p.y*.7));}
  }
  o=vec4(c*al,al);
}`;

  function prog(gl, vs, fs) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (d) {
      var s = gl.createShader(d[0]); gl.shaderSource(s, d[1]); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    });
    gl.bindAttribLocation(p, 0, vs === VS_PT ? 'a' : 'p');
    if (vs === VS_PT) gl.bindAttribLocation(p, 1, 'b');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var nm = gl.getActiveUniform(p, i).name; u[nm] = gl.getUniformLocation(p, nm); }
    return { p: p, u: u };
  }

  function charge(src) {
    return new Promise(function (ok, ko) {
      var im = new Image(); im.onload = function () { ok(im); }; im.onerror = ko; im.src = src;
    });
  }

  var NB = 1500;

  /**
   * @param {HTMLCanvasElement} toile
   * @param {object} o  photos {propre, sale, masque}, zone (élément qui écoute la souris),
   *   foyer [x,y], repos [x,y] (où la lance attend), voile (0 à 1), lance, rayon, brume, auto,
   *   surProgres(p), surPropre(), surPret(), surArrose(oui)
   */
  function Lavage(toile, o) {
    this.toile = toile; this.o = o; this.zone = o.zone || toile;
    this.calme = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.t = 0; this.jet = 0; this.on = 0; this.salir = 0; this.front = -1; this.fin = 9;
    this.cible = null; this.pos = null; this.prec = null; this.dernier = -9;
    this.pct = 0; this.fini = false; this.img = 0; this.visible = true; this.tourne = false;
    this.mur = 0; this.sa = 1; this.qualite = 1; this.lent = 0; this.arrose = false; this.egout = new Float32Array(40);
    this.pt = []; this.donnees = new Float32Array(NB * 8);
    var moi = this;
    var gl = this.gl = toile.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) {
      this.gl = null; this.echec = true; return;
    }
    this.pret = Promise.all([charge(o.photos.propre), charge(o.photos.sale), charge(o.photos.masque), charge(o.photos.lance)]).then(function (im) {
      moi.installe(im);
      if (o.surPret) o.surPret();
    });
  }

  Lavage.prototype.installe = function (im) {
    var gl = this.gl, moi = this, petit = innerWidth < 760;
    this.asp = im[0].naturalWidth / im[0].naturalHeight;
    this.pSim = prog(gl, VS, FS_SIM); this.pVue = prog(gl, VS, FS_VUE);
    this.pJet = prog(gl, VS, FS_JET); this.pPt = prog(gl, VS_PT, FS_PT);
    this.pMes = prog(gl, VS, '#version 300 es\nprecision highp float;in vec2 v;out vec4 o;uniform sampler2D uA,uMasque;' +
      'void main(){float s=0.,k=0.;for(int y=0;y<3;y++)for(int x=0;x<3;x++){vec2 u=v+(vec2(x,y)-1.)*vec2(.0104,.0128);' +
      'float m=texture(uMasque,u).r;s+=m*smoothstep(.35,.75,texture(uA,u).r);k+=m;}o=vec4(s/9.,k/9.,0,1);}');
    this.quad = gl.createVertexArray(); gl.bindVertexArray(this.quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.vaoPt = gl.createVertexArray(); gl.bindVertexArray(this.vaoPt);
    this.bufPt = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufPt);
    gl.bufferData(gl.ARRAY_BUFFER, this.donnees.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
    gl.bindVertexArray(null);

    var ani = gl.getExtension('EXT_texture_filter_anisotropic');
    this.tex = im.map(function (i, k) {
      var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, k === 3);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, i);
      gl.generateMipmap(gl.TEXTURE_2D);
      if (ani) gl.texParameterf(gl.TEXTURE_2D, ani.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    });
    this.sw = petit ? 560 : 1120; this.sh = Math.round(this.sw / this.asp);
    this.etat = [0, 1].map(function () {
      var f = gl.createFramebuffer(), ts = [0, 1].map(function (k) {
        var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, moi.sw, moi.sh);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, t, 0);
        return t;
      });
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      return { f: f, a: ts[0], b: ts[1] };
    });
    this.mw = 32; this.mh = 26; this.mes = new Uint8Array(this.mw * this.mh * 4);
    this.fMes = gl.createFramebuffer(); var tm = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tm);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, this.mw, this.mh);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fMes);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tm, 0);

    this.ecoute(); this.taille(); this.reveille();
    if (this.o.auto && !this.calme) this.demo = { t: -.5, d: this.o.auto };
  };

  Lavage.prototype.taille = function () {
    var r = this.toile.getBoundingClientRect(); if (!r.width) return;
    var max = innerWidth < 760 ? 1.6 : 1.75;
    this.dpr = Math.min(devicePixelRatio || 1, max) * this.qualite;
    this.W = r.width; this.H = r.height;
    var w = Math.round(r.width * this.dpr), h = Math.round(r.height * this.dpr);
    if (this.toile.width !== w || this.toile.height !== h) { this.toile.width = w; this.toile.height = h; }
    // équivalent de object-fit: cover + object-position
    var ae = this.W / this.H, f = this.o.foyer || [.5, .5];
    this.ech = ae > this.asp ? [1, this.asp / ae] : [ae / this.asp, 1];
    this.off = [(1 - this.ech[0]) * f[0], (1 - this.ech[1]) * f[1]];
    this.rayon = (this.o.rayon || .062) * (innerWidth < 760 ? 1.15 : 1);   // en hauteur de photo
    this.rpx = this.rayon / this.ech[1] * this.H;
    this.reveille();
  };

  Lavage.prototype.ecoute = function () {
    var moi = this, z = this.zone;
    function va(e) {
      var r = moi.toile.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (x < 0 || y < 0 || x > r.width || y > r.height || (e.target.closest && e.target.closest('a,button'))) { moi.cible = null; return; }
      moi.demo = null; moi.cible = [x, y]; moi.dernier = moi.t; moi.reveille();
    }
    z.addEventListener('pointermove', va, { passive: true });
    z.addEventListener('pointerdown', va, { passive: true });
    ['pointerleave', 'pointercancel'].forEach(function (n) { z.addEventListener(n, function () { moi.cible = null; }); });
    z.addEventListener('pointerup', function (e) { if (e.pointerType !== 'mouse') moi.cible = null; });
    new ResizeObserver(function () { moi.taille(); }).observe(this.toile);
    new IntersectionObserver(function (es) {
      moi.visible = es[es.length - 1].isIntersecting; if (moi.visible) moi.reveille();
    }).observe(this.toile);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) moi.reveille(); });
    this.toile.addEventListener('webglcontextlost', function (e) { e.preventDefault(); moi.gl = null; if (moi.o.surPerte) moi.o.surPerte(); });
  };

  Lavage.prototype.reveille = function () {
    if (this.tourne || !this.etat || !this.gl) return;
    var moi = this; this.tourne = true; this.av = performance.now();
    this.actif = this.t;
    requestAnimationFrame(function f(n) {
      if (!moi.gl || !moi.visible || document.hidden) { moi.tourne = false; return; }
      var brut = n - moi.av, dt = Math.min(.05, Math.max(.001, brut / 1000)); moi.av = n;
      // machine à la peine : on baisse la définition plutôt que la fluidité
      if (brut > 24 && brut < 200) { if (++moi.lent > 45 && moi.qualite > .5) { moi.qualite *= .8; moi.lent = 0; moi.taille(); } } else if (moi.lent > 0) moi.lent -= .5;
      moi.pas(dt); moi.dessine();
      // tout est sec et immobile : on s'arrête, la batterie respire
      if (moi.arrose || moi.demo || moi.salir > 0 || moi.front > -1 || moi.pt.length) moi.actif = moi.t;
      if (moi.t - moi.actif > 14) { moi.tourne = false; return; }
      requestAnimationFrame(f);
    });
  };

  Lavage.prototype.versPhoto = function (p) {
    return [this.off[0] + p[0] / this.W * this.ech[0], this.off[1] + p[1] / this.H * this.ech[1]];
  };
  Lavage.prototype.versEcran = function (u) {
    return [(u[0] - this.off[0]) / this.ech[0] * this.W, (u[1] - this.off[1]) / this.ech[1] * this.H];
  };

  Lavage.prototype.resalir = function () { this.salir = 1; this.fini = false; this.front = -1; this.fin = 9; this.tSalir = 2.2; this.demo = null; this.reveille(); };
  Lavage.prototype.rincer = function () { if (this.front < -.5) { this.front = -.12; this.demo = null; this.reveille(); } };

  Lavage.prototype.pas = function (dt) {
    this.t += dt; var c = this.cible, d = this.demo, W = this.W, H = this.H;
    if (d) {                                             // démonstration : un passage sur le flanc
      d.t += dt; var k = d.t / d.d.duree;
      if (k >= 1) this.demo = null; else c = k > 0 ? this.versEcran(d.d.chemin(k)) : null;
    }
    // la lance est toujours là : elle suit la souris, ou elle attend à son poste
    var rp = this.o.repos || [.66, .42], but = c || [W * rp[0], H * rp[1]];
    if (!this.pos || this.on < .02) { this.pos = but.slice(); this.main = null; }
    this.prec = this.pos.slice();
    var ec = Math.hypot(but[0] - this.pos[0], but[1] - this.pos[1]);
    var a = 1 - Math.exp(-dt * (c ? (this.jet > .2 ? 26 : 15) : 2.8));
    this.pos[0] += (but[0] - this.pos[0]) * a; this.pos[1] += (but[1] - this.pos[1]) * a;
    // l'eau part quand la buse arrive sur la cible, et se coupe si la souris reste posée
    var eau = !!c && (this.jet > .2 || ec < H * .09 + 20) && (!!this.demo || this.o.tenu || this.t - this.dernier < 9);
    if (eau !== this.arrose) { this.arrose = eau; if (this.o.surArrose) this.o.surArrose(eau); }
    var veut = c || !this.fini ? 1 : 0;                  // tout est propre : elle se retire
    this.on += (veut - this.on) * (1 - Math.exp(-dt * (veut ? 5 : 3)));
    this.jet += ((eau ? 1 : 0) - this.jet) * (1 - Math.exp(-dt * (eau ? 16 : 15)));

    var s = this.sale(this.pos), q = 1 - Math.exp(-dt * 9);
    this.mur += ((s < 0 ? 0 : 1) - this.mur) * q; if (s >= 0) this.sa += (Math.max(0, s) - this.sa) * q;

    // les mains suivent avec un temps de retard, c'est la buse qui mène
    var I = this.pos, bras = H * .75;
    var mx = I[0] + Math.max(-bras, Math.min(bras, W * .55 - I[0] * .60)), my = H + 150 + (I[1] - H * .4) * .12;
    if (!this.main) this.main = [mx, my];
    var am = 1 - Math.exp(-dt * 5.4); this.main[0] += (mx - this.main[0]) * am; this.main[1] += (my - this.main[1]) * am;
    var dx = this.main[0] - I[0], dy = this.main[1] - I[1], L = Math.hypot(dx, dy);
    this.dirL = [-dx / L, -dy / L]; this.lm = L;

    if (this.salir > 0) { this.tSalir -= dt; if (this.tSalir <= 0) this.salir = 0; }
    if (this.front > -.5) { this.front += dt * .62; if (this.front > 1.5) { this.front = -1; this.fin = 0; } }
    if (this.fin < 3) this.fin += dt * 1.5;

    this.simule(dt); this.particules(dt);
    if (++this.img % 14 === 0) this.mesure();
  };

  Lavage.prototype.lie = function (p, noms) {
    var gl = this.gl, src = { uA: this.etat[0].a, uB: this.etat[0].b, uPropre: this.tex[0], uSale: this.tex[1], uMasque: this.tex[2] };
    gl.useProgram(p.p);
    noms.forEach(function (n, i) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, src[n]); gl.uniform1i(p.u[n], i); });
  };

  Lavage.prototype.simule = function (dt) {
    var gl = this.gl, p = this.pSim, n = dt > .022 ? 2 : 1;
    gl.disable(gl.BLEND); gl.bindVertexArray(this.quad); gl.viewport(0, 0, this.sw, this.sh);
    var A = this.pos ? this.versPhoto(this.prec) : [-9, -9], B = this.pos ? this.versPhoto(this.pos) : [-9, -9];
    for (var i = 0; i < n; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.etat[1].f);
      this.lie(p, ['uA', 'uB', 'uSale', 'uPropre', 'uMasque']);
      var a = i / n, b = (i + 1) / n, m = function (k) { return [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k]; };
      gl.uniform4f(p.u.uSeg, m(a)[0], m(a)[1], m(b)[0], m(b)[1]);
      gl.uniform2f(p.u.uPx, 1 / this.sw, 1 / this.sh); gl.uniform2f(p.u.uDir, this.dirL[0], this.dirL[1]);
      gl.uniform1f(p.u.uAsp, this.asp); gl.uniform1f(p.u.uR, this.rayon); gl.uniform1f(p.u.uP, this.jet > .03 ? this.jet : 0);
      gl.uniform1f(p.u.uDt, dt / n); gl.uniform1f(p.u.uT, this.t % 600); gl.uniform1f(p.u.uSalir, this.salir);
      gl.uniform1f(p.u.uFront, this.front);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.etat.reverse();
    }
  };

  Lavage.prototype.mesure = function () {
    var gl = this.gl; gl.disable(gl.BLEND); gl.bindVertexArray(this.quad);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fMes); gl.viewport(0, 0, this.mw, this.mh);
    this.lie(this.pMes, ['uA', 'uMasque']); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, this.mw, this.mh, gl.RGBA, gl.UNSIGNED_BYTE, this.mes);
    // seule la partie visible compte : on ne demande pas de laver hors cadre
    var s = 0, k = 0, x0 = this.off[0], x1 = x0 + this.ech[0], y0 = this.off[1], y1 = y0 + this.ech[1] * (this.o.basUtile || 1);
    for (var y = 0; y < this.mh; y++) for (var x = 0; x < this.mw; x++) {
      var u = (x + .5) / this.mw, w = (y + .5) / this.mh; if (u < x0 || u > x1 || w < y0 || w > y1) continue;
      var i = (y * this.mw + x) * 4; s += this.mes[i]; k += this.mes[i + 1];
    }
    var p = k ? s / k : 0;
    if (Math.abs(p - this.pct) > .002) { this.pct = p; if (this.o.surProgres) this.o.surProgres(p); }
    if (!this.fini && !this.salir && this.front < -.5 && p > (this.o.seuil || .8)) { this.fini = true; this.rincer(); }
    if (this.fini && !this.dit && p > .97) { this.dit = true; if (this.o.surPropre) this.o.surPropre(); }
    if (!this.fini) this.dit = false;
  };

  Lavage.prototype.sale = function (p) { // saleté restante à un point de l'écran, d'après la dernière mesure
    var u = this.versPhoto(p), x = Math.floor(u[0] * this.mw), y = Math.floor(u[1] * this.mh);
    if (x < 0 || y < 0 || x >= this.mw || y >= this.mh) return -1;
    var i = (y * this.mw + x) * 4, m = this.mes[i + 1]; return m < 40 && this.img > 30 ? -1 : 1 - this.mes[i] / Math.max(m, 1);
  };

  // dessous de la benne, là où l'eau goutte (repère photo), et sol à cet endroit
  function rebord(x) { return x < .25 ? .553 + .09 * (x - .1) : .497 - .045 * (x - .3); }
  function sol(x) { return .84 - .20 * Math.max(0, x - .25); }

  Lavage.prototype.particules = function (dt) {
    var pt = this.pt, h = Math.random, br = this.o.brume === undefined ? 1 : this.o.brume, self = this, q = dt * 60;
    var ec = Math.max(.6, Math.min(1.5, this.H / 900)), I = this.pos, R = this.rpx, D = this.dirL;
    function nb(n) { n *= q * br; return Math.floor(n) + (h() < n % 1 ? 1 : 0); }
    function goutte(x, y, vx, vy, vie, t, op, c, g) { if (pt.length < NB) pt.push({ g: 1, x: x, y: y, vx: vx, vy: vy, v: 0, d: vie, s: t, o: op, c: c, r: 0, p: g === undefined ? 1 : g }); }
    function gerbe(x, y, n, sale, f) { // rebond : part dans tous les sens, surtout vers la personne qui lave
      for (var i = 0; i < n; i++) {
        var an = h() * 6.283, v = (180 + 820 * h() * h()) * f * ec;
        goutte(x + (h() - .5) * R * 1.5, y + (h() - .5) * R * .9, Math.cos(an) * v - D[0] * v * .45, Math.sin(an) * v - D[1] * v * .30 - 90 * ec, .16 + .42 * h(), (1.6 + 4.6 * h() * h() * h()) * ec, .30 + .50 * h(), h() < sale * .55 ? .45 + .5 * h() : 0);
      }
    }
    function brume(x, y, n, sale, f) {
      for (var i = 0; i < n && pt.length < NB; i++) pt.push({ g: 0, x: x + (h() - .5) * R * 1.6, y: y + (h() - .5) * R, vx: (h() - .62) * 130 * ec, vy: (-20 - 80 * h()) * ec, v: 0, d: 1.1 + 1.5 * h(), s: R * (1.4 + 1.7 * h()) * f, o: (.13 + .17 * h()) * br, c: Math.max(0, sale) * h(), r: h() * 9, p: 0 });
    }
    var E = this.egout, n = E.length;
    if (this.jet > .4) {
      if (this.mur > .5) {
        var sa = this.sa; gerbe(I[0], I[1], nb(15), sa, 1);
        brume(I[0] - D[0] * R * .5, I[1] - D[1] * R * .5, nb(.75), sa, 1);
        // mottes de boue arrachées
        for (var i = nb(.7 * sa); i > 0 && pt.length < NB; i--) pt.push({ g: 2, x: I[0] + (h() - .5) * R * 1.4, y: I[1] + (h() - .5) * R, vx: (h() - .5) * 520 * ec, vy: (-60 - 300 * h()) * ec, v: 0, d: .5 + .6 * h(), s: (1.6 + 2.6 * h() * h()) * ec, o: .75, c: 1, r: h() * 6, w: (h() - .5) * 16, p: 1 });
        // l'eau descend le flanc et charge le rebord, quelques instants plus tard
        var u = this.versPhoto(I), bd = rebord(u[0]);
        if (u[1] < bd + .02) for (var j = -2; j <= 2; j++) { var cx = Math.floor(u[0] * n) + j; if (cx >= 0 && cx < n) E[cx] = Math.min(1.6, E[cx] + dt * 1.5 * (1 - Math.abs(j) * .28) * (1 - .8 * Math.max(0, bd - u[1]))); }
      } else brume(I[0] + D[0] * 80, I[1] + D[1] * 80, nb(.35), 0, 1.2);
    }
    for (var e = 0; e < n; e++) if (E[e] > .02) {
      E[e] *= Math.exp(-dt * .75);
      for (var g2 = nb(E[e] * 1.0); g2 > 0; g2--) { var x = (e + h()) / n, p0 = this.versEcran([x, rebord(x) + h() * .006]); if (x > .07 && x < .95) goutte(p0[0], p0[1], (h() - .5) * 14, 60 * h(), 1.2, (1.3 + 1.5 * h()) * ec, .35 + .35 * h(), h() < .55 ? .35 + .4 * h() : 0, 1); pt.length && (pt[pt.length - 1].z = this.versEcran([x, sol(x)])[1]); }
    }
    if (this.front > -.1 && this.front < 1.05) for (var f = 0; f < 3; f++) { var z = this.versEcran([this.front, .12 + .5 * h()]); brume(z[0], z[1], 1, 0, 1.6); gerbe(z[0], z[1], 5, 0, .8); }
    // buse fermée : elle s'égoutte encore un peu
    if (this.jet > .4) this.goutteA = this.t; else if (this.buse && this.t - (this.goutteA || -9) < 5 && h() < dt * 3) goutte(this.buse[0], this.buse[1], 0, 10, .9, 4.5 * ec, .8, 0);

    for (var k = pt.length - 1; k >= 0; k--) {
      var p = pt[k]; p.v += dt;
      if (p.z && p.y > p.z) { if (h() < .7) { var zz = p.y; for (var m = 0; m < 2; m++) goutte(p.x, zz, (h() - .5) * 150 * ec, (-60 - 110 * h()) * ec, .16 + .1 * h(), 2.2 * ec, .5, p.c); } p.v = p.d + 1; }
      if (p.v > p.d) { pt[k] = pt[pt.length - 1]; pt.pop(); continue; }
      if (p.g) { p.vy += 1500 * ec * dt; p.vx *= 1 - (p.g === 1 ? 1.6 : .5) * dt; if (p.w) p.r += p.w * dt; } else { p.vx *= 1 - .8 * dt; p.vy *= 1 - .7 * dt; p.s += p.s * .55 * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
  };

  Lavage.prototype.dessine = function () {
    var gl = this.gl, w = this.toile.width, h = this.toile.height, p = this.pVue;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.bindVertexArray(this.quad);
    this.lie(p, ['uA', 'uB', 'uSale', 'uPropre', 'uMasque']);
    gl.uniform2f(p.u.uOff, this.off[0], this.off[1]); gl.uniform2f(p.u.uEch, this.ech[0], this.ech[1]);
    gl.uniform1f(p.u.uAsp, this.asp); gl.uniform1f(p.u.uT, this.t % 600); gl.uniform1f(p.u.uFin, this.fin); gl.uniform1f(p.u.uVoile, this.o.voile || 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // particules : la brume derrière la lance, les gouttes devant
    var pt = this.pt, n = pt.length, D = this.donnees, k = 0, dpr = this.dpr, nb = 0;
    for (var g = 0; g < 2; g++) for (var i = 0; i < n; i++) {
      var q = pt[i]; if ((q.g > 0) !== (g > 0)) continue; if (!g) nb++;
      var a = q.v / q.d, vv = Math.hypot(q.vx, q.vy);
      D[k++] = q.x * dpr; D[k++] = q.y * dpr; D[k++] = Math.min(400, (q.g === 1 ? q.s * (1.2 + vv / 210) : q.g ? q.s : q.s * 2) * dpr);
      D[k++] = q.g === 1 ? Math.atan2(q.vy, q.vx) : q.r;
      D[k++] = q.o * (g ? Math.min(1, (1 - a) * 2.4) : Math.min(1, a * 5) * (1 - a) * (1 - a)); D[k++] = q.g; D[k++] = q.c; D[k++] = 0;
    }
    if (n) { gl.bindBuffer(gl.ARRAY_BUFFER, this.bufPt); gl.bufferSubData(gl.ARRAY_BUFFER, 0, D, 0, k); }
    var moi = this;
    function points(de, nn) { if (!nn) return; gl.useProgram(moi.pPt.p); gl.uniform2f(moi.pPt.u.uRes, w, h); gl.bindVertexArray(moi.vaoPt); gl.drawArrays(gl.POINTS, de, nn); }
    points(0, nb);

    if (this.pos && this.on > .01) {
      var j = this.pJet, I = this.pos, W = this.W, H = this.H, po = this.o.photos.pose, dir = this.dirL;
      var lg = Math.max(820, Math.min(2300, H * 1.72));               // longueur de la lance à l'écran
      var retrait = Math.pow(1 - this.on, 1.4) * H * .9;
      var tr = this.t * 60, sec = this.calme ? 0 : this.jet * .8, bx = Math.sin(tr * .9) * sec, by = Math.cos(tr * 1.13) * sec; // recul de la lance
      var ln = Math.min(this.lm * .42, 54 + H * .15), N = [I[0] - dir[0] * ln + bx, I[1] - dir[1] * ln + by + retrait], e = lg / po.w;
      this.buse = N;
      gl.useProgram(j.p); gl.bindVertexArray(this.quad);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex[3]); gl.uniform1i(j.u.uTexL, 0);
      gl.uniform4f(j.u.uPose, po.x, po.y, po.ax, po.ay); gl.uniform2f(j.u.uTaille, po.w, po.h);
      gl.uniform2f(j.u.uRes, W, H); gl.uniform2f(j.u.uI, I[0], I[1] + retrait); gl.uniform2f(j.u.uN, N[0], N[1]);
      gl.uniform1f(j.u.uOn, this.on); gl.uniform1f(j.u.uJet, this.jet); gl.uniform1f(j.u.uR, this.rpx);
      gl.uniform1f(j.u.uSa, this.sa); gl.uniform1f(j.u.uMur, this.mur);
      gl.uniform1f(j.u.uT, this.t % 60); gl.uniform1f(j.u.uEchL, e); gl.uniform1f(j.u.uLance, this.o.lance === false ? 0 : 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    points(nb, n - nb);
    gl.bindVertexArray(null);
  };

  window.Lavage = Lavage;
})();
