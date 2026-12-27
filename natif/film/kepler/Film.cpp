#include "Film.h"

#include <arpa/inet.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <sys/socket.h>
#include <unistd.h>

#include <algorithm>
#include <cerrno>
#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <mutex>
#include <sstream>
#include <thread>
#include <vector>

#ifndef MSG_NOSIGNAL
#define MSG_NOSIGNAL 0
#endif

namespace film {
namespace {

using Clock = std::chrono::steady_clock;
using Headers = std::map<std::string, std::string>;

constexpr size_t kMaxHead = 32 * 1024;
constexpr size_t kPiece = 128 * 1024;
constexpr int kMaxClients = 6;
constexpr int kConnectMs = 10000;
/** A provider that sends nothing for this long is given up: the page then asks again. */
constexpr int kSilenceMs = 20000;
constexpr int kMaxHops = 5;
/** How often a wait looks whether it is still wanted. */
constexpr int kSliceMs = 100;

struct Film {
  std::string token, url, headers;
  /** Where the provider sent us last time: a jump in the film does not go the long way again. */
  std::string place;
  /** The provider itself is a device of the home. */
  bool inside = false;
};

struct State {
  std::mutex mutex;
  std::condition_variable quiet;
  Film film;
  int port = 0;
  int clients = 0;
  /** The request that may speak to the provider; a newer one ends the others. */
  uint64_t turn = 0;
  int upstream = 0;
  uint64_t connections = 0;
  uint64_t bytes = 0;
  int lastStatus = 0;
  long firstByteMs = 0;
  std::string failure;
};

/** Never destroyed: a client thread may still end while the process exits. */
State& state() {
  static State* const it = new State();
  return *it;
}

long since(Clock::time_point from) {
  return static_cast<long>(std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - from).count());
}

std::string lower(std::string text) {
  for (char& c : text)
    if (c >= 'A' && c <= 'Z') c = static_cast<char>(c + 32);
  return text;
}

std::string trimmed(const std::string& text) {
  const size_t from = text.find_first_not_of(" \t\r");
  if (from == std::string::npos) return "";
  return text.substr(from, text.find_last_not_of(" \t\r") - from + 1);
}

/** The first line, and the headers by their name in small letters. */
std::string parse(const std::string& head, Headers& headers) {
  std::istringstream lines(head);
  std::string first, line;
  std::getline(lines, first);
  while (std::getline(lines, line)) {
    const size_t colon = line.find(':');
    if (colon != std::string::npos && colon) headers[lower(trimmed(line.substr(0, colon)))] = trimmed(line.substr(colon + 1));
  }
  return trimmed(first);
}

struct Address {
  std::string host, port, path;
};

/** Plain http alone: there is no TLS here, the app keeps its other way for the rest. */
bool split(const std::string& url, Address& out) {
  if (lower(url.substr(0, 7)) != "http://") return false;
  for (const char c : url)
    if (static_cast<unsigned char>(c) <= 0x20 || c == 0x7f) return false;
  const size_t end = std::min(url.find_first_of("/?#", 7), url.size());
  std::string place = url.substr(7, end - 7);
  if (place.empty() || place.find('@') != std::string::npos) return false;
  out.path = url.substr(end, url.find('#', end) - end);
  if (out.path.empty() || out.path[0] != '/') out.path = "/" + out.path;
  out.port = "80";
  const size_t colon = place.rfind(':');
  if (place[0] == '[') {
    const size_t close = place.find(']');
    if (close == std::string::npos) return false;
    if (colon > close && colon != std::string::npos) out.port = place.substr(colon + 1);
    out.host = place.substr(1, close - 1);
  } else {
    out.host = place.substr(0, colon);
    if (colon != std::string::npos) out.port = place.substr(colon + 1);
  }
  return !out.host.empty() && !out.port.empty() && out.port.size() <= 5 &&
         out.port.find_first_not_of("0123456789") == std::string::npos;
}

std::string joined(const Address& from, const std::string& location) {
  if (lower(location.substr(0, 7)) == "http://" || lower(location.substr(0, 8)) == "https://") return location;
  const std::string host = from.host.find(':') == std::string::npos ? from.host : "[" + from.host + "]";
  const std::string base = "http://" + host + ":" + from.port;
  if (location.rfind("//", 0) == 0) return "http:" + location;
  if (!location.empty() && location[0] == '/') return base + location;
  const std::string folder = from.path.substr(0, from.path.find('?'));
  return base + folder.substr(0, folder.rfind('/') + 1) + location;
}

/** This device or its home network. */
bool atHome(const sockaddr* address) {
  if (address->sa_family == AF_INET) {
    const uint32_t ip = ntohl(reinterpret_cast<const sockaddr_in*>(address)->sin_addr.s_addr);
    return (ip >> 24) == 0 || (ip >> 24) == 127 || (ip >> 24) == 10 || (ip >> 20) == 0xAC1 || (ip >> 16) == 0xC0A8 ||
           (ip >> 16) == 0xA9FE;
  }
  const auto& ip = reinterpret_cast<const sockaddr_in6*>(address)->sin6_addr;
  // An IPv4 address in IPv6 clothes is not what a provider needs either.
  return IN6_IS_ADDR_LOOPBACK(&ip) || IN6_IS_ADDR_UNSPECIFIED(&ip) || IN6_IS_ADDR_LINKLOCAL(&ip) ||
         IN6_IS_ADDR_V4MAPPED(&ip) || (ip.s6_addr[0] & 0xfe) == 0xfc;
}

void unblocked(int fd) { ::fcntl(fd, F_SETFL, ::fcntl(fd, F_GETFL, 0) | O_NONBLOCK); }

/** A request of the page while it is wanted: not once the page hung up or asked for something newer. */
struct Client {
  int fd;
  uint64_t turn = 0;
  bool wanted() const {
    char byte;
    const ssize_t n = ::recv(fd, &byte, 1, MSG_PEEK | MSG_DONTWAIT);
    if (n == 0 || (n < 0 && errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR)) return false;
    State& s = state();
    const std::lock_guard<std::mutex> lock(s.mutex);
    return !turn || s.turn == turn;
  }
  /** Waits for a socket; false when it takes too long or the page has gone. */
  bool wait(int on, short events, int limitMs) const {
    const auto from = Clock::now();
    while (wanted()) {
      pollfd watched{on, events, 0};
      const int n = ::poll(&watched, 1, kSliceMs);
      if (n > 0) return true;
      if (n < 0 && errno != EINTR) return false;
      if (limitMs && since(from) > limitMs) return false;
    }
    return false;
  }
  bool send(int to, const char* data, size_t size, int limitMs) const {
    while (size) {
      const ssize_t n = ::send(to, data, size, MSG_NOSIGNAL);
      if (n > 0) {
        data += n;
        size -= static_cast<size_t>(n);
      } else if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
        // A paused film: the page reads on when it needs to, however late.
        if (!wait(to, POLLOUT, limitMs)) return false;
      } else if (n == 0 || errno != EINTR) {
        return false;
      }
    }
    return true;
  }
};

