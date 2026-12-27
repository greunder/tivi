#include "RelaisFilm.h"

#include "../Film.h"

namespace RelaisFilmTurboModule {

RelaisFilm::RelaisFilm() {}
RelaisFilm::~RelaisFilm() noexcept { film::close(); }

std::string RelaisFilm::open(std::string url, std::string headers) { return film::open(url, headers); }

void RelaisFilm::close() { film::close(); }

std::string RelaisFilm::status() { return film::status(); }

} // namespace RelaisFilmTurboModule
