// The server of the stick on a computer, for outils/essais/passerelle-cle.mjs. Says each request on a line of
// JSON; is told "id status size type\n" followed by the body, or "stop".
#include "../kepler/Serveur.h"

#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <mutex>
#include <sstream>
#include <string>

int main(int argc, char** argv) {
  static std::mutex out;
  const std::string failed = serveur::start(argc > 2 ? argv[2] : "127.0.0.1", argc > 1 ? std::atoi(argv[1]) : 47810, [](const std::string& request) {
    const std::lock_guard<std::mutex> lock(out);
    std::cout << request << std::endl;
  });
  {
    const std::lock_guard<std::mutex> lock(out);
    std::cout << "{\"failed\":\"" << failed << "\",\"addresses\":\"" << serveur::addresses() << "\"}" << std::endl;
  }
  if (!failed.empty()) return 1;
  std::string line;
  while (std::getline(std::cin, line) && line != "stop") {
    std::istringstream words(line);
    uint64_t id;
    int status;
    size_t size;
    std::string type;
    words >> id >> status >> size >> std::ws;
    std::getline(words, type);
    std::string body(size, '\0');
    std::cin.read(&body[0], static_cast<std::streamsize>(size));
    serveur::reply(id, status, type, body);
  }
  serveur::stop();
}