constexpr const char* kPage =
    "Access-Control-Allow-Origin: *\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, X-Vega-Took\r\n"
    "Cross-Origin-Resource-Policy: cross-origin\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n"
    "Connection: close\r\n";

void refuse(const Client& client, int status, const std::string& why) {
  const std::string head = "HTTP/1.1 " + std::to_string(status) + " No\r\n" + kPage +
                           "Content-Type: text/plain\r\nContent-Length: " + std::to_string(why.size()) + "\r\n\r\n" + why;
  client.send(client.fd, head.data(), head.size(), 2000);
}

/** Holds the one place at the provider: free again only when the socket is closed. */
class Upstream {
 public:
  int fd = -1;
  Upstream() = default;
  Upstream(const Upstream&) = delete;
  Upstream& operator=(const Upstream&) = delete;
  ~Upstream() { end(); }
  bool take(const Client& client) {
    State& s = state();
    std::unique_lock<std::mutex> lock(s.mutex);
    while (s.upstream && s.turn == client.turn) s.quiet.wait_for(lock, std::chrono::milliseconds(kSliceMs));
    if (s.turn != client.turn) return false;
    s.upstream++;
    held = true;
    return true;
  }
  void hangUp() {
    if (fd >= 0) ::close(fd);
    fd = -1;
  }
  void end() {
    hangUp();
    if (!held) return;
    held = false;
    State& s = state();
    const std::lock_guard<std::mutex> lock(s.mutex);
    s.upstream--;
    s.quiet.notify_all();
  }

