#include "ServeurCleSpec.h"

using namespace com::amazon::kepler::turbomodule;

namespace ServeurCleTurboModule {

ServeurCleSpec::ServeurCleSpec() : KeplerTurboModule("ServeurCle") {}

ServeurCleSpec::~ServeurCleSpec() = default;

void ServeurCleSpec::aggregateMethods(MethodAggregator<KeplerTurboModule>& methodAggregator) const noexcept {
  methodAggregator.addMethod("start", &ServeurCleSpec::start);
  methodAggregator.addMethod("reply", &ServeurCleSpec::reply);
  methodAggregator.addMethod("stop", &ServeurCleSpec::stop);
  methodAggregator.addMethod("addresses", &ServeurCleSpec::addresses);
  methodAggregator.addMethod("status", &ServeurCleSpec::status);
}

} // namespace ServeurCleTurboModule
