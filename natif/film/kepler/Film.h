#pragma once

#include <string>

/**
 * Hands a film to the page, from a server that lets no page read it. Only this device can ask, only for a film the app
 * has opened, under an address nobody can guess; one connection at a time goes to the provider. It knows nothing of
 * Vega, so it is also tested on a computer.
 */
namespace film {

/** The address the page reads `url` at; "" when it cannot be served. `headers` has one "Name: value" on each line. */
std::string open(const std::string& url, const std::string& headers);
/** Ends the connection to the provider and forgets the film. */
void close();
/** Of the film being read, as JSON: never its address. */
std::string status();

} // namespace film
