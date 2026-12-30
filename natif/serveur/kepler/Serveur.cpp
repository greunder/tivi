#include "Serveur.h"

#include <arpa/inet.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

#include <algorithm>
#include <atomic>
#include <cerrno>
#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <map>
#include <mutex>
#include <sstream>
#include <thread>

#ifndef MSG_NOSIGNAL
#define MSG_NOSIGNAL 0
#endif

namespace serveur {
namespace {

using Clock = std::chrono::steady_clock;

constexpr size_t kMaxHead = 16 * 1024;
constexpr size_t kMaxBody = 2 * 1024 * 1024;
constexpr int kMaxClients = 16;
constexpr int kMaxEach = 8;
constexpr int kReadSeconds = 5;
constexpr int kWriteSeconds = 30;
/** A provider may take this long to send its lists. */
constexpr int kAnswerSeconds = 45;

struct Answer {
  bool ready = false;
  int status = 503;
  std::string type;
  std::string body;
};

struct State {
  std::mutex mutex;
  std::condition_variable answered;
  std::condition_variable idle;
  std::map<uint64_t, Answer> waiting;
  OnRequest onRequest;
  std::thread listener;
  int socket = -1;
  int wake[2] = {-1, -1};
  bool running = false;
  int clients = 0;
  /** Each open client, and the device it comes from. */
  std::map<int, uint32_t> open;
  /** The address listened on, and its network. */
  uint32_t here = 0;
  uint32_t mask = 0;
  /** An old client never waits for the server opened after its own. */
  uint64_t turn = 0;
  uint64_t nextId = 1;
  uint64_t served = 0;
  uint64_t refused = 0;
  uint64_t unanswered = 0;
  Clock::time_point since;
};

/** Never destroyed: a client thread may still end while the process exits. */
State& state() {
  static State* const it = new State();
  return *it;
}

/** The network of one of this device's addresses, or 0 when it is not one. */
uint32_t maskOf(uint32_t address) {
  ifaddrs* list = nullptr;
  if (::getifaddrs(&list) < 0) return 0;
  uint32_t mask = 0;
  for (const ifaddrs* it = list; it; it = it->ifa_next) {
    if (it->ifa_addr && it->ifa_netmask && it->ifa_addr->sa_family == AF_INET &&
        reinterpret_cast<const sockaddr_in*>(it->ifa_addr)->sin_addr.s_addr == address)
      mask = reinterpret_cast<const sockaddr_in*>(it->ifa_netmask)->sin_addr.s_addr;
  }
  ::freeifaddrs(list);
  // Not a home network: everybody would be a neighbour.
  return ntohl(mask) >= 0xFF000000u ? mask : 0;
}

/** Wi-Fi or a cable: neither this device alone nor a VPN. */
bool usable(unsigned flags) { return (flags & IFF_UP) && !(flags & (IFF_LOOPBACK | IFF_POINTOPOINT)); }

/** A private address: nothing from the Internet. */
bool atHome(uint32_t address) {
  const uint32_t ip = ntohl(address);
  return (ip >> 24) == 127 || (ip >> 24) == 10 || (ip >> 20) == 0xAC1 || (ip >> 16) == 0xC0A8 || (ip >> 16) == 0xA9FE;
}

std::string jsonText(const std::string& text) {
  std::string out = "\"";
  for (const char raw : text) {
    const auto c = static_cast<unsigned char>(raw);
    if (c == '"' || c == '\\') {
      out += '\\';
      out += raw;
    } else if (c < 0x20) {
      char code[8];
      std::snprintf(code, sizeof code, "\\u%04x", c);
      out += code;
    } else {
      out += raw;
    }
  }
  return out + "\"";
}

const char* reason(int status) {
  switch (status) {
    case 200: return "OK";
    case 204: return "No Content";
    case 400: return "Bad Request";
    case 401: return "Unauthorized";
    case 403: return "Forbidden";
    case 404: return "Not Found";
    case 405: return "Method Not Allowed";
    case 413: return "Payload Too Large";
    case 503: return "Service Unavailable";
    default: return "Status";
  }
}

void sendAll(int fd, const std::string& data) {
  size_t sent = 0;
  const auto limit = Clock::now() + std::chrono::seconds(kWriteSeconds);
  while (sent < data.size() && Clock::now() < limit) {
    const ssize_t n = ::send(fd, data.data() + sent, data.size() - sent, MSG_NOSIGNAL);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return;
    sent += static_cast<size_t>(n);
  }
}

void answer(int fd, int status, const std::string& type, const std::string& body) {
  std::ostringstream head;
  head << "HTTP/1.1 " << status << ' ' << reason(status) << "\r\nContent-Type: " << type
       << "\r\nContent-Length: " << body.size()
       << "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY"
          "\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; "
          "style-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; "
          "form-action 'none'\r\nConnection: close\r\n\r\n";
  sendAll(fd, head.str() + body);
}

/** What the app's script engine can read; the rest is not a browser's. */
bool isUtf8(const std::string& text) {
  for (size_t i = 0; i < text.size();) {
    const auto c = static_cast<unsigned char>(text[i]);
    const int more = c < 0x80 ? 0 : c >= 0xC2 && c < 0xE0 ? 1 : (c & 0xF0) == 0xE0 ? 2 : c >= 0xF0 && c < 0xF5 ? 3 : -1;
    if (more < 0 || i + more >= text.size()) return false;
    uint32_t point = more ? c & (0x3F >> more) : c;
    for (int k = 1; k <= more; ++k) {
      const auto next = static_cast<unsigned char>(text[i + k]);
      if ((next & 0xC0) != 0x80) return false;
      point = point << 6 | (next & 0x3F);
    }
    if ((more == 2 && (point < 0x800 || (point >= 0xD800 && point < 0xE000))) ||
        (more == 3 && (point < 0x10000 || point > 0x10FFFF)))
      return false;
    i += more + 1;
  }
  return true;
}

std::string lower(std::string text) {
  for (char& c : text)
    if (c >= 'A' && c <= 'Z') c = static_cast<char>(c + 32);
  return text;
}

std::string trimmed(const std::string& text) {
  const size_t from = text.find_first_not_of(" \t");
  if (from == std::string::npos) return "";
  return text.substr(from, text.find_last_not_of(" \t") - from + 1);
}

struct Request {
  std::string method, path, body;
  std::map<std::string, std::string> headers;
};

/** 0 when the request is whole, else the status to refuse it with; -1 when nothing can be answered. */
int read(int fd, Request& request) {
  const auto limit = Clock::now() + std::chrono::seconds(kReadSeconds);
  std::string data;
  size_t end = std::string::npos;
  size_t length = 0;
  char block[4096];
  for (;;) {
    if (end == std::string::npos && (end = data.find("\r\n\r\n")) != std::string::npos) {
      if (end > kMaxHead) return 413;
      for (size_t i = 0; i < end; ++i)
        if (static_cast<unsigned char>(data[i]) >= 0x7F) return 400;
      std::istringstream lines(data.substr(0, end));
      std::string line, version;
      std::getline(lines, line);
      std::istringstream first(line);
      if (!(first >> request.method >> request.path >> version) || version.rfind("HTTP/1.", 0) != 0 ||
          request.path[0] != '/')
        return 400;
      while (std::getline(lines, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        const size_t colon = line.find(':');
        if (colon == std::string::npos || colon == 0) return 400;
        // Two hosts, two lengths: whoever reads the other one is fooled.
        if (!request.headers.emplace(lower(line.substr(0, colon)), trimmed(line.substr(colon + 1))).second) return 400;
      }
      if (request.headers.count("transfer-encoding")) return 400;
      const auto size = request.headers.find("content-length");
      if (size != request.headers.end()) {
        if (size->second.empty() || size->second.size() > 8 ||
            size->second.find_first_not_of("0123456789") != std::string::npos)
          return 400;
        length = std::stoul(size->second);
        if (length > kMaxBody) return 413;
      }
    }
    if (end != std::string::npos && data.size() >= end + 4 + length) {
      request.body = data.substr(end + 4, length);
      return isUtf8(request.body) ? 0 : 400;
    }
    if (end == std::string::npos && data.size() > kMaxHead) return 413;
    if (Clock::now() > limit) return -1;
    const ssize_t n = ::recv(fd, block, sizeof block, 0);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return -1;
    data.append(block, static_cast<size_t>(n));
  }
}

void serve(int fd, const std::string& from) {
  State& s = state();
  Request request;
  const int refusal = read(fd, request);
  if (refusal > 0) answer(fd, refusal, "text/plain; charset=utf-8", reason(refusal));
  if (refusal) return;

  uint64_t id, turn;
  OnRequest onRequest;
  {
    const std::lock_guard<std::mutex> lock(s.mutex);
    if (!s.running) return;
    id = s.nextId++;
    turn = s.turn;
    s.waiting[id];
    onRequest = s.onRequest;
  }
  std::string message = "{\"id\":" + std::to_string(id) + ",\"method\":" + jsonText(request.method) +
                        ",\"path\":" + jsonText(request.path) + ",\"from\":" + jsonText(from) + ",\"headers\":{";
  bool first = true;
  for (const auto& [name, value] : request.headers) {
    message += (first ? "" : ",") + jsonText(name) + ':' + jsonText(value);
    first = false;
  }
  message += "},\"body\":" + jsonText(request.body) + '}';
  try {
    onRequest(message);
  } catch (...) {
    reply(id, 503, "text/plain; charset=utf-8", "");
  }
  Answer result;
  {
    std::unique_lock<std::mutex> lock(s.mutex);
    s.answered.wait_for(lock, std::chrono::seconds(kAnswerSeconds),
                        [&] { return s.waiting[id].ready || !s.running || s.turn != turn; });
    result = s.waiting[id];
    s.waiting.erase(id);
    ++(result.ready ? s.served : s.unanswered);
  }
  if (!result.ready) result.type = "text/plain; charset=utf-8", result.body = "";
  answer(fd, result.status, result.type, result.body);
}

void listenLoop(int listening, int wake) {
  State& s = state();
  for (;;) {
    pollfd watched[2] = {{listening, POLLIN, 0}, {wake, POLLIN, 0}};
    if (::poll(watched, 2, -1) < 0 && errno != EINTR) return;
    if (watched[1].revents) return;
    if (!(watched[0].revents & POLLIN)) continue;
    sockaddr_in peer{};
    socklen_t size = sizeof peer;
    const int fd = ::accept(listening, reinterpret_cast<sockaddr*>(&peer), &size);
    if (fd < 0) {
      // Out of descriptors, for instance: no busy loop.
      if (errno != EINTR && errno != ECONNABORTED) std::this_thread::sleep_for(std::chrono::milliseconds(100));
      continue;
    }
    {
      const std::lock_guard<std::mutex> lock(s.mutex);
      const uint32_t device = peer.sin_addr.s_addr;
      const auto same = std::count_if(s.open.begin(), s.open.end(), [&](const auto& one) { return one.second == device; });
      // The TV's own network: not even another private one, through a VPN or a router.
      if ((device & s.mask) != (s.here & s.mask) || s.clients >= kMaxClients || same >= kMaxEach) {
        ++s.refused;
        ::close(fd);
        continue;
      }
      ++s.clients;
      s.open[fd] = device;
    }
    const timeval patience{kReadSeconds, 0};
    ::setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &patience, sizeof patience);
    ::setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &patience, sizeof patience);
    char from[INET_ADDRSTRLEN] = "";
    ::inet_ntop(AF_INET, &peer.sin_addr, from, sizeof from);
#ifdef SO_NOSIGPIPE
    const int quiet = 1;
    ::setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &quiet, sizeof quiet);
#endif
    const auto done = [fd] {
      ::shutdown(fd, SHUT_WR);
      // What was not read would make the phone lose the answer.
      const timeval moment{0, 300000};
      ::setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &moment, sizeof moment);
      char rest[4096];
      for (int n = 0; n < 64 && ::recv(fd, rest, sizeof rest, 0) > 0; ++n) continue;
      State& s = state();
      const std::lock_guard<std::mutex> lock(s.mutex);
      s.open.erase(fd);
      ::close(fd);
      --s.clients;
      s.idle.notify_all();
    };
    try {
      std::thread([fd, ip = std::string(from), done] {
        try {
          serve(fd, ip);
        } catch (...) {
        }
        done();
      }).detach();
    } catch (...) {
      done();
    }
  }
}

} // namespace