 private:
  bool held = false;
};

/** "" once connected; `inside` says whether the provider itself lies in the home. */
std::string dial(const Client& client, Upstream& up, const Address& to, bool first, bool& inside) {
  addrinfo hints{}, *list = nullptr;
  hints.ai_socktype = SOCK_STREAM;
  hints.ai_flags = AI_NUMERICSERV;
  if (::getaddrinfo(to.host.c_str(), to.port.c_str(), &hints, &list) != 0 || !list) return "name";
  std::string failed = "connect";
  for (const addrinfo* it = list; it && up.fd < 0 && client.wanted(); it = it->ai_next) {
    const bool home = atHome(it->ai_addr);
    if (first) inside = home;
    // A provider does not send the TV to a device of the home.
    if (home && !inside) {
      failed = "place";
      continue;
    }
    up.fd = ::socket(it->ai_family, it->ai_socktype, it->ai_protocol);
    if (up.fd < 0) continue;
    unblocked(up.fd);
    const int yes = 1;
    ::setsockopt(up.fd, IPPROTO_TCP, TCP_NODELAY, &yes, sizeof yes);
    int error = 0;
    socklen_t size = sizeof error;
    if (::connect(up.fd, it->ai_addr, it->ai_addrlen) < 0 &&
        (errno != EINPROGRESS || !client.wait(up.fd, POLLOUT, kConnectMs) ||
         ::getsockopt(up.fd, SOL_SOCKET, SO_ERROR, &error, &size) < 0 || error))
      up.hangUp();
  }
  ::freeaddrinfo(list);
  return up.fd < 0 ? failed : "";
}

struct Reply {
  int status = 0;
  Headers headers;
  /** What came with the headers. */
  std::string rest;
};

std::string question(const Client& client, Upstream& up, const Address& to, const std::string& headers,
                     const std::string& range, Reply& reply) {
  const std::string host = (to.host.find(':') == std::string::npos ? to.host : "[" + to.host + "]") +
                           (to.port == "80" ? "" : ":" + to.port);
  const std::string text = "GET " + to.path + " HTTP/1.1\r\nHost: " + host + "\r\n" + headers +
                           (range.empty() ? "" : "Range: " + range + "\r\n") +
                           "Accept: */*\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n";
  if (!client.send(up.fd, text.data(), text.size(), kConnectMs)) return "send";
  std::string data;
  std::vector<char> piece(16 * 1024);
  size_t end;
  while ((end = data.find("\r\n\r\n")) == std::string::npos) {
    if (data.size() > kMaxHead) return "head";
    if (!client.wait(up.fd, POLLIN, kSilenceMs)) return "silence";
    const ssize_t n = ::recv(up.fd, piece.data(), piece.size(), 0);
    if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) continue;
    if (n <= 0) return "hung up";
    data.append(piece.data(), static_cast<size_t>(n));
  }
  std::istringstream first(parse(data.substr(0, end), reply.headers));
  std::string version;
  if (!(first >> version >> reply.status) || version.rfind("HTTP/1.", 0) != 0) return "answer";
  reply.rest = data.substr(end + 4);
  return "";
}

/** Follows the provider to the film; "" when `reply` is its answer. */
std::string reach(const Client& client, Upstream& up, Film& film, const std::string& range, Reply& reply) {
  std::string url = film.url;
  if (!film.place.empty()) url = film.place;
  bool first = film.place.empty();
  for (int hop = 0; hop <= kMaxHops; hop++) {
    Address to;
    if (!split(url, to)) return "address";
    up.hangUp();
    {
      State& s = state();
      const std::lock_guard<std::mutex> lock(s.mutex);
      s.connections++;
    }
    std::string failed = dial(client, up, to, first, film.inside);
    reply = Reply();
    if (failed.empty()) failed = question(client, up, to, film.headers, range, reply);
    const auto location = reply.headers.find("location");
    const bool sent = failed.empty() && reply.status >= 300 && reply.status < 400 && location != reply.headers.end();
    if (!sent && (!failed.empty() || reply.status >= 400) && !film.place.empty() && client.wanted()) {
      // That place was for once only: the long way again.
      film.place.clear();
      url = film.url;
      first = true;
      continue;
    }
    if (!failed.empty()) return failed;
    if (!sent) {
      if (url != film.url) film.place = url;
      return "";
    }
    url = joined(to, location->second);
    first = false;
  }
  return "hops";
}

