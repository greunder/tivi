#pragma once

#include <cstdint>
#include <functional>
#include <string>

/** A small HTTP server for the home network. It knows nothing of Vega, so it is also tested on a computer. */
namespace serveur {

/** Called on a thread of the server with {"id","method","path","from","headers","body"}. */
using OnRequest = std::function<void(const std::string& request)>;

/** Opens `port` on one address of this device, for the devices of the same network. "" when open, else why not. */
std::string start(const std::string& address, int port, OnRequest onRequest);
void reply(uint64_t id, int status, const std::string& type, const std::string& body);
void stop();
std::string addresses();
std::string status();

} // namespace serveur
