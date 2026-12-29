#pragma once

// The exact approved Bé Cu Tít recipe from Web chibiArt/rasterLayers and Android
// ChibiAvatarModule. This renderer consumes only the shared bundled raster assets;
// it has no network, user files, platform UI, or app/session dependencies.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

namespace cutit::avatar {
constexpr int Size = 256;
constexpr int MaxBytes = 36 * 1024;
struct Pixel { uint8_t r = 0, g = 0, b = 0, a = 0; };
static_assert(sizeof(Pixel) == 4, "RGBA bytes");
struct Image {
  int w, h;
  std::vector<Pixel> pixels;
  Image(int width = Size, int height = Size) : w(width), h(height), pixels(count(width, height)) {}
  Pixel& at(int x, int y) { return pixels[y * w + x]; }
  const Pixel& at(int x, int y) const { return pixels[y * w + x]; }
 private:
  static size_t count(int w, int h) {
    if (w < 1 || h < 1 || w > 2048 || h > 2048) throw std::runtime_error("avatar_asset_dimensions");
    return static_cast<size_t>(w) * h;
  }
};
using Loader = std::function<Image(const std::string&)>;
using Box = std::array<double, 4>;
using Mask = std::function<double(int, int)>;
inline double clamp(double x) { return std::max(0.0, std::min(1.0, x)); }
inline uint8_t byte(double n) { return static_cast<uint8_t>(std::max(0.0, std::min(255.0, std::round(n)))); }

inline void blend(Pixel& dst, Pixel src, double coverage = 1.0) {
  const double sa = src.a / 255.0 * clamp(coverage);
  if (sa <= 0) return;
  const double da = dst.a / 255.0;
  const double ra = sa + da * (1 - sa);
  if (ra <= 0) { dst = {}; return; }
  const double rest = da * (1 - sa);
  dst = {byte((src.r * sa + dst.r * rest) / ra),
         byte((src.g * sa + dst.g * rest) / ra),
         byte((src.b * sa + dst.b * rest) / ra), byte(ra * 255)};
}

// Interpolate premultiplied components to avoid color fringe on transparent assets.
inline Pixel sample(const Image& src, double x, double y, int sx, int sy, int sw, int sh) {
  int x0 = static_cast<int>(std::floor(x)), y0 = static_cast<int>(std::floor(y));
  const double dx = x - x0, dy = y - y0;
  const double weights[4] = {(1-dx)*(1-dy), dx*(1-dy), (1-dx)*dy, dx*dy};
  const int xx[4] = {x0, x0+1, x0, x0+1}, yy[4] = {y0, y0, y0+1, y0+1};
  double a=0,r=0,g=0,b=0;
  for (int i=0;i<4;i++) {
    const auto& p = src.at(std::clamp(xx[i],sx,sx+sw-1), std::clamp(yy[i],sy,sy+sh-1));
    const double w = weights[i] * p.a;
    a += w; r += w*p.r; g += w*p.g; b += w*p.b;
  }
  return a > 0 ? Pixel{byte(r/a),byte(g/a),byte(b/a),byte(a)} : Pixel{};
}

inline void draw(Image& dst, const Image& src, int sx, int sy, int sw, int sh,
                 double dx, double dy, double dw, double dh, const Mask& mask = {}) {
  if (sw <= 0 || sh <= 0 || sx < 0 || sy < 0 || sx+sw > src.w || sy+sh > src.h || dw <= 0 || dh <= 0)
    throw std::runtime_error("avatar_asset_bounds");
  for (int y=std::max(0,(int)std::floor(dy)); y<std::min(dst.h,(int)std::ceil(dy+dh)); y++) {
    for (int x=std::max(0,(int)std::floor(dx)); x<std::min(dst.w,(int)std::ceil(dx+dw)); x++) {
      double cov = std::max(0.0,std::min(double(x+1),dx+dw)-std::max(double(x),dx)) *
                   std::max(0.0,std::min(double(y+1),dy+dh)-std::max(double(y),dy));
      if (mask) cov *= mask(x,y);
      if (cov <= 0) continue;
      Pixel p = sample(src, sx+(x+.5-dx)*sw/dw-.5, sy+(y+.5-dy)*sh/dh-.5,sx,sy,sw,sh);
      blend(dst.at(x,y),p,cov);
    }
  }
}
inline void draw(Image& dst,const Image& src,double x=0,double y=0,double w=Size,double h=Size,const Mask& mask={}) {
  draw(dst,src,0,0,src.w,src.h,x,y,w,h,mask);
}
inline Image scaled(const Image& src) { Image out; draw(out,src); return out; }

struct Plan { std::string art,shortHair,face,outfit,accessory; bool legacy,hat,snug,scarf,glasses; int backdrop; };
inline Plan parse(const std::string& code) {
  constexpr char max[] = "73423111";
  if (code.size()!=8) throw std::runtime_error("invalid_chibi");
  for(size_t i=0;i<8;i++) if(code[i]<'0'||code[i]>max[i]) throw std::runtime_error("invalid_chibi");
  const std::string shorts[]={"","side","straight","wave","","","",""};
  const std::string bares[]={"bare","bare","bare","bare","bob","long","pony","braids"};
  const std::string faces[]={"smile","wink","laugh","wonder"};
  const std::string outfits[]={"","green","indigo","ochre","blouse"};
  const std::string accessories[]={"","bow","flower"};
  int hair=code[0]-'0',face=code[1]-'0',outfit=code[2]-'0',accessory=code[3]-'0';
  bool hat=code[5]=='1',scarf=code[6]=='1',glasses=code[7]=='1';
  bool legacy=hair<4&&hat&&scarf&&outfit!=4;
  std::string art=legacy ? (!shorts[hair].empty()?shorts[hair]:!accessories[accessory].empty()?accessories[accessory]:
    glasses?"glasses":!outfits[outfit].empty()?outfits[outfit]:"original") : bares[hair];
  return {art,legacy?"":shorts[hair],faces[face],art==outfits[outfit]?"":outfits[outfit],
          art==accessories[accessory]?"":accessories[accessory],legacy,hat,hair>=4,scarf,
          glasses&&(art!="glasses"||face!=0),code[4]-'0'};
}
inline std::string rasterName(const std::string& name) {
  const std::array<std::pair<const char*,const char*>,13> names={{{"side","hair"},{"straight","hair-straight"},{"wave","hair-wave"},
    {"bare","bare-bare"},{"bob","bare-bob"},{"long","bare-long"},{"pony","bare-pony"},{"braids","bare-braids"},
    {"indigo","outfit-indigo"},{"ochre","outfit-gold"},{"bow","accessory-bow"},{"flower","accessory-flower"},{"green","green"}}};
  for(auto& x:names) if(name==x.first)return x.second;
  return name;
}
inline std::string artFile(const std::string& name) {
  if(name=="hat") return "bare-hat.webp";
  if(name=="blouse") return "bare-blouse.webp";
  if(name=="pony") return "layers/bare-pony.webp";
  return rasterName(name)+".webp";
}
inline void faceLayers(Image& dst,const Image& atlas,const std::string& face) {
  std::array<int,3> expr{1,2,3};
  if(face=="wink")expr={1,5,3}; else if(face=="laugh")expr={6,7,3}; else if(face=="wonder")expr={1,2,8};
  for(int tile:{0,4,expr[0],expr[1],expr[2]}) draw(dst,atlas,tile*128,0,128,90,64,114,128,90);
}
inline double fabric(Pixel p) {
  return std::min({clamp((p.r-78.)/48),clamp((p.r-p.g-9.)/17),clamp((p.g-p.b-3.)/13),clamp((236.-p.r)/30)});
}
inline void blendPatch(Image& dst,const Image& image,Box b,bool hat) {
  Image patch=scaled(image);
  for(int y=0;y<Size;y++)for(int x=0;x<Size;x++){
    auto& p=patch.at(x,y);const auto under=dst.at(x,y);
    double d=hat?std::min({x-b[0]*Size,y-b[1]*Size,b[2]*Size-x,b[3]*Size-y}):y-b[1]*Size;
    double t=hat?std::min({(under.r-162.)/26,(under.r-under.g-12.)/16,(under.g-under.b-8.)/16,under.a/255.}):1;
    p.a=byte(p.a*std::max(0.0,std::min({d/2,t,1.0})));
  }
  draw(dst,patch);
}
inline void dye(Image& dst,const std::array<int,3>& tint) {
  for(int y=static_cast<int>(std::ceil(.809*Size));y<.982*Size;y++)
    for(int x=static_cast<int>(std::ceil(.255*Size));x<.748*Size;x++){
      auto& p=dst.at(x,y); if(!p.a)continue; const double f=fabric(p);
      p.r=byte(p.r+tint[0]*f);p.g=byte(p.g+tint[1]*f);p.b=byte(p.b+tint[2]*f);
    }
}
using Opacity=std::function<double(double,double,Pixel,Pixel)>;
inline void overlay(Image& dst,const Image& image,Box b,const Opacity& opacity,double offsetY=0) {
  Image src=scaled(image),out;
  const int offset=static_cast<int>(std::round(offsetY*Size));
  const double x0=b[0]*Size,y0=b[1]*Size,x1=b[2]*Size,y1=b[3]*Size;
  for(int y=std::max(0,(int)std::ceil(y0));y<y1&&y+offset<Size;y++){
    if(y+offset<0)continue;
    for(int x=std::max(0,(int)std::ceil(x0));x<x1&&x<Size;x++){
      Pixel p=src.at(x,y); const Pixel u=dst.at(x,y+offset);
      double f=clamp(std::min({x-x0,y-y0,x1-x,y1-y})/1.5)*clamp(opacity(x/double(Size),(y+offset)/double(Size),p,u));
      p.a=byte(p.a*f);out.at(x,y+offset)=p;
    }
  }
  draw(dst,out);
}
inline void blouse(Image& dst,const Image& src) {
  overlay(dst,src,{.265,.808,.745,.977},[](double,double y,Pixel,Pixel u){
    return std::max(fabric(u), y<.875?clamp((u.r-189.)/42)*clamp((u.r-u.g-13.)/18)*.85:0);
  });
}
inline void scarf(Image& dst,const Image& src) {
  overlay(dst,src,{.303,.802,.704,.966},[](double x,double y,Pixel t,Pixel u){
    const double spread=std::max({t.r,t.g,t.b})-std::min({t.r,t.g,t.b});
    const double d=y-.80;
    const bool left=x>=.403-d*.52&&x<=.459-d*.23,right=x>=.547+d*.24&&x<=.597+d*.51;
    const double cloth=std::max(fabric(u),clamp((u.r-112.)/41)*clamp((u.r-u.b-10.)/20));
    return left||right?clamp((36-spread)/17)*cloth:0;
  });
}
inline Box decorationBox(bool flower) {return flower?Box{.614,.172,.777,.303}:Box{.669,.187,.843,.361};}
inline double pigment(bool flower,Pixel p){
  const double pink=clamp((p.r-p.g-(flower?32.:43.))/13)*clamp(((flower?46.:35.)-p.g+p.b)/21);
  const double leaf=flower?clamp((p.g-p.r+8.)/16)*clamp((p.g-p.b-7.)/17):0;
  return std::max(pink,leaf);
}
inline void hairDecoration(Image& dst,const Image& src,bool flower){
  overlay(dst,src,decorationBox(flower),[flower](double,double,Pixel t,Pixel u){
    return pigment(flower,t)*clamp((120.-std::max({u.r,u.g,u.b}))/40);
  },.12);
}

// Fixed paths are the already approved Web raster masks/frames, not generated art.
struct Point { double x,y; };
inline std::vector<Point> cubic(Point p,Point a,Point b,Point end,int count=64){
  std::vector<Point> out;out.reserve(count+1);
  for(int i=0;i<=count;i++){
    double t=double(i)/count,u=1-t;
    out.push_back({u*u*u*p.x+3*u*u*t*a.x+3*u*t*t*b.x+t*t*t*end.x,
                   u*u*u*p.y+3*u*u*t*a.y+3*u*t*t*b.y+t*t*t*end.y});
  }
  return out;
}
inline void append(std::vector<Point>& a,const std::vector<Point>& b){a.insert(a.end(),b.begin()+1,b.end());}
inline double dist2(Point p,Point a,Point b){
  double dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy;
  double t=l>0?clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/l):0;
  double x=p.x-a.x-t*dx,y=p.y-a.y-t*dy;return x*x+y*y;
}
inline bool nearStroke(Point p,const std::vector<Point>& path,double radius){
  const double r2=radius*radius;
  for(size_t i=1;i<path.size();i++){
    auto a=path[i-1],b=path[i];
    if(p.x<std::min(a.x,b.x)-radius||p.x>std::max(a.x,b.x)+radius||
       p.y<std::min(a.y,b.y)-radius||p.y>std::max(a.y,b.y)+radius)continue;
    if(dist2(p,a,b)<=r2)return true;
  }
  return false;
}
inline double coverage(int x,int y,const std::function<bool(Point)>& hit){
  int n=0;constexpr int N=4;
  for(int i=0;i<N;i++)for(int j=0;j<N;j++)if(hit({x+(i+.5)/N,y+(j+.5)/N}))n++;
  return double(n)/(N*N);
}
inline double hatX(bool snug){return snug?.035*Size:0;}
inline double hatY(bool snug){return snug?.064*Size:0;}
inline double hatS(bool snug){return snug?.93*Size:Size;}
inline void hatRear(Image& dst,const Image& src,bool snug){draw(dst,src,hatX(snug),hatY(snug),hatS(snug),hatS(snug));}
inline void hatShadow(Image& dst){
  auto p=cubic({.14,.413},{.32,.313},{.449,.307},{.505,.317});
  append(p,cubic({.505,.317},{.655,.314},{.788,.389},{.86,.427}));
  for(auto& v:p){v={hatX(true)+v.x*hatS(true),hatY(true)+v.y*hatS(true)};}
  std::vector<double> mask(Size*Size),tmp(Size*Size);
  for(int y=70;y<129;y++)for(int x=28;x<225;x++)
    mask[y*Size+x]=coverage(x,y,[&](Point q){return nearStroke(q,p,.025*hatS(true)/2);});
  const double kernel[]={.004433,.054006,.242036,.39905,.242036,.054006,.004433};
  for(int y=0;y<Size;y++)for(int x=0;x<Size;x++)
    for(int k=-3;k<=3;k++) if(x+k>=0&&x+k<Size)tmp[y*Size+x]+=mask[y*Size+x+k]*kernel[k+3];
  for(int y=0;y<Size;y++)for(int x=0;x<Size;x++){
    double blur=0;for(int k=-3;k<=3;k++)if(y+k>=0&&y+k<Size)blur+=tmp[(y+k)*Size+x]*kernel[k+3];
    auto& u=dst.at(x,y);
    const double dark=clamp((138.-std::max({u.r,u.g,u.b}))/48);
    blend(u,{52,33,26,byte(255*.29*blur*dark*u.a/255.)});
  }
}
inline void hatLayer(Image& dst,const Image& src,bool snug){
  if(snug)hatShadow(dst);
  auto edge=cubic({0,.519},{.147,.381},{.32,.291},{.505,.299});
  append(edge,cubic({.505,.299},{.680,.301},{.859,.403},{1,.518}));
  auto inside=[&](Point p){
    const double x=(p.x-hatX(snug))/hatS(snug),y=(p.y-hatY(snug))/hatS(snug);
    if(x<0||x>1||y<0)return false;
    auto i=std::lower_bound(edge.begin(),edge.end(),x,[](Point q,double v){return q.x<v;});
    if(i==edge.begin())return y<=i->y;
    if(i==edge.end())return y<=edge.back().y;
    auto a=*(i-1),b=*i;
    return y<=a.y+(b.y-a.y)*(x-a.x)/(b.x-a.x);
  };
  draw(dst,src,hatX(snug),hatY(snug),hatS(snug),hatS(snug),
       [&](int x,int y){return coverage(x,y,inside);});
}
inline void snugDecoration(Image& dst,const Image& src,bool flower){
  Image prop;overlay(prop,src,decorationBox(flower),[flower](double,double,Pixel p,Pixel){return pigment(flower,p);});
  hatRear(dst,prop,true);
}
inline std::vector<Point> ellipse(double x,double y,double rx,double ry) {
  std::vector<Point> out;constexpr double Pi=3.14159265358979323846;
  for(int i=0;i<=120;i++){double a=i*2*Pi/120;out.push_back({(x+rx*std::cos(a))*Size,(y+ry*std::sin(a))*Size});}
  return out;
}
inline void frames(Image& dst){
  const auto l=ellipse(.369,.606,.09,.087),r=ellipse(.623,.606,.088,.087);
  auto b=cubic({.458,.606},{.482,.583},{.514,.584},{.535,.606},40);
  for(auto& p:b){p.x*=Size;p.y*=Size;}
  const double radius=.0058*Size/2;
  for(int y=130;y<180;y++)for(int x=69;x<185;x++){
    const auto cov=coverage(x,y,[&](Point p){return nearStroke(p,l,radius)||nearStroke(p,r,radius)||nearStroke(p,b,radius);});
    blend(dst.at(x,y),{86,52,33,255},cov);
  }
}

