#include "ServeurCle.h"

#include "../Serveur.h"

using com::amazon::kepler::turbomodule::Callback;

namespace ServeurCleTurboModule {

ServeurCle::ServeurCle() {}
ServeurCle::~ServeurCle() noexcept { serveur::stop(); }

std::string ServeurCle::start(std::string address, double port, Callback onRequest) {
  return serveur::start(address, static_cast<int>(port), [onRequest](const std::string& request) mutable {
    onRequest.invoke(request);
  });
}

void ServeurCle::reply(double id, double status, std::string type, std::string body) {
  serveur::reply(static_cast<uint64_t>(id), static_cast<int>(status), type, body);
}

void ServeurCle::stop() { serveur::stop(); }

std::string ServeurCle::addresses() { return serveur::addresses(); }

std::string ServeurCle::status() { return serveur::status(); }

} // namespace ServeurCleTurboModule