std::string start(const std::string& address, int port, OnRequest onRequest) {
  stop();
  State& s = state();
  in_addr wanted{};
  uint32_t mask = 0;
  if (::inet_pton(AF_INET, address.c_str(), &wanted) != 1 || !(mask = maskOf(wanted.s_addr))) return "address";
  const int fd = ::socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return std::string("socket: ") + std::strerror(errno);
  const int yes = 1;
  ::setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof yes);
  sockaddr_in here{};
  here.sin_family = AF_INET;
  here.sin_port = htons(static_cast<uint16_t>(port));
  // Nothing answers on this device's other networks.
  here.sin_addr = wanted;
  std::string failed;
  if (::bind(fd, reinterpret_cast<sockaddr*>(&here), sizeof here) < 0) failed = "bind: ";
  else if (::listen(fd, 16) < 0) failed = "listen: ";
  else if (::pipe(s.wake) < 0) failed = "pipe: ";
  if (!failed.empty()) {
    failed += std::strerror(errno);
    ::close(fd);
    return failed;
  }
  const std::lock_guard<std::mutex> lock(s.mutex);
  s.socket = fd;
  s.onRequest = std::move(onRequest);
  s.running = true;
  s.here = wanted.s_addr;
  s.mask = mask;
  ++s.turn;
  s.since = Clock::now();
  s.listener = std::thread(listenLoop, fd, s.wake[0]);
  return "";
}

