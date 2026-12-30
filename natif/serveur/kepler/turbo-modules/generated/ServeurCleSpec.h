#pragma once

#include <Kepler/turbomodule/Callback.h>
#include <Kepler/turbomodule/KeplerTurboModule.h>

#include <string>

namespace ServeurCleTurboModule {

class ServeurCleSpec : public com::amazon::kepler::turbomodule::KeplerTurboModule {
protected:
  ServeurCleSpec();
  virtual ~ServeurCleSpec() = 0;

public:
  void aggregateMethods(com::amazon::kepler::turbomodule::MethodAggregator<KeplerTurboModule>& methodAggregator) const noexcept override;

  virtual std::string start(std::string address, double port, com::amazon::kepler::turbomodule::Callback onRequest) = 0;
  virtual void reply(double id, double status, std::string type, std::string body) = 0;
  virtual void stop() = 0;
  virtual std::string addresses() = 0;
  virtual std::string status() = 0;
};

} // namespace ServeurCleTurboModule