inline Image render(const std::string& code,bool opaque,const Loader& load){
  const Plan plan=parse(code);
  const std::string art=plan.art=="glasses"&&plan.face!="smile"?"original":plan.art;
  const std::string raster=plan.shortHair.empty()?rasterName(art):"bare-"+rasterName(plan.shortHair);
  Image dst;
  if(!plan.legacy&&plan.hat)hatRear(dst,load(artFile("hat")),plan.snug);
  draw(dst,load(plan.shortHair.empty()?artFile(art):"layers/"+raster+".webp"));
  if(art!="glasses")faceLayers(dst,load("layers/"+raster+"-face.webp"),plan.face);
  if(plan.legacy){
    if(!plan.outfit.empty())blendPatch(dst,load(artFile(plan.outfit)),{0,.803,1,1},false);
  }else{
    if(plan.outfit=="blouse")blouse(dst,load(artFile(plan.outfit)));
    else if(plan.outfit=="green")dye(dst,{-37,17,-3});
    else if(plan.outfit=="indigo")dye(dst,{-90,-18,48});
    else if(plan.outfit=="ochre")dye(dst,{45,36,-8});
    if(plan.scarf)scarf(dst,load(artFile("original")));
    if(plan.hat)hatLayer(dst,load(artFile("hat")),plan.snug);
  }
  if(!plan.accessory.empty()){
    auto src=load(artFile(plan.accessory));const bool flower=plan.accessory=="flower";
    if(plan.hat&&plan.snug)snugDecoration(dst,src,flower);
    else if(plan.hat)blendPatch(dst,src,flower?Box{.604,.166,.79,.31}:Box{.653,.188,.865,.371},true);
    else hairDecoration(dst,src,flower);
  }
  if(plan.glasses)frames(dst);
  if(!opaque&&plan.hat)return dst;
  Image result;
  if(opaque){
    constexpr Pixel colors[]={{230,238,224,255},{250,236,212,255},{236,232,243,255},{224,237,244,255}};
    std::fill(result.pixels.begin(),result.pixels.end(),colors[plan.backdrop]);
  }
  draw(result,dst,0,plan.hat?0:-std::round(.075*Size));
  return result;
}
} // namespace cutit::avatar
