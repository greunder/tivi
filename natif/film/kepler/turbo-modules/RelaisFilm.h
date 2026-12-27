#pragma once
#include "generated/RelaisFilmSpec.h"

namespace RelaisFilmTurboModule {

class RelaisFilm : public RelaisFilmSpec {
public:
  RelaisFilm();
  ~RelaisFilm() noexcept;

  std::string open(std::string url, std::string headers) override;
  void close() override;
  std::string status() override;
};

} // namespace RelaisFilmTurboModule
