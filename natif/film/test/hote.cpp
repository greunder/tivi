// The relay on a computer, for outils/essais: "open <url>", "close" or "status" on a line, one line back.
#include "../kepler/Film.h"

#include <iostream>
#include <string>

int main() {
  std::string line;
  while (std::getline(std::cin, line)) {
    std::string said;
    if (line.rfind("open ", 0) == 0) said = film::open(line.substr(5), "User-Agent: tivi");
    else if (line == "close") film::close();
    else said = film::status();
    std::cout << said << std::endl;
  }
}