bool pour(const Client& client, Upstream& up, const Reply& reply, long took) {
  std::ostringstream head;
  head << "HTTP/1.1 " << reply.status << " Film\r\n" << kPage << "X-Vega-Took: " << took << "\r\n";
  for (const char* name : {"content-type", "content-length", "content-range", "accept-ranges", "transfer-encoding"}) {
    const auto it = reply.headers.find(name);
    if (it != reply.headers.end()) head << name << ": " << it->second << "\r\n";
  }
  head << "\r\n";
  const std::string text = head.str() + reply.rest;
  if (!client.send(client.fd, text.data(), text.size(), 0)) return false;
  std::vector<char> piece(kPiece);
  State& s = state();
  for (;;) {
    ssize_t n = ::recv(up.fd, piece.data(), piece.size(), 0);
    if (n < 0 && errno == EINTR) continue;
    if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
      if (!client.wait(up.fd, POLLIN, kSilenceMs)) return false;
      continue;
    }
    if (n <= 0) return n == 0;
    if (!client.send(client.fd, piece.data(), static_cast<size_t>(n), 0)) return false;
    const std::lock_guard<std::mutex> lock(s.mutex);
    s.bytes += static_cast<uint64_t>(n);
    if (s.turn != client.turn) return false;
  }
}

void serve(Client client) {
  std::string data;
  char block[4096];
  while (data.find("\r\n\r\n") == std::string::npos) {
    if (data.size() > kMaxHead) return;
    pollfd watched{client.fd, POLLIN, 0};
    if (::poll(&watched, 1, 5000) <= 0) return;
    const ssize_t n = ::recv(client.fd, block, sizeof block, 0);
    if (n <= 0) return;
    data.append(block, static_cast<size_t>(n));
  }
  Headers headers;
  std::istringstream first(parse(data, headers));
  std::string method, path;
  first >> method >> path;
  State& s = state();
  Film film;
  {
    const std::lock_guard<std::mutex> lock(s.mutex);
    film = s.film;
    // By its number alone: a web site cannot borrow a name for this address.
    if (film.token.empty() || path != "/" + film.token || headers["host"] != "127.0.0.1:" + std::to_string(s.port))
      film.token.clear();
  }
  if (film.token.empty()) return refuse(client, 404, "");
  if (method == "OPTIONS") {
    const std::string head = std::string("HTTP/1.1 204 Yes\r\n") + kPage +
                             "Access-Control-Allow-Methods: GET\r\nAccess-Control-Allow-Headers: Range\r\n"
                             "Access-Control-Allow-Private-Network: true\r\n\r\n";
    client.send(client.fd, head.data(), head.size(), 2000);
    return;
  }
  if (method != "GET") return refuse(client, 405, "");
  const std::string range = headers["range"];
  if (range.find_first_not_of("bytes=0123456789-") != std::string::npos) return refuse(client, 416, "");
  {
    const std::lock_guard<std::mutex> lock(s.mutex);
    client.turn = ++s.turn;
    s.quiet.notify_all();
  }
  // From here, so that a wait for the last connection to end is seen too.
  const auto asked = Clock::now();
  Upstream up;
  if (!up.take(client)) return;
  Reply reply;
  const std::string failed = reach(client, up, film, range, reply);
  const long took = since(asked);
  {
    const std::lock_guard<std::mutex> lock(s.mutex);
    if (s.film.token == film.token) {
      s.film.place = film.place;
      s.film.inside = film.inside;
    }
    s.lastStatus = reply.status;
    s.firstByteMs = took;
    s.failure = failed;
  }
  if (!failed.empty()) return refuse(client, 502, failed);
  if (reply.status != 200 && reply.status != 206) return refuse(client, reply.status, "");
  // The whole film where a part was asked for: the page would take it for that part.
  if (reply.status == 200 && !range.empty() && range != "bytes=0-") return refuse(client, 416, "no parts");
  pour(client, up, reply, took);
}