void reply(uint64_t id, int status, const std::string& type, const std::string& body) {
  State& s = state();
  const std::lock_guard<std::mutex> lock(s.mutex);
  const auto it = s.waiting.find(id);
  if (it == s.waiting.end()) return;
  // A line break would let a value write headers of its own.
  const bool clean = type.find_first_of("\r\n") == std::string::npos;
  it->second = {true, status, clean ? type : "text/plain", body};
  s.answered.notify_all();
}

void stop() {
  State& s = state();
  {
    const std::lock_guard<std::mutex> lock(s.mutex);
    if (!s.running) return;
    s.running = false;
    // Whoever reads slowly must not hold the app back.
    for (const auto& one : s.open) ::shutdown(one.first, SHUT_RDWR);
    s.answered.notify_all();
  }
  const char byte = 0;
  (void)!::write(s.wake[1], &byte, 1);
  s.listener.join();
  ::close(s.socket);
  ::close(s.wake[0]);
  ::close(s.wake[1]);
  std::unique_lock<std::mutex> lock(s.mutex);
  s.idle.wait_for(lock, std::chrono::seconds(1), [&] { return s.clients == 0; });
  s.socket = -1;
  s.onRequest = nullptr;
}

std::string addresses() {
  ifaddrs* list = nullptr;
  if (::getifaddrs(&list) < 0) return "";
  std::string out;
  for (const ifaddrs* it = list; it; it = it->ifa_next) {
    if (!it->ifa_addr || it->ifa_addr->sa_family != AF_INET || !usable(it->ifa_flags))
      continue;
    const auto address = reinterpret_cast<const sockaddr_in*>(it->ifa_addr)->sin_addr;
    if (!atHome(address.s_addr)) continue;
    char text[INET_ADDRSTRLEN];
    if (!::inet_ntop(AF_INET, &address, text, sizeof text)) continue;
    out += (out.empty() ? "" : ",") + std::string(text);
  }
  ::freeifaddrs(list);
  return out;
}

std::string status() {
  std::string line;
  long rss = 0, peak = 0;
  std::ifstream memory("/proc/self/status");
  while (std::getline(memory, line)) {
    if (line.rfind("VmRSS:", 0) == 0) rss = std::atol(line.c_str() + 6);
    if (line.rfind("VmHWM:", 0) == 0) peak = std::atol(line.c_str() + 6);
  }
  State& s = state();
  const std::lock_guard<std::mutex> lock(s.mutex);
  const auto seconds =
      s.running ? std::chrono::duration_cast<std::chrono::seconds>(Clock::now() - s.since).count() : 0;
  std::ostringstream out;
  out << "{\"running\":" << (s.running ? "true" : "false") << ",\"seconds\":" << seconds << ",\"served\":" << s.served
      << ",\"refused\":" << s.refused << ",\"unanswered\":" << s.unanswered << ",\"clients\":" << s.clients
      << ",\"rssKb\":" << rss << ",\"peakKb\":" << peak << '}';
  return out.str();
}

} // namespace serveur
