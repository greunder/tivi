#pragma once
#include "generated/ServeurCleSpec.h"

namespace ServeurCleTurboModule {

class ServeurCle : public ServeurCleSpec {
public:
  ServeurCle();
  ~ServeurCle() noexcept;

  std::string start(std::string address, double port, com::amazon::kepler::turbomodule::Callback onRequest) override;
  void reply(double id, double status, std::string type, std::string body) override;
  void stop() override;
  std::string addresses() override;
  std::string status() override;
};

} // namespace ServeurCleTurboModule