void listenLoop(int listening) {
  State& s = state();
  for (;;) {
    const int fd = ::accept(listening, nullptr, nullptr);
    if (fd < 0) {
      if (errno != EINTR && errno != ECONNABORTED) std::this_thread::sleep_for(std::chrono::milliseconds(100));
      continue;
    }
    {
      const std::lock_guard<std::mutex> lock(s.mutex);
      if (s.clients >= kMaxClients) {
        ::close(fd);
        continue;
      }
      ++s.clients;
    }
    unblocked(fd);
    const auto done = [fd] {
      ::shutdown(fd, SHUT_WR);
      ::close(fd);
      State& s = state();
      const std::lock_guard<std::mutex> lock(s.mutex);
      --s.clients;
    };
    try {
      std::thread([fd, done] {
        try {
          serve(Client{fd});
        } catch (...) {
        }
        done();
      }).detach();
    } catch (...) {
      done();
    }
  }
}

/** Opened for the first film, then kept: it answers nothing without one. */
bool listening() {
  State& s = state();
  const std::lock_guard<std::mutex> lock(s.mutex);
  if (s.port) return true;
  const int fd = ::socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return false;
  sockaddr_in here{};
  here.sin_family = AF_INET;
  here.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  socklen_t size = sizeof here;
  if (::bind(fd, reinterpret_cast<sockaddr*>(&here), sizeof here) < 0 || ::listen(fd, 8) < 0 ||
      ::getsockname(fd, reinterpret_cast<sockaddr*>(&here), &size) < 0) {
    ::close(fd);
    return false;
  }
  try {
    std::thread(listenLoop, fd).detach();
  } catch (...) {
    ::close(fd);
    return false;
  }
  s.port = ntohs(here.sin_port);
  return true;
}

std::string token() {
  unsigned char bytes[24];
  std::FILE* const chance = std::fopen("/dev/urandom", "rb");
  if (!chance) return "";
  const size_t n = std::fread(bytes, 1, sizeof bytes, chance);
  std::fclose(chance);
  if (n != sizeof bytes) return "";
  std::string out;
  char two[3];
  for (const unsigned char byte : bytes) {
    std::snprintf(two, sizeof two, "%02x", byte);
    out += two;
  }
  return out;
}

/** Only names and values that stay on their line, and none this relay sets itself. */
std::string checked(const std::string& headers) {
  std::istringstream lines(headers);
  std::string line, out;
  while (std::getline(lines, line)) {
    const size_t colon = line.find(':');
    if (colon == std::string::npos || !colon) continue;
    const std::string name = trimmed(line.substr(0, colon)), value = trimmed(line.substr(colon + 1));
    const std::string low = lower(name);
    if (low.empty() || low.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789-") != std::string::npos) continue;
    if (low == "host" || low == "range" || low == "connection" || low == "accept" || low == "accept-encoding" ||
        low == "content-length" || low == "transfer-encoding")
      continue;
    if (std::any_of(value.begin(), value.end(), [](char c) { return static_cast<unsigned char>(c) < 0x20; })) continue;
    out += name + ": " + value + "\r\n";
  }
  return out;
}

} // namespace

std::string open(const std::string& url, const std::string& headers) {
  Address to;
  if (!split(url, to) || !listening()) return "";
  const std::string name = token();
  if (name.empty()) return "";
  State& s = state();
  const std::lock_guard<std::mutex> lock(s.mutex);
  s.turn++;
  s.film = {name, url, checked(headers), "", false};
  s.connections = s.bytes = 0;
  s.failure.clear();
  s.quiet.notify_all();
  return "http://127.0.0.1:" + std::to_string(s.port) + "/" + name;
}

void close() {
  State& s = state();
  const std::lock_guard<std::mutex> lock(s.mutex);
  s.turn++;
  s.film = Film();
  s.quiet.notify_all();
}

std::string status() {
  State& s = state();
  const std::lock_guard<std::mutex> lock(s.mutex);
  std::ostringstream out;
  out << "{\"connections\":" << s.connections << ",\"open\":" << s.upstream << ",\"bytes\":" << s.bytes
      << ",\"status\":" << s.lastStatus << ",\"firstByteMs\":" << s.firstByteMs << ",\"failure\":\"" << s.failure
      << "\"}";
  return out.str();
}

} // namespace film
