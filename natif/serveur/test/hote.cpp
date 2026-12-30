// Runs the server on a computer: c++ -std=c++17 test/hote.cpp kepler/Serveur.cpp -o hote && ./hote 47900
#include "../kepler/Serveur.h"

#include <cstdio>
#include <cstdlib>
#include <string>
#include <thread>

int main(int argc, char** argv) {
  const std::string failed = serveur::start(argc > 2 ? argv[2] : "127.0.0.1", argc > 1 ? std::atoi(argv[1]) : 47900, [](const std::string& request) {
    const uint64_t id = std::strtoull(request.c_str() + 6, nullptr, 10);
    if (request.find("\"path\":\"/muet\"") != std::string::npos) return;
    std::thread([id, request] { serveur::reply(id, 200, "application/json", request); }).detach();
  });
  std::printf("%s %s\n", failed.empty() ? "ouvert" : failed.c_str(), serveur::addresses().c_str());
  std::fflush(stdout);
  if (!failed.empty()) return 1;
  std::getchar();
  serveur::stop();
  std::puts("ferme");
}
