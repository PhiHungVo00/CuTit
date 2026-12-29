// Fixture-only runner for the same portable raster used by the iOS bridge.
// Input assets are decoded RGBA of the checked-in WebP, not user photos.
#include "../../ios/BeCuTit/CuTitChibiRaster.hpp"
#include <fstream>
#include <iostream>
#include <unordered_map>

namespace raster=cutit::avatar;
int main(int argc,char** argv){
  if(argc<5){std::cerr<<"usage: portable <rgba asset root> <output dir> <opaque|preview> <recipes...>\n";return 2;}
  try{
    std::unordered_map<std::string,raster::Image> cache;
    auto load=[&](const std::string& name){
      auto it=cache.find(name);if(it!=cache.end())return it->second;
      std::ifstream f(std::string(argv[1])+"/"+name+".rgba",std::ios::binary);
      int width=0,height=0;f.read(reinterpret_cast<char*>(&width),4);f.read(reinterpret_cast<char*>(&height),4);
      if(!f)throw std::runtime_error("missing asset: "+name);
      raster::Image image(width,height);
      f.read(reinterpret_cast<char*>(image.pixels.data()),image.pixels.size()*sizeof(raster::Pixel));
      if(!f||f.peek()!=std::ifstream::traits_type::eof())throw std::runtime_error("asset byte length");
      cache.emplace(name,image);return image;
    };
    const bool opaque=std::string(argv[3])=="opaque";
    for(int k=4;k<argc;k++){
      auto image=raster::render(argv[k],opaque,load);
      std::ofstream f(std::string(argv[2])+"/"+argv[k]+".rgba",std::ios::binary);
      f.write(reinterpret_cast<const char*>(image.pixels.data()),image.pixels.size()*sizeof(raster::Pixel));
      if(!f)throw std::runtime_error("output failed");
    }
  }catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}
}
