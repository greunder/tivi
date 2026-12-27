#include "RelaisFilmSpec.h"

using namespace com::amazon::kepler::turbomodule;

namespace RelaisFilmTurboModule {

RelaisFilmSpec::RelaisFilmSpec() : KeplerTurboModule("RelaisFilm") {}

RelaisFilmSpec::~RelaisFilmSpec() = default;

void RelaisFilmSpec::aggregateMethods(MethodAggregator<KeplerTurboModule>& methodAggregator) const noexcept {
  methodAggregator.addMethod("open", &RelaisFilmSpec::open);
  methodAggregator.addMethod("close", &RelaisFilmSpec::close);
  methodAggregator.addMethod("status", &RelaisFilmSpec::status);
}

} // namespace RelaisFilmTurboModule
