#pragma once

#include <Kepler/turbomodule/KeplerTurboModule.h>

#include <string>

namespace RelaisFilmTurboModule {

class RelaisFilmSpec : public com::amazon::kepler::turbomodule::KeplerTurboModule {
protected:
  RelaisFilmSpec();
  virtual ~RelaisFilmSpec() = 0;

public:
  void aggregateMethods(com::amazon::kepler::turbomodule::MethodAggregator<KeplerTurboModule>& methodAggregator) const noexcept override;

  virtual std::string open(std::string url, std::string headers) = 0;
  virtual void close() = 0;
  virtual std::string status() = 0;
};

} // namespace RelaisFilmTurboModule
